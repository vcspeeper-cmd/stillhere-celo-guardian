/**
 * StillHere — 真实 Celo 主网 Textile FX 兑换 + 受益人付款
 *
 * 用法:
 *   npx tsx scripts/textile_live.ts dry     # 只报价，不发交易
 *   npx tsx scripts/textile_live.ts go      # 全流程上链
 *
 * 流程:
 *   1. wrap CELO -> WCELO（不发标签，非产品交易）
 *   2. Uniswap V3 WCELO -> USDT（不发标签）
 *   3. Textile 固价 RFQ（TakerControl 签名，无需 partner key）
 *   4. approve USDT -> LimitOrderReactor   [ERC-8021 标签]
 *   5. 执行 Textile swap                    [ERC-8021 标签]
 *   6. 把 txHash 回报给 Textile
 *   7. wARS -> 独立受益人钱包                [ERC-8021 标签]
 */
import fs from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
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
import { createTaggedWalletClient } from "../src/integrations/attribution.js";
import { corridors, CONTRACTS, USDT, MAINNET_RPC } from "../src/config.js";

const CODE = process.env.CELO_ATTRIBUTION_CODE || "celo_ffbd757814a2";
const CODES = [CODE] as const;

const SWAP_ROUTER = "0x5615CDAb10dc425a742d643d949a7F474C01abc4" as const;
const WCELO = "0x471EcE3750Da237f93B8E339c536989b8978a438" as const;
const POOL_FEE = 500; // 0.05% USDT/WCELO 池
const WRAP_CELO = 6_800_000_000_000_000_000n; // 6.8 CELO
/**
 * Textile RFQ 的硬性下限：sellAmount >= 1_000_000 atomic units（= 1.00 USDT，6 位小数）。
 * 这个数字来自 /rfq/request 的真实 400 响应：
 *   "sellAmount is below the RFQ minimum (1000000 atomic units)"
 * 低于它 Textile 直接拒绝，所以脚本在花钱前必须先做前置校验。
 */
const RFQ_MIN_SELL_USDT = 1_000_000n;
const SELL_USDT = RFQ_MIN_SELL_USDT; // 1.00 USDT
const CORRIDOR = (process.env.CORRIDOR || "wARS") as keyof typeof corridors;

const mode = process.argv[2] || "dry";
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

const ROUTER_ABI = parseAbi([
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)",
]);
const WCELO_ABI = parseAbi([
  "function deposit() payable",
  "function balanceOf(address) view returns (uint256)",
]);

const log = (...a: unknown[]) => console.log(...a);
const step = (n: string, m: string) => console.log(`\n=== [${n}] ${m} ===`);

