# StillHere — Authoritative Engineering Specification (API & Protocol Contracts)

This document pins every real SDK package, contract address, HTTP endpoint, EIP-712 schema, state transition, and edge-case trap verified directly from official Celo, Self, Agent Vault, Textile FX, and Altana documentation on **2026-11-28**.
**Do NOT guess APIs or invent contract addresses — implement strictly against this spec.**

---

## 1. Exact Package Matrix (Node 24 + TypeScript ESM)

```json
{
  "dependencies": {
    "@altananetwork/sdk": "latest",
    "@agentvault/playwright": "https://app.agentvault.io/sdk/agentvault-playwright.tgz",
    "@celo/attribution-tags": "latest",
    "@selfxyz/agent-sdk": "latest",
    "@x402/core": ">=2.23.0",
    "@x402/evm": ">=2.26.0",
    "@x402/express": ">=2.23.0",
    "@x402/fetch": ">=2.23.0",
    "dotenv": "^16.4.7",
    "express": "^4.21.2",
    "viem": "^2.23.0",
    "zod": "^3.24.2"
  },
  "devDependencies": {
    "@types/express": "^5.0.0",
    "@types/node": "^22.0.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2"
  }
}
```

> **CRITICAL SDK NOTES:**
> - Use **Node 24 built-in `node:sqlite` (`DatabaseSync`)** — zero native addon compile risk, WAL mode supported out of the box.
> - Use **v2 scoped `@x402/*`** (`@x402/express`, `@x402/core`, `@x402/evm`, `@x402/fetch`). NEVER install legacy `x402-express` / `x402-fetch` (they lack Celo).
> - `@agentvault/playwright` is hosted as a direct tarball at `https://app.agentvault.io/sdk/agentvault-playwright.tgz` (not on npm). Verify installation succeeds; if a peer dependency (`playwright-core` / `ws`) is needed, install it cleanly.

---

## 2. Exact Celo Mainnet Constants (`eip155:42220`)

```ts
export const CELO_MAINNET_CHAIN_ID = 42220;
export const CELO_SEPOLIA_CHAIN_ID = 11142220;
export const CELO_MAINNET_CAIP2 = "eip155:42220";
export const CELO_SEPOLIA_CAIP2 = "eip155:11142220";
export const CELO_MAINNET_RPC = "https://forno.celo.org";
export const CELO_SEPOLIA_RPC = "https://forno.celo-sepolia.celo-testnet.org";

export const CONTRACTS = {
  ERC8004_IDENTITY_REGISTRY_MAINNET: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  ERC8004_REPUTATION_REGISTRY_MAINNET: "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63",
  ERC8004_IDENTITY_REGISTRY_SEPOLIA: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
  SELF_AGENT_REGISTRY_MAINNET: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
  SELF_AGENT_REGISTRY_SEPOLIA: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
  TEXTILE_LIMIT_ORDER_REACTOR_MAINNET: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
  PERMIT2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const;
```

### Authoritative Token Table (DO NOT use 18-dec fee-currency adapters!)

