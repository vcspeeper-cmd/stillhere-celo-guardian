import { parseAbi, encodeFunctionData, decodeErrorResult } from 'viem';
const ADDR='0xfa8d963525d5F28427B897A0C761C744A43e59Af';
const abi = parseAbi([
 'function withdraw(uint256 amount)',
 'function deposit(uint256 amount)',
 'function cancel((address owner,(address to,uint256 amount)[] lines,uint256 maxUsdtIn,uint256 minRate,uint64 deadline,bytes32 salt) p)',
 'function run((address owner,(address to,uint256 amount)[] lines,uint256 maxUsdtIn,uint256 minRate,uint64 deadline,bytes32 salt) p, bytes signature, uint256 usdtIn, bytes swapData)',
 'error NotSigned()','error NotOwner()','error Expired()','error BadLines()','error AlreadyUsed()',
 'error BelowFloor(uint256,uint256,uint256)','error OverBudget(uint256,uint256)','error InsufficientFloat(uint256,uint256)',
 'error NotAReactorFill()','error Shortfall(uint256,uint256)','error ZeroAmount()','error ZeroAddress()',
 'error SwapFailed(bytes)','error SafeERC20FailedOperation(address)',
]);
const FRESH='0x1111111111111111111111111111111111111111';
async function raw(data,label){
  const res = await fetch('https://forno.celo.org',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{from:FRESH,to:ADDR,data},'latest']})});
  const j = await res.json();
  let out = j.result;
  if (j.error?.data) { try { const d=decodeErrorResult({abi,data:j.error.data}); out = d.errorName + (d.args?JSON.stringify(d.args,(k,v)=>typeof v==='bigint'?v.toString():v):''); } catch(_) { out = 'raw '+j.error.data; } }
  console.log(label, '->', out);
}
const p={owner:'0x0EcaaFc1Bd6f7033d6eb038d8Cbc8a55f900D4B1',lines:[{to:'0x000000000000000000000000000000000000dEaD',amount:1n}],maxUsdtIn:0n,minRate:0n,deadline:1n,salt:'0x'+'11'.repeat(32)};
await raw(encodeFunctionData({abi,functionName:'withdraw',args:[1n]}),'withdraw(1) from stranger');
await raw(encodeFunctionData({abi,functionName:'deposit',args:[1n]}),'deposit(1) from stranger');
await raw(encodeFunctionData({abi,functionName:'cancel',args:[p]}),'cancel() from stranger');
await raw(encodeFunctionData({abi,functionName:'run',args:[p,'0x',0n,'0x']}),'run() from stranger, owner=real owner, empty sig');
