import { createPublicClient, http, formatEther } from 'viem';
import { celo } from 'viem/chains';
import { verifyTx, fromDataSuffix } from '@celo/attribution-tags';
const HASH='0xd7c9d6d8d7a03761340b806b1a036db04e7ff9ac9d4442032b022a47f5ffcf25';
const pub = createPublicClient({ chain: celo, transport: http('https://forno.celo.org',{timeout:20000}) });
for (let i=0;i<6;i++){
  try{
    const tx = await pub.getTransaction({hash:HASH});
    console.log('from   =', tx.from);
    console.log('to     =', tx.to);
    console.log('value  =', tx.value);
    console.log('input  =', tx.input);
    console.log('decode =', JSON.stringify(fromDataSuffix(tx.input)));
    const v = await verifyTx({client:pub, hash:HASH});
    console.log('verifyTx =', JSON.stringify(v));
    const rc = await pub.getTransactionReceipt({hash:HASH});
    console.log('status =', rc.status, 'block', rc.blockNumber, 'gasUsed', rc.gasUsed);
    console.log('cost   =', formatEther(rc.gasUsed*(tx.gasPrice??0n)), 'CELO');
    break;
  }catch(e){ console.log('retry',i,e.shortMessage||e.message); await new Promise(r=>setTimeout(r,6000)); }
}
