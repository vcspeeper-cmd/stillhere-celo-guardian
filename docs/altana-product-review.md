**StillHere · SDK review · Celo mainnet (42220) · `@altananetwork/sdk@1.2.0`**

Project: StillHere — a dead-man-switch guardian agent on Celo (Agents Open for Business).
Altana wallet we built with: `0x73f2a90C2b4Dc98C0C0c5a3Ad1F847FE6Fc06d63` (created via `createWallet`, not yet registered — see finding 2).
Last session grant we completed, on Celo Sepolia (11142220): `0x2ab59d4feb6ae37ec75ab569654576d44346cca57d0574c6691ce8914037c29a`
— block 42,637,604, `execute` via relay, gas 1,066,543, status ok, 2026-11-29T03:06:32Z.

## What we tried

`createClient({ chains: [CELO], appCode: "stillhere" })` → `createWallet({ signer })` → `quoteGrantSession(...)` with a scoped policy (USD₮ `transfer` + Textile `LimitOrderReactor.execute`, 2 USD₮/day spend cap, 2 CELO/day fee cap, 7-day expiry). We wanted the exact Celo-mainnet funding requirement before moving any money.

## What worked

- `createWallet` is genuinely counterfactual: it returned `0x73f2a90C…6d63` with zero balance and sent no transaction. Correct and cheap.
- `quoteGrantSession` is the right shape — one line per leg, the payer named, and the shortfall stated in words instead of a revert. We would not have known where to start without it.
- The 110% margin is documented honestly, including the fact that `_transferFee` refunds the excess with a full-gas `call` so a 7702 account can receive it. That is the kind of detail that usually only shows up in a postmortem.
- `deserializeSession` + `getKey` let us re-derive the spend map and allowlist and refuse to arm a plan whose session does not match the corridor, budget and beneficiary. That check is the reason we trust the primitive.

## What didn't

### 1. The shortfall message is 2.2× the real fee, and there is no field for the fee itself

`KeyStoreController.getRegistrationFeeInWei()` on Celo (`0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6`) returns **8,692,628,650,904,033,379 wei = 8.6926 CELO**.

`quoteGrantSession` on a fresh wallet returns:

```
lines[0].value  = 9557636108123625762   → 9.5576 CELO   (fee × 110%, what the SDK will send)
lines[0].reason = "Not enough CELO for the registration: needs about 19.115272 CELO, you have 0 CELO."
```

**19.115272 = 2 × 9.5576.** The prose is exactly twice the amount the SDK will actually send, and 2.2× the fee the controller will actually charge. A builder holding 10 CELO — enough to register with 1.3 CELO spare — is told they are 9 CELO short and stops. We nearly did.

Repro, no funds needed:

```js
const c = createClient({ chains: [CELO] });
const w = await c.createWallet({ signer: signerFromPrivateKey(generatePrivateKey()) });
const q = await c.quoteGrantSession({ wallet: { address: w.address }, signer: w.signer, chainId: 42220,
  sessionSigner, expiry, permissions, feeToken: USDT });
console.log(q.lines[0].value, q.lines[0].reason);   // 9557636108123625762 vs "…needs about 19.115272 CELO"
```

Two things to fix: the doubling in the message, and the missing field. `SessionQuote` never exposes the raw `getRegistrationFeeInWei()` value — `value` is already the buffered amount — so the only way to learn what registration actually costs is to call the controller yourself and know that `registrationValueFor()` exists. A `lines[0].fee` (raw) next to `lines[0].value` (buffered, refundable) would make the whole thing legible.

### 2. On Celo the $0.50 fee is 8.69 CELO, and the hackathon's own faucet drips 0.25 CELO per claim

The fee is USD-denominated and converted through CELO/USD, so at CELO ≈ $0.058 it is **8.69 CELO** — 35× a single faucet claim. The event page points builders at:

- CELO: `app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585`, code `PM2M4C`, "0.25 CELO per claim"
- USD₮: `app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654`, code `QXO4ND`, "0.10 USD₮ per claim"

Today, `GET https://faucetdrops-backend.onrender.com/api/faucet/slug/celo-agentic-hackathons-celo-3585` returns:

```json
{ "balance": "63589000000000000000", "claim_amount": "0", "is_claim_active": true }
```

63.589 CELO still sitting in the faucet, `claim_amount: "0"` — the drip is zero. The USD₮ sibling returns `balance: "5200"` (0.0052 USD₮) and `claim_amount: "0"`. Both faucets are advertised as live and both pay nothing, so the documented onboarding path fails at step one. Even at the advertised 0.25 CELO, funding one registration takes 35 claims.

Our entire Celo position is 1.77 CELO + 0.2854 USD₮ ≈ **$0.387** against a **$0.505** requirement (8.69 CELO registration + relay fee). We swapped nothing and registered nothing rather than half-fund it. This is the only reason this review has a Sepolia grant hash instead of a mainnet one.

Suggestion: price the Celo registration in a stablecoin the relay already accepts, or let the relay advance the fee and take it from the wallet's first spend. A $0.50 CELO-denominated gate on a testnet-cheap hackathon is a large fraction of what a solo builder actually holds.

### 3. `feeToken: zeroAddress` still has no documentation

Zero address means "pay the relay in native CELO". We found it in the type definitions. One line next to the `execute` example would save an afternoon. (Also worth stating what happens when the wallet holds neither the fee token nor CELO — the current failure is a relay-side simulation error, not a client-side check.)

### 4. No `session.allows({ to, data })` predicate

We wrote our own allowlist check and it is the most error-prone code in our repo, because getting the selector matching wrong **fails open**. `session.spendRemaining(token)` would remove the other half of the guesswork.

## Attribution, for the record

We filed the "relayed transactions can't carry ERC-8021 tags" concern earlier (#162). It is fixed: 1.2.0 tags the last data-carrying call and `parseAttribution` finds the marker inside a relayed, padded input. Credit where due — that was fast. `grantSession` / `revokeSession` still go out untagged (#176 covers it), so an app's code only ever appears on `execute`.

## Verdict

The policy model is the right primitive and the enforcement is real — spend cap, contract allowlist and expiry enforced by the account is the only way we could justify letting an agent move a family's money unattended. The gap is the funding path and the error text, not the security model. Fix the 2.2× message and the faucet arithmetic and this is a clean onboarding.
