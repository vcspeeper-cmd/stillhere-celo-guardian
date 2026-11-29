# StillHere — Autonomous Silver-Economy & Solo-Living Guardian Agent on Celo

> Inspired by China's viral #1 paid App Store hit *"Are You Dead?" (死了么)* — except instead of stopping at one panic email, **StillHere** is a self-custodial, privacy-preserving guardian agent on **Celo Mainnet** that executes the full emergency plan when a solo-living senior or overseas worker misses their heartbeat.

---

## 1. Track Coverage Matrix (Combo 3 — All 4 Tracks, Target 2 Wins)

| Track | Judge | Hard Requirement | How StillHere Satisfies It |
|---|---|---|---|
| **1. Stablecoin Corridors (Textile FX)** | Textile + Celo Core | ≥1 tagged Textile FX RFQ swap on Celo mainnet in listed corridor (`USDT ↔ cNGN / IDRX / wARS / wBRL / wMXN / wCOP`) + local-currency payout to a recipient **outside the team** | Guardian holds `USD₮` (`0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e`); on missed heartbeat, requests firm quote via Textile FX v2 RFQ (`https://api.textilecredit.com/v2/rfq/request`), appends ERC-8021 attribution tag to `transactions.swap.data`, settles on Celo mainnet, and transfers local stablecoin (`wBRL` / `wARS` / `cNGN` / `IDRX` / `wMXN` / `wCOP`) directly to external beneficiary/caregiver wallet + returns Ripio offramp link |
| **2. Agent Vault: Online & Onchain Checkout** | Self | Sign in / act on real website via `@agentvault/playwright` without seeing card/password + x402 onchain payment | On missed heartbeat, Guardian launches `@agentvault/playwright` (`https://app.agentvault.io/sdk/agentvault-playwright.tgz`), queries `tokensForUrl()`, blindly fills stored login/TOTP to pause recurring SaaS/utility billing or post an emergency notice without ever reading plaintext credentials, and records run outcome; also pays an x402 wellness-check/alert endpoint |
| **3. Self Agent ID: Verified Agent Payments** | Self | Services where `SelfAgentVerifier` gates which agents are served/paid/limited + x402 payments | Built-in **Emergency Dispatch & Wellness-Check x402 API** (`/api/x402/dispatch` & `/api/x402/wellness-ping`) protected by both `@selfxyz/agent-sdk` `SelfAgentVerifier` (verifying onchain proof of humanity on Celo Mainnet `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944`, `sybilLimit(1)`, `requireAge(18)`) AND Celo x402 facilitator (`https://api.x402.celo.org`) — blocking spoofed/sybil emergency triggers and charging per-dispatch in `USDC`/`USDT`/`USAT` |
| **4. Altana Smart Agentic Wallets** | Altana | Non-custodial Altana wallet acting under owner-granted session key with spend cap, contract allowlist, expiry, revocable in 1 tx | Senior/owner keeps admin key (custody never leaves owner); grants scoped session key via `@altananetwork/sdk` (`createClient({ chains: [CELO], appCode: ["stillhere", CELO_ATTRIBUTION_CODE] })`) allowing ONLY `USDT`, Textile `LimitOrderReactor` (`0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3`), and beneficiary transfers up to e.g. 50 USD₮/day; one-click `revokeSession` at any time |
| **Universal Requirements** | Celo DevRel | (1) Celo mainnet (`eip155:42220`) (2) **ERC-8004** registered at `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` (3) **ERC-8021** attribution tag on every tx via `@celo/attribution-tags` (4) Public GitHub repo | Dedicated `scripts/register-erc8004.ts`, `scripts/register-self-agent.ts`, unified `withAttribution` wallet factory + Altana `appCode` array so **zero untagged transactions** can ever be sent |

---

