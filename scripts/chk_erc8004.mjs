import { createPublicClient, http, parseAbi } from 'viem';
import { celo } from 'viem/chains';
const pub = createPublicClient({chain:celo,transport:http('https://forno.celo.org',{timeout:20000})});
const REG='0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
const abi = parseAbi(['function tokenURI(uint256) view returns (string)','function ownerOf(uint256) view returns (address)']);
for (const id of [10178n]){
  try{ console.log('agentId',id.toString(),'owner =', await pub.readContract({address:REG,abi,functionName:'ownerOf',args:[id]})); }catch(e){ console.log('owner ERR',String(e.shortMessage||e.message).slice(0,80)); }
  try{ console.log('agentId',id.toString(),'uri   =', await pub.readContract({address:REG,abi,functionName:'tokenURI',args:[id]})); }catch(e){ console.log('uri ERR',String(e.shortMessage||e.message).slice(0,80)); }
}
// 找 Registered 事件
try{
  const logs = await pub.getContractEvents({address:REG,abi:parseAbi(['event Registered(uint256 indexed agentId,string agentURI,address indexed owner)']),eventName:'Registered',args:{agentId:10178n},fromBlock:0n,toBlock:'latest'});
  for (const l of logs) console.log('Registered tx =', l.transactionHash, 'block', l.blockNumber, 'owner', l.args.owner);
}catch(e){ console.log('events ERR', String(e.shortMessage||e.message).slice(0,120)); }
