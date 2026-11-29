import { createPublicClient, http, parseAbi, encodeFunctionData, decodeErrorResult, decodeEventLog } from 'viem';
const ADDR='0xfa8d963525d5F28427B897A0C761C744A43e59Af';
const abi = parseAbi([
  'function run((address owner,(address to,uint256 amount)[] lines,uint256 maxUsdtIn,uint256 minRate,uint64 deadline,bytes32 salt) p, bytes signature, uint256 usdtIn, bytes swapData) returns (uint256,uint256)',
  'event Ran(bytes32 indexed digest, address indexed owner, uint256 usdtIn, uint256 cngnOut)',
  'event Paid(bytes32 indexed digest, address indexed to, uint256 amount)',
  'event Deposited(address indexed owner, uint256 amount)',
  'error NotSigned()','error NotOwner()','error Expired()','error BadLines()','error AlreadyUsed()',
  'error BelowFloor(uint256 cngnReceived,uint256 usdtSpent,uint256 minRate)',
  'error OverBudget(uint256 usdtIn,uint256 maxUsdtIn)',
  'error InsufficientFloat(uint256 float,uint256 needed)',
  'error NotAReactorFill()','error Shortfall(uint256 cngnReceived,uint256 cngnOwed)','error ZeroAmount()','error ZeroAddress()',
  'error SwapFailed(bytes reason)','error SafeERC20FailedOperation(address token)',
]);
const c = createPublicClient({ transport: http('https://forno.celo.org') });

// 2) raw eth_call to capture revert data
const p = { owner:'0x0000000000000000000000000000000000000000', lines:[{to:'0x000000000000000000000000000000000000dEaD', amount:1n}], maxUsdtIn:0n, minRate:0n, deadline:1n, salt:'0x'+'00'.repeat(32) };
const data = encodeFunctionData({abi, functionName:'run', args:[p,'0x',0n,'0x']});
const res = await fetch('https://forno.celo.org',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'eth_call',params:[{from:'0x1111111111111111111111111111111111111111',to:ADDR,data},'latest']})});
const j = await res.json();
console.log('eth_call error:', JSON.stringify(j.error||j.result).slice(0,400));
if (j.error?.data) { try { console.log('decoded:', JSON.stringify(decodeErrorResult({abi,data:j.error.data}),(k,v)=>typeof v==='bigint'?v.toString():v)); } catch(e){ console.log('decode fail', e.message.slice(0,100)); } }
