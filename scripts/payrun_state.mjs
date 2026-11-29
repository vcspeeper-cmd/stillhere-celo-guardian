import { createPublicClient, http, parseAbi } from 'viem';
const ADDR='0xfa8d963525d5F28427B897A0C761C744A43e59Af';
const abi = parseAbi([
 'function float(address owner) view returns (uint256)',
 'function totalFloat() view returns (uint256)',
 'function used(bytes32) view returns (bool)',
 'function CNGN() view returns (address)',
 'function MAX_LINES() view returns (uint256)',
]);
const c = createPublicClient({ transport: http('https://forno.celo.org') });
const blk = await c.getBlockNumber();
const owner='0x0EcaaFc1Bd6f7033d6eb038d8Cbc8a55f900D4B1';
const d1='0x317f86a4e014fde3df2918fa19f5164b24b6b4f16531602520c50064c5c26f7c';
const d2='0xd327c6e853910da773e91d2923e2a59e7132ddbfc066cc5a6b9f180f4eeef2a9';
const [f,tf,u1,u2,cngn,ml] = await Promise.all([
 c.readContract({address:ADDR,abi,functionName:'float',args:[owner]}),
 c.readContract({address:ADDR,abi,functionName:'totalFloat'}),
 c.readContract({address:ADDR,abi,functionName:'used',args:[d1]}),
 c.readContract({address:ADDR,abi,functionName:'used',args:[d2]}),
 c.readContract({address:ADDR,abi,functionName:'CNGN'}),
 c.readContract({address:ADDR,abi,functionName:'MAX_LINES'}),
]);
console.log(JSON.stringify({block:String(blk), owner, float_cngn:String(f), totalFloat:String(tf), used_signed_digest:u1, used_tampered_digest:u2, CNGN:cngn, MAX_LINES:String(ml)},null,1));
