import { createWalletClient, createPublicClient, http, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';
import fs from 'node:fs';

const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const pk = w.privateKey.startsWith('0x') ? w.privateKey : '0x'+w.privateKey;
const acct = privateKeyToAccount(pk);
const TO = '0x441729bb9FcB3A9Ef6DB3c4892cDE4546aFEd899';
const AMT = process.argv[2] || '0.05';

const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org') });
const wallet = createWalletClient({ account: acct, chain: celo, transport: http('https://forno.celo.org') });

const bal = await pub.getBalance({ address: acct.address });
console.log('from', acct.address, 'balance', Number(bal)/1e18);
const base = (await pub.getBlock()).baseFeePerGas;
const hash = await wallet.sendTransaction({
  to: TO, value: parseEther(AMT),
  maxFeePerGas: base + 3_000_000_000n,
  maxPriorityFeePerGas: 2_500_000_000n,
});
console.log('tx', hash);
const rc = await pub.waitForTransactionReceipt({ hash });
console.log('status', rc.status, 'block', rc.blockNumber, 'gas', rc.gasUsed);
console.log('to balance', Number(await pub.getBalance({ address: TO }))/1e18);
