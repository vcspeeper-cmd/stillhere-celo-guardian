import 'dotenv/config';
import { encodeFunctionData, parseEventLogs } from 'viem';
import { CONTRACTS, IDENTITY_ABI, REGISTRATION_PATH, configFrom, required } from '../src/config.js';
import { createTaggedWalletClient, publicClient, verifyAttribution } from '../src/integrations/attribution.js';

const config = configFrom(process.env);
const key = required(process.env.ERC8004_OWNER_PRIVATE_KEY as `0x${string}` | undefined, 'ERC8004_OWNER_PRIVATE_KEY');
const baseUrl = required(config.e.PUBLIC_BASE_URL, 'PUBLIC_BASE_URL').replace(/\/$/, '');
const agentUri = `${baseUrl}${REGISTRATION_PATH}`;
const broadcast = process.argv.includes('--broadcast');

const data = encodeFunctionData({ abi: IDENTITY_ABI, functionName: 'register', args: [agentUri] });
if (!broadcast) {
  console.log(JSON.stringify({
    dryRun: true,
    hint: 'Pass --broadcast with a funded Celo mainnet ERC8004_OWNER_PRIVATE_KEY to register on-chain.',
    registry: CONTRACTS.identity,
    agentUri,
    attributionCodes: config.codes,
    calldataPrefix: data.slice(0, 26),
  }, null, 2));
  process.exit(0);
}

const wallet = createTaggedWalletClient(key, config.e.CELO_RPC_URL, 'mainnet', config.codes);
const reader = publicClient(config.e.CELO_RPC_URL);
const hash = await wallet.writeContract({
  address: CONTRACTS.identity,
  abi: IDENTITY_ABI,
  functionName: 'register',
  args: [agentUri],
});
const receipt = await reader.waitForTransactionReceipt({ hash, timeout: 60_000 });
const tags = await verifyAttribution(reader, hash, config.codes);
const events = parseEventLogs({ abi: IDENTITY_ABI, eventName: 'Registered', logs: receipt.logs });
console.log(JSON.stringify({
  txHash: hash,
  attributionCodes: tags,
  agentId: events[0]?.args.agentId?.toString() ?? null,
  agentUri,
}, null, 2));