## 2. System Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  Web UI (Senior-Friendly Big-Button Check-In + Emergency Execution Console)│
│  - Giant "I'm Still Here ✓" check-in button (large typography, EN / 中文)   │
│  - Live countdown (supports 48h production & 30s hackathon drill mode)     │
│  - Beneficiary & Corridor config (wBRL / wARS / cNGN / IDRX / wMXN / wCOP) │
│  - Altana Session Key policy card (cap, allowlist, 1-click revoke)         │
│  - Live Audit Trail: ERC-8021 tagged tx hashes, x402 receipts, Vault logs  │
└───────────────────────────────┬────────────────────────────────────────────┘
                                │ HTTP JSON / SSE
┌───────────────────────────────▼────────────────────────────────────────────┐
│  StillHere Backend & Scheduler (Node 24 + TypeScript + Express + SQLite)   │
│                                                                            │
│  ┌──────────────────────┐   ┌──────────────────────────────────────────┐   │
│  │ Heartbeat State      │   │ Self Agent ID + x402 Paid Dispatch API   │   │
│  │ Machine (SQLite WAL) │   │ POST /api/x402/dispatch                  │   │
│  │                      │   │   ├─ SelfAgentVerifier.auth() (rawBody!) │   │
│  │ ALIVE                │   │   ├─ x402 v2 payment middleware          │   │
│  │  ↓ (timeout)         │   │   │  (api.x402.celo.org, USDC/USDT/USAT) │   │
│  │ GRACE_WARNING ───────┼──►│   └─ emits signed wellness/alert receipt │   │
│  │  ↓ (grace expired)   │   └──────────────────────────────────────────┘   │
│  │ EXECUTING            │                                                  │
│  │  ├─ Step 1: x402     │   ┌──────────────────────────────────────────┐   │
│  │  │  wellness ping    │   │ Execution Adapters (strictly live/dry)   │   │
│  │  ├─ Step 2: Altana   │   │ 1. celo/attribution.ts (@celo/attribution│   │
│  │  │  scoped execute   │   │    -tags + viem wallet factory)          │   │
│  │  ├─ Step 3: Textile  │   │ 2. altana/wallet.ts (@altananetwork/sdk) │   │
│  │  │  FX v2 RFQ swap   │   │ 3. textile/rfq.ts (v2 preview/request/   │   │
│  │  │  + local payout   │   │    TakerControl EIP-712/submit + tag)    │   │
│  │  └─ Step 4: Agent    │   │ 4. agentvault/runner.ts (@agentvault/    │   │
│  │     Vault blind web  │   │    playwright blind login + notice)      │   │
│  │     cleanup          │   │ 5. self/agent.ts (@selfxyz/agent-sdk)    │   │
│  │  ↓                   │   │ 6. x402/client.ts & server.ts            │   │
│  │ EXECUTED / REVOKED   │   └──────────────────────────────────────────┘   │
│  └──────────────────────┘                                                  │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Authoritative Onchain & Protocol Constants (Celo Mainnet `eip155:42220`)

Do **NOT** substitute token adapters for token addresses (USDT/USAT adapters are 18 decimals and cause a $10^{12}$ pricing bug).

