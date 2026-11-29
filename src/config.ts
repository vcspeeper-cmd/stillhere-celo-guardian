import "dotenv/config";
import { codeFromRepo } from "@celo/attribution-tags";
import { getAddress, isAddress, parseAbi, parseUnits, zeroAddress } from "viem";
import type { Address, Hex } from "viem";
import { z } from "zod";

export const CHAIN_ID = 42220;
export const SEPOLIA_CHAIN_ID = 11142220;
export const NETWORK = "eip155:42220";
export const SEPOLIA_NETWORK = "eip155:11142220";
export const MAINNET_RPC = "https://forno.celo.org";
export const SEPOLIA_RPC = "https://forno.celo-sepolia.celo-testnet.org";
export const X402_FACILITATOR = "https://api.x402.celo.org";
export const X402_FACILITATOR_SEPOLIA = "https://api.x402.sepolia.celo.org";
/**
 * 活动网络：由 STILLHERE_NETWORK 决定（mainnet | sepolia），默认 mainnet。
 * 所有需要"当前链"的模块都应读 ACTIVE_* 而不是硬编码主网常量，
 * 这样主网行为不变，加一个 env 就能整体切到 Celo Sepolia 做零成本演练。
 */
export const ACTIVE_NETWORK_NAME: "mainnet" | "sepolia" =
  process.env.STILLHERE_NETWORK === "sepolia" ? "sepolia" : "mainnet";
export const ACTIVE_CHAIN_ID =
  ACTIVE_NETWORK_NAME === "sepolia" ? SEPOLIA_CHAIN_ID : CHAIN_ID;
export const ACTIVE_NETWORK_CAIP =
  ACTIVE_NETWORK_NAME === "sepolia" ? SEPOLIA_NETWORK : NETWORK;
export const ACTIVE_RPC =
  ACTIVE_NETWORK_NAME === "sepolia" ? SEPOLIA_RPC : MAINNET_RPC;
export const ACTIVE_FACILITATOR =
  ACTIVE_NETWORK_NAME === "sepolia"
    ? X402_FACILITATOR_SEPOLIA
    : X402_FACILITATOR;
export const ACTIVE_IDENTITY_REGISTRY =
  ACTIVE_NETWORK_NAME === "sepolia"
    ? "0x8004A818BFB912233c491871b3d84c89A494BD9e"
    : "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
