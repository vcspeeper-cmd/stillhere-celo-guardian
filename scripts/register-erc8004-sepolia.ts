import 'dotenv/config';
import { encodeFunctionData, parseEventLogs } from 'viem';
import { CONTRACTS, IDENTITY_ABI, REGISTRATION_PATH, configFrom, required } from '../src/config.js';
import { createTaggedWalletClient, publicClient, verifyAttribution } from '../src/integrations/attribution.js';

/**
 * 在 Celo Sepolia 注册 ERC-8004 agent（零成本，testnet）。
 * 用法: npx tsx scripts/register-erc8004-sepolia.ts [--broadcast]
 */
const config = configFrom(process.env);
const key = required(process.env.ERC8004_OWNER_PRIVATE_KEY as `0x${string}` | undefined, 'ERC8004_OWNER_PRIVATE_KEY');
const baseUrl = required(config.e.PUBLIC_BASE_URL, 'PUBLIC_BASE_URL').replace(/\/$/, '');
const agentUri = `${baseUrl}${REGISTRATION_PATH}`;
const rpc = config.e.CELO_SEPOLIA_RPC_URL;
const registry = CONTRACTS.identitySepolia;
const broadcast = process.argv.includes('--broadcast');

const data = encodeFunctionData({ abi: IDENTITY_ABI, functionName: 'register', args: [agentUri] });
if (!broadcast) {
  console.log(JSON.stringify({
    dryRun: true,
    network: 'celo-sepolia',
    chainId: 11142220,
    rpc,
    registry,
    agentUri,
    attributionCodes: config.codes,
    calldataPrefix: data.slice(0, 26),
    hint: 'Pass --broadcast to register on Celo Sepolia (free testnet).',
  }, null, 2));
  process.exit(0);
}

const wallet = createTaggedWalletClient(key, rpc, 'testnet', config.codes);
const reader = publicClient(rpc, 'testnet');
const hash = await wallet.writeContract({
  address: registry,
  abi: IDENTITY_ABI,
  functionName: 'register',
  args: [agentUri],
});
console.log(JSON.stringify({ submitted: hash, waiting: true }));
const receipt = await reader.waitForTransactionReceipt({ hash, timeout: 120_000 });
const tags = await verifyAttribution(reader, hash, config.codes);
const events = parseEventLogs({ abi: IDENTITY_ABI, eventName: 'Registered', logs: receipt.logs });
console.log(JSON.stringify({
  network: 'celo-sepolia',
  txHash: hash,
  status: receipt.status,
  blockNumber: receipt.blockNumber.toString(),
  gasUsed: receipt.gasUsed.toString(),
  attributionCodes: tags,
  agentId: events[0]?.args.agentId?.toString() ?? null,
  agentUri,
  explorer: `https://celo-sepolia.blockscout.com/tx/${hash}`,
}, null, 2));