| Entity | Address / Endpoint | Notes |
|---|---|---|
| Celo Mainnet RPC | `https://forno.celo.org` | Chain ID `42220` |
| ERC-8004 Identity Registry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` | Read `Registered` event from receipt for `agentId` |
| ERC-8004 Reputation Registry | `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63` | Optional feedback |
| Self Agent ID Registry (Mainnet) | `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` | Real passports/IDs only (`network: 'mainnet'`) |
| Self Agent ID Registry (Sepolia) | `0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379` | Mock passports only (`network: 'testnet'`) |
| Textile `LimitOrderReactor` | `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` | Must be allowlisted in Altana session |
| Permit2 Singleton | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | Canonical Permit2 |
| `USDC` (6 dec, EIP-3009) | `0xcebA9300f2b948710d2653dD7B07f33A8B32118C` | `extra: { name: "USDC", version: "2" }` |
| `USDT` (6 dec, EIP-3009) | `0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e` | `extra: { name: "Tether USD", version: "1" }` |
| `USAT` (6 dec, EIP-3009) | `0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771` | `extra: { name: "Tether America USD", version: "1" }` |
| `cNGN` (6 dec, Permit2) | `0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f` | `extra: { name: "cNGN", version: "1", assetTransferMethod: "permit2" }` |
| `IDRX` (2 dec) | `0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22` | Indonesian Rupiah corridor |
| `wARS` (18 dec, Permit2) | `0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D` | `extra: { name: "Peso Argentino", version: "1", assetTransferMethod: "permit2" }` |
| `wBRL` (18 dec, Permit2) | `0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0` | `extra: { name: "Real Brasileño", version: "1", assetTransferMethod: "permit2" }` |
| `wMXN` (18 dec, Permit2) | `0x337E7456B420bD3481e7FA61fA9850343d610d34` | `extra: { name: "Peso Mexicano", version: "1", assetTransferMethod: "permit2" }` |
| `wCOP` (18 dec, Permit2) | `0x8a1D45e102e886510e891d2Ec656a708991e2D76` | `extra: { name: "Peso Colombiano", version: "1", assetTransferMethod: "permit2" }` |
| x402 Facilitator (Mainnet) | `https://api.x402.celo.org` | Header/key via `X402_API_KEY` |
| Textile FX RFQ v2 API | `https://api.textilecredit.com/v2` | `POST /rfq/preview`, `POST /rfq/request`, `POST /rfq/{id}/submit`, client timeout ≥75s |
| Agent Vault Proxy / API | `wss://proxy.agentvault.io/v1` / `https://api.agentvault.io` | `SELF_AGENT_PAY_API_KEY` |

---

## 4. Critical Engineering Invariants

1. **Zero Untagged Mainnet Transactions**
   - Every direct viem wallet client is constructed via `createTaggedWalletClient()` using `withAttribution(CELO_ATTRIBUTION_CODES)`.
   - Textile FX `transactions.swap.data` has `toDataSuffix(CELO_ATTRIBUTION_CODES)` appended (and if a Textile API key is used, `includeAttribution: false` is set so our tag is the sole suffix).
   - Altana client sets `appCode: ["stillhere", CELO_ATTRIBUTION_CODE]` (validated lowercase `[a-z0-9_]{1,32}` — note: strip/validate code format per Altana rules).
   - Every transaction hash returned is verified with `fromDataSuffix` / `verifyTx` and logged in SQLite `execution_steps`.
2. **Idempotent, Crash-Safe State Machine**
   - Heartbeat plans and execution steps live in SQLite (Node 24 built-in `node:sqlite` or `better-sqlite3`, WAL mode).
   - State transitions (`ALIVE → GRACE_WARNING → EXECUTING → EXECUTED` or `ALIVE/GRACE_WARNING → REVOKED`) use atomic conditional `UPDATE ... WHERE status = ?` so concurrent scheduler ticks or duplicate HTTP triggers can **never** double-spend or double-payout.
   - Each execution step (`x402_alert`, `altana_session_check`, `textile_fx_swap`, `beneficiary_payout`, `agentvault_cleanup`) is persisted with status (`pending | running | succeeded | skipped | failed`), idempotency key, tx hash, and structured evidence JSON.
3. **Express Raw Body Preservation for Self Agent ID**
   - `@selfxyz/agent-sdk`'s `SelfAgentVerifier.auth()` hashes `req.rawBody` verbatim; `express.json({ verify: (req, _res, buf) => { req.rawBody = buf } })` MUST be mounted globally before all Self-protected routes.
4. **Honest Execution Modes (`live` vs `dry-run`)**
   - When `STILLHERE_MODE=live`, every enabled rail executes real onchain/network calls and fails fast with explicit actionable errors if credentials/balances are missing (never silently faking tx hashes).
   - When `STILLHERE_MODE=dry-run` (default for local dev/CI without funded keys), the exact same state machine, Textile preview call (public, no key needed), ERC-8021 calldata encoding, and Self signature verification run deterministically, clearly marking simulated broadcast steps as `mode: "dry-run"` in API & UI.
