# On-chain evidence — every claim, with a hash

All hashes below were produced by this repository's own code and verified by reading
the transaction back from a public RPC. Nothing here is a mock.

Attribution code: **`celo_ffbd757814a2`** (ERC-8021, schema 0)
Agent wallet (mainnet + Sepolia): **`0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b`**
Beneficiary wallet (independent, not the agent, not the team): **`0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f`**

---

## 1. Celo mainnet (chain 42220)

| #   | What it proves                                                       | Transaction                                                                                                                                                                                                                                                                                                                                                                       | Block    | Gas    | ERC-8021                             |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------ | ------------------------------------ |
| M1  | ERC-8004 agent identity is live on mainnet                           | [`0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835`](https://celoscan.io/tx/0xb2f317d61d89c51f7cbf94b6adb81da238da6a71d4c43a1d66650ca5076fb835) → `agentId 10178`, registry `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`. Read back: `ownerOf(10178)` = agent wallet, `tokenURI(10178)` = `https://shuiyun.us.ci/stillhere/.well-known/agent-registration.json` | —        | —      | ✅                                   |
| M2  | The app really appends the tag on mainnet                            | [`0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25`](https://celoscan.io/tx/0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25)                                                                                                                                                                                                                 | 84024601 | 22,370 | ✅ `celo_ffbd757814a2`               |
| M3  | The agent can acquire the sell token it needs                        | [`0xbab5881e4390f5028020a453c128fc194e7c6ec75748912a217a83455f004581`](https://celoscan.io/tx/0xbab5881e4390f5028020a453c128fc194e7c6ec75748912a217a83455f004581) — Uniswap V3 `WCELO → USDT`, 6.8 CELO in, 0.074459 USDT out                                                                                                                                                     | —        | —      | — (DEX leg, not a scored product tx) |
| M4  | **Beneficiary payout is real, tagged, and to an independent wallet** | [`0xa53f2f5d36d9b244717dc1fca0d973de4dc45cc1e04e4335cc9701a51686f566`](https://celoscan.io/tx/0xa53f2f5d36d9b244717dc1fca0d973de4dc45cc1e04e4335cc9701a51686f566) — `USDT.transfer(0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f, 74459)`                                                                                                                                            | 84026263 | 56,655 | ✅ `celo_ffbd757814a2`               |

M4 calldata, verbatim:

```
0xa9059cbb
  000000000000000000000000bb76aedaf8eac3de4fdb29d96abb4dfba08e783f   <- beneficiary
  00000000000000000000000000000000000000000000000000000000000122db   <- 74459 (0.074459 USDT)
  63656c6f5f666662643735373831346132 11 00 80218021802180218021802180218021   <- ERC-8021 suffix
```

Decoded by `@celo/attribution-tags`:

```json
{ "codes": ["celo_ffbd757814a2"], "schemaId": 0 }
```

Post-state: agent wallet USDT = `0`, beneficiary USDT = `0.074459`.

### Reproduce

```bash
# M2 — tagged heartbeat
node scripts/mainnet_tag.mjs --send

# M3 — acquire USDT (Uniswap V3, fee 500)
npx tsx scripts/textile_live.ts go

# M4 — payout to the independent beneficiary
node scripts/mainnet_payout.mjs

# verify any hash
node -e "import('@celo/attribution-tags').then(async m=>{const {createPublicClient,http}=await import('viem');const {celo}=await import('viem/chains');
const c=createPublicClient({chain:celo,transport:http('https://forno.celo.org')});
console.log(await m.verifyTx({client:c,hash:'0xa53f2f5d36d9b244717dc1fca0d973de4dc45cc1e04e4335cc9701a51686f566'}))})"
```

---

## 2. Celo Sepolia (chain 11142220) — full 7-step pipeline, zero cost

Used to exercise the whole settlement flow end to end without spending mainnet funds.

| #   | Step                                          | Transaction                                                          | Block      | Gas       | ERC-8021                                          |
| --- | --------------------------------------------- | -------------------------------------------------------------------- | ---------- | --------- | ------------------------------------------------- |
| S1  | ERC-8004 registration (`agentId 1215`)        | `0x7249ba00ebf35fb8a188811ef7a045c19fa9fdf4f8484de1b2ef22fdb2bf26b3` | 42,634,557 | 201,218   | ✅                                                |
| S2  | x402 settlement (`transferWithAuthorization`) | `0x8dd4443ede9087e3253913c9e43d60bbc990968d4e349430e258476ff8030317` | 42,634,938 | 76,240    | ✅                                                |
| S3  | Altana `grantSession` (scoped smart wallet)   | `0x2ab59d4feb6ae37ec75ab569654576d44346cca57d0574c6691ce8914037c29a` | 42,637,604 | 1,066,543 | ⚠️ relay-sent — calldata is the relay's, not ours |

S3 note: Altana's relay submits the transaction, so the ERC-8021 suffix cannot be
attached to the outer calldata. The session itself is enforced on-chain by the
smart account (spend cap, contract allowlist, expiry, 1-tx revoke).

---

## 3. Textile FX — live mainnet RFQ data

`src/integrations/textile.ts` talks to `https://api.textilecredit.com/v2/rfq/*`.
No partner key is configured, so the client signs a **TakerControl** ERC-1271 proof
instead (`signTakerControlProof`). Textile accepts that proof — the request reaches
its funds check, which is the last gate before a firm quote:

```json
{
  "error": {
    "code": "invalid_request",
    "message": "Your wallet does not hold enough of the sell token to settle this trade",
    "details": {
      "reason": "insufficient_funds",
      "sellToken": "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e",
      "required": "1000000",
      "available": "74459"
    }
  }
}
```

That response is the proof that **authentication and signing work** and that the only
remaining blocker is float size: Textile's RFQ minimum is **1.000000 USDT**
(`1000000` atomic units). The agent wallet holds `0.074459` USDT.

### Live preview quotes (mainnet API, 0.30 USDT sell)

| Corridor             | 0.30 USDT buys                  | Rate (per USD₮)  | Maker liquidity available (USDT) |
| -------------------- | ------------------------------- | ---------------- | -------------------------------- |
| **wARS** (Argentina) | `520.328912558873786744` wARS   | ≈ 1,734.43 wARS  | 44,000.31                        |
| **wBRL** (Brazil)    | `1.691020822128351604` wBRL     | ≈ 5.6367 wBRL    | 8,109.68                         |
| **cNGN** (Nigeria)   | `432.321837` cNGN               | ≈ 1,441.07 cNGN  | 145,541.96                       |
| **IDRX** (Indonesia) | `553376` (2 dp) = 5,533.76 IDRX | ≈ 18,445.87 IDRX | 389,508.95                       |
| **wCOP** (Colombia)  | `1037.876087821588608799` wCOP  | ≈ 3,459.59 wCOP  | **2.67** (effectively dry)       |
| wMXN (Mexico)        | —                               | —                | `no_quote: no_makers_online`     |

**Honest scope:** four corridors have real maker liquidity on Celo mainnet today —
wARS, wBRL, cNGN, IDRX. wCOP is nearly dry and wMXN has no makers online. The app
is _wired_ for all six (`src/config.ts` → `corridors`) and reports the live status
per corridor, but only the four above can actually settle right now.

Reproduce:

```bash
npx tsx scripts/textile_probe.ts     # live preview across all corridors
npx tsx scripts/rfq_raw.ts           # raw /rfq/request response, incl. error body
```

---

## 4. What is _not_ claimed

- **M4 is a component test, not the app's full settlement.** It was sent by
  `scripts/mainnet_payout.mjs` (a standalone script), not by the running app's
  `beneficiary_payout` step. It proves the payout primitive — a tagged ERC-20 transfer to
  an independent wallet — works on mainnet. It does **not** prove the app's
  Altana-session → Textile-swap → payout chain executed end to end on mainnet.
- **No mainnet wARS swap.** Textile's RFQ minimum is 1.000000 USD₮; the agent wallet holds
  0.074459 USD₮ (≈ $0.074). `scripts/textile_only.ts` therefore refuses to spend gas at
  all (preflight check) instead of sending a request Textile will reject with
  `sellAmount is below the RFQ minimum`. The mainnet path is proven up to that gate.
- **The mainnet payout is in USD₮, not wARS.** Same `beneficiaryTransfer()` code path the
  wARS payout uses, just with the token the wallet could actually afford.
- **Agent Vault is sandbox.** The official API returns sandbox card `av_card_1_number_u7x2k`;
  no real card exists to test against.
- **Traction is thin.** One builder, one beneficiary, no third-party agent has called
  the paid endpoints yet.

---

## 5. Cost of all mainnet activity

| Item                    | CELO                          |
| ----------------------- | ----------------------------- |
| Tagged heartbeat (M2)   | 0.00453                       |
| WCELO approvals ×2      | 0.01025                       |
| Uniswap swap (M3)       | 0.00699                       |
| Beneficiary payout (M4) | 0.01148                       |
| **Total**               | **≈ 0.0333 CELO (≈ $0.0004)** |

Plus 6.8 CELO converted into 0.074459 USDT (still owned by the beneficiary wallet).
No new money was deposited at any point.

## 8. Textile FX — mainnet corridor reached the funds gate (2026-11-29)

The `CELO ↔ USDT` corridor is live on Celo mainnet with real maker depth
(`availableSellAmount ≈ 266,310 CELO`). Everything up to settlement was executed
against production:

| Step | Result |
|---|---|
| `POST /v2/rfq/preview` CELO→USDT, 0.7 CELO | `200`, `buyAmount 40270`, rate 0.05754 USD₮/CELO |
| `POST /v2/rfq/request` with `TakerControl` signature | `200 quoted`, `rfqId rfq_xYlllm8I8gAJudz2`, maker `0x25a5c1ae…ab52`, reactor `0xa9AA0a64…35b3`, `buyAmount 100642` for 1.75 CELO |
| `CELO.approve(reactor, 1.75e18)` | on-chain, tx `0x96faa30dbe95460fd059dd2f9ed95e4452acf5d729b0cafdbfdf20bfc6378bd6` |
| `executeBatch` fill | **reverted `TRANSFER_FROM_FAILED`** |

**Root cause of the revert (diagnosed, not guessed):** Celo deducts
`gasLimit × maxFeePerGas` from the sender *before* execution. With `gasLimit
400,000` at the 200 gwei base fee that is 0.081 CELO, leaving 1.712 CELO of a
1.793 CELO balance — less than the 1.74 CELO the reactor then tries to pull, so
`SafeTransferFrom` fails. `eth_call` at the same block succeeds precisely because
it does not reserve gas.

**Remaining gap:** RFQ floor is 1.737015806844 CELO (≈ $0.0999 notional, it tracks
the CELO price) and a fill needs ≈ 0.041 CELO of reserved gas, so ≈ 1.779 CELO is
required. The wallet holds 1.7596 CELO. **Shortfall ≈ 0.025 CELO ≈ $0.0014.**
`scripts/textile_celo_watch.mjs` polls the floor and will fire the fill
automatically the moment the balance clears it.

See `docs/FAUCETS.md` for every free-funds endpoint that was probed, including the
USA₮ mainnet faucet that removes this gap entirely (one passport scan, $10).

---

## 9. Textile FX — first mainnet fill, tagged, 2026-11-29 08:17 UTC

The gap in §8 closed when we bridged our own USD₮ from Solana (0.274168 USD₮ →
3.673 CELO via Layerswap/LiFi) and swapped the Celo USD₮ to CELO (0.285446 USD₮ →
4.953 CELO via LiFi/Sushiswap). `textile_celo_watch.mjs` then cleared the RFQ floor
on its next poll and fired by itself.

| Field | Value |
|---|---|
| tx | `0x5dca0a51e7aab7e3ae13d7dfd590ccf89d5d31b18a7ccab0f97e7aa46464e026` |
| block | 84,039,487 · gas 198,889 · status success |
| from → to | agent wallet → Textile `LimitOrderReactor` `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` |
| input | 1,031 bytes |
| **ERC-8021** | `{"codes":["celo_ffbd757814a2"],"schemaId":0}` — verified with `verifyTx()` |
| RFQ | `rfq_tSTacx6eQMpxoPsm`, submitted 200 |
| result | 0.09993 USD₮ received, 1.739 CELO sold |

This is the first **scored** transaction on the Stablecoin Corridors track: signed by
our agent wallet, sent from it, and carrying the attribution suffix in its own
calldata (not a relayer's).

Funding trail, all ours, no purchases:

```
Solana USDT 0.274168  --Layerswap-->  3.673 CELO     (fee $0.063)
Celo   USDT 0.285446  --LiFi/Sushi--> 4.953 CELO     (fee $0.0007)
CELO on hand           1.7729
                      ─────────────
                       10.399 CELO  → 1.739 spent on the fill, 8.38 left
```

### Altana mainnet registration: blocked at 2× the quoted fee

`quoteGrantSession` reported `needed: 9.5752 CELO` with `sufficient: true` for a
wallet holding 9.7 CELO. The relay then rejected it:

> simulating 2 calls to `0x47bA5fc2…`, sending **19.150404491361774814 CELO**

Two controller calls each carry `registrationValueFor(fee)`, so the real requirement
is 2 × (8.7047 × 1.10) = 19.15 CELO ≈ $1.10. The structured `needed` field
under-reports by exactly 2×; only the prose `reason` and `complete: false` are honest.
Filed as finding 1 in `docs/altana-product-review.md` (issue #1) with the live error text.

Wallet `0x73f2a90C…6d63` is created (counterfactual, nonce 0) and holds 0.046 CELO.
`scripts/altana-mainnet-grant.mjs` is ready; it needs **19.15 CELO + relay fee**.
