# StillHere — Celo "Agents Open for Business" Submission & Live Mainnet Checklist

**Deadline**: Dec 7, 2026 09:00 GMT (Beijing Dec 7, 17:00)  
**AskBots Review Round 2**: Dec 4, 2026  
**Enrollment Portal**: `https://www.loops.house/agents-open-for-business`

## 1. Pre-Submission Enrollment & Mandatory 4 Gates

- [x] **Create Public GitHub Repo** (code authored after 2026-11-20) and push `/opt/stillhere-agent` (excluding `.env`, `data/`, `node_modules/`).
- [x] **Enroll on Loops** (`loops.house/agents-open-for-business`) — ✅ 2026-11-29 完成
      （账号 `vcspeeper`，邮箱 OTP 登录；Step1 资料 + Step2 报名已提交）。
  - `CELO_ATTRIBUTION_CODE` = **`celo_ffbd757814a2`**（平台下发值，已写入 `.env` 并完成链上校验）。
    ⚠️ 与 `codeFromRepo("vcspeeper-cmd/stillhere-celo-guardian")` = `celo_b99dfd6dff35` **不一致**，
    以平台下发值为准（面板显示 "Tag seen on-chain"）。
  - Agent wallet on file: `0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b`（= x402 PayTo 用的同一地址）。
- [x] **ERC-8004 主网注册** — ✅ 2026-11-29
  - tx `0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835`
  - agentId **10178**，`agentUri` = `https://shuiyun.us.ci/stillhere/.well-known/agent-registration.json`
  - 链上归因码校验通过；loops 面板显示 "ERC-8004 identity registered"。
- [ ] **Claim Hackathon Faucets** (open until Dec 7) — ⚠️ measured 2026-11-29: the faucetdrops
      relayer holds only 0.0177 CELO while each claim is estimated at 30M gas (~6.08 CELO), so **every
      claim endpoint returns HTTP 500**. The CELO pool still holds 63.589 CELO; the USD₮ pool is down to
      0.0052. Report the relayer bug in the hackathon Discord/Telegram, then run:
      `FAUCET_WALLET_FILE=/root/.stillhere-wallet.json npx tsx scripts/claim-faucet.ts`
  - CELO (0.25/claim): `app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585` · code `PM2M4C`
  - USD₮ (0.10/claim): `app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654` · code `QXO4ND`
  - Full measurements + the $0.02 self-funded fallback: [`FAUCET_AND_COST.md`](FAUCET_AND_COST.md)
