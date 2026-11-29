import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac } from "node:crypto";
import type { Express, Request, Response, NextFunction } from "express";
import express from "express";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  CHAIN_ID,
  CONTRACTS,
  DISPATCH_PATH,
  REGISTRATION_PATH,
  WELLNESS_PATH,
  budgetAtomic,
  corridors,
  evmAddress,
  required,
} from "./config.js";
import type { Config, Corridor, VaultAction } from "./config.js";
import type { Store } from "./db.js";
import type { PlanEvents } from "./events.js";
import { HttpError, asyncRoute, operatorGate } from "./http.js";
import { readBinding, validateBinding } from "./integrations/altana.js";
import { buildRegistrationMetadata } from "./integrations/erc8004.js";
import { selfGate } from "./integrations/selfAgent.js";
import { Textile, ripioLink } from "./integrations/textile.js";
import { sellerGate } from "./integrations/x402.js";
import type { Orchestrator } from "./orchestrator.js";
import type { FacilitatorClient } from "@x402/core/server";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "..", "public");

const corridorEnum = z.enum(["wBRL", "wARS", "cNGN", "IDRX", "wMXN", "wCOP"]);
const vaultActionEnum = z.enum(["pause_billing", "post_notice", "read_bill"]);
const httpsUrl = z
  .string()
  .url()
  .refine((u) => {
    try {
      return new URL(u).protocol === "https:";
    } catch {
      return false;
    }
  }, "HTTPS URL required");
const planIdParam = (req: Request) => {
  const id = req.params.id;
  if (typeof id !== "string" || !id)
    throw new HttpError(400, "Invalid plan id");
  return id;
};

const planBody = z.object({
  seniorName: z.string().trim().min(1).max(80),
  seniorNote: z.string().trim().max(280).optional(),
  heartbeatIntervalSec: z
    .number()
    .int()
    .min(5)
    .max(86_400 * 30),
  gracePeriodSec: z
    .number()
    .int()
    .min(5)
    .max(86_400 * 7),
  beneficiaryName: z.string().trim().min(1).max(80),
  beneficiaryAddress: evmAddress,
  corridorToken: corridorEnum,
  emergencyBudgetUsdt: z
    .string()
    .regex(/^\d+(\.\d{1,6})?$/)
    .refine(
      (v) => budgetAtomic(v) > 0n && budgetAtomic(v) <= 500_000_000n,
      "Budget must be between 0.000001 and 500 USDT"
    ),
  agentvaultTargetUrl: httpsUrl.optional(),
  agentvaultAction: vaultActionEnum.default("read_bill"),
  x402DispatchUrl: httpsUrl.optional(),
});

const drillBody = z.object({
  heartbeatIntervalSec: z.number().int().min(2).max(120).default(15),
  gracePeriodSec: z.number().int().min(2).max(120).default(15),
});

const x402Body = z.object({ eventId: z.string().uuid() });

type PaymentContext = { path: string; agent: string; reserve: () => boolean };

export type AppDeps = {
  config: Config;
  store: Store;
  events: PlanEvents;
  orchestrator: Orchestrator;
  baseUrl: () => string;
  fetcher?: typeof fetch;
  facilitator?: FacilitatorClient;
};

