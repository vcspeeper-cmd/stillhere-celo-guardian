/**
 * StillHere — 主网 Textile FX 兑换 + 受益人付款（仅链上产品交易部分）
 *
 * 前置：agent 钱包已有 USDT（由 scripts/textile_live.ts 的 Uniswap 步骤换得）。
 *
 * 用法: npx tsx scripts/textile_only.ts go
 *
 * 步骤:
 *   3. Textile 固价 RFQ（TakerControl 签名，无需 partner key）
 *   4. approve USDT -> LimitOrderReactor   [ERC-8021 标签]
 *   5. 执行 Textile swap                    [ERC-8021 标签]
 *   6. 向 Textile 回报 txHash
 *   7. wARS -> 独立受益人钱包                [ERC-8021 标签]
 */
import fs from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  http,
  erc20Abi,
  formatUnits,
  formatEther,
  isAddressEqual,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { celo } from "viem/chains";

import {
  Textile,
  textileSwap,
  textileApproval,
  beneficiaryTransfer,
} from "../src/integrations/textile.js";
import {
  createTaggedWalletClient,
  verifyAttribution,
} from "../src/integrations/attribution.js";
import { corridors, CONTRACTS, USDT, MAINNET_RPC } from "../src/config.js";

const CODE = process.env.CELO_ATTRIBUTION_CODE || "celo_ffbd757814a2";
const CODES = [CODE] as const;
const CORRIDOR = (process.env.CORRIDOR || "wARS") as keyof typeof corridors;
const mode = process.argv[2] || "dry";

/**
 * Textile /rfq/request 的硬性下限，来自真实 400 响应：
 *   "sellAmount is below the RFQ minimum (1000000 atomic units)"
 * 低于它 Textile 直接拒绝 —— 花钱之前必须先校验，否则只会白白烧 gas。
 */
const RFQ_MIN_SELL_USDT = 1_000_000n;

const { privateKey } = JSON.parse(
  fs.readFileSync("/root/.stillhere-wallet.json", "utf8")
);
const beneficiary = JSON.parse(
  fs.readFileSync("/root/.stillhere-beneficiary.json", "utf8")
).address as `0x${string}`;

const account = privateKeyToAccount(privateKey as `0x${string}`);
const pub = createPublicClient({
  chain: celo,
  transport: http(MAINNET_RPC, { timeout: 20_000 }),
});
const plain = createWalletClient({
  account,
  chain: celo,
  transport: http(MAINNET_RPC, { timeout: 20_000 }),
});
const tagged = createTaggedWalletClient(
  privateKey as `0x${string}`,
  MAINNET_RPC,
  "mainnet",
  CODES
);

const log = (...a: unknown[]) => console.log(...a);
const step = (n: string, m: string) => console.log(`\n=== [${n}] ${m} ===`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function usdtBalance(): Promise<bigint> {
  return (await pub.readContract({
    address: USDT,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account.address],
  })) as bigint;
}

