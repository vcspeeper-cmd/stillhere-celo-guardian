import { createPublicClient, http, parseAbi } from 'viem';
import fs from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';

const VISA = '0xCa97f7586CF9De62B8ca516d7Ee25f6AEae5e109';
const abi = parseAbi([
  'function getTier(uint256 agentId) view returns (uint8)',
  'function getMetrics(uint256 agentId) view returns (uint256 transactionCount, uint256 volumeUsd, uint64 lastUpdated)',
  'function getVisaWallet(uint256 agentId) view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function tokenURI(uint256) view returns (string)',
]);
const w = JSON.parse(fs.readFileSync('/root/.stillhere-wallet.json','utf8'));
const acct = privateKeyToAccount(w.privateKey.startsWith('0x')?w.privateKey:'0x'+w.privateKey);
const id = BigInt(acct.address);
const c = createPublicClient({ transport: http('https://forno.celo.org') });

const tier = await c.readContract({ address: VISA, abi, functionName: 'getTier', args: [id] });
const metrics = await c.readContract({ address: VISA, abi, functionName: 'getMetrics', args: [id] });
const vw = await c.readContract({ address: VISA, abi, functionName: 'getVisaWallet', args: [id] });
const bal = await c.readContract({ address: VISA, abi, functionName: 'balanceOf', args: [acct.address] });
console.log(JSON.stringify({ agentId: id.toString(), wallet: acct.address, tier: Number(tier), metrics: metrics.map(String), visaWallet: vw, nftBalance: String(bal) }, null, 1));