async function main() {
  step("0", "环境");
  const nativeBal = await pub.getBalance({ address: account.address });
  const usdtBal = await pub.readContract({
    address: USDT,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account.address],
  });
  const wceloBal = await pub.readContract({
    address: WCELO,
    abi: WCELO_ABI,
    functionName: "balanceOf",
    args: [account.address],
  });
  log("agent       =", account.address);
  log(
    "beneficiary =",
    beneficiary,
    isAddressEqual(beneficiary, account.address)
      ? "!! SAME AS AGENT"
      : "(independent)"
  );
  log("CELO        =", formatEther(nativeBal));
  log("WCELO       =", formatEther(wceloBal));
  log("USDT        =", formatUnits(usdtBal, 6));
  log("tag code    =", CODE);

  // ---- 1. WCELO(=CELO 原生 ERC-20) approve 给路由 ----
  const amountIn = WRAP_CELO;
  const wceloAllowance = (await pub.readContract({
    address: WCELO,
    abi: erc20Abi,
    functionName: "allowance",
    args: [account.address, SWAP_ROUTER],
  })) as bigint;
  if (wceloAllowance < amountIn) {
    step("1", "approve WCELO -> Uniswap SwapRouter02");
    if (mode === "go") {
      const h = await plain.writeContract({
        address: WCELO,
        abi: erc20Abi,
        functionName: "approve",
        args: [SWAP_ROUTER, amountIn],
      });
      const rc = await pub.waitForTransactionReceipt({
        hash: h,
        timeout: 90_000,
      });
      log("approve tx =", h, "status", rc.status);
    } else log("(dry) skip");
  } else log("WCELO allowance 已足够");

  // ---- 2. Uniswap 报价 ----
  step("2", `Uniswap V3 WCELO -> USDT (fee ${POOL_FEE})`);
  let quoted = 0n;
  try {
    const sim = await pub.simulateContract({
      address: SWAP_ROUTER,
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: WCELO,
          tokenOut: USDT,
          fee: POOL_FEE,
          recipient: account.address,
          amountIn,
          amountOutMinimum: 0n,
          sqrtPriceLimitX96: 0n,
        },
      ],
      account: account.address,
    });
    quoted = sim.result as bigint;
    log(`${formatEther(amountIn)} WCELO -> ${formatUnits(quoted, 6)} USDT`);
  } catch (e: any) {
    log("quote failed:", String(e.shortMessage || e.message).slice(0, 160));
    log("先跑 wrap 再报价");
    return;
  }
  if (quoted < SELL_USDT) {
    log(
      `!! 报价 ${formatUnits(quoted, 6)} USDT < Textile RFQ 下限 ${formatUnits(
        RFQ_MIN_SELL_USDT,
        6
      )} USDT，终止（不花任何 gas）`
    );
    log(
      `   原因：Textile /rfq/request 对 sellAmount < ${RFQ_MIN_SELL_USDT} atomic units ` +
        `直接返回 400 "sellAmount is below the RFQ minimum"。`
    );
    log(
      `   需要约 ${
        Number(RFQ_MIN_SELL_USDT) / Math.max(Number(quoted), 1)
      } 倍的 CELO 才能凑够下限。`
    );
    return;
  }

  if (mode === "go" && usdtBal < SELL_USDT + 100_000n) {
    step("2b", "执行 Uniswap 兑换");
    const minOut = (quoted * 97n) / 100n;
    const h = await plain.writeContract({
      address: SWAP_ROUTER,
      abi: ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn: WCELO,
          tokenOut: USDT,
          fee: POOL_FEE,
          recipient: account.address,
          amountIn,
          amountOutMinimum: minOut,
          sqrtPriceLimitX96: 0n,
        },
      ],
    });
    const rc = await pub.waitForTransactionReceipt({
      hash: h,
      timeout: 120_000,
    });
    const after = await pub.readContract({
      address: USDT,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [account.address],
    });
    log(
      "swap tx  =",
      h,
      "status",
      rc.status,
      "USDT now",
      formatUnits(after, 6)
    );
  }

  // ---- 3. Textile 固价 RFQ ----
  step("3", `Textile RFQ ${formatUnits(SELL_USDT, 6)} USDT -> ${CORRIDOR}`);
  const textile = new Textile();
  const claims: Record<string, string> = {};
  const quote = await textile.requestFirmQuote(
    CORRIDOR,
    SELL_USDT,
    account.address,
    (typed: any) => tagged.signTypedData(typed as any),
    (id, tok) => {
      claims[id] = tok;
    }
  );
  log("rfqId      =", quote.rfqId);
  log("takerPays  =", quote.quote.takerPays, "(USDT atomic)");
  log(
    "buyAmount  =",
    formatUnits(BigInt(quote.quote.buyAmount), corridors[CORRIDOR].decimals),
    CORRIDOR
  );
  log("reactor    =", quote.quote.reactor);
  log("expiresAt  =", quote.quote.expiresAt);

  if (mode !== "go") {
    log("\n(dry) 到此为止，未发交易");
    return;
  }

  // ---- 4. approve ----
  const allowance = (await pub.readContract({
    address: USDT,
    abi: erc20Abi,
    functionName: "allowance",
    args: [account.address, CONTRACTS.reactor],
  })) as bigint;
  if (allowance < BigInt(quote.quote.takerPays)) {
    if (allowance > 0n) {
      step("4a", "reset allowance -> 0");
      const r = await tagged.writeContract({
        address: USDT,
        abi: erc20Abi,
        functionName: "approve",
        args: [CONTRACTS.reactor, 0n],
      } as any);
      log("reset tx  =", r);
    }
    step("4", "approve USDT -> reactor");
    const ap = textileApproval(quote);
    const h = await tagged.writeContract({
      address: ap.to,
      abi: erc20Abi,
      functionName: "approve",
      args: [CONTRACTS.reactor, BigInt(quote.quote.takerPays)],
    } as any);
    const rc = await pub.waitForTransactionReceipt({
      hash: h as any,
      timeout: 90_000,
    });
    log("approve tx=", h, "status", rc.status);
  } else log("allowance 已足够");

  // ---- 5. swap ----
  step("5", "执行 Textile swap");
  const swap = textileSwap(quote, CODES);
  const sh = await tagged.sendTransaction({
    to: swap.to,
    data: swap.data,
    value: 0n,
  } as any);
  const src = await pub.waitForTransactionReceipt({
    hash: sh as any,
    timeout: 120_000,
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

  // ---- 6. 回报 Textile ----
  step("6", "向 Textile 回报 txHash");
  try {
    await textile.submit(quote, sh as any);
    log("rfqSubmit = reported");
  } catch (e: any) {
    log("rfqSubmit = unconfirmed:", String(e.message).slice(0, 100));
  }

  // ---- 7. 受益人付款 ----
  const token = corridors[CORRIDOR].address;
  const bal = (await pub.readContract({
    address: token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account.address],
  })) as bigint;
  log(`\n${CORRIDOR} 余额 =`, formatUnits(bal, corridors[CORRIDOR].decimals));
  if (bal > 0n) {
    step(
      "7",
      `把 ${formatUnits(
        bal,
        corridors[CORRIDOR].decimals
      )} ${CORRIDOR} 付给受益人`
    );
    const pay = beneficiaryTransfer(CORRIDOR, bal, beneficiary);
    const ph = await tagged.sendTransaction({
      to: pay.to,
      data: pay.data,
      value: 0n,
    } as any);
    const prc = await pub.waitForTransactionReceipt({
      hash: ph as any,
      timeout: 120_000,
    });
    log("payout tx =", ph, "status", prc.status, "block", prc.blockNumber);
    const bbal = (await pub.readContract({
      address: token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [beneficiary],
    })) as bigint;
    log(
      `受益人 ${CORRIDOR} 余额 =`,
      formatUnits(bbal, corridors[CORRIDOR].decimals)
    );
  }

  log("\n=== 汇总 ===");
  log(
    JSON.stringify(
      { rfqId: quote.rfqId, swapTx: sh, payoutTx: "see above" },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error("FATAL", e?.shortMessage || e?.message || e);
  process.exit(1);
});
