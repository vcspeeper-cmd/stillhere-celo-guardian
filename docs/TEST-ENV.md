# 官方测试环境清单（2026-11-29 实测）

> 结论：**五个赞助方全部提供免费测试环境，开发迭代 0 成本。不需要自建 fork。**
> 下面每一条都是实测过的（HTTP 状态码 / 链上 eth_getCode / 文档原文），不是猜的。

---

## 0. 一句话总表

| 赞助方 | 官方测试环境 | 免费？ | 实测证据 |
|---|---|---|---|
| **Self Agent ID** | Celo Sepolia `11142220`，合约 `0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379`，用 **mock passport** | ✅ | `eth_getCode` 返回完整 proxy 字节码 |
| **x402 (Celo)** | Testnet facilitator `https://api.x402.sepolia.celo.org`，USDC `0x01C5C0122039549AD1493B8220cABEdD739BC44E` | ✅ 有免费额度 | `GET /supported` → 200，`network: celo-sepolia` |
| **Altana** | SDK 内置 `CELO_SEPOLIA` / `BASE_SEPOLIA` / `BNB_TESTNET` 三个测试网常量 | ✅ | 官方 setup 文档原文列出 |
| **Textile FX** | BSC testnet `97`（cNGN↔USDT）或 Base Sepolia `84532`（ZARU/nTZS↔USDC），**test key 立即生效** | ✅ | testnet.html 原文 |
| **Agent Vault** | 沙箱返回 mock 卡号（如 `av_card_1_number_u7x2k`） | ✅ | 官方文档原文 |
| **ERC-8004** | Celo Sepolia registry `0x8004A818BFB912233c491871b3d84c89A494BD9e`（代码里已内置） | ✅ | 已在 `config.ts` |

---

## 1. Self Agent ID —— Celo Sepolia + mock passport

文档：<https://docs.self.xyz/docs/agent-id/overview/>

原文要点：
- **"Quickstart: register a testnet agent in about 5 minutes with the SDK, the CLI or Postman."**
- Celo Sepolia `testnet` · chainId `11142220` · 注册表 `0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379` · **Mock passports only**
- 主网每人上限 10 个 agent；**Sepolia 不设上限**
- 主网只认真护照，Sepolia 只认 mock 护照（"A real passport fails on Celo Sepolia with `InvalidIdentityCommitmentRoot`"）
- RPC：`https://forno.celo-sepolia.celo-testnet.org`

**对我们意味着**：Self 赛道的注册、签名、replay cache、x402 支付鉴权，全部可以在 Sepolia 免费测通，且不限次数。

---

## 2. x402 on Celo —— Sepolia facilitator + 免费额度

文档：<https://x402.celo.org/skill.md>

原文要点：
- Mainnet facilitator：`https://api.x402.celo.org`
- **Testnet facilitator：`https://api.x402.sepolia.celo.org`**
- 计费：每次结算收 gas 成本 + 0.3%，从预付费余额扣
- **"free credits are spent first, one settlement each"** —— 有免费额度
- 无 USD 价格的资产（wARS/wMXN/wPEN/wCLP）只收 gas

实测：`GET https://api.x402.sepolia.celo.org/supported` → `200`，`network: celo-sepolia`，默认资产 USDC `0x01C5C0122039549AD1493B8220cABEdD739BC44E`。

**对我们意味着**：x402 的 402→签名→结算全链路可以在 Sepolia 免费跑，不必在主网自转账。

---

## 3. Altana —— SDK 内置三个测试网

文档：<https://docs.altana.network/sdk/setup>

原文：
```js
const client = createClient({ chains: [BNB] });
// or ETHEREUM, CELO, BNB_TESTNET, CELO_SEPOLIA, BASE_SEPOLIA
```

| 常量 | 链 | chainId | 测试币 |
|---|---|---|---|
| `CELO` | Celo | 42220 | CELO |
| `CELO_SEPOLIA` | Celo Sepolia | 11142220 | 测试 CELO |
| `BNB_TESTNET` | BSC testnet | 97 | 测试 BNB |
| `BASE_SEPOLIA` | Base Sepolia | 84532 | 测试 ETH |

