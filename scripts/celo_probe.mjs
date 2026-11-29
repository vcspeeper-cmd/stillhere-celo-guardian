import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';

const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk = w.privateKey ?? w.private_key ?? w.pk;
const acct = privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);
console.log('taker', acct.address);

const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const URL='https://api.textilecredit.com/v2/rfq';

async function post(path, body, headers={}) {
  const r = await fetch(`${URL}/${path}`, {method:'POST', headers:{'content-type':'application/json',...headers}, body:JSON.stringify(body)});
  const t = await r.text();
  return {status:r.status, body:t};
}

const pairs = [
  ['CELO->USDT', CELO, USDT, '700000000000000000'],
  ['CELO->USDT small', CELO, USDT, '1000000000000000'],
  ['USDT->wARS', USDT, '0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D', '1000000'],
];

for (const [name, sell, buy, amt] of pairs) {
  const r = await post('preview', {chainId:42220, sellToken:sell, buyToken:buy, sellAmount:amt});
  console.log(`\n[preview ${name} ${amt}]`, r.status, r.body.slice(0,400));
}

// firm quote attempt on CELO->USDT
const nonce = '0x'+randomBytes(32).toString('hex');
const issuedAt = Date.now();
const typed = {
  domain: { name: 'Textile Taker Control', version: '1', chainId: 42220 },
  types: { TakerControl: [
    {name:'taker',type:'address'},{name:'chainId',type:'uint256'},
    {name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}] },
  primaryType: 'TakerControl',
  message: { taker: acct.address, chainId: 42220n, nonce, issuedAt: BigInt(issuedAt) },
};
const signature = await acct.signTypedData(typed);
const r = await post('request', {chainId:42220, sellToken:CELO, buyToken:USDT, sellAmount:'700000000000000000',
  taker: acct.address, takerProof:{nonce, issuedAt, signature}});
console.log('\n[firm CELO->USDT 0.7]', r.status, r.body.slice(0,900));
