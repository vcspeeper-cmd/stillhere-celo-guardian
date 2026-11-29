/**
 * Claim the Celo "Agents Open for Business" hackathon faucets.
 *
 * The faucet contracts expose `claim(address[])` but it is gated by `OnlyBackend()`,
 * so the only way in is the faucetdrops backend relayer, which pays the gas.
 * This script drives that backend directly — no browser, no wallet connection.
 *
 * Usage:
 *   FAUCET_WALLET_PRIVATE_KEY=0x... npx tsx scripts/claim-faucet.ts
 *   # or point at a JSON file produced by `{"privateKey":"0x..."}`
 *   FAUCET_WALLET_FILE=/root/.stillhere-wallet.json npx tsx scripts/claim-faucet.ts
 *
 * Codes are the ones published on the hackathon page:
 *   CELO  0.25 / claim  -> PM2M4C
 *   USD₮  0.10 / claim  -> QXO4ND
 */
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';

const BACKEND = 'https://faucetdrops-backend.onrender.com';
const CHAIN_ID = 42220;

const FAUCETS = [
  { name: 'CELO', address: '0xe0A88D9408460C097bFC4552B1a4A4055eD23585', code: 'PM2M4C' },
  { name: 'USD₮', address: '0x38E18A785B818Ecf8e0E80AA3b4Df1f546c2c654', code: 'QXO4ND' },
] as const;

function resolveAccount() {
  const inline = process.env.FAUCET_WALLET_PRIVATE_KEY;
  if (inline) return privateKeyToAccount(inline as `0x${string}`);
  const file = process.env.FAUCET_WALLET_FILE ?? '/root/.stillhere-wallet.json';
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { privateKey: `0x${string}` };
  return privateKeyToAccount(parsed.privateKey);
}

const account = resolveAccount();
console.log(`wallet: ${account.address}`);

let failures = 0;
for (const faucet of FAUCETS) {
  const body = {
    userAddress: account.address,
    faucetAddress: faucet.address,
    secretCode: faucet.code,
    shouldWhitelist: true,
    chainId: CHAIN_ID,
  };
  try {
    const res = await fetch(`${BACKEND}/claim`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    const text = (await res.text()).slice(0, 400);
    if (res.ok) {
      console.log(`✅ ${faucet.name}: ${text}`);
    } else {
      failures += 1;
      console.log(`❌ ${faucet.name}: HTTP ${res.status} ${text}`);
    }
  } catch (error) {
    failures += 1;
    console.log(`❌ ${faucet.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures > 0) {
  console.log(`
Known failure modes (measured 2026-11-29):
  "insufficient funds for gas * price + value: have 17734694728182697 want 6075000000000000000"
      -> the faucetdrops relayer wallet holds 0.0177 CELO but the claim is estimated with a
         30M gas limit, so it needs ~6.08 CELO per claim. Every Celo faucet on the platform is
         dead until the operators top the relayer up. Report it in the hackathon Discord/Telegram.
  "gas required exceeds allowance (87556)"
      -> same root cause, relayer at ~0 balance.
`);
  process.exitCode = 1;
}
