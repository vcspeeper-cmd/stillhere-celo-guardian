/**
 * textile_execution_proof.mjs
 *
 * Executes the REAL Textile RFQ swap calldata against REAL chain state and
 * captures the full internal call trace + the USDT Transfer that lands in the
 * agent wallet — no gas, no transaction, nothing spent.
 *
 * This is the "we are not faucet-blocked" proof: the only thing standing between
 * us and a real fill is 0.027 CELO of gas, not the integration.
 *
 *   node scripts/textile_execution_proof.mjs
 */
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { createPublicClient, http, concatHex, toHex } from 'viem';
import { celo } from 'viem/chains';
import { toDataSuffix, fromDataSuffix, verifyTx } from '@celo/attribution-tags';

const RPC = 'https://forno.celo.org';
const CHAIN_ID = 42220;
const REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO = '0x471EcE3750Da237f93B8E339c536989b8978a438';
const CODE = 'celo_ffbd757814a2';
const pub = createPublicClient({ chain: celo, transport: http(RPC) });

const d = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json', 'utf8'));
const pk = d.privateKey ?? d.private_key ?? d.pk ?? d.secret;
const agent = privateKeyToAccount(pk.startsWith('0x') ? pk : '0x' + pk);

const appendTag = (x) => (fromDataSuffix(x) ? x : concatHex([x, toDataSuffix([CODE])]));

async function quote(sell) {
  const nonce = '0x' + randomBytes(32).toString('hex');
  const issuedAt = Date.now();
  const typed = {
    domain: { name: 'Textile Taker Control', version: '1', chainId: CHAIN_ID },
    types: { TakerControl: [{ name: 'taker', type: 'address' }, { name: 'chainId', type: 'uint256' }, { name: 'nonce', type: 'bytes32' }, { name: 'issuedAt', type: 'uint256' }] },
    primaryType: 'TakerControl',
    message: { taker: agent.address, chainId: BigInt(CHAIN_ID), nonce, issuedAt: BigInt(issuedAt) },
  };
  const signature = await agent.signTypedData(typed);
  const r = await fetch('https://api.textilecredit.com/v2/rfq/request', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chainId: CHAIN_ID, sellToken: CELO, buyToken: USDT, sellAmount: String(sell), taker: agent.address, takerProof: { nonce, issuedAt, signature } }),
  });
  return { status: r.status, text: await r.text() };
}

let sell = 1n;
let q = await quote(sell);
for (let i = 0; i < 6 && q.status !== 200; i++) {
  const m = q.text.match(/RFQ minimum \((\d+) atomic units\)/);
  if (!m) { console.error('quote error', q.status, q.text.slice(0, 300)); process.exit(1); }
  sell = BigInt(m[1]);
  q = await quote(sell);
}
if (q.status !== 200) { console.error('no quote', q.text.slice(0, 300)); process.exit(1); }
const data = JSON.parse(q.text).data;
const calldata = appendTag(data.transactions.swap.data);

console.log('quote    sell', sell.toString(), 'buy', data.quote.buyAmount, 'deadline', data.quote.orderDeadline);
console.log('calldata', calldata.length / 2 - 1, 'bytes, ERC-8021 suffix present:', !!fromDataSuffix(calldata));

const balWei = await pub.getBalance({ address: agent.address });
const usdtBefore = await pub.readContract({ address: USDT, abi: [{ name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] }], functionName: 'balanceOf', args: [agent.address] });
console.log('balance  CELO', balWei.toString(), ' USDT', usdtBefore.toString());

/* ---- 1. does forno support debug_traceCall? ---- */
let trace = null;
try {
  trace = await pub.request({
    method: 'debug_traceCall',
    params: [
      { from: agent.address, to: REACTOR, data: calldata, value: '0x0' },
      'latest',
      { tracer: 'callTracer', tracerConfig: { withLog: true }, stateOverrides: { [agent.address]: { balance: toHex(10n * 10n ** 18n) } } },
    ],
  });
  console.log('\n[debug_traceCall] OK — top-level error:', trace.error ?? 'none');
} catch (e) {
  console.log('\n[debug_traceCall] unsupported:', (e.shortMessage || e.message || '').slice(0, 160));
}

/* ---- 2. walk the trace for the USDT transfer into the agent ---- */
if (trace) {
  const found = [];
  const walk = (n, depth) => {
    if (!n) return;
    const to = (n.to || '').toLowerCase();
    if (to === USDT.toLowerCase() && n.output && n.input && n.input.startsWith('0xa9059cbb')) {
      found.push({ depth, input: n.input, output: n.output });
    }
    for (const c of n.calls || []) walk(c, depth + 1);
  };
  walk(trace, 0);
  console.log('USDT calls in trace:', found.length);
  for (const f of found) {
    const recipient = '0x' + f.input.slice(10 + 24, 10 + 64);
    const amount = BigInt('0x' + f.input.slice(10 + 64, 10 + 128));
    console.log(`  depth ${f.depth} transfer -> ${recipient} amount ${amount.toString()} (${Number(amount) / 1e6} USDT)`);
  }
  const logs = [];
  const walkLogs = (n) => { if (!n) return; for (const l of n.logs || []) logs.push(l); for (const c of n.calls || []) walkLogs(c); };
  walkLogs(trace);
  const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const usdtLogs = logs.filter((l) => (l.address || '').toLowerCase() === USDT.toLowerCase() && (l.topics?.[0] || '').toLowerCase() === transferTopic);
  console.log('\nUSDT Transfer logs:');
  for (const l of usdtLogs) {
    const from = '0x' + l.topics[1].slice(26);
    const to = '0x' + l.topics[2].slice(26);
    console.log(`  ${from} -> ${to}  ${BigInt(l.data).toString()} atomic`);
  }
}

/* ---- 3. eth_call outcome at current state (no override) ---- */
try {
  await pub.request({ method: 'eth_call', params: [{ from: agent.address, to: REACTOR, data: calldata, value: '0x0' }, 'latest'] });
  console.log('\n[eth_call @ current state] SUCCESS — the fill is valid; only gas is missing');
} catch (e) {
  console.log('\n[eth_call @ current state] REVERT', (e.shortMessage || e.message || '').slice(0, 200));
}

/* ---- 4. gas + the exact shortfall ---- */
const est = await pub.estimateGas({ account: agent.address, to: REACTOR, data: calldata });
const blk = await pub.getBlock({ blockTag: 'latest' });
const maxFee = (blk.baseFeePerGas ?? 0n) + 2_000_000_000n;
const need = sell + est * maxFee;
console.log('\ngas estimate      ', est.toString());
console.log('maxFeePerGas      ', maxFee.toString(), `(${Number(maxFee) / 1e9} gwei)`);
console.log('need (sell + gas) ', need.toString());
console.log('have              ', balWei.toString());
console.log('SHORTFALL         ', (need > balWei ? need - balWei : 0n).toString(), 'wei');
