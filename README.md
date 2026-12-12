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

Public HTTPS instance (the web UI is read-only and never signs anything — the guardian
process holds the keys and does the signing; every mainnet transaction it sent is listed
below): **https://shuiyun.us.ci/stillhere/**
Demo walkthrough video: **https://shuiyun.us.ci/stillhere/demo.html**

- Health: `GET /stillhere/healthz`
- ERC-8004 registration metadata: `GET /stillhere/.well-known/agent-registration.json`
- 30-second judge drill: create a plan in the UI, click **⚡ Arm 30s Escalation Drill**, and watch all 7 steps stream over SSE.

### Real on-chain evidence

Every hash below is a **full 32-byte hash, not an abbreviation** — paste it into
[Celoscan](https://celoscan.io) or `verifyTx()` and it resolves. Gas figures and decoded
suffixes for all of them are in **[`docs/EVIDENCE.md`](docs/EVIDENCE.md)**.

**Celo mainnet — the guardian moved money**

| #   | What it proves                                                         | Transaction                                                          | Block      |
| --- | ---------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------- |
| M1  | ERC-8004 identity `agentId 10178`, `ownerOf(10178)` = agent wallet     | `0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835` | —          |
| M2  | The app really appends the tag on mainnet                              | `0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25` | 84,024,601 |
| M3  | The agent acquires the sell token it needs (Uniswap V3 `WCELO → USDT`) | `0xbab5881e4390f5028020a453c128fc194e7c6ec75748912a217a83455f004581` | —          |
| M4  | **Beneficiary payout**, tagged, to an independent wallet               | `0xa53f2f5d36d9b244717dc1fca0d973de4dc45cc1e04e4335cc9701a51686f566` | 84,026,263 |

M4 is `USDT.transfer(0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f, 74459)`. The beneficiary
`0xbb76…783f` is **not** the agent: the agent is `0x39F2…7c9b`, and `0xbb76…783f` is a
separate address that only ever receives. `orchestrator.ts` refuses to arm a plan whose
beneficiary equals the agent wallet.

**Celo mainnet — five executed Textile FX swaps, not quotes**

`scripts/textile_celo_watch.mjs` fired five times on 2026-11-29. Each is a real
`LimitOrderReactor.execute` sent **from our own wallet**, with the attribution suffix in
**our own calldata** (not a relayer's), and each was submitted back to Textile with its
tx hash. `verifyTx()` returns `["celo_ffbd757814a2"]` for all five.

| #   | Transaction                                                          | Block      | Gas     |
| --- | -------------------------------------------------------------------- | ---------- | ------- |
| 1   | `0x5dca0a51e7aab7e3ae13d7dfd590ccf89d5d31b18a7ccab0f97e7aa46464e026` | 84,039,487 | 198,889 |
| 2   | `0x1a7dbebfba49e3981b49c6d4235ff8efde11da5c4f2468baa1eea59f3f8fa099` | 84,039,618 | 176,989 |
| 3   | `0x8c299b3e2940cb23beaee80e3910d8aa96b08fe609251f672e0f99e3220f9e50` | 84,039,747 | 176,989 |
| 4   | `0x650ca7bf17659cd4058a5abc2368f5d84c1fc2cb3e9ece1eac5a23addf420804` | 84,039,970 | 181,789 |
| 5   | `0xdf4dd99c658a364ff291798e2b7c403e6fc9deef77f1e648a384979ace976be4` | 84,040,097 | 176,989 |

Across the five fills: 8.70 CELO sold for **0.49965 USD₮** received. Fill #1's RFQ was
`rfq_tSTacx6eQMpxoPsm`, submitted with status 200.

**Celo Sepolia — the full 7-step pipeline, zero cost**

| Step                                          | Transaction                                                          |
| --------------------------------------------- | -------------------------------------------------------------------- |
| ERC-8004 `agentId 1215`                       | `0x7249ba00ebf35fb8a188811ef7a045c19fa9fdf4f8484de1b2ef22fdb2bf26b3` |
| x402 settlement (`transferWithAuthorization`) | `0x8dd4443ede9087e3253913c9e43d60bbc990968d4e349430e258476ff8030317` |
| Altana `grantSession` (scoped smart wallet)   | `0x2ab59d4feb6ae37ec75ab569654576d44346cca57d0574c6691ce8914037c29a` |

Altana's relay submits that last one, so the suffix sits inside the inner call rather than
the outer calldata. The session is still enforced on-chain: spend cap, contract allowlist,
expiry, 1-tx revoke.

**Corridors: what is actually live.** Textile's Celo address book lists **cNGN, USDC,
wARS, wBRL and IDRX**, each paired with USD₮. `wMXN` and `wCOP` are configured in
`config.ts` but are **not live on Textile's Celo list** — treat them as planned, not
shipped. Live quote at the time of writing: **1,733 wARS per USD₮** (2.00 USD₮ →
3,466.41 wARS).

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