| Symbol | Network | Address | Decimals | EIP-712 `name` | `version` | x402 Transfer |
|---|---|---|---|---|---|---|
| `USDC` | `eip155:42220` | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | 6 | `USDC` | `2` | `eip3009` |
| `USDT` | `eip155:42220` | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | 6 | `Tether USD` | `1` | `eip3009` |
| `USAT` | `eip155:42220` | `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` | 6 | `Tether America USD` | `1` | `eip3009` |
| `USDC` | `eip155:11142220` | `0x01C5C0122039549AD1493B8220cABEdD739BC44E` | 6 | `USDC` | `2` | `eip3009` |
| `cNGN` | `eip155:42220` | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` | 6 | `cNGN` | `1` | `permit2` (NO EIP-2612) |
| `IDRX` | `eip155:42220` | `0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22` | 2 | `IDRX` | `1` | Textile corridor |
| `wARS` | `eip155:42220` | `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D` | 18 | `Peso Argentino` | `1` | `permit2` |
| `wBRL` | `eip155:42220` | `0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0` | 18 | `Real Brasileño` | `1` | `permit2` |
| `wMXN` | `eip155:42220` | `0x337E7456B420bD3481e7FA61fA9850343d610d34` | 18 | `Peso Mexicano` | `1` | `permit2` |
| `wCOP` | `eip155:42220` | `0x8a1D45e102e886510e891d2Ec656a708991e2D76` | 18 | `Peso Colombiano` | `1` | `permit2` |

> **TRAP GUARD**: Add an explicit assertion/blocklist rejecting the USDT adapter (`0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72`) and USAT adapter (`0x0357EE22278c922e1D36cFe6b899269b161880C4`) in token resolution.

---

## 3. Exact Integration Contracts

### 3.1 ERC-8021 Attribution (`src/integrations/attribution.ts`)
- Package: `@celo/attribution-tags`
- Exports: `toDataSuffix`, `withAttribution`, `fromDataSuffix`, `verifyTx`, `codeFromRepo`, `codeFromHostname`
- Rule:
  - Read `CELO_ATTRIBUTION_CODE` from env (e.g., Loops-issued `celo_xxxxxxxx`). If unset in dry-run, fallback to `codeFromRepo("stillhere-agent/stillhere")` ONLY with a clear warning banner in `/api/health` and UI (`attributionIssued: false`).
  - `appendAttributionSuffix(calldata: Hex, codes: string[]): Hex`:
    - If `fromDataSuffix(calldata)` already contains our codes, do not double-append.
    - Otherwise append raw suffix hex (strip leading `0x` from `toDataSuffix(codes)`).
  - `createTaggedWalletClient(privateKey, rpcUrl, network, codes)`:
    - Wraps `createWalletClient({ account, chain, transport: http(rpcUrl) }).extend(withAttribution(codes))`.

### 3.2 ERC-8004 Registration (`scripts/register-erc8004.ts`)
- Contract: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` (mainnet) / `0x8004A818BFB912233c491871b3d84c89A494BD9e` (sepolia)
- ABI:
  - `function register(string agentURI) external returns (uint256 agentId)`
  - `function setAgentURI(uint256 agentId, string newURI) external`
  - `event Registered(uint256 indexed agentId, string agentURI, address indexed owner)`
- Must use `createTaggedWalletClient(...)` so even registration is ERC-8021 tagged.
- MUST parse `agentId` from `parseEventLogs({ abi, logs: receipt.logs, eventName: 'Registered' })`, NOT from simulated return value.
- Also serve `GET /.well-known/agent-registration.json` from Express with ERC-8004 compliant metadata (name, description, services: web / x402 / self-agent-id, `registrations: [{ agentId, agentRegistry }]`).

### 3.3 Track 1 — Textile FX v2 RFQ (`src/integrations/textile.ts`)
- Base URL: `https://api.textilecredit.com/v2`
- **Client HTTP timeout MUST be 75,000 ms** on `/rfq/request` (cold corridor decimals preflight can hold up to 70s).
- Endpoints:
  1. `POST /v2/rfq/preview`:
     - Body: `{ chainId: 42220, sellToken, buyToken, sellAmount }` (no `taker`, no `takerProof`, no API key required — works live right now!).
     - Response: `{ data: { status: "preview" | "no_quote", sellAmount, buyAmount, feeAmount, takerPays, rateRay, availableSellAmount, routing } }`
  2. `POST /v2/rfq/request`:
     - If `TEXTILE_API_KEY` is set: send `Authorization: Bearer ${key}`, **OMIT `takerProof`**, and pass `includeAttribution: false` (so our ERC-8021 tag is the sole suffix).
     - Keyless (wallet-only): sign EIP-712 `TakerControl`:
       - `domain: { name: "Textile Taker Control", version: "1", chainId }`
       - `types: { TakerControl: [{ name: "taker", type: "address" }, { name: "chainId", type: "uint256" }, { name: "nonce", type: "bytes32" }, { name: "issuedAt", type: "uint256" }] }`
       - `issuedAt` = `Date.now()` (ms, must be within 60s of Textile clock)
       - `nonce` = 32 random bytes `0x...`
     - Response gives `id`, `claimToken` (returned ONCE — persist to SQLite immediately!), `quote: { reactor, takerPays, buyAmount, feeAmount, expiresAt, orderDeadline, orders }`, and `transactions: { approval?, swap: { to, data, value, chainId } }`.
  3. **Execution (live mode)**:
     - Always broadcast `transactions.swap` (NEVER single `encodedOrder` — bundled quotes use `executeBatch`).
     - Check `Date.now() < expiresAt` before broadcast.
     - Check existing ERC-20 allowance for `quote.reactor`; only send `transactions.approval` (tagged) if allowance `< BigInt(takerPays)`.
     - Append ERC-8021 suffix via `appendAttributionSuffix(transactions.swap.data, codes)` before sending!
     - Report hash via `POST /v2/rfq/${id}/submit` with header `X-Rfq-Claim: ${claimToken}` (or Bearer key) and body `{ txHash }`.
     - After swap settles, transfer received `buyAmount` of local stablecoin (`wBRL`/`wARS`/`cNGN`/`IDRX`/`wMXN`/`wCOP`) to `plan.beneficiaryAddress` (external wallet outside team), via tagged tx!
     - Generate Ripio ramp helper URL for `wARS`/`wBRL`/`wMXN`/`wCOP`:
       `https://ramp.ripio.com/?country=${country}&chain=42220&token=${symbol.toUpperCase()}&amount=${humanAmount}&address=${beneficiaryAddress}`