5. **No Secret Leakage**
   - Private keys, `X402_API_KEY`, `SELF_AGENT_PAY_API_KEY`, `TEXTILE_API_KEY` are read strictly from `.env` (gitignored); `.env.example` documents every variable with safe placeholders.

---

## 5. Repository Layout (`/opt/stillhere-agent`)

```text
/opt/stillhere-agent/
├── package.json                  # TypeScript + Express + viem + 4 track SDKs
├── tsconfig.json
├── .env.example
├── .gitignore
├── README.md                     # Judge-ready overview, architecture, track checklist, demo guide
├── docs/
│   ├── ARCHITECTURE.md           # This specification
│   └── SUBMISSION_CHECKLIST.md   # Pre-Dec-7 mainnet execution & Loops submission runbook
├── src/
│   ├── config.ts                 # Env validation + authoritative Celo Mainnet constants
│   ├── db.ts                     # SQLite schema & atomic state-machine repository
│   ├── server.ts                 # Express app (rawBody capture, UI static, REST + SSE + x402 routes)
│   ├── scheduler.ts              # Heartbeat watchdog loop (1s tick for drill mode & prod)
│   ├── executor.ts               # Idempotent 4-track emergency execution orchestrator
│   ├── integrations/
│   │   ├── attribution.ts        # @celo/attribution-tags wrapper + calldata suffix helper + verifier
│   │   ├── altana.ts             # @altananetwork/sdk wallet, grantSession, scoped execute, revokeSession
│   │   ├── textile.ts            # Textile FX v2 RFQ (preview, EIP-712 TakerControl, firm quote, tagged swap, local payout, Ripio ramp link)
│   │   ├── selfAgent.ts          # @selfxyz/agent-sdk SelfAgent signer + SelfAgentVerifier Express middleware
│   │   ├── x402.ts               # Celo x402 v2 seller middleware + buyer fetch client (USDC/USDT/USAT)
│   │   └── agentVault.ts         # @agentvault/playwright blind login / billing pause / emergency notice runner
│   └── routes/
│       ├── plans.ts              # CRUD guardian plans, heartbeat check-in, drill trigger, revoke, SSE log stream
│       └── dispatch.ts           # Self Agent ID + x402 gated /api/x402/dispatch & /api/x402/wellness-ping
├── public/
│   ├── index.html                # Senior-friendly large-font "I'm Still Here" UI + Live Execution Console (EN/ZH toggle)
│   ├── app.js
│   └── styles.css
├── scripts/
│   ├── register-erc8004.ts       # Registers agent on Celo Mainnet ERC-8004 IdentityRegistry (tagged)
│   ├── setup-altana-session.ts   # Creates Altana wallet + grants scoped session key + prints revoke command
│   ├── test-textile-preview.ts   # Live read-only smoke test against Textile FX v2 preview on Celo
│   └── smoke-drill.ts            # End-to-end automated drill (create plan -> expire -> verify all 4 rails + ERC-8021 tags)
└── tests/
    ├── attribution.test.ts       # Verifies ERC-8021 suffix encoding/decoding & Textile calldata tagging
    ├── stateMachine.test.ts      # Verifies atomic transitions, no double execution, revoke safety
    └── api.test.ts               # Verifies REST flow, rawBody capture, 402/401 gating
```

---

## 6. Verification Acceptance Criteria

1. `npm run typecheck` (`tsc --noEmit`) passes with 0 errors.
2. `npm test` (`node --test`) passes all unit & integration tests (ERC-8021 suffix roundtrip, state machine concurrency/idempotency, Textile v2 calldata tagging, Express API + x402/Self auth gating).
3. `npm run build` succeeds cleanly.
4. `npx tsx scripts/test-textile-preview.ts` hits live `https://api.textilecredit.com/v2/rfq/preview` on Celo (`chainId: 42220`) and reports real FX quote or corridor status without crashing.
5. `npx tsx scripts/smoke-drill.ts` boots the server locally in `dry-run` mode, creates a 3-second drill plan, lets heartbeat expire, asserts all 4 track adapters execute cleanly with valid ERC-8021 attribution suffix, and verifies the web UI serves HTTP 200.