async function main() {
  step("0", "环境");
  const usdt = await usdtBalance();
  log("agent       =", account.address);
  log(
    "beneficiary =",
    beneficiary,
    isAddressEqual(beneficiary, account.address)
      ? "!! SAME AS AGENT"
      : "(independent)"
  );
  log(
    "CELO        =",
    formatEther(await pub.getBalance({ address: account.address }))
  );
  log("USDT        =", formatUnits(usdt, 6));
  log("tag code    =", CODE);

  // ---- 前置校验：余额必须够 Textile 的 RFQ 下限，否则不花一分 gas ----
  if (usdt < RFQ_MIN_SELL_USDT) {
    log("");
    log(
      `!! 前置校验失败：USDT 余额 ${formatUnits(
        usdt,
        6
      )} < Textile RFQ 下限 ${formatUnits(RFQ_MIN_SELL_USDT, 6)}`
    );
    log(
      '   Textile /rfq/request 会直接返回 400 "sellAmount is below the RFQ minimum".'
    );
    log("   先跑 scripts/textile_live.ts 把 CELO 换成 USDT，凑够下限再回来。");
    return;
  }

  // ---- 3. Textile 固价 RFQ（带重试，规避 RPC 余额滞后）----
  step("3", `Textile RFQ ${formatUnits(usdt, 6)} USDT -> ${CORRIDOR}`);
  const textile = new Textile();
  let quote: Awaited<ReturnType<Textile["requestFirmQuote"]>> | undefined;
  for (let i = 1; i <= 6; i++) {
    try {
      quote = await textile.requestFirmQuote(
        CORRIDOR,
        usdt,
        account.address,
        (typed: any) => tagged.signTypedData(typed as any),
        () => {}
      );
      break;
    } catch (e: any) {
      log(
        `rfq attempt ${i}: ${String(e.shortMessage || e.message).slice(0, 140)}`
      );
      if (i === 6) {
        log("放弃");
        return;
      }
      await sleep(8000);
    }
  }
  if (!quote) return;
  const q = quote;
  log("rfqId      =", q.rfqId);
  log("takerPays  =", q.quote.takerPays, "USDT atomic");
  log(
    "buyAmount  =",
    formatUnits(BigInt(q.quote.buyAmount), corridors[CORRIDOR].decimals),
    CORRIDOR
  );
  log("reactor    =", q.quote.reactor);
  log("swapTo     =", q.transactions.swap.to);
  log("expiresAt  =", q.quote.expiresAt);

  if (mode !== "go") {
    log("\n(dry) 到此为止");
    return;
  }

  // ---- 4. approve USDT -> reactor ----
  const allowance = (await pub.readContract({
    address: USDT,
    abi: erc20Abi,
    functionName: "allowance",
    args: [account.address, CONTRACTS.reactor],
  })) as bigint;
  if (allowance < BigInt(q.quote.takerPays)) {
    if (allowance > 0n) {
      step("4a", "reset allowance -> 0");
      const h0 = await tagged.writeContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "approve",
        args: [CONTRACTS.reactor, 0n],
      } as any);
      const r0 = await pub.waitForTransactionReceipt({
        hash: h0 as any,
        timeout: 90_000,
      });
      log("reset tx  =", h0, "status", r0.status);
    }
    step("4", "approve USDT -> LimitOrderReactor [tagged]");
    const ap = textileApproval(q);
    const h = await tagged.writeContract({
      address: ap.to,
      abi: erc20Abi,
      functionName: "approve",
      args: [CONTRACTS.reactor, BigInt(q.quote.takerPays)],
    } as any);
    const rc = await pub.waitForTransactionReceipt({
      hash: h as any,
      timeout: 90_000,
    });
    log("approve tx=", h, "status", rc.status);
  } else log("allowance 已足够");

  // ---- 5. swap ----
  step("5", "执行 Textile swap [tagged]");
  const swap = textileSwap(q, CODES);
  const sh = await tagged.sendTransaction({
    to: swap.to,
    data: swap.data,
    value: 0n,
  } as any);
  const src = await pub.waitForTransactionReceipt({
    hash: sh as any,
    timeout: 150_000,
  });
  log(
    "swap tx   =",
    sh,
    "status",
    src.status,
    "block",
    src.blockNumber,
    "gas",
    src.gasUsed
  );

  // ---- 5b. 链上校验 ERC-8021 标签（swap 已上链，付款前必须确认标签可验证）----
  step("5b", "链上校验 swap 的 ERC-8021 标签");
  try {
    const codes = await verifyAttribution(pub as any, sh as any, CODES);
    log("verifyTx   =", JSON.stringify(codes));
  } catch (e: any) {
    // 标签校验失败时必须停下：否则会出现「钱换出去了但无法归因」的坏状态
    log(
      "!! 标签校验失败，停止付款：",
      String(e.shortMessage || e.message).slice(0, 160)
    );
    return;
  }

  // ---- 6. 回报 ----
  step("6", "向 Textile 回报 txHash");
  try {
    await textile.submit(q, sh as any);
    log("rfqSubmit = reported");
  } catch (e: any) {
    log("rfqSubmit = unconfirmed:", String(e.message).slice(0, 120));
  }

  // ---- 7. 受益人付款 ----
  const token = corridors[CORRIDOR].address;
  const dec = corridors[CORRIDOR].decimals;
  let bal = 0n;
  for (let i = 0; i < 6; i++) {
    bal = (await pub.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account.address],
    })) as bigint;
    if (bal > 0n) break;
    await sleep(6000);
  }
  log(`\n${CORRIDOR} 余额 =`, formatUnits(bal, dec));
  if (bal > 0n) {
    step("7", `把 ${formatUnits(bal, dec)} ${CORRIDOR} 付给受益人 [tagged]`);
    const pay = beneficiaryTransfer(CORRIDOR, bal, beneficiary);
    const ph = await tagged.sendTransaction({
      to: pay.to,
      data: pay.data,
      value: 0n,
    } as any);
    const prc = await pub.waitForTransactionReceipt({
      hash: ph as any,
      timeout: 150_000,
    });
    log("payout tx =", ph, "status", prc.status, "block", prc.blockNumber);
    const bbal = (await pub.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [beneficiary],
    })) as bigint;
    log(`受益人 ${CORRIDOR} 余额 =`, formatUnits(bbal, dec));
    log("\n=== 证据 ===");
    log(
      JSON.stringify(
        { rfqId: q.rfqId, approveTx: "see above", swapTx: sh, payoutTx: ph },
        null,
        2
      )
    );
  }
}

main().catch((e) => {
  console.error("FATAL", e?.shortMessage || e?.message || e);
  process.exit(1);
});
