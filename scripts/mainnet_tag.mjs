import { createWalletClient, createPublicClient, http, formatEther, formatGwei, stringToHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';
import { withAttribution, toDataSuffix, fromDataSuffix } from '@celo/attribution-tags';
import fs from 'node:fs';

const CODE = process.env.TAG_CODE || 'celo_ffbd757814a2';
const RPC = 'https://forno.celo.org';
const { privateKey } = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const account = privateKeyToAccount(privateKey);
const pub = createPublicClient({ chain: celo, transport: http(RPC, { timeout: 15000 }) });

const bal = await pub.getBalance({ address: account.address });
const gp  = await pub.getGasPrice();
console.log('address    =', account.address);
console.log('balance    =', formatEther(bal), 'CELO');
console.log('gasPrice   =', formatGwei(gp), 'gwei');
console.log('est cost   =', formatEther(21320n * gp), 'CELO');

const suffix = toDataSuffix(CODE);
console.log('suffix     =', suffix, '(', (suffix.length-2)/2, 'bytes )');
console.log('decode     =', JSON.stringify(fromDataSuffix(suffix)));

if (process.argv.includes('--send')) {
  const wallet = createWalletClient({ account, chain: celo, transport: http(RPC, { timeout: 15000 }) })
    .extend(withAttribution(CODE));
  const hash = await wallet.sendTransaction({ to: account.address, value: 0n });
  console.log('TX HASH    =', hash);
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 90000 });
  console.log('status     =', rc.status, 'block', rc.blockNumber, 'gasUsed', rc.gasUsed);
  const tx = await pub.getTransaction({ hash });
  console.log('input      =', tx.input);
  console.log('decoded    =', JSON.stringify(fromDataSuffix(tx.input)));
  console.log('cost       =', formatEther(rc.gasUsed * (tx.gasPrice ?? 0n)), 'CELO');
}