### 3.4 Track 2 — Agent Vault (`src/integrations/agentVault.ts`)
- Package: `@agentvault/playwright` (installed from `https://app.agentvault.io/sdk/agentvault-playwright.tgz`)
- Required env vars in live mode:
  - `SELF_AGENT_PAY_API_KEY` (`av_...`)
  - `SELF_AGENT_PAY_PROXY_URL` (`wss://proxy.agentvault.io/v1`)
  - `SELF_AGENT_PAY_API_URL` (`https://api.agentvault.io`)
- Flow (`runEmergencyWebCleanup`):
  1. Call `tokensForUrl(targetUrl)` to discover stored login mock tokens (check both `logins` and `relatedLogins`).
  2. Launch proxied browser `chromium.launch(...)`, keep entire sign-in + cleanup action inside ONE session.
  3. Navigate to `targetUrl`, fill email/username mock token (`login.tokens.email` or `login.tokens.username`), advance if two-step, fill `login.tokens.password`, and if `login.hasTotp` fill `login.tokens.totp`.
  4. Race signed-in success selector vs failure selector (NEVER call `recordOutcome()` on sign-in failure; NEVER screenshot after token fill expecting readable pixels — proxy blacks out screenshots post-fill).
  5. Execute configured safe cleanup action (e.g. click pause/cancel subscription or submit emergency status notice on target portal, or read billing status summary).
  6. Return structured report `{ mode, targetUrl, loginMatched, signedIn, actionPerformed, runId, proxySessionUsed, credentialsExposed: false }`.
- Also inspect actual installed `.d.ts` of `@agentvault/playwright` after `npm install` to guarantee 100% type-accurate imports and method signatures.

### 3.5 Track 3 — Self Agent ID + Celo x402 (`src/integrations/selfAgent.ts`, `src/integrations/x402.ts`, `src/routes/dispatch.ts`)
- **Self Agent ID (`@selfxyz/agent-sdk`)**:
  - Express MUST mount global rawBody saver BEFORE routes:
    ```ts
    app.use(express.json({
      verify: (req, _res, buf) => { (req as any).rawBody = buf; }
    }));
    ```
  - Server verifier:
    ```ts
    SelfAgentVerifier.create()
      .network(config.selfNetwork) // 'mainnet' | 'testnet'
      .requireAge(18)
      .sybilLimit(config.selfSybilLimit) // default 1
      .replayProtection(true)
      .build();
    ```
  - Agent outbound client: `new SelfAgent({ privateKey, network })`, uses `agent.fetch(url, init)` and `agent.getInfo()`.
- **Celo x402 v2 (`@x402/express`, `@x402/core/server`, `@x402/evm`, `@x402/fetch`)**:
  - Facilitator URL: `https://api.x402.celo.org` (mainnet) / `https://api.x402.sepolia.celo.org` (testnet).
  - Auth headers via `HTTPFacilitatorClient({ url, createAuthHeaders: async () => ({ verify: h, settle: h, supported: h }) })` where `h = { "X-API-Key": X402_API_KEY }`.
  - **NEVER use bare dollar string `"$0.01"`**. Always use explicit `{ amount, asset, extra: { name, version } }` from the authoritative token table above!
  - Protected routes:
    - `POST /api/x402/wellness-ping` — priced at `10000` atomic `USDC` ($0.01) OR `USDT` ($0.01) OR `USAT` ($0.01) on `eip155:42220`. Gated by **BOTH** `SelfAgentVerifier` (optional bypass ONLY in `dry-run` when `SELF_AUTH_MODE=dry-run`, NEVER in `live`) AND `paymentMiddleware(routes, server)`.
    - `POST /api/x402/dispatch` — emergency caregiver/webhook alert dispatch, priced at `20000` atomic `USDT`/`USDC` ($0.02), gated by Self Agent ID + x402.
  - Buyer client (`src/integrations/x402.ts`):
    - Uses `x402Client` + `client.setSpendControls({ allowedAssets: [...], maxAmountPerPayment: "$5" })` + `client.register("eip155:*", new ExactEvmScheme(account, { rpcUrl }))` + `wrapFetchWithPayment(fetch, client)`.
    - **Combine SelfAgent + x402 buyer**: sign headers with `selfAgent.signRequest(method, url, body)` and pass through `payFetch` so the guardian agent proves human backing AND pays per request!

