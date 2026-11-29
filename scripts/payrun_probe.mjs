import { createPublicClient, http, parseAbi, encodeFunctionData, decodeErrorResult, getAddress } from 'viem';
const ADDR = '0xfa8d963525d5F28427B897A0C761C744A43e59Af';
const abi = parseAbi([
  'function CNGN() view returns (address)',
  'function USDT() view returns (address)',
  'function REACTOR() view returns (address)',
  'function TAKER_SIGNER() view returns (address)',
  'function MAX_LINES() view returns (uint256)',
  'function totalFloat() view returns (uint256)',
  'function float(address owner) view returns (uint256)',
  'function used(bytes32) view returns (bool)',
  'function hashPayslip((address owner,(address to,uint256 amount)[] lines,uint256 maxUsdtIn,uint256 minRate,uint64 deadline,bytes32 salt) p) view returns (bytes32)',
  'function run((address owner,(address to,uint256 amount)[] lines,uint256 maxUsdtIn,uint256 minRate,uint64 deadline,bytes32 salt) p, bytes signature, uint256 usdtIn, bytes swapData) returns (uint256,uint256)',
  'error NotSigned()','error NotOwner()','error Expired()','error BadLines()','error AlreadyUsed()',
  'error BelowFloor(uint256 cngnReceived,uint256 usdtSpent,uint256 minRate)',
  'error OverBudget(uint256 usdtIn,uint256 maxUsdtIn)',
  'error InsufficientFloat(uint256 float,uint256 needed)',
  'error NotAReactorFill()','error Shortfall(uint256 cngnReceived,uint256 cngnOwed)','error ZeroAmount()','error ZeroAddress()',
  'error SwapFailed(bytes reason)','error SafeERC20FailedOperation(address token)',
]);
const c = createPublicClient({ transport: http('https://forno.celo.org') });
const blk = await c.getBlockNumber();
const [cngn, usdt, reactor, signer, maxLines, totalFloat] = await Promise.all([
  c.readContract({address:ADDR,abi,functionName:'CNGN'}),
  c.readContract({address:ADDR,abi,functionName:'USDT'}),
  c.readContract({address:ADDR,abi,functionName:'REACTOR'}),
  c.readContract({address:ADDR,abi,functionName:'TAKER_SIGNER'}),
  c.readContract({address:ADDR,abi,functionName:'MAX_LINES'}),
  c.readContract({address:ADDR,abi,functionName:'totalFloat'}),
]);
console.log('block', blk);
console.log('CNGN', cngn, 'USDT', usdt, 'REACTOR', reactor, 'TAKER_SIGNER', signer, 'MAX_LINES', maxLines.toString(), 'totalFloat', totalFloat.toString());
// owner = signer? try float of the desk owner from llms? read owner via event not available; try known owner from tx
const owner = '0x0000000000000000000000000000000000000000';
const p = { owner, lines: [{ to: '0x000000000000000000000000000000000000dEaD', amount: 1n }], maxUsdtIn: 0n, minRate: 0n, deadline: 1n, salt: '0x' + '00'.repeat(32) };
const h = await c.readContract({address:ADDR,abi,functionName:'hashPayslip',args:[p]});
console.log('hashPayslip(zero owner, nonce1)', h);
console.log('used(hash)', await c.readContract({address:ADDR,abi,functionName:'used',args:[h]}));
// simulate run from a fresh address with empty signature
const fresh = '0x1111111111111111111111111111111111111111';
try {
  const sim = await c.simulateContract({ address: ADDR, abi, functionName:'run', args:[p,'0x',0n,'0x'], account: fresh });
  console.log('SIM OK', sim.result);
} catch (e) {
  const err = e;
  console.log('SIM REVERT name:', err.name);
  console.log('shortMessage:', (err.shortMessage||'').slice(0,300));
  const data = err.data?.data || err.data;
  if (data && data !== '0x') { try { console.log('decoded:', JSON.stringify(decodeErrorResult({abi,data}), (k,v)=>typeof v==='bigint'?v.toString():v)); } catch(_) { console.log('rawdata', String(data).slice(0,120)); } }
  console.log('cause:', String(err.cause?.shortMessage||err.cause||'').slice(0,200));
}