async function deliverCaregiverWebhook(
  config: Config,
  payload: Record<string, unknown>,
  fetcher: typeof fetch
) {
  const url = config.e.CAREGIVER_WEBHOOK_URL;
  if (!url) return { delivered: true, simulated: true };
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (config.e.CAREGIVER_WEBHOOK_TOKEN) {
    headers["x-stillhere-signature"] = createHmac(
      "sha256",
      config.e.CAREGIVER_WEBHOOK_TOKEN
    )
      .update(body)
      .digest("hex");
  }
  const res = await fetcher(url, {
    method: "POST",
    headers,
    body,
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`Caregiver webhook returned HTTP ${res.status}`);
  return { delivered: true, simulated: false };
}

export function createApp(deps: AppDeps): Express {
  const {
    config,
    store,
    events,
    orchestrator,
    baseUrl,
    fetcher = fetch,
    facilitator,
  } = deps;
  const app = express();
  app.disable("x-powered-by");

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.use(
    express.json({
      limit: "64kb",
      verify: (req, _res, buf) => {
        (req as Request).rawBody = buf;
      },
    })
  );

  app.get("/healthz", (_req, res) => {
    res.json({
      ok: true,
      service: "stillhere-agent",
      mode: config.mode,
      chainId: CHAIN_ID,
      attributionCode: config.code,
      contracts: CONTRACTS,
      corridors: Object.keys(corridors),
    });
  });

  app.get(REGISTRATION_PATH, (_req, res) => {
    res.json(buildRegistrationMetadata(config, baseUrl()));
  });

  const paymentStore = new AsyncLocalStorage<PaymentContext>();
  const selfAuth = selfGate(config);
  const x402Auth = sellerGate(
    config,
    () => paymentStore.getStore(),
    facilitator
  );

  const attachPaymentContext =
    (path: typeof WELLNESS_PATH | typeof DISPATCH_PATH) =>
    (req: Request, res: Response, next: NextFunction) => {
      const parsed = x402Body.safeParse(req.body);
      const agent = req.agent?.address;
      if (!parsed.success || !agent) {
        res
          .status(400)
          .json({
            mode: config.mode,
            error: "Valid eventId UUID and Self agent identity required",
          });
        return;
      }
      if (
        path === DISPATCH_PATH &&
        !store.acceptsDispatch(parsed.data.eventId)
      ) {
        res
          .status(409)
          .json({ mode: config.mode, error: "Run is not currently executing" });
        return;
      }
      let reservedReceipt: string | undefined;
      const ctx: PaymentContext = {
        path,
        agent,
        reserve: () => {
          reservedReceipt = store.reserveDispatch(agent, parsed.data.eventId);
          if (reservedReceipt)
            (req as Request & { dispatchReceipt?: string }).dispatchReceipt =
              reservedReceipt;
          return Boolean(reservedReceipt);
        },
      };
      paymentStore.run(ctx, () => next());
    };

  app.post(
    WELLNESS_PATH,
    selfAuth,
    attachPaymentContext(WELLNESS_PATH),
    x402Auth,
    asyncRoute(async (req, res) => {
      const { eventId } = x402Body.parse(req.body);
      res.json({
        receiptId: eventId,
        mode: config.mode,
        action: "wellness-ping",
        selfAgentId: String(req.agent?.agentId ?? 0n),
        agentAddress: req.agent?.address,
      });
    })
  );

  app.post(
    DISPATCH_PATH,
    selfAuth,
    attachPaymentContext(DISPATCH_PATH),
    x402Auth,
    asyncRoute(async (req, res) => {
      const { eventId } = x402Body.parse(req.body);
      const receiptId = (req as Request & { dispatchReceipt?: string })
        .dispatchReceipt;
      if (!receiptId) throw new HttpError(409, "Dispatch receipt not reserved");
      try {
        await deliverCaregiverWebhook(
          config,
          {
            eventId,
            receiptId,
            mode: config.mode,
            agent: req.agent?.address,
            timestamp: Date.now(),
          },
          fetcher
        );
        store.finishDispatch(receiptId, true);
        res.json({
          receiptId,
          mode: config.mode,
          action: "dispatch",
          delivered: true,
          selfAgentId: String(req.agent?.agentId ?? 0n),
        });
      } catch (error) {
        store.finishDispatch(receiptId, false);
        throw error;
      }
    })
  );

  const guard = operatorGate(config);

  app.get("/api/meta", guard, (_req, res) => {
    res.json({
      mode: config.mode,
      liveDrillEnabled: config.e.ENABLE_LIVE_DRILL === "1",
      chainId: CHAIN_ID,
      attributionCode: config.code,
      corridors: Object.entries(corridors).map(([symbol, info]) => ({
        symbol,
        address: info.address,
        decimals: info.decimals,
        country: "country" in info ? info.country : null,
      })),
      selfNetwork: config.e.SELF_NETWORK,
      erc8004AgentId: config.e.ERC8004_AGENT_ID ?? null,
      payTo: config.e.X402_PAY_TO ?? null,
      registrationPath: REGISTRATION_PATH,
    });
  });

  app.post(
    "/api/corridors/preview",
    guard,
    asyncRoute(async (req, res) => {
      const input = z
        .object({
          corridorToken: corridorEnum,
          emergencyBudgetUsdt: z.string().regex(/^\d+(\.\d{1,6})?$/),
        })
        .parse(req.body);
      const textile = new Textile(fetcher, config.e.TEXTILE_API_KEY);
      const quote = await textile.previewCorridorQuote(
        input.corridorToken as Corridor,
        budgetAtomic(input.emergencyBudgetUsdt)
      );
      res.json({
        corridor: input.corridorToken,
        usdt: input.emergencyBudgetUsdt,
        quote,
        offRampSample:
          quote.status === "preview"
            ? ripioLink(
                input.corridorToken as Corridor,
                BigInt(quote.buyAmount),
                "0x000000000000000000000000000000000000dEaD"
              )
            : undefined,
      });
    })
  );

  app.get("/api/plans", guard, (_req, res) => {
    const now = Date.now();
    res.json({
      mode: config.mode,
      plans: store.plans().map((p) => store.snapshot(p, now)),
    });
  });

  app.post(
    "/api/plans",
    guard,
    asyncRoute(async (req, res) => {
      const input = planBody.parse(req.body);
      let binding;
      if (config.mode === "live") {
        const staged = readBinding(config);
        validateBinding(
          staged,
          input.corridorToken,
          input.emergencyBudgetUsdt,
          input.beneficiaryAddress
        );
        binding = {
          wallet: staged.session.walletAddress,
          serialized: JSON.stringify(staged.session),
          publicKey: staged.session.publicKey,
          selfId: config.selfRegistry,
          erc8004Id: Number(
            required(config.e.ERC8004_AGENT_ID, "ERC8004_AGENT_ID")
          ),
        };
      }
      const plan = store.create(
        {
          ...input,
          agentvaultAction: input.agentvaultAction as VaultAction,
        },
        Date.now(),
        binding
      );
      events.publish(plan.id);
      res.status(201).json(store.snapshot(plan));
    })
  );

  app.get("/api/plans/:id", guard, (req, res) => {
    const plan = store.plan(planIdParam(req));
    if (!plan) throw new HttpError(404, "Guardian plan not found");
    res.json(store.snapshot(plan));
  });

  app.put("/api/plans/:id", guard, (req, res) => {
    const input = planBody.parse(req.body);
    if (config.mode === "live") {
      const staged = readBinding(config);
      validateBinding(
        staged,
        input.corridorToken,
        input.emergencyBudgetUsdt,
        input.beneficiaryAddress
      );
    }
    const updated = store.edit(planIdParam(req), {
      ...input,
      agentvaultAction: input.agentvaultAction as VaultAction,
    });
    if (!updated)
      throw new HttpError(
        409,
        "Plan not found or not editable while not ALIVE"
      );
    events.publish(updated.id);
    res.json(store.snapshot(updated));
  });

  app.post("/api/plans/:id/checkin", guard, (req, res) => {
    const source = z
      .object({
        source: z
          .enum(["ui_button", "api", "self_verified"])
          .default("ui_button"),
      })
      .parse(req.body ?? {}).source;
    const plan = store.checkin(planIdParam(req), Date.now(), source);
    if (!plan)
      throw new HttpError(409, "Plan cannot be checked in from current status");
    events.publish(plan.id);
    res.json(store.snapshot(plan));
  });

  app.post("/api/plans/:id/drill", guard, (req, res) => {
    if (config.mode === "live" && config.e.ENABLE_LIVE_DRILL !== "1") {
      throw new HttpError(
        403,
        "Live drill disabled; set ENABLE_LIVE_DRILL=1 explicitly to allow fast timers on mainnet"
      );
    }
    const { heartbeatIntervalSec, gracePeriodSec } = drillBody.parse(
      req.body ?? {}
    );
    const plan = store.drill(
      planIdParam(req),
      heartbeatIntervalSec,
      gracePeriodSec
    );
    if (!plan)
      throw new HttpError(
        409,
        "Plan must be ALIVE or GRACE_WARNING to arm a drill"
      );
    events.publish(plan.id);
    res.json(store.snapshot(plan));
  });

  app.post(
    "/api/plans/:id/revoke",
    guard,
    asyncRoute(async (req, res) => {
      const pending = store.beginRevoke(planIdParam(req));
      if (!pending)
        throw new HttpError(
          409,
          "Plan not found or already permanently revoked"
        );
      events.publish(pending.id);
      const finalPlan = await orchestrator.revoke(pending);
      events.publish(finalPlan.id);
      res.json(store.snapshot(finalPlan));
    })
  );

  app.delete("/api/plans/:id", guard, (req, res) => {
    if (!store.remove(planIdParam(req)))
      throw new HttpError(
        409,
        "Plan must be revoked (or dry-run ALIVE) and idle before removal"
      );
    res.status(204).end();
  });

  app.get("/api/plans/:id/events", guard, (req, res) => {
    const plan = store.plan(planIdParam(req));
    if (!plan) throw new HttpError(404, "Guardian plan not found");
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    const send = () => {
      const latest = store.plan(planIdParam(req));
      if (latest)
        res.write(`data: ${JSON.stringify(store.snapshot(latest))}\n\n`);
    };
    const unsubscribe = events.subscribe(plan.id, (closed) => {
      if (closed) {
        res.end();
        return;
      }
      send();
    });
    if (!unsubscribe) {
      res.status(503).end();
      return;
    }
    send();
    const keepalive = setInterval(() => res.write(": ping\n\n"), 15_000);
    req.on("close", () => {
      clearInterval(keepalive);
      unsubscribe();
    });
  });

  app.use(express.static(PUBLIC_DIR, { maxAge: 0 }));

  app.use(
    (error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (error instanceof HttpError) {
        res
          .status(error.status)
          .json({ mode: config.mode, error: error.message });
        return;
      }
      if (error instanceof z.ZodError) {
        res
          .status(400)
          .json({
            mode: config.mode,
            error: "Validation failed",
            details: error.issues.map(
              (i) => `${i.path.join(".")}: ${i.message}`
            ),
          });
        return;
      }
      const message =
        error instanceof Error ? error.message : "Internal server error";
      res.status(500).json({ mode: config.mode, error: message.slice(0, 240) });
    }
  );

  return app;
}
