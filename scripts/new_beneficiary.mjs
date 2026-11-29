import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import fs from 'node:fs';

const path = '/root/.stillhere-beneficiary.json';
if (fs.existsSync(path)) {
  const cur = JSON.parse(fs.readFileSync(path, 'utf8'));
  console.log('EXISTS', cur.address);
} else {
  const pk = generatePrivateKey();
  const acct = privateKeyToAccount(pk);
  fs.writeFileSync(path, JSON.stringify({
    address: acct.address,
    privateKey: pk,
    note: 'StillHere demo beneficiary (nephew 林马特奥, Argentina). Independent of the agent wallet. Receives the local-currency payout.'
  }, null, 2), { mode: 0o600 });
  console.log('CREATED', acct.address);
}
