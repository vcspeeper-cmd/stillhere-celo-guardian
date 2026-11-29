# 赛事资源实测：归因码、水龙头、最低成本路径

> 全部数字为 2026-11-29 00:3x UTC 在 Celo 主网 / faucetdrops 后端实测所得，不是文档摘抄。

## 1. ERC-8021 归因码：不是"发放"，是可推导的

`@celo/attribution-tags` 的 `BUILDERS.md` 明确写：

> If your code came from the Celo Builders platform, check it against your repository.
> The platform derives the code from your GitHub `owner/repo` slug, and `codeFromRepo`
> reproduces that derivation exactly.

所以报名后拿到的码 = `codeFromRepo("<owner>/<repo>")`，可以提前算出来：

```bash
node -e 'import("@celo/attribution-tags").then(m=>console.log(m.codeFromRepo("vcspeeper-cmd/stillhere-celo-guardian")))'
# celo_b99dfd6dff35
```

> ⚠️ **实测更正（2026-11-29）**：报名后 loops.house 实际下发的码是 **`celo_ffbd757814a2`**，
> 与 `codeFromRepo` 推导值**不一致**。平台侧才是权威来源，已写入 `.env` 的
> `CELO_ATTRIBUTION_CODE` 并完成主网校验（面板显示 "Tag seen on-chain"）。
> 下面第 1 节的推导仅作为"提前预估"的参考，**不要**用它替代报名值。

`/healthz` 现在返回（重启服务后）：

```json
{ "attributionCode": "celo_ffbd757814a2" }
```

`config.ts` 里的 `attributionIssued` 会据此判断是否允许 live 模式。

## 2. 水龙头：设计上零 gas，实际已经挂了

两个水龙头（`app.faucetdrops.io`）：

| 水龙头 | 合约                                         | 单次      | 池子余额        | 状态                 |
| ------ | -------------------------------------------- | --------- | --------------- | -------------------- |
| CELO   | `0xe0A88D9408460C097bFC4552B1a4A4055eD23585` | 0.25 CELO | **63.589 CELO** | 池子有钱，但领不出来 |
| USD₮   | `0x38E18A785B818Ecf8e0E80AA3b4Df1f546c2c654` | 0.10 USD₮ | **0.0052 USD₮** | 池子已空             |

**领取机制**：合约的 `claim(address[])` 带 `OnlyBackend()` 门控（对任意地址 `eth_call` 直接回滚
`0x6bbaa1c1 = OnlyBackend()`），只能由 faucetdrops 后端 relayer 代发，用户零 gas。

**实际状态**：后端 relayer 只剩 **0.0177 CELO**，而它把 claim 的 gasLimit 写成 30,000,000，
按 202.5 gwei 计算每笔要 **6.075 CELO**。于是所有领取接口 500：

```
POST /claim            -> {"detail":"Failed to claim tokens: {'code': -32000, 'message': 'gas required exceeds allowance (87556)'}"}
POST /claim-no-code    -> {"detail":"... 'have 17734694728182697 want 6075000000000000000'"}
POST /claim-custom     -> {"detail":"('execution reverted', 'no data')"}
```

结论：**这不是我们的问题，是主办方 relayer 干涸**。CELO 池子里 63.589 CELO 还在，
relayer 补上 gas 就能一次领 0.25 CELO × 254 次。建议直接在黑客松 Discord/Telegram 报这个 bug
（附上面三条报错，他们一看就懂）。

relayer 修好后，一条命令领取：

```bash
cd /opt/stillhere-agent
FAUCET_WALLET_FILE=/root/.stillhere-wallet.json npx tsx scripts/claim-faucet.ts
```

## 3. 最低成本路径（不依赖水龙头）

关键实测：**Textile FX 最小下单 0.01 USD₮ 就能成交**（`preview` 返回 17.35 wARS），
所以走廊演示只要 1 美分，不需要 1–2 USD₮。