### 3.6 Track 4 — Altana Smart Agentic Wallets (`src/integrations/altana.ts`)
- Package: `@altananetwork/sdk`
- Inspect installed `.d.ts` after `npm install` to match exact export names (`createClient`, `CELO`, `CELO_SEPOLIA`, `signerFromPrivateKey`, `grantSession`, `execute`, `revokeSession`, `balances`).
- Client setup with ERC-8021 attribution:
  ```ts
  // Altana appCode rule: lowercase letters, digits, underscores, max 32 chars
  const appCodes = ["stillhere", ...(validCeloCode ? [validCeloCode] : [])];
  const client = createClient({ chains: [chainConfig], appCode: appCodes });
  ```
- Scoped policy for a guardian plan:
  - `calls`: allowlist ONLY `USDT` (`0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`), Textile `LimitOrderReactor` (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`), and target local stablecoin contract (`wBRL`/`wARS`/`cNGN`/`IDRX`/`wMXN`/`wCOP`).
  - `spend`: `[{ limit: BigInt(plan.emergencyBudgetAtomic), period: "day", token: USDT_ADDRESS }]` (6 decimals on Celo!).
  - `expiry`: Unix seconds (`now + plan.sessionTtlDays * 86400`).
- Revocation: `POST /api/plans/:id/revoke` invokes `client.revokeSession(...)` in live mode (1-tx onchain revocation) and marks plan `REVOKED` atomically in SQLite so the scheduler never triggers it.

---

## 4. Database Schema (SQLite WAL via `node:sqlite`)

Tables:
1. `guardian_plans`:
   - `id TEXT PRIMARY KEY`
   - `senior_name TEXT NOT NULL` (named user display name)
   - `senior_note TEXT` (medical / caregiver instructions)
   - `heartbeat_interval_sec INTEGER NOT NULL` (e.g. `172800` for 48h, or `15`–`60` for drill mode)
   - `grace_period_sec INTEGER NOT NULL` (e.g. `3600` prod, `5`–`15` drill)
   - `last_checkin_at INTEGER NOT NULL` (epoch ms)
   - `status TEXT NOT NULL` (`ALIVE | GRACE_WARNING | EXECUTING | EXECUTED | REVOKED | FAILED`)
   - `beneficiary_name TEXT NOT NULL`
   - `beneficiary_address TEXT NOT NULL` (checksummed EVM address)
   - `corridor_token TEXT NOT NULL` (`wBRL | wARS | cNGN | IDRX | wMXN | wCOP`)
   - `emergency_budget_usdt TEXT NOT NULL` (human decimal string, e.g. `"2.00"`, >= `"1.00"` mainnet Textile floor)
   - `altana_wallet_address TEXT`
   - `altana_session_json TEXT` (serialized non-secret session metadata / policy)
   - `agentvault_target_url TEXT` (optional Web2 bill/notice URL)
   - `agentvault_action TEXT` (`pause_billing | post_notice | read_bill`)
   - `x402_dispatch_url TEXT` (defaults to self-hosted `/api/x402/dispatch` or external `usebuy.ai`/partner URL)
   - `self_agent_id TEXT`
   - `erc8004_agent_id TEXT`
   - `created_at INTEGER NOT NULL`
   - `updated_at INTEGER NOT NULL`
2. `checkins`:
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `plan_id TEXT NOT NULL`
   - `checked_in_at INTEGER NOT NULL`
   - `source TEXT NOT NULL` (`ui_button | api | self_verified`)
3. `execution_runs`:
   - `id TEXT PRIMARY KEY`
   - `plan_id TEXT NOT NULL`
   - `mode TEXT NOT NULL` (`live | dry-run`)
   - `status TEXT NOT NULL` (`running | succeeded | partial | failed`)
   - `started_at INTEGER NOT NULL`
   - `finished_at INTEGER`
   - `summary_json TEXT`
4. `execution_steps`:
   - `id INTEGER PRIMARY KEY AUTOINCREMENT`
   - `run_id TEXT NOT NULL`
   - `plan_id TEXT NOT NULL`
   - `step_name TEXT NOT NULL` (`x402_wellness_ping | altana_policy_check | textile_fx_quote | textile_fx_swap | beneficiary_payout | agentvault_cleanup | x402_caregiver_dispatch`)
   - `track TEXT NOT NULL` (`self_agent_id | altana | textile_fx | agent_vault | universal`)
   - `status TEXT NOT NULL` (`pending | running | succeeded | skipped | failed`)
   - `tx_hash TEXT`
   - `attribution_verified INTEGER DEFAULT 0`
   - `evidence_json TEXT`
   - `error_message TEXT`
   - `created_at INTEGER NOT NULL`
   - `updated_at INTEGER NOT NULL`
   - `UNIQUE(run_id, step_name)`

---

## 5. REST API & Senior-Friendly Web UI Requirements

### API Endpoints
- `GET /api/health` — returns mode (`live|dry-run`), network, chainId, attribution code & validity, ERC-8004 agentId, Self Agent ID status, configured rails readiness flags.
- `GET /.well-known/agent-registration.json` — ERC-8004 agent registration metadata.
- `GET /api/corridors` — lists Celo Mainnet corridors (`wBRL`, `wARS`, `cNGN`, `IDRX`, `wMXN`, `wCOP`) with exact addresses, decimals, and live Textile FX preview helper (`GET /api/corridors/:token/preview?usdtAmount=2`).
- `GET /api/plans` / `POST /api/plans` / `GET /api/plans/:id`
- `POST /api/plans/:id/checkin` — resets `last_checkin_at`, returns `ALIVE` (works from `ALIVE` or `GRACE_WARNING`).
- `POST /api/plans/:id/revoke` — revokes Altana session (if live & configured) + atomically sets status `REVOKED`.
- `POST /api/plans/:id/drill` — sets short countdown (`heartbeatIntervalSec`, `gracePeriodSec`) or triggers immediate grace transition for live demo.
- `GET /api/plans/:id/events` — SSE stream pushing real-time heartbeat countdown & execution step updates to UI.
- `POST /api/x402/wellness-ping` — **Self Agent ID + x402 gated** endpoint (Track 3 showcase).
- `POST /api/x402/dispatch` — **Self Agent ID + x402 gated** caregiver alert endpoint (Track 3 showcase).

### Frontend UI (`public/index.html`, `public/styles.css`, `public/app.js`)
Zero build step required (clean vanilla HTML/CSS/JS served by Express — fast, rock-solid, zero bundler bloat):
- **Bilingual toggle (`中文 / EN`)** so both overseas Celo judges and Chinese silver-economy storytellers understand instantly.
- **Top Hero — Senior Check-In Card**:
  - Giant accessible button (`I'M STILL HERE ✓ / 我今天很好 ✓`, min-height 120px, high contrast emerald green, pulsing calm ring).
  - Large legible countdown clock (`47:59:12` or `00:00:25` in drill mode).
  - Emergency One-Click Revoke button (`Revoke Agent Access / 一键撤销代理权限`).
- **4-Track Live Readiness Strip**:
  - Visual badges for `ERC-8004`, `ERC-8021 Tag`, `Textile FX`, `Agent Vault`, `Self Agent ID + x402`, `Altana Session Key` (green = live ready, amber = dry-run/unconfigured).
- **Guardian Plan Setup & Drill Console**:
  - Create/edit plan with Named Senior, Named External Beneficiary + Celo Address, Corridor (`wBRL` / `wARS` / `cNGN` / `IDRX` / `wMXN` / `wCOP`) with live **Textile FX preview rate**, Budget (`USD₮`), Heartbeat preset (`48h Production` / `30s Demo Drill`), and Agent Vault target URL.
- **Live Execution Timeline & Onchain Proof Ledger**:
  - Streams each step in real time over SSE, displaying track badge, status, clickable `https://celoscan.io/tx/...` links, ERC-8021 verified tag pill, Ripio offramp link, and Agent Vault blind-execution audit JSON.
