import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk = w.privateKey ?? w.private_key ?? w.pk;
const acct = privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const URL='https://api.textilecredit.com/v2/rfq';
async function post(p,b,h={}){const r=await fetch(`${URL}/${p}`,{method:'POST',headers:{'content-type':'application/json',...h},body:JSON.stringify(b)});return{status:r.status,body:await r.text()};}
async function firm(sell,buy,amt){
  const nonce='0x'+randomBytes(32).toString('hex'); const issuedAt=Date.now();
  const typed={domain:{name:'Textile Taker Control',version:'1',chainId:42220},
    types:{TakerControl:[{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}]},
    primaryType:'TakerControl',message:{taker:acct.address,chainId:42220n,nonce,issuedAt:BigInt(issuedAt)}};
  const signature=await acct.signTypedData(typed);
  return post('request',{chainId:42220,sellToken:sell,buyToken:buy,sellAmount:amt,taker:acct.address,takerProof:{nonce,issuedAt,signature}});
}
for (const amt of ['500000000000000000','100000000000000000','1000000000000000','1000000']) {
  const r = await firm(CELO, USDT, amt);
  console.log(`\n[firm CELO->USDT ${amt}]`, r.status, r.body.slice(0,320));
}
