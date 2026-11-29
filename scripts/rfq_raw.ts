import fs from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { createTaggedWalletClient } from '../src/integrations/attribution.js';
import { takerControl, signTakerControlProof } from '../src/integrations/textile.js';
import { corridors, MAINNET_RPC, USDT, CHAIN_ID, TEXTILE_URL } from '../src/config.js';

const CODE = 'celo_ffbd757814a2';
const { privateKey } = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const acct = privateKeyToAccount(privateKey);
const tagged = createTaggedWalletClient(privateKey, MAINNET_RPC, 'mainnet', [CODE]);

for (const amt of [74459n, 74000n, 50000n]) {
  const proof = await signTakerControlProof(acct.address, (typed:any)=>tagged.signTypedData(typed as any));
  const body = {
    chainId: CHAIN_ID, sellToken: USDT, buyToken: corridors.wARS.address,
    sellAmount: amt.toString(), taker: acct.address, takerProof: proof,
  };
  const r = await fetch(`${TEXTILE_URL}/rfq/request`, {
    method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const txt = await r.text();
  console.log(`\n--- amt ${amt} -> HTTP ${r.status} ---`);
  console.log(txt.slice(0,900));
}