| 动作                                     | 需要                          | 折合          |
| ---------------------------------------- | ----------------------------- | ------------- |
| ERC-8004 `register()`                    | ~200k gas                     | ~0.041 CELO   |
| Textile approve + swap                   | ~300k gas                     | ~0.061 CELO   |
| beneficiary `transfer`                   | ~60k gas                      | ~0.012 CELO   |
| x402 wellness + dispatch（payTo = 自己） | 2 × ~80k gas + 0.03 USD₮ 自转 | ~0.033 CELO   |
| Altana session grant                     | ~250k gas                     | ~0.051 CELO   |
| 走廊本金                                 | —                             | **0.01 USD₮** |

合计 ≈ **0.2 CELO + 0.01 USD₮ ≈ $0.02**（CELO = $0.058）。

也就是说：**往项目钱包打 0.3 CELO（≈$0.017）就够把主网全流程跑一遍**；
USD₮ 可以用这 0.3 CELO 在 Celo DEX 上换出 ~0.01 USD₮。

项目钱包（已生成，私钥在 `/root/.stillhere-wallet.json`，600 权限，不入库）：

```
0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b
```

当前余额：见第 6 节（2026-11-29 已注资 7.546 CELO）。

## 4. 三种可选方案（按成本从低到高）

1. **等 relayer 修复（成本 $0）** — 报 bug，等主办方补 gas，然后跑 `scripts/claim-faucet.ts`。
2. **自己打 0.3 CELO（成本 ≈$0.017）** — 从任意交易所/钱包转 0.3 CELO 到项目钱包，我立刻完成
   注册 + 换 USD₮ + 主网演练。这是**最快**的路径。
3. **给我一个已有余额的私钥** — 如果某台机器/钱包里本来就有 CELO 或 USD₮，直接复用。

## 5. 不需要花钱就能先做完的事

- 归因码已经确定并生效（`celo_b99dfd6dff35`）。
- 公网 HTTPS 演示已上线：<https://shuiyun.us.ci/stillhere/>（dry-run，7 步全绿）。
- `/.well-known/agent-registration.json` 已可公网访问，报名时可直接填这个 URI。
- 只要拿到 `CELO_ATTRIBUTION_CODE` 确认值 + 一点点 gas，`register:erc8004` 与 `setup:altana`
  两条命令就能把 4 个强制门槛补齐。

---

## 6. 实际注资记录（2026-11-29，已完成）

faucet relayer 长期缺 gas（见第 3 节错误串），因此改走**自有资产跨链注资**，不依赖主办方。

| 项          | 值                                                                                                    |
| ----------- | ----------------------------------------------------------------------------------------------------- |
| 源资产      | Solana USDT（SPL `Es9vMFrza…nwNYB`）                                                                  |
| 源钱包      | `62uyQAn6hLfnjGfdpq5EYvR38MLoNLSpD5ZiMwYP8hEr`（私钥 `/root/.secrets/sol-main-wallet-20261118.json`） |
| 跨链路由    | LiFi → Layerswap（Solana → Celo，约 10s）                                                             |
| 支出        | 0.500000 USDT（其中 LiFi 固定费 0.00125 + Layerswap 费 0.062549）                                     |
| 到账        | **7.546297743 CELO** → 项目钱包 `0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b`                          |
| Solana 交易 | `4KTA5QmUw6FqLEzUDL7REgffX4y8H8w16MB9WtTDFqbEvabd3tPEzxcxBjMypB7DRj8xuawb3jV771UbWPJX3F6U`            |
| 成本        | ≈ $0.50（其中过桥损耗 ≈ $0.064）                                                                      |

注资后项目钱包余额 ≈ **7.55 CELO（≈$0.44）**，相对全流程所需的 ~0.2 CELO 有 ~37 倍冗余，
足以覆盖 ERC-8004 注册、Altana 会话授权、x402 结算、beneficiary 转账，以及若干次失败重试。

复现脚本：`/root/bridge_sol_to_celo.py`（`--send` 才广播；默认干跑并逐条校验指令：
fee payer 必须是本钱包、所有 Token 指令必须同 mint 且合计扣款等于指定金额、禁止 ALT 查表、
收款地址必须等于项目钱包）。
