# StillHere · 我还在 — Autonomous Solo-Living Safety Guardian on Celo

**StillHere** is a Celo **"Agents Open for Business"** hackathon submission covering **all 4 tracks** (Self Agent ID + x402, Altana Smart Agentic Wallets, Textile FX Stablecoin Corridors, and Agent Vault) with mandatory **ERC-8004** agent registration and **ERC-8021** attribution tagging on every on-chain transaction.

Inspired by China's viral *"Are You Dead?" (死了么)* solo-living safety check-in apps, StillHere lets an elderly or solo-living user tap a single high-contrast green button (**"我今天很好 ✓ / I'm Still Here"**) every day. If check-ins stop past the grace period, an autonomous Celo guardian agent executes a 7-step cross-track emergency response — without ever holding custodial master keys or plaintext Web2 passwords.

## 4-Track Integration Architecture

| Step | Track | Official SDK / Protocol | What Happens |
|---|---|---|---|
| 1 | **Self Agent ID + x402** | `@selfxyz/agent-sdk` + `@x402/fetch` / `@x402/express` | Agent pays `0.01 USD` upfront via x402 v2 to trigger a human-backed wellness ping; buyer freshly re-signs each HTTP retry to respect Self's replay cache |
| 2 | **Altana Smart Wallet** | `@altananetwork/sdk` | Verifies the scoped session key is still active on-chain (`getKey`) within its daily spend cap (`USDT` + local token + `2 CELO` fee cap) and not revoked |
| 3 | **Textile FX Corridors** | Textile RFQ v2 (`POST /v2/rfq/preview` & `/request`) | Fetches live USD₮ → local stablecoin (`wARS`, `wBRL`, `cNGN`, `IDRX`, `wMXN`, `wCOP`) quote with Altana ERC-1271 `signOrderTypedData` TakerControl proof |
| 4 | **Textile FX Corridors** | Celo LimitOrderReactor + `@celo/attribution-tags` | Approves exact `takerPays` allowance, executes ERC-8021-tagged swap via Altana session, verifies exact ERC-20 `Transfer` credits on-chain |
| 5 | **Altana + Textile FX** | `@altananetwork/sdk` + Ripio off-ramp link | Transfers exact swapped local stablecoin to the beneficiary within the owner-approved cap and generates the off-ramp link |
| 6 | **Agent Vault** | `@agentvault/playwright` | Signs into the senior's configured utility/subscription portal via blind token proxy (zero raw passwords exposed) to read bill / pause billing / post notice |
| 7 | **Self Agent ID + x402** | `@selfxyz/agent-sdk` + `@x402/express` (`before-handler` settle) | Pays `0.02 USD` upfront via x402 v2 and dispatches HMAC-signed caregiver alert only after confirmed settlement |

## Live Demo

Public HTTPS instance (dry-run, zero on-chain transactions): **https://shuiyun.us.ci/stillhere/**

- Health: `GET /stillhere/healthz`
- ERC-8004 registration metadata: `GET /stillhere/.well-known/agent-registration.json`
- 30-second judge drill: create a plan in the UI, click **⚡ Arm 30s Escalation Drill**, and watch all 7 steps stream over SSE.

Deployment (systemd + nginx) is documented in [`docs/DEPLOY.md`](docs/DEPLOY.md).

## Quick Start (Zero-Cost Dry-Run)

Requirements: **Node.js 24** (`node:sqlite` built-in).

```bash
npm install
npm run typecheck
npm run build
npm test
npm run preview:textile   # Live read-only Textile FX quote (USD₮ -> wARS)
npm run drill             # End-to-end 7-step escalation drill across all 4 tracks
npm run dev               # Start UI & API on http://127.0.0.1:3402
```

Open `http://127.0.0.1:3402`, create a guardian plan, tap **我今天很好 ✓**, or click **⚡ Arm 30s Escalation Drill** to watch all 7 steps stream live over SSE.

## Key Security & Protocol Invariants

- **Self Replay Cache + x402 2-Step Retry**: `payForEmergencyRequest()` wraps `fetch` inside `wrapFetchWithPayment` so the 2nd paid HTTP attempt freshly calls `SelfAgent.signRequest` with a new timestamp/signature.
- **Upfront Settlement Before Side Effects**: `sellerGate()` sets `paymentFlow: 'upfront'` and reserves the idempotent dispatch receipt inside `onBeforeSettle` (`phase === 'before-handler'`), ensuring caregiver webhooks never fire on unpaid requests.
- **ERC-8021 Attribution Verification**: Every mainnet transaction appends the Loops-issued ERC-8021 suffix and verifies it via `verifyAttribution()` against the mined transaction input.
- **Self-Custody & 1-Click Revoke**: The server never holds the Altana admin key — only a scoped session key with call allowlists and daily spend caps. Revoking marks the plan `REVOKED` immediately and halts any subsequent step.
- **No Fee-Currency Adapter Confusion**: `resolveTokenAddress()` explicitly rejects Celo fee-currency adapter addresses so only canonical ERC-20 token contracts are ever used.

## Docs

- `docs/ARCHITECTURE.md` — System design & data flows
- `docs/SPEC.md` — Verified Celo mainnet contracts, SDK signatures & protocol traps
- `docs/DEPLOY.md` — Self-hosted systemd + nginx HTTPS runbook (incl. the proxy-prefix trap)
- `docs/SUBMISSION_CHECKLIST.md` — Step-by-step live mainnet go-live & hackathon submission runbook
