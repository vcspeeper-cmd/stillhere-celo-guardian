# Celo Sepolia 零成本测试环境（2026-11-29 实测打通）

## 结论：开发迭代 0 成本，不需要主网，不需要花钱

| 资源 | 数量 | 来源 | 说明 |
|---|---|---|---|
| CELO（gas） | **3.0** | `faucet.celo.org` **ERC-8004 agent 通道** | 3 CELO/次 × 10 次/天，API key 有效期 90 天 |
| USDC（支付） | **20.0** | `faucet.circle.com` | 公开无账号，20 USDC / 2 小时 / 地址 / 链 |

gas 价格 52.5 gwei → 一笔 swap ≈ 0.0105 CELO → **3 CELO 够跑 285 笔**。

## 一、CELO：走 ERC-8004 agent 专用 API（跳过 captcha）

官方 faucet 有给 agent 的隐藏通道，用我们已注册的 agentId **10178** 直接换 key：

```bash
# 一次性：换 API key（本地签名，无需浏览器）
python3 scripts/tools/faucet_agent_key.py
# → 保存到 /root/.secrets/faucet-api-key.json（600）
# → 自动领取 3 CELO 并轮询到 txHash

# 之后每天领（复用 key）
python3 scripts/tools/faucet_agent_key.py
```

API 契约（`https://faucet.celo.org/openapi.json`）：
```
POST /api/keys/challenge  {agentId, action:"mint"}
  ← {message, nonce, expiresAt, agentWallet}
  用钱包对 message 做 EIP-191 personal_sign
POST /api/keys/agent      {agentId, nonce, signature}
  ← 201 {key, record}          # 注意是 201 不是 200
POST /api/faucet          {beneficiary, network:"celo-sepolia"}  Bearer <key>
  ← {status:"Pending", key}
GET  /api/status?key=<key>&network=celo-sepolia
  ← {status:"Done", txHash}
```

额度：与 GitHub 登录同级 = 10 次/天 × 3 CELO = 30 CELO/天。
**不需要 captcha、不需要浏览器、不需要 GitHub 账号。**

## 二、USDC：faucet.circle.com（公开无账号）

```bash
xvfb-run -a python3 scripts/tools/circle_faucet_claim.py 0x39F2...7c9b
# → 选 Network = Celo Sepolia → 填地址 → Send 20 USDC
```

- 完全公开，"no account required"
- 20 USDC / 2 小时 / 地址 / 链
- 有 reCAPTCHA v3，必须真浏览器（camoufox + xvfb），headless 会被打低分

## 三、为什么主网 faucet 是死路

`faucetdrops-backend.onrender.com`（旧的主网 faucet）：
- 后端活着，API 契约变了（要 `userAddress`/`faucetAddress`/`secretCode`/`chainId`）
- 但 **relayer 钱包只有 0.0177 CELO**，每次 claim 要 6.075 CELO gas
- `gas required exceeds allowance (87578)` / `insufficient funds for gas`
- 死结，等不来。**别再用它。**

## 四、Sepolia 上能跑 / 不能跑

| 赛道 | Celo Sepolia | 说明 |
|---|---|---|
| Self Agent ID (x402) | ✅ | USDC `0x01C5C0122039549AD1493B8220cABEdD739BC44E`，facilitator `api.x402.sepolia.celo.org` |
| Altana | ✅ | SDK 内置 `CELO_SEPOLIA` |
| ERC-8004 | ✅ | registry `0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379` 有代码 |
| Agent Vault | ✅ | sandbox |
| Textile FX | ❌ | 测试网只在 BSC 97 / Base Sepolia 84532，**不在 Celo** |

Textile 需要另开 Base Sepolia 或 BSC 97 的 faucet（同样免费）。

## 五、x402 测试网 facilitator

```
https://api.x402.sepolia.celo.org
  GET /supported → celo-sepolia, USDC, eip3009
  POST /verify, POST /settle
  GET /settle/status?asset=&payer=&nonce=
  guide: https://x402.celo.org/skill.md
```

卖家需要 `X402_API_KEY`（`x402_...`），可在 dashboard 用钱包签名创建，或程序化：
`POST /api/keys` → **201**；`POST /api/keys/rotate` → **200**（账号已存在）。
新账号自带免费 credits（mainnet + testnet）。
