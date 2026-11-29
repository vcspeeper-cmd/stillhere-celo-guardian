import { isAddressEqual } from "viem";
import type { Hex } from "viem";
import {
  DISPATCH_PATH,
  USDT,
  WELLNESS_PATH,
  budgetAtomic,
  corridors,
  required,
  txHash,
} from "./config.js";
import type { Config } from "./config.js";
import type { Evidence, Plan, Run, StepName, Store } from "./db.js";
import type { PlanEvents } from "./events.js";
import {
  altanaClient,
  altanaCodes,
  checkSession,
  executeSessionCall,
  ownerRevoke,
  readBinding,
  restoreSession,
  validateBinding,
} from "./integrations/altana.js";
import { publicClient } from "./integrations/attribution.js";
import { runEmergencyWebCleanup } from "./integrations/agentVault.js";
import { makeDryBuyerKey } from "./integrations/selfAgent.js";
import {
  Textile,
  beneficiaryTransfer,
  executeCorridorPayout,
  ripioLink,
} from "./integrations/textile.js";
import { DRY_PAY_TO, payForEmergencyRequest } from "./integrations/x402.js";

type Hooks = {
  endpointUrl: (path: typeof WELLNESS_PATH | typeof DISPATCH_PATH) => string;
  fetcher?: typeof fetch;
  vault?: Parameters<typeof runEmergencyWebCleanup>[5];
};
const safeMessage = (error: unknown) =>
  (error instanceof Error ? error.message : "Execution step failed")
    .replace(/\s+/g, " ")
    .slice(0, 240);

export class Orchestrator {
  #active = new Set<string>();
  #promises = new Map<string, Promise<void>>();
  #closed = false;

  constructor(
    private readonly config: Config,
    private readonly store: Store,
    private readonly events: PlanEvents,
    private readonly hooks: Hooks
  ) {}

