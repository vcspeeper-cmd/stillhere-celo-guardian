import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { createPublicClient, http, toHex, pad, concatHex } from 'viem';
import { celo } from 'viem/chains';
import { toDataSuffix, fromDataSuffix } from '@celo/attribution-tags';

const pub=createPublicClient({chain:celo,transport:http('https://forno.celo.org')});
const d=JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk=d.privateKey??d.private_key??d.pk??d.secret;
const agent=privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const REACTOR='0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const CODE='celo_ffbd757814a2';
const appendTag=(x)=>fromDataSuffix(x)?x:concatHex([x,toDataSuffix([CODE])]);

async function quote(sell){
  const nonce='0x'+randomBytes(32).toString('hex'); const issuedAt=Date.now();
  const typed={domain:{name:'Textile Taker Control',version:'1',chainId:42220},
   types:{TakerControl:[{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}]},
   primaryType:'TakerControl',message:{taker:agent.address,chainId:42220n,nonce,issuedAt:BigInt(issuedAt)}};
  const signature=await agent.signTypedData(typed);
  const r=await fetch('https://api.textilecredit.com/v2/rfq/request',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({chainId:42220,sellToken:CELO,buyToken:USDT,sellAmount:String(sell),taker:agent.address,takerProof:{nonce,issuedAt,signature}})});
  return {status:r.status, text: await r.text()};
}
let sell=1737317581654000000n;
let q=await quote(sell);
for(let i=0;i<5 && q.status!==200;i++){
  const m=q.text.match(/RFQ minimum \((\d+) atomic units\)/);
  if(!m){console.log('err',q.status,q.text.slice(0,300));process.exit(1);}
  sell=BigInt(m[1]); q=await quote(sell);
}
const j=JSON.parse(q.text).data;
console.log('sell',sell.toString(),'buy',j.quote.buyAmount,'deadline',j.quote.orderDeadline);
const data=appendTag(j.transactions.swap.data);
const bal=await pub.getBalance({address:agent.address});
console.log('balance',bal.toString());

async function sim(label, stateOverride){
  const params=[{from:agent.address,to:REACTOR,data,value:'0x0'},'latest'];
  if(stateOverride) params.push(stateOverride);
  try{
    const r=await pub.request({method:'eth_call',params});
    console.log(label,'-> OK, ret',String(r).slice(0,80));
    return true;
  }catch(e){
    console.log(label,'-> REVERT', (e.shortMessage||e.message||'').slice(0,220));
    return false;
  }
}
await sim('[1] current state');
await sim('[2] balance=10 CELO', { [agent.address]: { balance: toHex(10n*10n**18n) } });
await sim('[3] balance=10 CELO + allowance huge', {
  [agent.address]: { balance: toHex(10n*10n**18n) },
  [CELO]: { stateDiff: { [ '0x'+'0'.repeat(64) ]: '0x'+'f'.repeat(64) } }
});
console.log('--- gas estimate at current state ---');
try{
  const g=await pub.estimateGas({account:agent.address,to:REACTOR,data});
  console.log('estimateGas',g.toString());
}catch(e){ console.log('estimateGas fail',(e.shortMessage||e.message||'').slice(0,200)); }
