import fs from 'node:fs';
import { createPublicClient, http, erc20Abi, formatUnits, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo } from 'viem/chains';
import { withAttribution, fromDataSuffix } from '@celo/attribution-tags';

const CODE='celo_ffbd757814a2';
const USDT='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const RPC='https://forno.celo.org';
const { privateKey } = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const beneficiary = JSON.parse(fs.readFileSync('/root/.stillhere-beneficiary.json','utf8')).address;
const account = privateKeyToAccount(privateKey);
const pub = createPublicClient({chain:celo,transport:http(RPC,{timeout:20000})});

const bal = await pub.readContract({address:USDT,abi:erc20Abi,functionName:'balanceOf',args:[account.address]});
console.log('agent USDT  =', formatUnits(bal,6));
console.log('beneficiary =', beneficiary);
console.log('CELO        =', formatEther(await pub.getBalance({address:account.address})));
if (bal === 0n) { console.log('no USDT'); process.exit(1); }

const { createWalletClient } = await import('viem');
const wallet = createWalletClient({account,chain:celo,transport:http(RPC,{timeout:20000})})
  .extend(withAttribution(CODE));

// 全部 USDT 付给独立受益人
const hash = await wallet.writeContract({
  address: USDT, abi: erc20Abi, functionName: 'transfer', args: [beneficiary, bal],
});
console.log('PAYOUT TX   =', hash);
const rc = await pub.waitForTransactionReceipt({hash, timeout:150000});
console.log('status      =', rc.status, 'block', rc.blockNumber, 'gas', rc.gasUsed);
const tx = await pub.getTransaction({hash});
console.log('input       =', tx.input);
console.log('decoded tag =', JSON.stringify(fromDataSuffix(tx.input)));
const bbal = await pub.readContract({address:USDT,abi:erc20Abi,functionName:'balanceOf',args:[beneficiary]});
console.log('beneficiary USDT =', formatUnits(bbal,6));