  launch(plan: Plan, run: Run) {
    if (this.#closed || this.#active.has(plan.id)) return;
    this.#active.add(plan.id);
    const task = this.#run(plan, run)
      .catch(() => {
        // Errors inside #run settle remaining steps and finalize run; catch protects unhandled rejection during shutdown.
      })
      .finally(() => {
        this.#active.delete(plan.id);
        this.#promises.delete(plan.id);
      });
    this.#promises.set(plan.id, task);
  }

  async drain() {
    this.#closed = true;
    await Promise.allSettled(this.#promises.values());
  }

  async revoke(plan: Plan) {
    if (this.config.mode === "dry-run") return plan;
    try {
      const result = await ownerRevoke(this.config, plan);
      return this.store.finishRevoke(plan.id, result.txHash) ?? plan;
    } catch (error) {
      this.store.finishRevoke(plan.id, undefined, safeMessage(error));
      throw error;
    }
  }

  async #run(initialPlan: Plan, run: Run) {
    const planId = initialPlan.id;
    const executed = new Set<StepName>();
    const allSteps: StepName[] = [
      "x402_wellness_ping",
      "altana_policy_check",
      "textile_fx_quote",
      "textile_fx_swap",
      "beneficiary_payout",
      "agentvault_cleanup",
      "x402_caregiver_dispatch",
    ];
    const allow = () => {
      if (this.#closed) throw new Error("Guardian server shutting down");
      if (this.store.plan(planId)?.status !== "EXECUTING")
        throw new Error("Guardian plan revoked during escalation");
    };
    const step = async <T extends Evidence>(
      name: StepName,
      fn: (
        report: (data: Evidence, hash?: Hex, verified?: boolean) => void
      ) => Promise<T>
    ) => {
      allow();
      if (!this.store.startStep(run.id, name))
        throw new Error(`Step ${name} already claimed`);
      executed.add(name);
      this.events.publish(planId);
      const report = (data: Evidence, hash?: Hex, verified?: boolean) => {
        this.store.recordEvidence(run.id, name, data, hash, Boolean(verified));
        this.events.publish(planId);
      };
      try {
        const result = await fn(report);
        this.store.finishStep(run.id, name, "succeeded", result);
        this.events.publish(planId);
        return result;
      } catch (error) {
        this.store.finishStep(run.id, name, "failed", {}, safeMessage(error));
        this.events.publish(planId);
        throw error;
      }
    };
    try {
      const buyerKey = required(
        makeDryBuyerKey(this.config),
        "SELF_AGENT_PRIVATE_KEY"
      );
      const payTo = this.config.e.X402_PAY_TO ?? DRY_PAY_TO;
      const corridor = initialPlan.corridor_token;
      const budget = budgetAtomic(initialPlan.emergency_budget_usdt);
      const textile = new Textile(
        this.hooks.fetcher,
        this.config.e.TEXTILE_API_KEY
      );
      const reader =
        this.config.mode === "live"
          ? publicClient(this.config.e.CELO_RPC_URL)
          : undefined;
      const binding =
        this.config.mode === "live" ? readBinding(this.config) : undefined;
      const localCap = binding
        ? validateBinding(
            binding,
            corridor,
            initialPlan.emergency_budget_usdt,
            initialPlan.beneficiary_address
          )
        : undefined;
      const session = binding
        ? restoreSession(this.config, binding.session)
        : undefined;
      const codes = altanaCodes(this.config);

      await step("x402_wellness_ping", (report) =>
        payForEmergencyRequest({
          config: this.config,
          key: buyerKey,
          url: this.hooks.endpointUrl(WELLNESS_PATH),
          payTo,
          path: WELLNESS_PATH,
          input: { eventId: run.id },
          report,
          fetcher: this.hooks.fetcher,
        })
      );

      await step("altana_policy_check", async () => {
        if (!session)
          return {
            mode: "dry-run",
            wallet: initialPlan.altana_wallet_address,
            simulated: true,
            active: true,
          };
        const keyHash = await checkSession(this.config, session);
        return {
          mode: "live",
          wallet: session.walletAddress,
          keyHash,
          expiry: session.expiry,
          active: true,
        };
      });

      const quoted = await step("textile_fx_quote", async (report) => {
        const preview = await textile.previewCorridorQuote(corridor, budget);
        if (preview.status === "no_quote") {
          report(preview);
          throw new Error(`Textile corridor unavailable: ${preview.reason}`);
        }
        if (this.config.mode === "dry-run")
          return { mode: "dry-run", preview, buyAmount: preview.buyAmount };
        const activeSession = required(session, "Altana session");
        const firm = await textile.requestFirmQuote(
          corridor,
          budget,
          activeSession.walletAddress,
          (typed) =>
            altanaClient(this.config).signOrderTypedData({
              session: activeSession,
              typedData: typed,
            }),
          (rfqId, claimToken) => this.store.saveClaim(run.id, rfqId, claimToken)
        );
        return {
          mode: "live",
          rfqId: firm.rfqId,
          buyAmount: firm.quote.buyAmount,
          expiresAt: firm.quote.expiresAt,
          quote: firm,
        };
      });

      const swapped = await step("textile_fx_swap", async (report) => {
        if (
          this.config.mode === "dry-run" ||
          !("quote" in quoted) ||
          !quoted.quote
        ) {
          return {
            mode: "dry-run",
            simulated: true,
            buyAmount: quoted.buyAmount,
            buySymbol: corridor,
          };
        }
        const activeSession = required(session, "Altana session");
        const activeReader = required(reader, "Celo RPC client");
        const credited = await executeCorridorPayout({
          textile,
          quote: quoted.quote,
          taker: activeSession.walletAddress,
          corridor,
          codes,
          reader: activeReader,
          localCap: required(localCap, "Altana local-token cap"),
          ensureAllowed: allow,
          report,
          send: (call, onProgress) =>
            executeSessionCall(
              this.config,
              activeReader,
              activeSession,
              call,
              onProgress
            ),
        });
        return {
          mode: "live",
          buyAmount: credited.toString(),
          buySymbol: corridor,
          token: corridors[corridor].address,
          sellToken: USDT,
        };
      });

      await step("beneficiary_payout", async (report) => {
        const amount = BigInt(swapped.buyAmount);
        const offRampUrl = ripioLink(
          corridor,
          amount,
          initialPlan.beneficiary_address
        );
        if (this.config.mode === "dry-run") {
          return {
            mode: "dry-run",
            simulated: true,
            recipient: initialPlan.beneficiary_address,
            amount: amount.toString(),
            symbol: corridor,
            ...(offRampUrl ? { offRampUrl } : {}),
          };
        }
        const activeSession = required(session, "Altana session");
        const activeReader = required(reader, "Celo RPC client");
        if (
          isAddressEqual(
            initialPlan.beneficiary_address,
            activeSession.walletAddress
          )
        )
          throw new Error("Beneficiary cannot equal Altana wallet");
        // "Outside the team" rule (ARCHITECTURE.md §1): the payout must not land back on the
        // agent's own payout wallet — otherwise it is self-payment and does not count.
        if (
          this.config.e.X402_PAY_TO &&
          isAddressEqual(
            initialPlan.beneficiary_address,
            this.config.e.X402_PAY_TO
          )
        ) {
          throw new Error(
            "Beneficiary cannot equal the agent payout wallet (payout must be outside the team)"
          );
        }
        if (amount > required(localCap, "Altana local-token cap"))
          throw new Error(
            "Beneficiary payout exceeds owner-approved local cap"
          );
        const receipt = await executeSessionCall(
          this.config,
          activeReader,
          activeSession,
          beneficiaryTransfer(
            corridor,
            amount,
            initialPlan.beneficiary_address
          ),
          report
        );
        return {
          mode: "live",
          recipient: initialPlan.beneficiary_address,
          amount: amount.toString(),
          symbol: corridor,
          txHash: txHash.parse(receipt.transactionHash),
          ...(offRampUrl ? { offRampUrl } : {}),
        };
      });

      await step("agentvault_cleanup", (report) =>
        runEmergencyWebCleanup(
          this.config,
          run.id,
          initialPlan.agentvault_target_url,
          initialPlan.agentvault_action,
          report,
          this.hooks.vault,
          allow
        )
      );

      await step("x402_caregiver_dispatch", (report) =>
        payForEmergencyRequest({
          config: this.config,
          key: buyerKey,
          url: this.hooks.endpointUrl(DISPATCH_PATH),
          payTo,
          path: DISPATCH_PATH,
          input: { eventId: run.id },
          report,
          fetcher: this.hooks.fetcher,
        })
      );
    } catch (error) {
      const reason = safeMessage(error);
      for (const name of allSteps) {
        if (!executed.has(name) && this.store.startStep(run.id, name)) {
          this.store.finishStep(run.id, name, "skipped", {
            skippedBecause: reason,
          });
        }
      }
    } finally {
      try {
        this.store.finish(run);
      } catch {
        /* Already finalized or closed */
      }
      this.events.publish(planId);
    }
  }
}
