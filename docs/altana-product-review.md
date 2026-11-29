**StillHere · SDK review · Celo mainnet (42220) · `@altananetwork/sdk@1.2.0`**

Project: StillHere — a dead-man-switch guardian agent on Celo (Agents Open for Business).
Altana wallet we built with: `0x73f2a90C2b4Dc98C0C0c5a3Ad1F847FE6Fc06d63` (created with `createWallet`, **not registered** — finding 1 is why).
Last session grant we completed, on Celo Sepolia (11142220): `0x2ab59d4feb6ae37ec75ab569654576d44346cca57d0574c6691ce8914037c29a`
— block 42,637,604, `execute` via relay, gas 1,066,543, status ok, 2026-11-29T03:06:32Z.

## What we tried

`createClient({ chains: [CELO], appCode: "stillhere" })` → `createWallet({ signer })` → `quoteGrantSession(...)` with a scoped policy (USD₮ `transfer` + Textile `LimitOrderReactor.execute`, 2 USD₮/day spend cap, 2 CELO/day fee cap, 30-day expiry) → fund the wallet → `grantSession(...)`.

## What worked

- `createWallet` is genuinely counterfactual: it returned `0x73f2a90C…6d63` with zero balance and sent nothing. Correct and cheap.
- `quoteGrantSession` is the right shape — one line per leg, the payer named, and a shortfall stated in words instead of a revert.
- The 110% margin is documented honestly, including that `_transferFee` refunds the excess with a full-gas `call` so a 7702 account can receive it. That is the kind of detail that normally only turns up in a postmortem.
- `deserializeSession` + `getKey` let us re-derive the spend map and allowlist and refuse to arm a plan whose session does not match the corridor, budget and beneficiary. That check is the reason we trust the primitive.

## What didn't

### 1. `quoteGrantSession` says `sufficient: true` for a wallet the relay then rejects as 2× short

Measured on Celo mainnet today, wallet holding **9.7 CELO**, fresh EOA, nonce 0:

```json
{
  "lines": [{
    "chainId": 42220, "kind": "account",
    "payer": "0x73f2a90C…6d63",
    "feeToken": "0x0000000000000000000000000000000000000000",
    "value":  "9575202245680887407",
    "needed": "9575202245680887407",
    "reason": "Not enough CELO for the registration: needs about 19.150404 CELO, you have 9.7 CELO."
  }],
  "balances": [{
    "token": "0x0000…0000", "symbol": "CELO",
    "balance": "9700000000000000000",
    "needed":  "9575202245680887407",
    "sufficient": true
  }],
  "complete": false
}
```

The object contradicts itself: `balances[0].sufficient: true` next to `complete: false`, and `needed` (9.5752) next to a prose figure of 19.150404. `getRegistrationFeeInWei()` at the same moment was 8,704,729,314,255,352,189, so 9.5752 is `fee × 110%` — one registration.

Then `grantSession` on that same wallet:

```
AltanaError: Not enough CELO for the registration: needs about 19.150404 CELO, you have 9.7 CELO.
detail: 'The relay rejected the request to prepare the call: its simulation reverted with no reason on
Celo (chainId 42220), simulating 2 calls to 0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6, sending
19.150404491361774814 CELO; the wallet cannot pay for it: it holds 9.7 CELO on Celo and needs
19.150404491361774814 CELO the calls send plus the relay fee'
```

**Two calls to the controller, each carrying `registrationValueFor(fee)`.** The prose is right; the structured fields are half. A programmatic consumer — the only kind that reads `needed` — funds to 9.5752, gets `sufficient: true`, and is rejected by the relay. We did exactly that.

Two things to fix, either one is enough:

- `lines[].value` / `needed` / `balances[].needed` must be the **sum over the intent** (19.150404), not one call's value. `sufficient` must be computed from that sum.
- Or send the registration value on the call that registers and `0` on the second one, if the second call does not itself pay a fee.

And expose the raw `getRegistrationFeeInWei()` on the quote. Right now `value` is already the buffered amount, so the only way to learn what registration costs is to call the controller and know that `registrationValueFor()` exists.

Repro is the two calls above; no funds needed for the quote half.

### 2. On Celo that makes registration $1.00, and the hackathon's own faucet drips $0.014

The fee is USD-denominated and converted through CELO/USD, so at CELO ≈ $0.058 one registration is 8.70 CELO and **the intent needs 19.15 CELO — about $1.10** for a wallet the size of a hackathon entry.

The event page sends builders to:

- CELO: `app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585`, code `PM2M4C`, "0.25 CELO per claim"
- USD₮: `app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654`, code `QXO4ND`, "0.10 USD₮ per claim"

`GET https://faucetdrops-backend.onrender.com/api/faucet/slug/celo-agentic-hackathons-celo-3585` today:

```json
{ "balance": "63589000000000000000", "claim_amount": "0", "is_claim_active": true }
```

63.589 CELO still in the faucet, `claim_amount: "0"` — the drip is zero. The USD₮ sibling returns `balance: "5200"` (0.0052 USD₮) and `claim_amount: "0"`. Both are advertised as live and both pay nothing. Even at the advertised 0.25 CELO, one registration at 19.15 CELO is 77 claims.

We got as far as 10.16 CELO by bridging our own USD₮ from Solana and swapping it on Celo, and stopped there rather than half-fund a transaction we knew would revert. That is the only reason this review carries a Sepolia grant hash instead of a mainnet one.

Suggestion: price the Celo registration in a token the relay already accepts, or let the relay advance the fee and recover it from the wallet's first spend. A USD-denominated gate that converts to 19 CELO on the cheapest supported chain is a large fraction of what a solo builder holds.

### 3. `feeToken: zeroAddress` still has no documentation

Zero address means "pay the relay in native CELO". We found it in the type definitions. One line next to the `execute` example would save an afternoon.

### 4. No `session.allows({ to, data })` predicate

We wrote our own allowlist check and it is the most error-prone code in our repo, because getting the selector matching wrong **fails open**. `session.spendRemaining(token)` would remove the other half of the guesswork.

## Attribution, for the record

We filed the "relayed transactions can't carry ERC-8021 tags" concern earlier (#162). It is fixed: 1.2.0 tags the last data-carrying call and `parseAttribution` finds the marker inside a relayed, padded input. Credit where due — that was fast. `grantSession` / `revokeSession` still go out untagged (#176 covers it), so an app's code only ever appears on `execute`.

## Verdict

The policy model is the right primitive and the enforcement is real — spend cap, contract allowlist and expiry enforced by the account is the only way we could justify letting an agent move a family's money unattended. The gap is the funding path and the quote's arithmetic, not the security model. Fix the 2× under-report and the faucet arithmetic and this is a clean onboarding.
