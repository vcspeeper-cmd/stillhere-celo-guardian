import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk = w.privateKey ?? w.private_key ?? w.pk;
const acct = privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);
const T = {
  USDT:'0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e',
  USDC:'0xcebA9300f2b948710d2653dD7B07f33A8B32118C',
  USAT:'0xD2ab3C9A02DBBAB236BfEC45D1d755DF4267F771',
  CELO:'0x471EcE3750Da237f93B8E339c536989b8978a438',
  cNGN:'0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f',
  G$:'0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A',
  wARS:'0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D',
  wBRL:'0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0',
  IDRX:'0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22',
};
const URL='https://api.textilecredit.com/v2/rfq';
async function post(p,b){const r=await fetch(`${URL}/${p}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)});return{status:r.status,body:await r.text()};}
async function firm(sell,buy,amt){
  const nonce='0x'+randomBytes(32).toString('hex'); const issuedAt=Date.now();
  const typed={domain:{name:'Textile Taker Control',version:'1',chainId:42220},
    types:{TakerControl:[{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}]},
    primaryType:'TakerControl',message:{taker:acct.address,chainId:42220n,nonce,issuedAt:BigInt(issuedAt)}};
  const signature=await acct.signTypedData(typed);
  return post('request',{chainId:42220,sellToken:sell,buyToken:buy,sellAmount:amt,taker:acct.address,takerProof:{nonce,issuedAt,signature}});
}
const cases = [
  ['USDT->wARS', T.USDT, T.wARS, '1'],
  ['USDT->wBRL', T.USDT, T.wBRL, '1'],
  ['USDT->IDRX', T.USDT, T.IDRX, '1'],
  ['USDT->cNGN', T.USDT, T.cNGN, '1'],
  ['USDC->USDT', T.USDC, T.USDT, '1'],
  ['USAT->USDT', T.USAT, T.USDT, '1'],
  ['G$->USDT', T['G$'], T.USDT, '1'],
  ['cNGN->USDT', T.cNGN, T.USDT, '1'],
  ['wARS->USDT', T.wARS, T.USDT, '1'],
];
for (const [name, sell, buy, amt] of cases) {
  const r = await firm(sell, buy, amt);
  let msg = r.body;
  try { const j = JSON.parse(r.body); msg = j.error?.message || JSON.stringify(j).slice(0,200); } catch {}
  console.log(`${name.padEnd(14)} [${r.status}] ${String(msg).slice(0,150)}`);
}
