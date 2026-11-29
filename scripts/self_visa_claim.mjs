import { privateKeyToAccount } from 'viem/accounts';
import fs from 'node:fs';

const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk = w.privateKey.startsWith('0x') ? w.privateKey : '0x'+w.privateKey;
const acct = privateKeyToAccount(pk);
const agentId = BigInt(acct.address).toString();
const chainId = '42220';
const targetTier = 1;
const timestamp = Date.now();

const message = [
  'Self Agent ID visa request',
  'action: claim',
  `chainId: ${chainId}`,
  `agentId: ${agentId}`,
  `targetTier: ${targetTier}`,
  `timestamp: ${timestamp}`,
].join('\n');

const signature = await acct.signMessage({ message });
console.log('--- signed message ---\n'+message+'\n----------------------');

const res = await fetch('https://agent-api.self.xyz/api/visa/claim', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chainId, agentId, targetTier, timestamp, signature }),
});
const body = await res.text();
console.log('HTTP', res.status);
console.log(body);
