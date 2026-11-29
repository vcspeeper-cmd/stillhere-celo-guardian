# Altana Smart Agentic Wallets — product review from a live integrator

We shipped StillHere (a dead-man-switch guardian agent on Celo) with an Altana session-key
wallet as step 2 of its settlement pipeline. This is what we actually hit, in the order we
hit it. Every claim below is reproducible from this repo.

## What we built with it

- SDK: `@altananetwork/sdk` — `createClient`, `deserializeSession`, `signerFromPrivateKey`,
  `getKey`, `keyHashForSessionOrKey`, `execute({ session, chainId, calls, feeToken })`.
- Integration: `src/integrations/altana.ts` (binding validation + execution + attribution check).
- Session grant on Celo Sepolia: tx
  `0x2ab59d4feb6ae37ec75ab569654576d44346cca57d0574c6691ce8914037c29a`
  (block 42,637,604, gas 1,066,543).
- Policy we asked for: spend cap 50 USD₮/day, allowlist = USDT + Textile
  LimitOrderReactor `0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3` + beneficiary transfers,
  expiry 7 days, 1-tx `revokeSession` kill switch.

## What worked well

1. **The policy model is the right one.** Spend cap + contract allowlist + expiry, enforced
   on-chain by the smart account rather than by the agent's good behaviour, is exactly the
   primitive an "agent spends your money while you're not watching" product needs. We could
   not have shipped the guardian without it — the alternative was an EOA hot key, which is
   unshippable for a product aimed at someone's family.
2. **`deserializeSession` + `getKey` let us verify the grant instead of trusting it.** Our
   `validateBinding()` re-derives the spend map and the allowlist from the serialized session
   and refuses to arm a plan if the session does not match the plan's corridor, budget and
   beneficiary. That check is the single most valuable thing in our codebase and it exists
   because the SDK exposes enough structure to do it.
3. **`key.isSuperAdmin` is a real safety catch.** We assert `!isSuperAdmin` and
   `key.expiry === session.expiry` before executing. Without those two fields we would have
   had to guess whether we were holding a scoped key or a master key.
4. **`execute()` returns `callsId` and a status we can reconcile against.** We treat any
   status other than `CONFIRMED` as "reconcile before retrying", which is the correct default
   for money movement and the API made it possible.

## What hurt

1. **The relay owns the outer transaction, so the ERC-8021 attribution suffix cannot be
   attached to it.** This is the one that cost us real points. Altana's relayer submits the
   transaction, so the calldata that lands on Celo is the relay's, not ours — our tag is
   inside the inner call and is invisible to any tool that reads the outer transaction input.
   For a hackathon (and for any on-chain attribution scheme) this means an Altana-executed
   action is not creditable by the standard method. We worked around it by verifying the tag
   on the inner call and documenting the limitation, but the honest summary is: *if your
   scoring depends on calldata suffixes, Altana-executed transactions do not carry them.*
   Suggested fix: a documented, stable field (event topic, or a `bytes32 attribution` argument
   in the session policy) that indexers can read without decoding inner calls.
2. **`feeToken: zeroAddress` is not explained anywhere we could find.** We pass the zero
   address to mean "pay the relay fee in native CELO". It works, but we found it by reading
   the type definitions. One line in the docs — "zeroAddress = native gas token, otherwise
   the ERC-20 you are paying the fee in" — would have saved an afternoon.
3. **The gas number surprises you once.** `grantSession` cost 1,066,543 gas. That is fine,
   but it is ~5x a normal Celo transaction, and if you are funding a session from a faucet
   with 0.25 CELO you need to know that before you start, not after the first revert.
4. **Session expiry is absolute, not sliding.** `session.expiry` is a fixed timestamp, so a
   long-running guardian has to re-grant on a schedule. That is defensible security design,
   but it means "grant once, run for a year" is not a supported shape, and the product has to
   own the re-grant UX. We ended up re-granting every 7 days.
5. **No typed helper for "is this call allowed by this session".** We wrote it ourselves
   (`calls(corridor).every(c => rules.has(\`${c.to}:${c.signature}\`))`). A
   `session.allows({to, data})` predicate in the SDK would remove the most error-prone code
   in any integrator's repo, because getting the selector matching wrong fails open.

## What we would change if we were on the Altana team

- Publish the attribution story explicitly: "relayed transactions do not carry outer-calldata
  suffixes; use X instead." Silence here is worse than a limitation, because integrators only
  discover it after their first scored transaction fails to count.
- Ship `session.allows(call)` and `session.spendRemaining(token)` as first-class helpers.
- Add a `grantSession` gas estimate to the docs next to the example, with the faucet
  implication spelled out.

## Verdict

The primitive is right and the enforcement is real — this is the only way we could justify
letting an agent move a family's money unattended. The gap is integration ergonomics and the
attribution story, not the security model. We would use it again.

---

Reproduce: `src/integrations/altana.ts`, `scripts/altana-sepolia-session.ts`,
`docs/EVIDENCE.md` row S3. Live app: https://shuiyun.us.ci/stillhere/