**对我们意味着**：`grantSession` / `execute` / `revokeSession` 全部可以在 `CELO_SEPOLIA` 上免费测，包括 session 额度、allowlist、过期、撤销。

---

## 4. Textile FX —— 两个测试网，test key 立即生效

文档：<https://fx-docs.textilecredit.com/testnet.html>、<https://fx-docs.textilecredit.com/api/how-to-get-an-api-key.html>

原文要点：
- **"Textile FX runs a sandbox on two testnets so you can wire up an integration, place real swaps and limit orders, and watch fills settle without touching mainnet funds."**
- BNB Smart Chain testnet `97`：cNGN ↔ USDT，taker fee 5 bps
- Base Sepolia `84532`：ZARU ↔ USDC、nTZS ↔ USDC，taker fee 5 bps
- **"The RFQ size floor on both testnets is about $0.01 of notional … so faucet-sized quotes work."**
- **"Test keys work right away. Live keys need a short access request first."**
- API key 创建方式：`app.textilecredit.com/s/swap` 连钱包 → 点地址 → API keys → **Sign in with wallet**（不花 gas、不发交易）→ **Create test key**

**对我们意味着**：换汇那一段（approve → swap → 收款）可以在 BSC testnet / Base Sepolia 上真跑，test key 免费、额度 $0.01 起。

⚠️ **注意**：Textile 测试网**不在 Celo 上**。所以代码必须支持多链（chainId + token 地址可配置），不能像现在这样把 `CHAIN_ID = 42220` 写死。

---

## 5. Agent Vault —— 沙箱 mock 卡号

文档：<https://docs.agentvault.io/>

原文："Your agent receives mock tokens instead, such as `av_card_1_number_u7x2k`."

**对我们意味着**：登录、结账、取卡号的全流程可以在沙箱里跑，不会碰到真卡。

---

## 6. 于是成本模型变成这样

| 阶段 | 环境 | 成本 |
|---|---|---|
| 单元测试 / 逻辑 | dry-run | 0 |
| Self 赛道 | Celo Sepolia + mock passport | **0** |
| x402 赛道 | Sepolia facilitator + 免费额度 | **0** |
| Altana 赛道 | `CELO_SEPOLIA` | **0** |
| Textile 走廊 | BSC testnet / Base Sepolia + test key | **0** |
| AgentVault | 官方沙箱 mock token | **0** |
| **主网验收** | Celo mainnet | ≈ $0.0065，**只跑 1 次** |

**开发迭代永远不花钱。** 之前提的「自建 anvil fork」是多余的 —— 官方给的环境比 fork 更真。

---

## 7. 由此产生的真实开发任务

1. **多链化**：`CHAIN_ID` / `USDT` / `corridors` 从配置读，支持 `42220 / 11142220 / 97 / 84532`
2. **测试网开关**：`STILLHERE_NETWORK=sepolia|bsc-testnet|base-sepolia|mainnet`
3. **Textile test key**：去 `app.textilecredit.com/s/swap` 连钱包创建（免费）
4. **x402 Sepolia key**：去 `x402.celo.org` 领免费额度
5. **Self mock passport**：按 Quickstart 注册一个 testnet agent
6. 15 个用例在测试网上全绿 → 主网跑 1 次验收

---

## 8. 待办：需要人工/钱包操作的三件事

| 事项 | 在哪做 | 需要什么 |
|---|---|---|
| Textile test API key | `app.textilecredit.com/s/swap` | 连一个 EVM 钱包签名（免费） |
| x402 Sepolia 免费额度 key | `x402.celo.org` | 连钱包 + 领 credit |
| Celo Sepolia 测试 CELO | Celo Sepolia faucet | 项目钱包地址 |

这三件都可以用浏览器自动化（vcpbrowser）完成，钱包我们已经有。
