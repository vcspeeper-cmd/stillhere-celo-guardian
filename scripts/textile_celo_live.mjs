import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPublicClient, createWalletClient, http, parseAbi, erc20Abi, decodeFunctionData, encodeFunctionData, formatUnits, isAddressEqual, concatHex } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { toDataSuffix, verifyTx, fromDataSuffix } from '@celo/attribution-tags';

const RPC = 'https://forno.celo.org';
const CHAIN_ID = 42220;
const REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO = '0x471EcE3750Da237f93B8E339c536989b8978a438';
const ROUTER = '0x5615CDAb10dc425a742d643d949a7F474C01abc4';
const CODE = 'celo_ffbd757814a2';
const appendTag = (data, codes) => fromDataSuffix(data) ? data : concatHex([data, toDataSuffix(codes)]);

const pub = createPublicClient({ chain: celo, transport: http(RPC) });
const readKey = (p) => {
  const d = JSON.parse(fs.readFileSync(p, 'utf8'));
  const pk = d.privateKey ?? d.private_key ?? d.pk ?? d.secret;
  return privateKeyToAccount(pk.startsWith('0x') ? pk : '0x' + pk);
};
const agent = readKey('/root/.stillhere-wallet.json');
const ben = readKey('/root/.stillhere-beneficiary.json');
const aw = createWalletClient({ account: agent, chain: celo, transport: http(RPC) });
const bw = createWalletClient({ account: ben, chain: celo, transport: http(RPC) });

const routerAbi = parseAbi(['function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)']);

async function fees() {
  const blk = await pub.getBlock({ blockTag: 'latest' });
  const base = blk.baseFeePerGas ?? 200_000_000_000n;
  return { maxFeePerGas: base + 3_000_000_000n, maxPriorityFeePerGas: 2_500_000_000n };
}
async function send(wallet, call, label, gas) {
  const f = await fees();
  const hash = await wallet.sendTransaction({ ...call, gas, ...f });
  process.stdout.write(`${label} ${hash} ... `);
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(r.status, 'blk', r.blockNumber.toString(), 'gas', r.gasUsed.toString());
  if (r.status !== 'success') throw new Error(label + ' reverted');
  return r;
}

const stage = process.argv[2] ?? 'status';
(async () => {
  const aCel = await pub.getBalance({ address: agent.address });
  const bCel = await pub.getBalance({ address: ben.address });
  const aU = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [agent.address] });
  const bU = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [ben.address] });
  console.log(`agent ${agent.address} CELO=${formatUnits(aCel,18)} USDT=${formatUnits(aU,6)}`);
  console.log(`benef ${ben.address} CELO=${formatUnits(bCel,18)} USDT=${formatUnits(bU,6)}`);

  if (stage === 'pull') {
    if (bCel < 15_000_000_000_000_000n) await send(aw, { to: ben.address, value: 25_000_000_000_000_000n }, 'gas->benef', 21000n);
    const bal = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [ben.address] });
    const data = `0xa9059cbb${agent.address.slice(2).padStart(64,'0')}${bal.toString(16).padStart(64,'0')}`;
    await send(bw, { to: USDT, data }, 'benef-pull-usdt', 60000n);
  }

  if (stage === 'swapback') {
    const bal = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [agent.address] });
    if (bal === 0n) { console.log('no USDT on agent'); return; }
    const al = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'allowance', args: [agent.address, ROUTER] });
    if (al < bal) await send(aw, { to: USDT, data: `0x095ea7b3${ROUTER.slice(2).padStart(64,'0')}${bal.toString(16).padStart(64,'0')}` }, 'agent-approve-usdt', 60000n);
    const call = { to: ROUTER, data: encodeFunctionData({ abi: routerAbi, functionName: 'exactInputSingle',
      args: [{ tokenIn: USDT, tokenOut: CELO, fee: 100, recipient: agent.address, amountIn: bal, amountOutMinimum: 1_150_000_000_000_000_000n, sqrtPriceLimitX96: 0n }] }) };
    const est = await pub.estimateGas({ account: agent, ...call });
    console.log('swap estimateGas', est.toString());
    await send(aw, call, 'agent-usdt->celo', est + 30000n);
  }

  if (stage === 'textile') {
    const nonce = '0x' + randomBytes(32).toString('hex');
    const issuedAt = Date.now();
    const typed = { domain: { name: 'Textile Taker Control', version: '1', chainId: CHAIN_ID },
      types: { TakerControl: [{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}] },
      primaryType: 'TakerControl', message: { taker: agent.address, chainId: BigInt(CHAIN_ID), nonce, issuedAt: BigInt(issuedAt) } };
    const signature = await agent.signTypedData(typed);
    const SELL = 1_740_000_000_000_000_000n;
    const res = await fetch('https://api.textilecredit.com/v2/rfq/request', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chainId: CHAIN_ID, sellToken: CELO, buyToken: USDT, sellAmount: SELL.toString(), taker: agent.address, takerProof: { nonce, issuedAt, signature } }) });
    const body = await res.text();
    console.log('RFQ', res.status, body.slice(0, 500));
    if (!res.ok) return;
    const { data } = JSON.parse(body);
    if (data.status !== 'quoted') { console.log('not quoted:', data.status, data.reason); return; }
    console.log('quote', JSON.stringify(data.quote));
    const claim = { rfqId: data.rfqId ?? data.id, claimToken: data.claimToken };
    fs.writeFileSync('/root/.textile-celo-claim.json', JSON.stringify(claim), { mode: 0o600 });
    const approval = data.transactions.approval;
    if (approval) {
      const dec = decodeFunctionData({ abi: erc20Abi, data: approval.data });
      console.log('approval ->', approval.to, dec.functionName, dec.args.map(String));
      const cur = await pub.readContract({ address: CELO, abi: erc20Abi, functionName: 'allowance', args: [agent.address, REACTOR] });
      if (cur < BigInt(data.quote.takerPays)) await send(aw, { to: approval.to, data: approval.data }, 'textile-approve-celo', 60000n);
      else console.log('allowance sufficient', cur.toString());
    }
    const swap = data.transactions.swap;
    if (!isAddressEqual(swap.to, REACTOR) || swap.chainId !== CHAIN_ID || swap.value !== '0') throw new Error('unexpected swap target');
    const receipt = await send(aw, { to: swap.to, data: appendTag(swap.data, [CODE]) }, 'textile-celo->usdt', 400000n);
    try {
      const sub = await fetch(`https://api.textilecredit.com/v2/rfq/${claim.rfqId}/submit`, { method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Rfq-Claim': claim.claimToken }, body: JSON.stringify({ txHash: receipt.transactionHash }) });
      console.log('rfq submit', sub.status, (await sub.text()).slice(0, 200));
    } catch (e) { console.log('rfq submit err', e.message); }
    const decoded = await verifyTx({ client: pub, hash: receipt.transactionHash });
    console.log('ERC-8021 verifyTx =>', JSON.stringify(decoded));
    const afterU = await pub.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [agent.address] });
    const afterC = await pub.getBalance({ address: agent.address });
    console.log(`AFTER agent CELO=${formatUnits(afterC,18)} USDT=${formatUnits(afterU,6)}`);
    console.log('SWAP_TX', receipt.transactionHash, 'BLOCK', receipt.blockNumber.toString());
  }
})();
