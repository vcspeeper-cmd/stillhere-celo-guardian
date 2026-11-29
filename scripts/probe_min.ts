import { createPublicClient, http, parseAbi, formatUnits, formatEther } from 'viem';
import { celo } from 'viem/chains';
import { Textile } from '../src/integrations/textile.js';
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org',{timeout:20000}) });
const ROUTER='0x5615CDAb10dc425a742d643d949a7F474C01abc4';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const WCELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const ME='0x39F27EAd0C8CA18A320bA11eD1dCAA8a651E7c9b';
const abi = parseAbi(['function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) payable returns (uint256 amountOut)']);
console.log('--- Uniswap 各费率池：7.0 CELO -> USDT ---');
for (const fee of [100,500,3000,10000]){
  try{
    const r = await pub.simulateContract({address:ROUTER,abi,functionName:'exactInputSingle',
      args:[{tokenIn:WCELO,tokenOut:USDT,fee,recipient:ME,amountIn:7000000000000000000n,amountOutMinimum:0n,sqrtPriceLimitX96:0n}],
      account:ME});
    console.log('fee',fee,'->',formatUnits(r.result as bigint,6),'USDT');
  }catch(e:any){ console.log('fee',fee,'ERR',String(e.shortMessage||e.message).slice(0,70)); }
}
console.log('\n--- Textile 最小可交易额 ---');
const t = new Textile();
for (const amt of [10000n,20000n,50000n,70000n,90000n,100000n]){
  try{
    const r:any = await t.previewCorridorQuote('wARS', amt);
    console.log(amt.toString(), r.status, r.status==='preview' ? 'buy='+r.buyAmount : 'reason='+r.reason);
  }catch(e:any){ console.log(amt.toString(),'ERR',String(e.message).slice(0,80)); }
}
