import { createPublicClient, http, parseAbi, formatEther, formatUnits } from 'viem';
import { celo } from 'viem/chains';
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org',{timeout:20000}) });
const FACTORY='0xAfE208a311B21f13EF87E33A90049fC17A7acDEc';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const WCELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const USDM='0x765DE816845861e75A25fCA122bb6898B8B1282a';
const USDC='0xcebA9300f2b948710d2653dD7B07f33A8B32118C';
const abi = parseAbi(['function getPool(address,address,uint24) view returns (address)']);
const pairs = [['USDT/WCELO',USDT,WCELO],['USDC/WCELO',USDC,WCELO],['USDM/WCELO',USDM,WCELO],['USDT/USDC',USDT,USDC],['USDT/USDM',USDT,USDM]];
for (const [name,a,b] of pairs){
  for (const fee of [100,500,3000,10000]){
    try{
      const p = await pub.readContract({address:FACTORY,abi,functionName:'getPool',args:[a,b,fee]});
      if (p && p!=='0x0000000000000000000000000000000000000000') console.log(name,'fee',fee,'pool',p);
    }catch(e){}
  }
}
// 价格
try{
  const q = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=celo&vs_currencies=usd').then(r=>r.json());
  console.log('CELO price USD =', q?.celo?.usd);
}catch(e){ console.log('price err', e.message.slice(0,60)); }
