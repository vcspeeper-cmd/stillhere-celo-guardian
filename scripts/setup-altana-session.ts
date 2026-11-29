import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { generatePrivateKey } from "viem/accounts";
import { serializeSession, signerFromPrivateKey } from "@altananetwork/sdk";
import {
  CHAIN_ID,
  budgetAtomic,
  configFrom,
  corridorSymbol,
  evmAddress,
  required,
  usdtAmount,
} from "../src/config.js";
import {
  altanaClient,
  sessionPermissions,
} from "../src/integrations/altana.js";
import { Textile } from "../src/integrations/textile.js";

const config = configFrom(process.env);
const corridor = corridorSymbol.parse(process.env.STILLHERE_CORRIDOR ?? "wARS");
const budget = usdtAmount.parse(process.env.STILLHERE_BUDGET_USDT ?? "2");
const beneficiary = evmAddress.parse(
  required(
    process.env.STILLHERE_BENEFICIARY_ADDRESS,
    "STILLHERE_BENEFICIARY_ADDRESS"
  )
);
const broadcast = process.argv.includes("--broadcast");

const preview = await new Textile(
  fetch,
  config.e.TEXTILE_API_KEY
).previewCorridorQuote(corridor, budgetAtomic(budget));
if (preview.status === "no_quote")
  throw new Error(`Textile preview unavailable: ${preview.reason}`);
// Add 10% headroom above current FX rate so benign FX drift doesn't break the emergency cap.
const localCap = (BigInt(preview.buyAmount) * 110n) / 100n;
const perms = sessionPermissions(corridor, budgetAtomic(budget), localCap);

if (!broadcast) {
  console.log(
    JSON.stringify(
      {
        dryRun: true,
        hint: "Pass --broadcast with ALTANA_ADMIN_PRIVATE_KEY and ALTANA_WALLET_ADDRESS to grant the scoped session key on Celo mainnet.",
        chainId: CHAIN_ID,
        corridor,
        budgetUsdt: budget,
        beneficiary,
        localCapAtomic: localCap.toString(),
        permissions: {
          calls: perms.calls,
          spend: perms.spend?.map((s) => ({ ...s, limit: s.limit.toString() })),
        },
      },
      null,
      2
    )
  );
  process.exit(0);
}

const adminKey = required(
  process.env.ALTANA_ADMIN_PRIVATE_KEY as `0x${string}` | undefined,
  "ALTANA_ADMIN_PRIVATE_KEY"
);
const walletAddress = evmAddress.parse(
  required(process.env.ALTANA_WALLET_ADDRESS, "ALTANA_WALLET_ADDRESS")
);
const sessionKey =
  (process.env.ALTANA_SESSION_PRIVATE_KEY as `0x${string}` | undefined) ??
  generatePrivateKey();
const adminSigner = signerFromPrivateKey(adminKey);
const sessionSigner = signerFromPrivateKey(sessionKey);
const expiry = Math.floor(Date.now() / 1000) + 86_400 * 30;

const client = altanaClient(config, false, "mainnet");
const granted = await client.grantSession({
  wallet: { address: walletAddress },
  signer: adminSigner,
  chainId: CHAIN_ID,
  sessionSigner,
  expiry,
  permissions: perms,
});
if (granted.status !== "granted" || !granted.transactionHash) {
  throw new Error(
    `Altana grantSession failed: ${JSON.stringify(granted.legs)}`
  );
}
const binding = {
  chainId: CHAIN_ID,
  beneficiary,
  corridor,
  grantTx: granted.transactionHash,
  session: serializeSession(granted),
};
mkdirSync(dirname(config.e.ALTANA_SESSION_FILE), {
  recursive: true,
  mode: 0o700,
});
writeFileSync(config.e.ALTANA_SESSION_FILE, JSON.stringify(binding, null, 2), {
  mode: 0o600,
});
console.log(
  JSON.stringify(
    {
      saved: config.e.ALTANA_SESSION_FILE,
      grantTx: granted.transactionHash,
      walletAddress,
      expiry,
      sessionPrivateKeyGenerated: !process.env.ALTANA_SESSION_PRIVATE_KEY,
    },
    null,
    2
  )
);
