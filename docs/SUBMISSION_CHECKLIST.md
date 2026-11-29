# StillHere — Celo "Agents Open for Business" Submission & Live Mainnet Checklist

**Deadline**: Dec 7, 2026 09:00 GMT (Beijing Dec 7, 17:00)  
**AskBots Review Round 2**: Dec 4, 2026  
**Enrollment Portal**: `https://www.loops.house/agents-open-for-business`

## 1. Pre-Submission Enrollment & Mandatory 4 Gates

- [ ] **Create Public GitHub Repo** (code authored after 2026-11-20) and push `/opt/stillhere-agent` (excluding `.env`, `data/`, `node_modules/`).
- [ ] **Enroll on Loops** (`loops.house/agents-open-for-business`) to obtain:
  - `CELO_ATTRIBUTION_CODE` (ERC-8021 tag — **cannot be retroactively credited**).
    It is **derived from your GitHub slug**, not random: `codeFromRepo("vcspeeper-cmd/stillhere-celo-guardian")`
    = `celo_b99dfd6dff35`, already wired in. If enrollment returns a different value, set
    `CELO_ATTRIBUTION_CODE` to override.
  - Register your x402 `X402_PAY_TO` address at enrollment.
- [ ] **Claim Hackathon Faucets** (open until Dec 7) — ⚠️ measured 2026-11-29: the faucetdrops
  relayer holds only 0.0177 CELO while each claim is estimated at 30M gas (~6.08 CELO), so **every
  claim endpoint returns HTTP 500**. The CELO pool still holds 63.589 CELO; the USD₮ pool is down to
  0.0052. Report the relayer bug in the hackathon Discord/Telegram, then run:
  `FAUCET_WALLET_FILE=/root/.stillhere-wallet.json npx tsx scripts/claim-faucet.ts`
  - CELO (0.25/claim): `app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585` · code `PM2M4C`
  - USD₮ (0.10/claim): `app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654` · code `QXO4ND`
  - Full measurements + the $0.02 self-funded fallback: [`FAUCET_AND_COST.md`](FAUCET_AND_COST.md)
- [ ] **Deploy HTTPS Public Endpoint** (`PUBLIC_BASE_URL=https://...`) so `GET /.well-known/agent-registration.json` is publicly reachable.
- [ ] **Register on ERC-8004 Mainnet** (`0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`):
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

- [ ] Run `npm run build && npm start` and verify `GET /healthz` and `GET /.well-known/agent-registration.json`.
- [ ] Execute one real mainnet escalation drill (`ENABLE_LIVE_DRILL=1` temporarily for the demo, then set back to `0`) and confirm:
  - x402 wellness & dispatch tx hashes on Celoscan with ERC-8021 suffix verified
  - Textile FX swap tx hash + beneficiary local-token transfer tx hash with ERC-8021 suffix verified
  - Agent Vault blind sign-in audit (`credentialsExposed: false`, `signedIn: true`)
  - 1-click Altana session revocation test
- [ ] Invite another hackathon team's ERC-8004 agent to call `POST /api/x402/wellness-ping` (real independent usage counts 15% of score; self-dealing = 0).
