import fs from 'node:fs';
import { createPublicClient, http, formatEther } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';

const c = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
const addrs = new Map();
function add(a, src) { if (typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a)) addrs.set(a.toLowerCase(), src); }

const files = [
  '/opt/harvest/vault/wallets.json',
  '/root/.stillhere-wallet.json',
  '/root/.stillhere-beneficiary.json',
  '/root/.secrets/altana-sepolia-wallet.json',
  '/root/.bsc-testnet-wallet.json',
];
for (const f of files) {
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) add(v, f + ':' + k);
        else if (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v)) { try { add(privateKeyToAccount(v).address, f + ':pk'); } catch {} }
        else if (typeof v === 'object') walk(v);
      }
    };
    walk(d);
  } catch {}
}
// also scan secrets dir for any privateKey fields
for (const f of fs.readdirSync('/root/.secrets')) {
  if (!f.endsWith('.json')) continue;
  try {
    const d = JSON.parse(fs.readFileSync('/root/.secrets/' + f, 'utf8'));
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      for (const [k, v] of Object.entries(o)) {
        if (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v) && /key|secret/i.test(k)) { try { add(privateKeyToAccount(v).address, '/root/.secrets/' + f + ':' + k); } catch {} }
        else if (typeof v === 'object') walk(v);
      }
    };
    walk(d);
  } catch {}
}
console.log('candidate addresses:', addrs.size);
let found = 0;
for (const [a, src] of addrs) {
  try {
    const bal = await c.getBalance({ address: a });
    if (bal > 0n) { console.log('CELO', formatEther(bal), a, src); found++; }
  } catch {}
}
console.log('with CELO:', found);
