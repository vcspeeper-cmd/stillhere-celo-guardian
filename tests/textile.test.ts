import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeFunctionData } from 'viem';
import {
  Textile, REQUEST_TIMEOUT_MS, reactorAbi,
  textileSwap, textileApproval, beneficiaryTransfer,
} from '../src/integrations/textile.js';
import { fromDataSuffix } from '../src/integrations/attribution.js';
import { corridors, CONTRACTS, CHAIN_ID, USDT } from '../src/config.js';

const TAKER = '0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b' as const;
const CODES = ['celo_ffbd757814a2'] as const;

/** 构造一个记录请求并按路径返回预设响应的假 fetch */
function fakeFetch(routes: Record<string, unknown>) {
  const calls: { url: string; body: any; headers: Record<string, string> }[] = [];
  const impl = (async (url: string, init: any) => {
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ url: String(url), body, headers: init?.headers ?? {} });
    const key = Object.keys(routes).find(k => String(url).endsWith(k));
    if (!key) return new Response('not found', { status: 404 });
    const payload: any = routes[key];
    const status = payload?.__status ?? 200;
    const data = { ...payload };
    delete data.__status;
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const previewBody = {
  data: {
    status: 'preview', sellAmount: '300000', buyAmount: '520328912558873786744',
    feeAmount: '0', takerPays: '300000', rateRay: '576445000000000000000682',
    availableSellAmount: '44000311497',
  },
};

/** 真实的 execute((bytes,bytes)) 编码，textileSwap 会用 decodeFunctionData 校验 */
const realSwapData = encodeFunctionData({
  abi: reactorAbi,
  functionName: 'execute',
  args: [{ order: '0xdeadbeef', sig: '0xcafe' }],
});

const approveData = (amount: bigint) =>
  encodeFunctionData({ abi: [{ name: 'approve', type: 'function', stateMutability: 'nonpayable',
    inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }] }] as const,
    functionName: 'approve', args: [CONTRACTS.reactor, amount] });

const quotedBody = {
  data: {
    status: 'quoted',
    rfqId: 'rfq_test_1',
    claimToken: 'claim_abc',
    quote: {
      reactor: CONTRACTS.reactor, taker: TAKER, takerPays: '300000',
      buyAmount: '520328912558873786744', feeAmount: '0',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      orderDeadline: new Date(Date.now() + 60_000).toISOString(),
    },
    transactions: {
      approval: { to: USDT, value: '0', chainId: CHAIN_ID, data: approveData(300_000n) },
      swap: { to: CONTRACTS.reactor, value: '0', chainId: CHAIN_ID, data: realSwapData },
    },
  },
};

test('Textile.previewCorridorQuote hits /rfq/preview and parses the live shape', async () => {
  const { impl, calls } = fakeFetch({ '/rfq/preview': previewBody });
  const t = new Textile(impl);
  const r = await t.previewCorridorQuote('wARS', 300_000n);
  assert.equal(r.status, 'preview');
  assert.equal((r as any).buyAmount, '520328912558873786744');
  assert.equal(calls.length, 1);
  const c = calls[0]!;
  assert.equal(c.body.chainId, CHAIN_ID);
  assert.equal(c.body.sellToken, USDT);
  assert.equal(c.body.buyToken, corridors.wARS.address);
  assert.equal(c.body.sellAmount, '300000');
});

test('Textile.requestFirmQuote signs TakerControl when no partner key is configured', async () => {
  const { impl, calls } = fakeFetch({ '/rfq/request': quotedBody });
  const t = new Textile(impl); // 无 key → 必须走 takerProof
  const saved: Record<string, string> = {};
  let signedDomain: any;
  const q = await t.requestFirmQuote(
    'wARS', 300_000n, TAKER,
    async (typed: any) => { signedDomain = typed.domain; return ('0x' + '11'.repeat(65)) as `0x${string}`; },
    (id, tok) => { saved[id] = tok; },
  );
  assert.equal(q.rfqId, 'rfq_test_1');
  assert.equal(saved.rfq_test_1, 'claim_abc');
  const c = calls[0]!;
  assert.ok(c.body.takerProof?.signature, 'takerProof signature must be present');
  assert.equal(c.body.taker, TAKER);
  assert.equal(signedDomain.name, 'Textile Taker Control');
  assert.equal(signedDomain.chainId, CHAIN_ID);
  assert.equal(c.headers.authorization, undefined, 'no partner key → no bearer header');
});

