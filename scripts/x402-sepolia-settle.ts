import 'dotenv/config';
import express from 'express';
import { x402ResourceServer } from '@x402/core/server';
import { ExactEvmScheme as SellerScheme } from '@x402/evm/exact/server';
import { paymentMiddleware } from '@x402/express';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import { ExactEvmScheme as BuyerScheme } from '@x402/evm/exact/client';
import { privateKeyToAccount } from 'viem/accounts';
import { createPublicClient, http } from 'viem';
import {
  ACTIVE_CHAIN_ID, ACTIVE_NETWORK_CAIP, ACTIVE_NETWORK_NAME, ACTIVE_RPC,
  WELLNESS_PATH, activePaymentTokens, configFrom, required,
} from '../src/config.js';
import { liveFacilitator, routes, amountFor, assetsFor } from '../src/integrations/x402.js';
import { verifyAttribution } from '../src/integrations/attribution.js';

/**
 * Celo Sepolia 上的 x402 真实结算演练（零成本）。
 * 起一个本地卖家服务 → 用买家客户端付 USDC → 本地 tagged 结算 → 验证 ERC-8021。
 *
 * 用法: STILLHERE_NETWORK=sepolia STILLHERE_MODE=live npx tsx scripts/x402-sepolia-settle.ts
 */
const config = configFrom(process.env);
const buyerKey = required(process.env.X402_BUYER_PRIVATE_KEY as `0x${string}` | undefined, 'X402_BUYER_PRIVATE_KEY');
const payTo = required(config.e.X402_PAY_TO, 'X402_PAY_TO');
const port = Number(process.env.X402_TEST_PORT ?? 3411);
const url = `http://127.0.0.1:${port}${WELLNESS_PATH}`;

console.log(JSON.stringify({
  network: ACTIVE_NETWORK_NAME,
  chainId: ACTIVE_CHAIN_ID,
  caip: ACTIVE_NETWORK_CAIP,
  rpc: ACTIVE_RPC,
  payTo,
  buyer: privateKeyToAccount(buyerKey).address,
  assets: assetsFor(WELLNESS_PATH).map(t => ({ symbol: t.name, address: t.address })),
  amount: amountFor(WELLNESS_PATH),
}, null, 2));

// --- 卖家：本地 tagged 结算（保证 ERC-8021 标签进 calldata）---
const facilitator = liveFacilitator(config);
const server = new x402ResourceServer(facilitator).register(ACTIVE_NETWORK_CAIP, new SellerScheme());
const app = express();
app.use(express.json());
app.post(WELLNESS_PATH, paymentMiddleware(routes(payTo, config.mode), server), (req, res) => {
  res.json({ receiptId: '00000000-0000-4000-8000-000000000001', mode: config.mode, action: 'wellness-ping', selfAgentId: '1215' });
});
const httpServer = app.listen(port);
await new Promise(r => httpServer.once('listening', r));
console.log(`\n[server] listening on ${port}`);

// --- 买家：自动 402 → 签名 → 重试 ---
const buyer = new x402Client().setSpendControls({
  maxAmountPerPayment: '$5',
  allowedAssets: assetsFor(WELLNESS_PATH).map(t => ({ network: ACTIVE_NETWORK_CAIP, asset: t.address, maxAmountPerPayment: amountFor(WELLNESS_PATH) })),
}).register(ACTIVE_NETWORK_CAIP, new BuyerScheme(privateKeyToAccount(buyerKey), { rpcUrl: ACTIVE_RPC }));

const payFetch = wrapFetchWithPayment(fetch, buyer);
console.log('[buyer] POST', url);
const res = await payFetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify({ eventId: 'sepolia-drill-1' }),
  signal: AbortSignal.timeout(120_000),
});
const body = await res.json().catch(() => ({}));
const payResp = res.headers.get('payment-response') ?? res.headers.get('x-payment-response');
console.log(`\n[result] HTTP ${res.status}`);
console.log('[body]', JSON.stringify(body));
console.log('[payment-response]', payResp);

let txHash: string | undefined;
if (payResp) {
  try {
    const decoded = JSON.parse(Buffer.from(payResp, 'base64').toString('utf8'));
    txHash = decoded.transaction ?? decoded.txHash;
    console.log('[decoded]', JSON.stringify(decoded));
  } catch {
    try { const d = JSON.parse(payResp); txHash = d.transaction ?? d.txHash; } catch { /* ignore */ }
  }
}

httpServer.close();

if (txHash && /^0x[0-9a-fA-F]{64}$/.test(txHash)) {
  const reader = createPublicClient({ transport: http(ACTIVE_RPC, { timeout: 20_000 }) });
  const receipt = await reader.waitForTransactionReceipt({ hash: txHash as `0x${string}`, timeout: 120_000 });
  const tags = await verifyAttribution(reader as never, txHash as `0x${string}`, config.codes);
  console.log(JSON.stringify({
    txHash, status: receipt.status, block: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(),
    attributionCodes: tags, explorer: `https://celo-sepolia.blockscout.com/tx/${txHash}`,
  }, null, 2));
} else {
  console.log('\n⚠ 未从响应头拿到链上 txHash');
}
process.exit(0);
