import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { decodeFunctionData, parseAbi, formatUnits, erc20Abi, createPublicClient, http } from 'viem';
import { celo } from 'viem/chains';
const pub=createPublicClient({chain:celo,transport:http('https://forno.celo.org')});
const d=JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk=d.privateKey??d.private_key??d.pk??d.secret;
const agent=privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const REACTOR='0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const nonce='0x'+randomBytes(32).toString('hex'); const issuedAt=Date.now();
const typed={domain:{name:'Textile Taker Control',version:'1',chainId:42220},
 types:{TakerControl:[{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}]},
 primaryType:'TakerControl',message:{taker:agent.address,chainId:42220n,nonce,issuedAt:BigInt(issuedAt)}};
const signature=await agent.signTypedData(typed);
async function ask(sell){
  const r=await fetch('https://api.textilecredit.com/v2/rfq/request',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({chainId:42220,sellToken:CELO,buyToken:USDT,sellAmount:sell.toString(),taker:agent.address,takerProof:{nonce,issuedAt,signature}})});
  return {status:r.status, text: await r.text()};
}
let SELL=1736111111111000000n;
let out=await ask(SELL);
for(let i=0;i<6 && out.status!==200;i++){
  const m=out.text.match(/RFQ minimum \((\d+) atomic units\)/);
  if(!m){console.log('non-floor error',out.status,out.text.slice(0,300));process.exit(0);}
  SELL=BigInt(m[1]);
  console.log('floor now',SELL.toString(),'=',Number(SELL)/1e18,'CELO');
  out=await ask(SELL);
}
const r={status:out.status}; const t=out.text;
console.log('HTTP',r.status,'sell',SELL.toString());
let j; try{j=JSON.parse(t);}catch{console.log(t.slice(0,800));process.exit(0);}
if(r.status!==200){console.log(t.slice(0,800));process.exit(0);}
const q=j.data;
console.log('status',q.status,'rfqId',q.rfqId);
console.log('quote',JSON.stringify(q.quote,null,1));
console.log('txs keys',Object.keys(q.transactions));
for(const [k,v] of Object.entries(q.transactions)){
  console.log('---',k,'to',v.to,'value',v.value,'chainId',v.chainId,'datalen',(v.data||'').length/2);
}
fs.writeFileSync('/tmp/quote.json',JSON.stringify(q,null,1));
// decode swap
const swapAbi=parseAbi(['function executeBatch((bytes,bytes)[] orders) payable']);
const dec=decodeFunctionData({abi:swapAbi,data:q.transactions.swap.data});
const orders=dec.args[0];
console.log('orders',orders.length);
for(const [i,o] of orders.entries()){
  console.log(' order',i,'dataLen',o[0].length/2-1,'extraLen',o[1].length/2-1);
  console.log('  data head',o[0].slice(0,80));
  // scan for 23b872dd transferFrom selectors inside
  const hex=o[0].toLowerCase();
  let idx=hex.indexOf('23b872dd');
  while(idx!==-1){
    const chunk=hex.slice(idx, idx+8+64*3);
    console.log('  transferFrom@',idx/2-1, 'from', '0x'+chunk.slice(8+24,8+64), 'to','0x'+chunk.slice(8+64+24,8+128), 'amount', BigInt('0x'+chunk.slice(8+128,8+192)).toString());
    idx=hex.indexOf('23b872dd', idx+8);
  }
}
const bal=await pub.getBalance({address:agent.address});
const al=await pub.readContract({address:CELO,abi:erc20Abi,functionName:'allowance',args:[agent.address,REACTOR]});
console.log('bal',formatUnits(bal,18),'allowance',formatUnits(al,18));
