# StillHere · 我还在 — Autonomous Solo-Living Safety Guardian on Celo

**StillHere** is a Celo **"Agents Open for Business"** hackathon submission covering **all 4 tracks** (Self Agent ID + x402, Altana Smart Agentic Wallets, Textile FX Stablecoin Corridors, and Agent Vault) with mandatory **ERC-8004** agent registration and **ERC-8021** attribution tagging on every on-chain transaction.

Inspired by China's viral _"Are You Dead?" (死了么)_ solo-living safety check-in apps, StillHere lets an elderly or solo-living user tap a single high-contrast green button (**"我今天很好 ✓ / I'm Still Here"**) every day. If check-ins stop past the grace period, an autonomous Celo guardian agent executes a 7-step cross-track emergency response — without ever holding custodial master keys or plaintext Web2 passwords.

## 4-Track Integration Architecture

| Step | Track                    | Official SDK / Protocol                                          | What Happens                                                                                                                                                 |
| ---- | ------------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1    | **Self Agent ID + x402** | `@selfxyz/agent-sdk` + `@x402/fetch` / `@x402/express`           | Agent pays `0.01 USD` upfront via x402 v2 to trigger a human-backed wellness ping; buyer freshly re-signs each HTTP retry to respect Self's replay cache     |
| 2    | **Altana Smart Wallet**  | `@altananetwork/sdk`                                             | Verifies the scoped session key is still active on-chain (`getKey`) within its daily spend cap (`USDT` + local token + `2 CELO` fee cap) and not revoked     |
| 3    | **Textile FX Corridors** | Textile RFQ v2 (`POST /v2/rfq/preview` & `/request`)             | Fetches live USD₮ → local stablecoin (`wARS`, `wBRL`, `cNGN`, `IDRX`, `wMXN`, `wCOP`) quote with Altana ERC-1271 `signOrderTypedData` TakerControl proof     |
| 4    | **Textile FX Corridors** | Celo LimitOrderReactor + `@celo/attribution-tags`                | Approves exact `takerPays` allowance, executes ERC-8021-tagged swap via Altana session, verifies exact ERC-20 `Transfer` credits on-chain                    |
| 5    | **Altana + Textile FX**  | `@altananetwork/sdk` + Ripio off-ramp link                       | Transfers exact swapped local stablecoin to the beneficiary within the owner-approved cap and generates the off-ramp link                                    |
| 6    | **Agent Vault**          | `@agentvault/playwright`                                         | Signs into the senior's configured utility/subscription portal via blind token proxy (zero raw passwords exposed) to read bill / pause billing / post notice |
| 7    | **Self Agent ID + x402** | `@selfxyz/agent-sdk` + `@x402/express` (`before-handler` settle) | Pays `0.02 USD` upfront via x402 v2 and dispatches HMAC-signed caregiver alert only after confirmed settlement                                               |

## Live Demo

Public HTTPS instance (dry-run mode — the UI/API never signs anything by itself): **https://shuiyun.us.ci/stillhere/**
Demo walkthrough video: **https://shuiyun.us.ci/stillhere/demo.html**

- Health: `GET /stillhere/healthz`
- ERC-8004 registration metadata: `GET /stillhere/.well-known/agent-registration.json`
- 30-second judge drill: create a plan in the UI, click **⚡ Arm 30s Escalation Drill**, and watch all 7 steps stream over SSE.

### Real on-chain evidence

Every hash, block number, gas figure and decoded ERC-8021 suffix is in
**[`docs/EVIDENCE.md`](docs/EVIDENCE.md)** — including:

| Chain            | What                                                              | Hash                                                  |
| ---------------- | ----------------------------------------------------------------- | ----------------------------------------------------- |
| Celo **mainnet** | ERC-8004 identity `agentId 10178`, owner = agent wallet           | registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| Celo **mainnet** | ERC-8021 tag seen on-chain                                        | `0xd7c9d6d8…f5ffcf25`                                 |
| Celo **mainnet** | **Beneficiary payout** → independent wallet `0xbb76…783f`, tagged | `0xa53f2f5d…1686f566`                                 |
| Celo Sepolia     | ERC-8004 `agentId 1215` / x402 settlement / Altana `grantSession` | `0x7249ba00…`, `0x8dd4443e…`, `0x2ab59d4f…`           |

Live Textile FX mainnet RFQ quotes for all six corridors (with real maker-liquidity
figures, and the honest note that **wMXN has no makers online and wCOP is nearly dry**)
are in the same document. Textile's RFQ minimum is **1.00 USD₮**; the agent wallet holds
`0.074459` USD₮, so the swap leg is proven up to Textile's funds gate rather than
executed on mainnet.

### Live settlement — reproduce it yourself

```bash
# 1. Quote evidence: live preview across every corridor (read-only, no gas)
npx tsx scripts/textile_probe.ts

# 2. Raw /rfq/request response — proves the TakerControl signature is accepted
#    and shows the exact 1.000000 USD₮ RFQ minimum in the 400 body
npx tsx scripts/rfq_raw.ts

# 3. The tagged mainnet heartbeat (M2)
node scripts/mainnet_tag.mjs --send

# 4. The tagged mainnet beneficiary payout (M4) — independent wallet, not the agent
node scripts/mainnet_payout.mjs

# 5. Full Textile path: acquire USDT -> firm RFQ -> approve -> swap -> verify tag -> payout
#    Refuses to spend gas unless the balance clears Textile's 1.00 USD₮ RFQ minimum.
npx tsx scripts/textile_live.ts go     # CELO -> USDT leg
npx tsx scripts/textile_only.ts go     # Textile RFQ -> swap -> payout leg

# 6. Verify any hash's ERC-8021 suffix
node scripts/verify_tag.mjs
```

`scripts/textile_only.ts` verifies the ERC-8021 suffix on the swap transaction **before**
paying the beneficiary, so a tagging failure can never leave funds swapped but
unattributed. `npm test` covers the same invariants offline (17 tests, including 12 for
Textile FX with a mock fetcher).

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
