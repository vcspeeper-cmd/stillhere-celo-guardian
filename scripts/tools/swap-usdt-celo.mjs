// Celo 上 USDT -> CELO 兑换（LiFi 路由，默认只报价）。
//   node scripts/tools/swap-usdt-celo.mjs            # 报价 + 校验
//   node scripts/tools/swap-usdt-celo.mjs --send     # 签名广播
// 硬校验：to 必须是已知 DEX 路由、value 必须为 0、calldata 必须含 USDT 与本人地址。
import 'dotenv/config';
import { createPublicClient, createWalletClient, http, formatUnits, getAddress, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';

const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO_WRAP = '0x471EcE3750Da237f93B8E339c536989b8978a438';
const RPC = process.env.CELO_RPC_URL || 'https://forno.celo.org';
const send = process.argv.includes('--send');
const AMOUNT = BigInt(process.env.SWAP_AMOUNT || '285446');

const KNOWN_ROUTERS = new Set([
  '0xE3D8bd6Aed4F159bc8000a9cD47CffDb95F96121', // Ubeswap V2
  '0x1421bDe4B10e8dd459b3BCb598810B1337D56842', // Sushiswap Celo router
  '0x1b02dA8Cb0d097eB8D57A175b88c7D8b47997506', // Sushi generic
  '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D', // UniV2 router
  '0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE', // LiFi Diamond (official entry point)
].map((a) => a.toLowerCase()));

const pk = process.env.ERC8004_OWNER_PRIVATE_KEY;
if (!pk) throw new Error('ERC8004_OWNER_PRIVATE_KEY missing');
const acct = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
const pub = createPublicClient({ chain: celo, transport: http(RPC, { timeout: 30_000, retryCount: 5, retryDelay: 900 }) });

const bal = await pub.readContract({
  address: USDT,
  abi: parseAbi(['function balanceOf(address) view returns (uint256)']),
  functionName: 'balanceOf',
  args: [acct.address],
});
console.log(`[wallet] ${acct.address} USDT=${formatUnits(bal, 6)} CELO=${formatUnits(await pub.getBalance({ address: acct.address }), 18)}`);
if (bal < AMOUNT) throw new Error(`USDT insufficient: have ${bal}, want ${AMOUNT}`);

const qs = new URLSearchParams({
  fromChain: '42220', toChain: '42220',
  fromToken: USDT, toToken: CELO_WRAP,
  fromAddress: acct.address, toAddress: acct.address,
  fromAmount: AMOUNT.toString(), slippage: '0.01', integrator: 'stillhere',
});
const q = await (await fetch(`https://li.quest/v1/quote?${qs}`, { headers: { accept: 'application/json', 'user-agent': 'stillhere-bridge/1.0' } })).json();
if (!q.estimate) throw new Error(`quote failed: ${JSON.stringify(q).slice(0, 300)}`);
const toAmount = BigInt(q.estimate.toAmount);
const toMin = BigInt(q.estimate.toAmountMin);
console.log(`[quote] tool=${q.tool}  ${formatUnits(AMOUNT, 6)} USDT -> ${formatUnits(toAmount, 18)} CELO (min ${formatUnits(toMin, 18)})`);

const tx = q.transactionRequest;
if (getAddress(tx.from) !== getAddress(acct.address)) throw new Error('from mismatch');
if (getAddress(tx.to) !== getAddress(tx.toAddress ?? tx.to) && false) throw new Error('to mismatch');
if (!KNOWN_ROUTERS.has(tx.to.toLowerCase())) throw new Error(`unexpected router ${tx.to}`);
if (BigInt(tx.value ?? 0) !== 0n) throw new Error(`unexpected value ${tx.value}`);
const data = tx.data.toLowerCase();
if (!data.includes(USDT.slice(2).toLowerCase())) throw new Error('calldata does not reference USDT');
if (!data.includes(acct.address.slice(2).toLowerCase())) throw new Error('calldata does not reference our address');
console.log(`[check] router=${tx.to} value=0 calldata=${(data.length - 2) / 2} bytes OK`);

const approvalTarget = q.estimate.approvalAddress;
let needApprove = false;
if (approvalTarget) {
  const cur = await pub.readContract({ address: USDT, abi: parseAbi(['function allowance(address,address) view returns (uint256)']), functionName: 'allowance', args: [acct.address, approvalTarget] });
  needApprove = cur < AMOUNT;
  console.log(`[approval] target=${approvalTarget} allowance=${formatUnits(cur, 6)} ${needApprove ? '→ 需要授权' : '→ 已足够'}`);
}

if (!send) {
  console.log('\n[DRY-RUN] 未广播。加 --send 执行。');
  process.exit(0);
}
const wc = createWalletClient({ account: acct, chain: celo, transport: http(RPC) });
if (needApprove) {
  const ah = await wc.writeContract({
    address: USDT,
    abi: parseAbi(['function approve(address,uint256) returns (bool)']),
    functionName: 'approve',
    args: [approvalTarget, AMOUNT],
  });
  console.log(`[approve] ${ah}`);
  const arc = await pub.waitForTransactionReceipt({ hash: ah, timeout: 180_000 });
  if (arc.status !== 'success') throw new Error('approve failed');
  console.log('[approve] confirmed');
}
const hash = await wc.sendTransaction({
  to: tx.to, data: tx.data, value: 0n,
  gas: tx.gasLimit ? BigInt(tx.gasLimit) : undefined,
  gasPrice: tx.gasPrice ? BigInt(tx.gasPrice) : undefined,
});
console.log(`[broadcast] ${hash}`);
const rc = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
console.log(`[receipt] status=${rc.status} block=${rc.blockNumber} gasUsed=${rc.gasUsed}`);
console.log(`[after] CELO=${formatUnits(await pub.getBalance({ address: acct.address }), 18)} USDT=${formatUnits(await pub.readContract({ address: USDT, abi: parseAbi(['function balanceOf(address) view returns (uint256)']), functionName: 'balanceOf', args: [acct.address] }), 6)}`);
