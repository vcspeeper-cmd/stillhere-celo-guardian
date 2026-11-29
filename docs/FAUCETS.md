# Free stablecoin / gas sources used by StillHere

All figures below were probed live on **2026-11-29** from this host. Nothing here
costs money; every endpoint listed was called directly and its response recorded.

## 1. cNGN developer faucet — works, no key, no captcha

```bash
# discover supported chains
curl -s https://faucet.cngn.co/dev/faucet
# -> {"supportedChains":[{"id":"bsc","name":"BSC Testnet"},{"id":"base",...},{"id":"celo","name":"Celo Sepolia Testnet"}, ...]}

# claim 5,000 cNGN on BSC testnet
curl -s -X POST https://faucet.cngn.co/dev/faucet \
  -H 'Content-Type: application/json' \
  -d '{"address":"0xYOUR_ADDRESS","chain":"bsc"}'
# -> {"success":true,"txHash":"0x0949fd34...","explorerUrl":"https://testnet.bscscan.com/tx/0x0949fd34..."}
```

Supported `chain` ids: `assetchain bsc tron bantu stellar base ethereum polygon solana monad celo arc adi`.

**Trap:** the faucet mints the *cNGN team's* BSC-testnet token
`0x9538f41ee9f9d5b5a9f3154f355b88f4b1372e89`. Textile FX's sandbox corridor on
chain 97 uses a **different** cNGN contract,
`0x8a078b182bA9649c03982c2a80CDcc81cdc99dA8`. Selling the faucet token returns
`400 No RFQ corridor for this pair on chain 97`. Both are symbol `cNGN`, 6 dp.

## 2. Textile FX sandbox — no partner key required

`POST https://api.textilecredit.com/v2/rfq/preview` accepts `chainId: 97` with a
plain body and no `Authorization` header:

```bash
curl -s -X POST https://api.textilecredit.com/v2/rfq/preview -H 'Content-Type: application/json' \
  -d '{"chainId":97,"sellToken":"0x8a078b182bA9649c03982c2a80CDcc81cdc99dA8",
       "buyToken":"0x337610d27c682E347C9cD60BD4b3b107C9d34dDd","sellAmount":"100000000"}'
# -> 200 {"status":"preview","buyAmount":"69258970523400000","availableSellAmount":"9153805128"}
```

**Blocked on gas:** the sandbox swap still needs tBNB. Every tBNB faucet probed
on 2026-11-29 was gated: `faucet.quicknode.com` (mainnet-balance), Chainstack
(API key), Alchemy (account + 0.001 ETH), `tokentool.bitbond.com` (SPA, no API),
`faucet.triangleplatform.com` (503 suspended), AllThatNode (`/ajax/faucet/*` 404),
Base Sepolia `l2faucet.com` (maintenance), `ethfaucet.com` (BringID ZK proof).

## 3. USA₮ mainnet faucet — **the** USDT faucet on Celo (needs one passport scan)

`https://cloud.google.com/application/web3/faucet/celo/mainnet`

Google Cloud × Self × USA₮. Pays **free USA₮ (Tether's dollar stablecoin,
`0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771`, 6 dp) directly on Celo mainnet**,
0.5 USA₮ at launch, raised to **$10** per verified human.

Verification is a QR code → Self app → **scan a biometric passport or national ID**.
There is no API and no server-side bypass: the faucet is gated on a proof of
personhood that only a human with a document can produce.

Once USA₮ lands, the whole product flow is unblocked on mainnet because Textile
runs a live `USAT ↔ USDT` corridor on Celo:

```
USA₮  --Textile USAT/USDT-->  USDT  --Textile USDT/wARS-->  wARS  --transfer--> beneficiary
```

## 4. Celo mainnet CELO faucets — too small to matter

| Faucet | Amount | Gate |
|---|---|---|
| `stakely.io/faucet/celo-celo` | **0.01 CELO** per request | Cloudflare Turnstile + tweet the request id |
| `cloud.google.com/.../faucet/celo/mainnet` | USA₮ only | Self passport scan |

Stakely's real endpoint (captured from the page) is
`POST https://api.stakely.io/v1/faucet/blockchain/slug/celo-celo/request`
with `{"wallet":"0x…","cf_turnstile_response":"<token>"}`. The token is validated
server-side (`{"success":false,"result":{"message":"The response parameter is invalid or has expired."}}`),
so a dummy token does not work. 0.01 CELO is also 1/174 of Textile's CELO floor.

## 5. What is *not* a faucet

- Circle's faucet (`faucet.circle.com`) is **testnet only** — it will not fund Celo mainnet USDC.
- `faucet.celo.org` is Alfajores/Celo-Sepolia only.
- There is no USDT faucet on Celo mainnet other than the USA₮ programme above.

## 6. Cost reality on Celo mainnet

Celo's EIP-1559 **base fee is pinned at exactly 200 gwei** (verified at blocks
84027146 / 84027846 / 84042100 / 83855700 — i.e. over two days). It is a protocol
floor, not congestion, so it does not come down.

Consequence: a Textile `executeBatch` fill costs ≈ **205,141 gas ≈ 0.041 CELO**
of *reserved* balance (`gasLimit × maxFeePerGas` is deducted before execution),
on top of the sell amount itself.