export const REGISTRATION_PATH = "/.well-known/agent-registration.json";
export const WELLNESS_PATH = "/api/x402/wellness-ping";
export const DISPATCH_PATH = "/api/x402/dispatch";
export const TEXTILE_URL = "https://api.textilecredit.com/v2";
export const CONTRACTS = {
  identity: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  identitySepolia: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  reputation: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
  self: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
  selfSepolia: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
  reactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const;
export const IDENTITY_ABI = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

const feeAdapters = new Set([
  "0x0e2a3e05bc9a16f5292a6170456a710cb89c6f72",
  "0x0357ee22278c922e1d36cfe6b899269b161880c4",
]);
export function resolveTokenAddress(address: string): Address {
  if (feeAdapters.has(address.toLowerCase()))
    throw new Error("USDT/USAT fee-currency adapters are not token addresses");
  if (!isAddress(address)) throw new Error("Invalid token address");
  return getAddress(address);
}
export const corridorSymbol = z.enum([
  "wBRL",
  "wARS",
  "cNGN",
  "IDRX",
  "wMXN",
  "wCOP",
]);
export type Corridor = z.infer<typeof corridorSymbol>;
const token = (address: string, decimals: number) => ({
  address: resolveTokenAddress(address),
  decimals,
});
const permitToken = (address: string, decimals: number, name: string) => ({
  ...token(address, decimals),
  name,
  version: "1",
  assetTransferMethod: "permit2" as const,
});
export const corridors = {
  wBRL: {
    ...permitToken(
      "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0",
      18,
      "Real Brasileño"
    ),
    country: "BR",
  },
  wARS: {
    ...permitToken(
      "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D",
      18,
      "Peso Argentino"
    ),
    country: "AR",
  },
  cNGN: permitToken("0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f", 6, "cNGN"),
  IDRX: {
    ...token("0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22", 2),
    name: "IDRX",
    version: "1",
  },
  wMXN: {
    ...permitToken(
      "0x337E7456B420bD3481e7FA61fA9850343d610d34",
      18,
      "Peso Mexicano"
    ),
    country: "MX",
  },
  wCOP: {
    ...permitToken(
      "0x8a1D45e102e886510e891d2Ec656a708991e2D76",
      18,
      "Peso Colombiano"
    ),
    country: "CO",
  },
} as const;
const paymentToken = (address: string, name: string, version: string) => ({
  ...token(address, 6),
  name,
  version,
  assetTransferMethod: "eip3009" as const,
});
export const paymentTokens = {
  USDC: paymentToken("0xcebA9300f2b948710d2653dD7B07f33A8B32118C", "USDC", "2"),
  USDT: paymentToken(
    "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
    "Tether USD",
    "1"
  ),
  USAT: paymentToken(
    "0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771",
    "Tether America USD",
    "1"
  ),
} as const;
export const sepoliaPaymentTokens = {
  USDC: paymentToken("0x01C5C0122039549AD1493B8220cABEdD739BC44E", "USDC", "2"),
} as const;
/** 当前活动网络的支付代币表。主网 = USDC/USDT/USAT，Sepolia = USDC。 */
export const activePaymentTokens =
  ACTIVE_NETWORK_NAME === "sepolia" ? sepoliaPaymentTokens : paymentTokens;
export type PaymentToken = keyof typeof paymentTokens;
export const USDT = paymentTokens.USDT.address;
export const attributionCode = z.string().regex(/^[a-z0-9_]{1,32}$/);
export const evmAddress = z
  .string()
  .refine(
    (a) => isAddress(a) && a.toLowerCase() !== zeroAddress,
    "Expected a nonzero EVM address"
  )
  .transform((a) => getAddress(a));
export const atomic = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,77})$/)
  .refine(
    (a) => /^[0-9]{1,78}$/.test(a) && BigInt(a) < 1n << 256n,
    "Amount exceeds uint256"
  );
export const positiveAtomic = atomic.refine(
  (a) => a !== "0",
  "Amount must be positive"
);
export const hexData = z
  .string()
  .regex(/^0x(?:[0-9a-fA-F]{2})*$/)
  .transform((a) => a as Hex);
export const txHash = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/)
  .transform((a) => a as Hex);
export const privateKey = txHash.refine(
  (a) =>
    BigInt(a) > 0n &&
    BigInt(a) <
      0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n,
  "Invalid secp256k1 key"
);
export const usdtAmount = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,7})(\.[0-9]{1,6})?$/)
  .refine(
    (a) => /^\d/.test(a) && Number(a) >= 1,
    "Minimum emergency budget is 1 USDT"
  );
export const budgetAtomic = (amount: string) => parseUnits(amount, 6);
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());
const url = z
  .string()
  .url()
  .refine((v) => {
    const u = URL.parse(v);
    return !!u && !u.username && !u.password;
  }, "Do not embed credentials in URLs");
export const httpsUrl = url
  .refine((v) => URL.parse(v)?.protocol === "https:", "Expected HTTPS")
  .transform((v) => new URL(v).href);
export const vaultActions = z.enum([
  "pause_billing",
  "post_notice",
  "read_bill",
]);
export type VaultAction = z.infer<typeof vaultActions>;
const selector = z.string().trim().min(1).max(200);
export const vaultRecipeSchema = z
  .object({
    targetUrl: httpsUrl,
    loginUrl: httpsUrl.optional(),
    loginLabel: z.string().max(100).optional(),
    identifierType: z.enum(["email", "username"]),
    identifier: selector,
    next: selector.optional(),
    password: selector,
    submit: selector,
    totp: selector.optional(),
    totpSubmit: selector.optional(),
    signedIn: selector,
    signInError: selector,
    action: vaultActions,
    actionSelector: selector.optional(),
    actionSuccess: selector,
    noticeField: selector.optional(),
    noticeText: z.string().max(400).optional(),
  })
  .strict()
  .superRefine((recipe, ctx) => {
    if (
      (recipe.action !== "read_bill" && !recipe.actionSelector) ||
      (recipe.action === "post_notice" &&
        (!recipe.noticeField || !recipe.noticeText)) ||
      Boolean(recipe.totp) !== Boolean(recipe.totpSubmit) ||
      recipe.signedIn === recipe.signInError ||
      (recipe.action !== "read_bill" &&
        recipe.actionSuccess === recipe.signedIn)
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Incomplete or ambiguous Vault selectors",
      });
    }
  });