test('Textile.requestFirmQuote sends the partner bearer header when a key exists', async () => {
  const { impl, calls } = fakeFetch({ '/rfq/request': quotedBody });
  const t = new Textile(impl, 'partner-key-123');
  await t.requestFirmQuote('wARS', 300_000n, TAKER, async () => '0x' as any, () => {});
  const c = calls[0]!;
  assert.equal(c.headers.authorization, 'Bearer partner-key-123');
  assert.equal(c.body.takerProof, undefined);
});

test('Textile.requestFirmQuote rejects a quote whose reactor is not ours', async () => {
  const bad = JSON.parse(JSON.stringify(quotedBody));
  bad.data.quote.reactor = '0x' + 'ab'.repeat(20);
  const { impl } = fakeFetch({ '/rfq/request': bad });
  const t = new Textile(impl);
  await assert.rejects(
    () => t.requestFirmQuote('wARS', 300_000n, TAKER, async () => '0x' as any, () => {}),
    /taker, reactor or spend exceeds/i,
  );
});

test('Textile.requestFirmQuote surfaces no_quote reasons', async () => {
  const { impl } = fakeFetch({
    '/rfq/request': { data: { status: 'no_quote', reason: 'no_makers_online', rfqId: 'rfq_x', claimToken: 'c' } },
  });
  const t = new Textile(impl);
  await assert.rejects(
    () => t.requestFirmQuote('wMXN', 300_000n, TAKER, async () => '0x' as any, () => {}),
    /no_quote: no_makers_online/,
  );
});

test('Textile.submit posts the tx hash with the claim token header', async () => {
  const { impl, calls } = fakeFetch({ '/rfq_test_1/submit': {} });
  const t = new Textile(impl);
  await t.submit({ rfqId: 'rfq_test_1', claimToken: 'claim_abc' } as any, ('0x' + '22'.repeat(32)) as `0x${string}`);
  const c = calls[0]!;
  assert.equal(c.headers['X-Rfq-Claim'], 'claim_abc');
  assert.equal(c.body.txHash, '0x' + '22'.repeat(32));
});

test('textileSwap appends the ERC-8021 suffix and keeps the reactor target', () => {
  const swap = textileSwap(quotedBody.data as any, CODES);
  assert.equal(swap.to, CONTRACTS.reactor);
  assert.equal(swap.value, 0n);
  assert.ok(swap.data.startsWith(realSwapData), 'reactor calldata must be preserved');
  const decoded = fromDataSuffix(swap.data);
  assert.deepEqual(decoded?.codes, [...CODES]);
});

test('textileSwap refuses a swap aimed anywhere but the LimitOrderReactor', () => {
  const bad = JSON.parse(JSON.stringify(quotedBody.data));
  bad.transactions.swap.to = '0x' + 'cd'.repeat(20);
  assert.throws(() => textileSwap(bad as any, CODES), /Unexpected Textile swap target/i);
});

test('textileSwap refuses a swap on a different chain', () => {
  const bad = JSON.parse(JSON.stringify(quotedBody.data));
  bad.transactions.swap.chainId = 84532;
  assert.throws(() => textileSwap(bad as any, CODES), /Unexpected Textile swap target/i);
});

test('textileApproval refuses an allowance larger than the quoted takerPays', () => {
  const bad = JSON.parse(JSON.stringify(quotedBody.data));
  bad.transactions.approval.data = approveData(600_000n); // 2x
  assert.throws(() => textileApproval(bad as any), /exact quoted USDT allowance/i);
});

test('beneficiaryTransfer encodes a plain ERC-20 transfer to the corridor token', () => {
  const call = beneficiaryTransfer('wARS', 123n, '0xbb76AEDaF8eac3dE4fDb29D96AbB4DFbA08E783f');
  assert.equal(call.to, corridors.wARS.address);
  assert.equal(call.value, 0n);
  assert.ok(call.data.startsWith('0xa9059cbb'), 'transfer selector');
  assert.ok(call.data.toLowerCase().includes('bb76aedaf8eac3de4fdb29d96abb4dfba08e783f'));
});

test('Textile client timeout matches the sponsor-documented 75 s', () => {
  assert.equal(REQUEST_TIMEOUT_MS, 75_000);
});
