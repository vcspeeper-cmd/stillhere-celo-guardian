import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPublicClient, createWalletClient, http, parseAbi, erc20Abi, decodeFunctionData, encodeFunctionData, formatUnits, isAddressEqual, concatHex } from 'viem';
import { celo } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import { toDataSuffix, verifyTx, fromDataSuffix } from '@celo/attribution-tags';

const RPC='https://forno.celo.org', CHAIN_ID=42220;
const REACTOR='0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';

const USDT_ADDR='0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const CELO='0x471EcE3750Da237f93B8E339c536989b8978a438';
const CODE='celo_ffbd757814a2';
const appendTag=(d,c)=>fromDataSuffix(d)?d:concatHex([d,toDataSuffix(c)]);

const pub=createPublicClient({chain:celo,transport:http(RPC)});
const readKey=(p)=>{const d=JSON.parse(fs.readFileSync(p,'utf8'));const pk=d.privateKey??d.private_key??d.pk??d.secret;return privateKeyToAccount(pk.startsWith('0x')?pk:'0x'+pk);};
const agent=readKey('/root/.stillhere-wallet.json');
const aw=createWalletClient({account:agent,chain:celo,transport:http(RPC)});
const log=(...a)=>console.log(new Date().toISOString(),...a);

async function fees(){const b=await pub.getBlock({blockTag:'latest'});const base=b.baseFeePerGas??200000000000n;return{maxFeePerGas:base+2000000000n,maxPriorityFeePerGas:2000000000n,base};}
async function sign(){const nonce='0x'+randomBytes(32).toString('hex');const issuedAt=Date.now();
 const typed={domain:{name:'Textile Taker Control',version:'1',chainId:CHAIN_ID},
  types:{TakerControl:[{name:'taker',type:'address'},{name:'chainId',type:'uint256'},{name:'nonce',type:'bytes32'},{name:'issuedAt',type:'uint256'}]},
  primaryType:'TakerControl',message:{taker:agent.address,chainId:BigInt(CHAIN_ID),nonce,issuedAt:BigInt(issuedAt)}};
 return {nonce,issuedAt,signature:await agent.signTypedData(typed)};}

async function request(sellAmount){
  const proof=await sign();
  const r=await fetch('https://api.textilecredit.com/v2/rfq/request',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({chainId:CHAIN_ID,sellToken:CELO,buyToken:USDT_ADDR,sellAmount:sellAmount.toString(),taker:agent.address,takerProof:proof})});
  const t=await r.text(); let j=null; try{j=JSON.parse(t);}catch{}
  return {status:r.status,json:j,text:t};
}

// Textile reserves the sell amount of every outstanding RFQ against the taker
// wallet.  A stale reservation makes the next request fail with
//   insufficient_funds { required, available, committed, reservedUntil }
// even when available > required.  Always release before asking again.
const CLAIM_FILE='/root/.textile-celo-claim.json';
async function release(){
  let c=null; try{ c=JSON.parse(fs.readFileSync(CLAIM_FILE,'utf8')); }catch{ return; }
  if(!c?.rfqId) return;
  try{
    const r=await fetch(`https://api.textilecredit.com/v2/rfq/${c.rfqId}/cancel`,{method:'POST',
      headers:{'content-type':'application/json','X-Rfq-Claim':c.claimToken},body:'{}'});
    log('release',c.rfqId,'->',r.status);
  }catch(e){ log('release err',e.message); }
  try{ fs.unlinkSync(CLAIM_FILE); }catch{}
}

