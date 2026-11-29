import fs from 'node:fs';
import { createPublicClient, createWalletClient, http, erc20Abi, formatUnits } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
const RPC='https://forno.celo.org';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const pub=createPublicClient({chain:celo,transport:http(RPC)});
const k=(p)=>{const d=JSON.parse(fs.readFileSync(p,'utf8'));const pk=d.privateKey??d.private_key??d.pk??d.secret;return privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);};
const agent=k('/root/.stillhere-wallet.json'), ben=k('/root/.stillhere-beneficiary.json');
const aw=createWalletClient({account:agent,chain:celo,transport:http(RPC)});
const bw=createWalletClient({account:ben,chain:celo,transport:http(RPC)});
const f=async()=>{const b=await pub.getBlock({blockTag:'latest'});return{maxFeePerGas:(b.baseFeePerGas??200000000000n)+3000000000n,maxPriorityFeePerGas:2500000000n};};
(async()=>{
  const bU=await pub.readContract({address:USDT,abi:erc20Abi,functionName:'balanceOf',args:[ben.address]});
  const bC=await pub.getBalance({address:ben.address});
  console.log('benef CELO',formatUnits(bC,18),'USDT',formatUnits(bU,6));
  const data=`0xa9059cbb${agent.address.slice(2).padStart(64,'0')}${bU.toString(16).padStart(64,'0')}`;
  const est=await pub.estimateGas({account:ben,to:USDT,data});
  console.log('estimateGas', est.toString());
  const need=est*(await f()).maxFeePerGas;
  console.log('need wei', need.toString(), '=', formatUnits(need,18), 'CELO');
  if (bC < need) {
    const topUp = need - bC + 5_000_000_000_000_000n;
    console.log('topping up', formatUnits(topUp,18));
    const h=await aw.sendTransaction({to:ben.address,value:topUp,gas:21000n,...(await f())});
    console.log('topup tx',h); await pub.waitForTransactionReceipt({hash:h});
  }
  const h2=await bw.sendTransaction({to:USDT,data,gas:est+20000n,...(await f())});
  console.log('pull tx',h2); const r=await pub.waitForTransactionReceipt({hash:h2});
  console.log('status',r.status,'gas',r.gasUsed.toString());
  console.log('agent USDT now', formatUnits(await pub.readContract({address:USDT,abi:erc20Abi,functionName:'balanceOf',args:[agent.address]}),6));
  console.log('agent CELO now', formatUnits(await pub.getBalance({address:agent.address}),18));
})();