export type VaultRecipe = z.infer<typeof vaultRecipeSchema>;
function parseVaultRecipe(value: string): VaultRecipe {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("VAULT_RECIPE_JSON is not valid JSON");
  }
  return vaultRecipeSchema.parse(parsed);
}

const env = z.object({
  STILLHERE_MODE: z.enum(["dry-run", "live"]).default("dry-run"),
  HOST: z.enum(["127.0.0.1", "0.0.0.0", "::1", "::"]).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(0).max(65535).default(3402),
  DATABASE_PATH: z.string().min(1).default("data/stillhere.sqlite"),
  PUBLIC_BASE_URL: optional(url),
  STILLHERE_OPERATOR_TOKEN: optional(z.string().regex(/^[!-~]{24,512}$/)),
  ENABLE_LIVE_DRILL: z.enum(["0", "1"]).default("0"),
  CELO_RPC_URL: httpsUrl.default(MAINNET_RPC),
  CELO_SEPOLIA_RPC_URL: httpsUrl.default(SEPOLIA_RPC),
  CELO_ATTRIBUTION_CODE: optional(attributionCode),
  ERC8004_AGENT_ID: optional(z.coerce.number().int().nonnegative().safe()),
  SELF_NETWORK: z.enum(["mainnet", "testnet"]).default("mainnet"),
  SELF_AUTH_MODE: z.enum(["verify", "dry-run"]).default("verify"),
  SELF_SYBIL_LIMIT: z.coerce.number().int().min(1).max(100).default(1),
  SELF_AGENT_PRIVATE_KEY: optional(privateKey),
  X402_API_KEY: optional(z.string().regex(/^[!-~]+$/)),
  X402_PAY_TO: optional(evmAddress),
  X402_SETTLER_PRIVATE_KEY: optional(privateKey),
  X402_PARTNER_DISPATCH_URL: optional(httpsUrl),
  X402_PARTNER_PAY_TO: optional(evmAddress),
  TEXTILE_API_KEY: optional(z.string().regex(/^[!-~]+$/)),
  ALTANA_SESSION_PRIVATE_KEY: optional(privateKey),
  ALTANA_SESSION_FILE: z.string().min(1).default("data/altana-session.json"),
  ALTANA_OWNER_SOCKET: z.string().min(1).default("data/altana-owner.sock"),
  SELF_AGENT_PAY_API_KEY: optional(z.string().regex(/^[!-~]+$/)),
  SELF_AGENT_PAY_API_URL: httpsUrl.default("https://api.agentvault.io"),
  SELF_AGENT_PAY_PROXY_URL: url
    .refine((v) => URL.parse(v)?.protocol === "wss:", "Expected WSS")
    .default("wss://proxy.agentvault.io/v1"),
  VAULT_RECIPE_JSON: optional(z.string()),
  CAREGIVER_WEBHOOK_URL: optional(httpsUrl),
  CAREGIVER_WEBHOOK_TOKEN: optional(z.string().regex(/^[!-~]{24,512}$/)),
});
export function configFrom(input: NodeJS.ProcessEnv = process.env) {
  const e = env.parse(input);
  const fallback = codeFromRepo("vcspeeper-cmd/stillhere-celo-guardian");
  const code = e.CELO_ATTRIBUTION_CODE ?? fallback;
  const attributionIssued = !!e.CELO_ATTRIBUTION_CODE && code !== fallback;
  const publicBase = e.PUBLIC_BASE_URL ? new URL(e.PUBLIC_BASE_URL) : undefined;
  if (publicBase) {
    const badProtocol = !["http:", "https:"].includes(publicBase.protocol);
    const badPath =
      publicBase.pathname !== "/" &&
      (publicBase.pathname.endsWith("/") ||
        publicBase.pathname.includes("//") ||
        publicBase.pathname.includes(".."));
    if (
      badProtocol ||
      badPath ||
      publicBase.search ||
      publicBase.hash ||
      publicBase.username ||
      publicBase.password
    ) {
      throw new Error(
        "PUBLIC_BASE_URL must be an HTTP(S) origin with at most one clean path prefix (no trailing slash, query, fragment or credentials)"
      );
    }
  }
  if (e.STILLHERE_MODE === "live") {
    // 主网 live 必须满足完整生产配置；Sepolia live 仅用于零成本演练，只校验 x402 凭据。
    if (ACTIVE_NETWORK_NAME === "mainnet") {
      if (
        e.SELF_AUTH_MODE !== "verify" ||
        e.SELF_NETWORK !== "mainnet" ||
        e.SELF_SYBIL_LIMIT !== 1
      ) {
        throw new Error(
          "Live requires Self mainnet, verification enabled and SELF_SYBIL_LIMIT=1"
        );
      }
      if (!attributionIssued)
        throw new Error(
          "Live requires the Loops-issued CELO_ATTRIBUTION_CODE, not the drill fallback"
        );
      required(
        e.STILLHERE_OPERATOR_TOKEN,
        "STILLHERE_OPERATOR_TOKEN (live plan administration)"
      );
      if (publicBase?.protocol !== "https:")
        throw new Error("Live requires an HTTPS PUBLIC_BASE_URL");
    } else {
      required(e.X402_API_KEY, "X402_API_KEY (sepolia live drill)");
      required(
        e.X402_SETTLER_PRIVATE_KEY,
        "X402_SETTLER_PRIVATE_KEY (sepolia live drill)"
      );
      if (!e.X402_PAY_TO) throw new Error("X402_PAY_TO (sepolia live drill)");
    }
  }
  if (!!e.CAREGIVER_WEBHOOK_URL !== !!e.CAREGIVER_WEBHOOK_TOKEN)
    throw new Error(
      "Configure both CAREGIVER_WEBHOOK_URL and CAREGIVER_WEBHOOK_TOKEN"
    );
  if (!!e.X402_PARTNER_DISPATCH_URL !== !!e.X402_PARTNER_PAY_TO)
    throw new Error(
      "Configure both X402_PARTNER_DISPATCH_URL and X402_PARTNER_PAY_TO"
    );
  if (e.X402_PARTNER_DISPATCH_URL && new URL(e.X402_PARTNER_DISPATCH_URL).hash)
    throw new Error("X402_PARTNER_DISPATCH_URL must not have a fragment");
  const basePath =
    publicBase && publicBase.pathname !== "/" ? publicBase.pathname : "";
  return {
    e,
    basePath,
    mode: e.STILLHERE_MODE,
    code,
    codes: [code],
    attributionIssued,
    publicBase,
    selfRegistry:
      e.SELF_NETWORK === "mainnet" ? CONTRACTS.self : CONTRACTS.selfSepolia,
    selfRpc:
      e.SELF_NETWORK === "mainnet" ? e.CELO_RPC_URL : e.CELO_SEPOLIA_RPC_URL,
    vaultRecipe: e.VAULT_RECIPE_JSON
      ? parseVaultRecipe(e.VAULT_RECIPE_JSON)
      : undefined,
  };
}
export type Config = ReturnType<typeof configFrom>;
export type Mode = Config["mode"];
export function required<T>(value: T | undefined, name: string): T {
  if (value === undefined) throw new Error(`${name} is required`);
  return value;
}
export function safeError(error: unknown, config: Config) {
  let text = error instanceof Error ? error.message : String(error);
  for (const [name, value] of Object.entries(config.e)) {
    if (
      typeof value === "string" &&
      /KEY|TOKEN|_URL$/.test(name) &&
      value.length > 0
    )
      text = text.replaceAll(value, `[${name}]`);
  }
  return text.replace(/\brfqc_[a-zA-Z0-9_-]+\b/g, "[RFQ_CLAIM]").slice(0, 512);
}