const MAX=Number(process.argv[2]??40);
(async()=>{
  log('watcher start; wallet',agent.address);
  for(let i=0;i<MAX;i++){
    try{
      const bal=await pub.getBalance({address:agent.address});
      const f=await fees();
      // probe floor
      const probe=await request(1n);
      const msg=probe.json?.error?.message??'';
      const m=msg.match(/RFQ minimum \((\d+) atomic units\)/);
      if(!m){ log('probe did not return floor:', probe.status, probe.text.slice(0,160)); }
      else {
        const floor=BigInt(m[1]);
        // eth_estimateGas on the real calldata has been 205129-205141 across every
        // quote we have pulled; +1k is enough headroom and shaves ~0.002 CELO off
        // the reserve so the fill fires as early as physically possible.
        const gasLimit=206000n;
        const need=floor + gasLimit*f.maxFeePerGas;
        // floor is a fixed $0.10 of notional, so it is inversely proportional to
        // the CELO price.  Report how much of a CELO uptick would close the gap.
        const have=Number(bal), want=Number(need);
        const pct=have>0 ? ((want/have-1)*100) : 0;
        log(`floor=${formatUnits(floor,18)} CELO  bal=${formatUnits(bal,18)}  need=${formatUnits(need,18)}  gap=${formatUnits(need>bal?need-bal:0n,18)}  (CELO +${pct.toFixed(2)}% closes it)`);
        if(bal>=need){
          log('AFFORDABLE -> releasing any stale reservation, then requesting firm quote');
          await release();
          const q=await request(floor);
          if(q.status!==200){
            const d=q.json?.error?.details;
            if(d?.reason==='insufficient_funds' && d?.committed){
              // our own earlier RFQ is still holding the sell amount; wait for
              // reservedUntil and retry straight away instead of burning a slot
              const waitMs=Math.max(5000, Math.min(120000, Number(d.retryAfterMs||60000)));
              log(`wallet locked by committed=${d.committed} until ${d.reservedUntil}; retry in ${waitMs}ms`);
              await new Promise(r=>setTimeout(r,waitMs));
            } else {
              log('quote failed',q.status,q.text.slice(0,200));
            }
          }
          else{
            const d=q.json.data;
            if(d.status!=='quoted'){ log('not quoted',d.status,d.reason); }
            else{
              log('QUOTED buyAmount',d.quote.buyAmount,'deadline',d.quote.orderDeadline);
              const claim={rfqId:d.rfqId??d.id,claimToken:d.claimToken};
              fs.writeFileSync('/root/.textile-celo-claim.json',JSON.stringify(claim),{mode:0o600});
              const ap=d.transactions.approval;
              if(ap){
                const cur=await pub.readContract({address:CELO,abi:erc20Abi,functionName:'allowance',args:[agent.address,REACTOR]});
                if(cur<BigInt(d.quote.takerPays)){
                  const h=await aw.sendTransaction({to:ap.to,data:ap.data,gas:80000n,...(await fees())});
                  log('approve tx',h); const r=await pub.waitForTransactionReceipt({hash:h}); log('approve',r.status);
                } else log('allowance ok',cur.toString());
              }
              const sw=d.transactions.swap;
              if(!isAddressEqual(sw.to,REACTOR)||sw.chainId!==CHAIN_ID||sw.value!=='0') throw new Error('unexpected swap target');
              const data=appendTag(sw.data,[CODE]);
              const est=await pub.estimateGas({account:agent,to:sw.to,data});
              log('swap estimateGas',est.toString());
              const h2=await aw.sendTransaction({to:sw.to,data,gas:est+30000n,...(await fees())});
              log('swap tx',h2);
              const r2=await pub.waitForTransactionReceipt({hash:h2});
              log('swap status',r2.status,'block',r2.blockNumber.toString(),'gas',r2.gasUsed.toString());
              if(r2.status==='success'){
                try{const s=await fetch(`https://api.textilecredit.com/v2/rfq/${claim.rfqId}/submit`,{method:'POST',headers:{'content-type':'application/json','X-Rfq-Claim':claim.claimToken},body:JSON.stringify({txHash:h2})});log('rfq submit',s.status,(await s.text()).slice(0,150));}catch(e){log('submit err',e.message);}
                const v=await verifyTx({client:pub,hash:h2});
                log('ERC-8021 =>',JSON.stringify(v));
                const u=await pub.readContract({address:USDT_ADDR,abi:erc20Abi,functionName:'balanceOf',args:[agent.address]});
                log('FINAL USDT',formatUnits(u,6),'CELO',formatUnits(await pub.getBalance({address:agent.address}),18));
                log('DONE');
                return;
              }
            }
          }
        }
      }
    }catch(e){ log('ERR',(e.shortMessage||e.message||'').slice(0,200)); }
    await new Promise(r=>setTimeout(r,90000));
  }
  log('watcher exit without fill');
})();
