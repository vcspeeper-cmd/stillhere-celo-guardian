// Sweep EVERY private key on this host for native CELO on Celo mainnet.
// The earlier scan only covered "known key files"; the harvest vault holds 1200+.
import fs from 'node:fs';
import path from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import { createPublicClient, http, formatUnits } from 'viem';
import { celo } from 'viem/chains';

const roots = ['/root', '/opt/stillhere-agent', '/opt/harvest', '/opt/asset-ledger'];
const files = [];
function walk(dir, depth) {
  if (depth > 4) return;
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (['node_modules', '.git', '.npm-cache', 'dist', 'build', '.cache', 'logs', '.playwright'].includes(e.name)) continue;
      walk(p, depth + 1);
    } else {
      try { if (/\.(json|key|txt|env|db|sqlite)$/i.test(e.name) && fs.statSync(p).size < 2_000_000) files.push(p); } catch {}
    }
  }
}
for (const r of roots) walk(r, 0);

const keys = new Map();
for (const f of files) {
  let s; try { s = fs.readFileSync(f, 'utf8'); } catch { continue; }
  for (const m of s.matchAll(/0x[0-9a-fA-F]{64}/g)) {
    try { const a = privateKeyToAccount(m[0]).address; if (!keys.has(a)) keys.set(a, { files: [f] }); else keys.get(a).files.push(f); } catch {}
  }
  if (/privateKey|private_key|secret|"pk"|mnemonic/i.test(s)) {
    for (const m of s.matchAll(/(?<!0x)\b([0-9a-fA-F]{64})\b/g)) {
      try { const a = privateKeyToAccount('0x' + m[1]).address; if (!keys.has(a)) keys.set(a, { files: [f] }); else keys.get(a).files.push(f); } catch {}
    }
  }
}
// always include the two wallets we know
for (const p of ['/root/.stillhere-wallet.json', '/root/.stillhere-beneficiary.json']) {
  try {
    const d = JSON.parse(fs.readFileSync(p, 'utf8'));
    const pk = d.privateKey ?? d.private_key ?? d.pk ?? d.secret;
    keys.set(privateKeyToAccount(pk.startsWith('0x') ? pk : '0x' + pk).address, { files: [p] });
  } catch {}
}

const list = [...keys.keys()];
console.log('keys to sweep:', list.length);
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org', { timeout: 10000, retryCount: 1 }) });

const hits = [];
let i = 0, done = 0;
async function worker() {
  while (i < list.length) {
    const addr = list[i++];
    try {
      const b = await pub.getBalance({ address: addr });
      if (b > 0n) hits.push({ addr, wei: b, files: [...new Set(keys.get(addr).files)].slice(0, 2).join(' | ') });
    } catch {}
    if (++done % 200 === 0) console.log('  ...', done, '/', list.length, 'non-zero so far:', hits.length);
  }
}
await Promise.all(Array.from({ length: 25 }, worker));
hits.sort((a, b) => (b.wei > a.wei ? 1 : -1));
const total = hits.reduce((s, h) => s + h.wei, 0n);
console.log('\n=== CELO mainnet non-zero balances ===');
for (const h of hits) console.log(formatUnits(h.wei, 18).padStart(20), h.addr, h.files.slice(0, 90));
console.log('\nTOTAL CELO across all keys:', formatUnits(total, 18));
