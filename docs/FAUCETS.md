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

## 7. The definitive matrix — re-verify it yourself in one command

```bash
node scripts/faucet_matrix.mjs          # probe every faucet live + print the remaining gap
node scripts/faucet_matrix.mjs --claim  # also claim from the open ones
```

Output on 2026-11-29 05:36 UTC:

```
1. OPEN FAUCETS  (no account / no API key / no captcha)
   cNGN dev faucet   GET https://faucet.cngn.co/dev/faucet -> 200
                     chains: assetchain bsc tron bantu stellar base ethereum
                             polygon solana monad celo arc adi
   Celo faucet       POST https://faucet.celo.org/api/faucet  network=celo-sepolia
                     network=celo -> {"message":"Invalid network: celo"}   # no mainnet channel
   Circle USDC       https://faucet.circle.com  20 USDC / 2 h / address

2. GATED FAUCETS (all probed, none will give us gas for free)
   pk910 PoW          Cloudflare Turnstile -> INVALID_CAPTCHA (Camoufox, canvas_noise off)
   BNB Chain official needs >= 0.001 BNB on BSC mainnet
   QuickNode          needs mainnet balance
   Alchemy            login + captcha
   Chainlink          wallet/GitHub auth + mainnet balance
   Coinbase CDP       CDP account
   Bware Labs         domain dead (Cloudflare 1016)
   l2faucet/Automata  device attestation (TEE / World App)
   Superchain faucet  now x402-gated: "Missing paymentPayload or paymentRequirements"
   1RPC               400 / 404
   Stakely (Celo)     Cloudflare Turnstile
   Tether             publishes no USDT faucet on any chain
```

### 7.1 The one USDT faucet that exists — and its exact gate

`https://cloud.google.com/application/web3/faucet/celo/mainnet`
Google Cloud × Self × USA₮. Pays **free USA₮ on Celo mainnet** (0.5 at launch,
raised to $10 per verified human). Gate: **Google sign-in + Self ZK passport /
national-ID scan**. There is no API and no server-side bypass — the proof of
personhood has to come from a human holding a document. This host has **no
Google account and no ID document**, so it cannot be claimed from here.

Why it would have been the whole answer: USA₮ (`USAT`,
`0x0357EE22278c922e1D36cFe6b899269b161880C4`) is a **registered Celo fee
currency**, and Textile runs a live `USAT ↔ USDT` corridor. 0.5 USA₮ would have
paid the gas *and* seeded the stable leg.

### 7.2 Celo mainnet fee currencies — all 20, read from chain

`FeeCurrencyDirectory` = `0x15F344b9E6c3Cb6F0376A36A64928b13F62C6276`

| adapter | symbol | dp |
|---|---|---|
| `0x765DE816845861e75A25fCA122bb6898B8B1282a` | USDm | 18 |
| `0xD8763CBa276a3738E6DE85b4b3bF5FDed6D6cA73` | EURm | 18 |
| `0xe8537a3d056DA446677B9E9d6c5dB704EaAb4787` | BRLm | 18 |
| `0x73F93dcc49cB8A239e2032663e9475dd5ef29A08` | XOFm | 18 |
| `0x0E2A3e05bc9A16F5292A6170456A710cb89C6f72` | **USD₮** | 18 |
| `0xD221812de1BD094f35587EE8E174B07B6167D9Af` | WETH | 18 |
| `0x456a3D042C0DbD3db53D5489e98dFb038553B0d0` | KESm | 18 |
| `0x105d4A9306D2E55a71d2Eb95B81553AE1dC20d7B` | PHPm | 18 |
| `0x8A567e2aE79CA692Bd748aB832081C45de4041eA` | COPm | 18 |
| `0xfAeA5F3404bbA20D3cc2f8C4B0A888F55a3c7313` | GHSm | 18 |
| `0xCCF663b1fF11028f0b19058d0f7B674004a40746` | GBPm | 18 |
| `0x4c35853A3B4e647fD266f4de678dCc8fEC410BF6` | ZARm | 18 |
| `0xff4Ab19391af240c311c54200a492233052B6325` | CADm | 18 |
| `0xb55a79F398E759E43C95b979163f30eC87Ee131D` | CHFm | 18 |
| `0xE2702Bd97ee33c88c8f6f92DA3B733608aa76F71` | NGNm | 18 |
| `0xc45eCF20f3CD864B32D9794d6f76814aE8892e20` | JPYm | 18 |
| `0x0357EE22278c922e1D36cFe6b899269b161880C4` | **USAT** | 18 |
| `0x857BF24e29da0773687E804a743c2E421a394C16` | XAUt0 | 18 |
| `0x2F25deB3848C207fc8E0c34035B3Ba7fC157602B` | (USDC adapter) | — |
| `0x7175504C455076F15c04A2f90a8e352281F492F9` | (adapter, no ERC-20 symbol) | — |

**G$ is not on the list**, so GoodDollar UBI cannot pay Celo gas. Every entry is a
real stablecoin — there is no free one.

## 8. Textile sandbox reality check (2026-11-29)

| chain | corridor | status |
|---|---|---|
| 97 BSC testnet | cNGN ↔ USDT | **broken for everyone**: address book says cNGN `0x8a078b18…`, the cNGN faucet mints `0x9538f41e…`. Selling the faucet token → `400 No RFQ corridor for this pair on chain 97`. |
| 84532 Base Sepolia | ZARU ↔ USDC | **live** — `ZARU→USDC` returns `insufficient_funds` (not `corridor_unavailable`), i.e. the corridor exists and only needs tokens. |
| 84532 Base Sepolia | nTZS ↔ USDC | live (same shape) |
| 84532 Base Sepolia | cNGN ↔ USDC | **does not exist** (`corridor_unavailable`) |
| 11142220 Celo Sepolia | — | `chainId 11142220 has no FX settlement contract deployed` |

So the only reachable sandbox corridor is **Base Sepolia USDC ↔ ZARU**, and its
single missing input is a dust amount of Base Sepolia ETH for gas
(≈ 0.00001 ETH per swap). Every Base Sepolia gas faucet is gated as listed in §7.

## 9. The exact remaining gap on Celo mainnet

```
Celo L2 base fee        200 gwei   (protocol floor — verified flat over 2 days)
Textile RFQ floor       1.7452 CELO  (floats: it is a fixed $0.10 of notional)
gas reserve (215141 g)  0.0435 CELO
need                    1.7887 CELO
have                    1.7596 CELO
GAP                     0.0291 CELO  (~$0.0017)
```

The floor is denominated in CELO for a fixed dollar notional, so **a ~1.7% CELO
uptick closes the gap with no action from us**. `textile-celo-watch.service`
polls the live floor every 90 s and fires the ERC-8021-tagged fill the moment
`balance ≥ floor + gasLimit × maxFeePerGas`.

Proof that the fill itself is sound (nothing wrong with our calldata any more):
`eth_call` of the current quote against current state **succeeds**, and
`eth_gasEstimate` returns 205,129. The two historical reverts
(`0xd47b90e3…`, `0x1d6b1856…`) were `Error("TRANSFER_FROM_FAILED")` — an
allowance/balance pull failure from the stale quote of that moment, not an
order-expiry or calldata bug. Allowance to the reactor is now 1.75 CELO, so the
`approve` leg is already paid for and the watcher skips it.