- [x] **Deploy HTTPS Public Endpoint** (`PUBLIC_BASE_URL=https://...`) so `GET /.well-known/agent-registration.json` is publicly reachable.
- [x] **Register on ERC-8004 Mainnet** (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`):
  ```bash
  # Dry-run calldata inspection first:
  npm run register:erc8004
  # Live broadcast (requires CELO_ATTRIBUTION_CODE + ERC8004_OWNER_PRIVATE_KEY + PUBLIC_BASE_URL):
  npm run register:erc8004 -- --broadcast
  ```
  Record the returned `agentId` into `ERC8004_AGENT_ID`.

## 2. Configure 4-Track Live Credentials (`.env`)

Copy `.env.example` → `.env` and populate:

- [ ] **Core**: `STILLHERE_MODE=live`, `PUBLIC_BASE_URL=https://...`, `STILLHERE_OPERATOR_TOKEN` (24+ chars), `CELO_ATTRIBUTION_CODE`, `ERC8004_AGENT_ID`.
- [ ] **Track 1 (Self Agent ID + x402)**:
  - Register agent identity with Self (`SELF_NETWORK=mainnet`, `SELF_AUTH_MODE=verify`, `SELF_SYBIL_LIMIT=1`)
  - Set `SELF_AGENT_PRIVATE_KEY`, `X402_API_KEY`, `X402_PAY_TO`, and funded `X402_SETTLER_PRIVATE_KEY`.
- [ ] **Track 2 (Altana Smart Wallet)**:
  - Fund Altana smart wallet with ≥ 2 USD₮ + small CELO gas reserve.
  - Run `npm run setup:altana` (dry-run inspect), then `npm run setup:altana -- --broadcast` to write `data/altana-session.json` and save `ALTANA_SESSION_PRIVATE_KEY`.
  - Keep `ALTANA_ADMIN_PRIVATE_KEY` off the live API server (expose only via `ALTANA_OWNER_SOCKET` if using 1-click live revoke).
- [ ] **Track 3 (Textile FX)**:
  - Verify live corridor liquidity: `npm run preview:textile wARS 2` (or `wBRL`, `cNGN`, `IDRX`, `wMXN`, `wCOP`).
  - Optional: add `TEXTILE_API_KEY` if issued; otherwise TakerControl ERC-1271 proof is signed automatically via Altana `signOrderTypedData`.
- [ ] **Track 4 (Agent Vault)**:
  - Set `SELF_AGENT_PAY_API_KEY` and `VAULT_RECIPE_JSON` pointing to a real login portal with configured selectors.

## 3. Live Mainnet Verification & Demo Recording

- [x] Run `npm run build && npm start` and verify `GET /healthz` and `GET /.well-known/agent-registration.json`. — ✅ live at `https://shuiyun.us.ci/stillhere/`
- [x] **ERC-8021 tag seen on mainnet** — tx `0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25` (block 84024601), `verifyTx()` → `["celo_ffbd757814a2"]`
- [x] **Beneficiary payout on mainnet, tagged, to an independent wallet** — tx `0xa53f2f5d36d9b244717dc1fca0d973de4dc45cc1e04e4335cc9701a51686f566` (block 84026263), `USDT.transfer(0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f, 74459)`, suffix decoded → `celo_ffbd757814a2`
- [x] **Textile FX live mainnet RFQ** — TakerControl proof accepted; live quotes for all 6 corridors recorded.
- [x] **Textile FX swap executed on mainnet — 5 times, all tagged.** `scripts/textile_celo_watch.mjs` fired on 2026-11-29; each is a real `LimitOrderReactor.execute` from our own wallet with our own ERC-8021 suffix, and each was submitted back to Textile with its tx hash (`verifyTx()` → `["celo_ffbd757814a2"]`):
  - `0x5dca0a51e7aab7e3ae13d7dfd590ccf89d5d31b18a7ccab0f97e7aa46464e026` (block 84,039,487)
  - `0x1a7dbebfba49e3981b49c6d4235ff8efde11da5c4f2468baa1eea59f3f8fa099` (block 84,039,618)
  - `0x8c299b3e2940cb23beaee80e3910d8aa96b08fe609251f672e0f99e3220f9e50` (block 84,039,747)
  - `0x650ca7bf17659cd4058a5abc2368f5d84c1fc2cb3e9ece1eac5a23addf420804` (block 84,039,970)
  - `0xdf4dd99c658a364ff291798e2b7c403e6fc9deef77f1e648a384979ace976be4` (block 84,040,097)
  - Across the five: 8.70 CELO sold, 0.49965 USD₮ received.
- [x] Demo video recorded and published — `https://shuiyun.us.ci/stillhere/demo.html`
- [ ] Execute one real mainnet escalation drill (`ENABLE_LIVE_DRILL=1` temporarily for the demo, then set back to `0`) and confirm:
  - x402 wellness & dispatch tx hashes on Celoscan with ERC-8021 suffix verified — ⚠️ Sepolia only so far
  - Textile FX swap tx hash + beneficiary local-token transfer tx hash with ERC-8021 suffix verified — ✅ both mainnet: five tagged swaps (see above) and the tagged payout `0xa53f2f5d…1686f566`
  - Agent Vault blind sign-in audit (`credentialsExposed: false`, `signedIn: true`) — ✅ sandbox card
  - 1-click Altana session revocation test — ✅ Sepolia
- [ ] Invite another hackathon team's ERC-8004 agent to call `POST /api/x402/wellness-ping` (real independent usage counts 15% of score; self-dealing = 0).

> Full hash table, gas figures and decoded suffixes: [`EVIDENCE.md`](EVIDENCE.md).

## 0. Loops submission state (verified 2026-11-29 07:28 UTC)

- Submission exists: `playground/submit` shows **Edit submission**, `playground/preview` renders the full project.
- STEP 1 logo + name + tagline + description: saved.
- STEP 2 screenshots **4 / 4**, repo / live URL / video / agent wallet / payout wallet /
  ERC-8004 agentId 10178 / attribution tag `celo_ffbd757814a2` / named user: saved.
- TEAM: 1 member (solo) - fine.
- REVIEW: **all four track toggles `aria-pressed="true"`** (Textile FX, Agent Vault, Self Agent ID, Altana).
- ON-CHAIN CHECKS panel: Tag seen on-chain · First tagged transaction · ERC-8004 identity registered.

### Remaining gap before Dec 7

| Gap                                                       | Impact                                                                                                                                                                                                       | Owner                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| **PUBLIC X POST** field holds a GitHub URL, not an X post | Event rules: "Required for the Agent Vault and Self Agent ID tracks: a post from a team member ... tagging @selfxyz and @Celo". Missing it means **not scored in those two tracks** ($1,000 + $1,000 pools). | needs a real X account |
| Altana product review                                     | Done: issue #1, link now in the Altana track field (5,000 XP per review, up to 10)                                                                                                                           | done 2026-11-29        |
| AskBots review round 2 (Dec 4)                            | Organiser-side, posted as a GitHub issue on this repo. Repo is public and resolves.                                                                                                                          | nothing to do          |

## Altana review XP — exact blocker (re-measured 2026-11-29 08:18 UTC)

The event requires an Altana wallet **registered on the Celo mainnet KeyStore** before a review
counts, and credits the 5,000 XP to that Keystore address.

| Item                                                   | Value                                                   |
| ------------------------------------------------------ | ------------------------------------------------------- |
| `getRegistrationFeeInWei()` (one registration)         | 8.7047 CELO                                             |
| `registrationValueFor(fee)` = fee × 110%               | 9.5752 CELO                                             |
| **What the intent actually sends: 2 controller calls** | **19.1504 CELO**                                        |
| `quoteGrantSession` reports as `needed`                | 9.5752 CELO ← **under-reports 2×**                      |
| `quoteGrantSession` reports `sufficient`               | **true** ← wrong; `complete: false` is the honest field |
| Our CELO after bridging + swapping everything          | 10.40 → **8.38 CELO** after the 1.739 CELO Textile fill |
| **Shortfall**                                          | **≈ 10.9 CELO ≈ $0.63** (19.15 + ~0.1 relay − 8.38)     |

The relay's own words, on a wallet holding 9.7 CELO:

> simulating 2 calls to 0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6, sending
> 19.150404491361774814 CELO; the wallet cannot pay for it

Why the shortfall cannot be closed for free:

- The event's CELO faucet holds 63.589 CELO but returns `claim_amount: "0"` — disabled.
  Its USD₮ sibling holds 0.0052 USD₮, also `claim_amount: "0"`.
- `faucet.celo.org` is Sepolia-only; there is no mainnet CELO faucet.
- AskBots `GET /projects?status=open` returns `{"projects":[]}` — no review income available.
- The 0.11 USD₮ escrowed in our own AskBots project is not withdrawable.

Ready to run the moment 19.2 CELO lands at `0x73f2a90C2b4Dc98C0C0c5a3Ad1F847FE6Fc06d63`:

```bash
node scripts/altana-mainnet-grant.mjs              # quote only, prints shortfallCelo
node scripts/altana-mainnet-grant.mjs --broadcast  # register + grant session, writes tx hash
```

Note: `--broadcast` needs 2× the number the script prints, because the script's own
`shortfallCelo` is derived from the same under-reporting quote. Use `2 × sdkWillSendCelo`.
