import 'dotenv/config';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { serializeSession, signerFromPrivateKey } from '@altananetwork/sdk';
import { createPublicClient, createWalletClient, http, parseEther, zeroAddress, formatEther } from 'viem';
import { celoSepolia } from 'viem/chains';
import type { Address, Hex } from 'viem';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  ACTIVE_CHAIN_ID, ACTIVE_NETWORK_NAME, ACTIVE_RPC,
  activePaymentTokens, configFrom, required,
} from '../src/config.js';
import { altanaClient, altanaCodes } from '../src/integrations/altana.js';
import { appendAttributionSuffix, verifyAttribution } from '../src/integrations/attribution.js';

/**
 * Altana 在 Celo Sepolia 上跑真实 grantSession（零成本）。
 * Altana 要求全新钱包（"Create a new wallet to continue"），
 * 所以这里生成独立 agent 钱包，从项目钱包转 gas，再授权 scoped session key。
 *
 * 用法: STILLHERE_NETWORK=sepolia npx tsx scripts/altana-sepolia-session.ts [--broadcast]
 */
const config = configFrom(process.env);
const funderKey = required(process.env.ALTANA_FUNDER_PRIVATE_KEY as `0x${string}` | undefined, 'ALTANA_FUNDER_PRIVATE_KEY');
const broadcast = process.argv.includes('--broadcast');
const WALLET_FILE = '/root/.secrets/altana-sepolia-wallet.json';
const SESSION_FILE = '/root/.secrets/altana-sepolia-session.json';

const usdc = activePaymentTokens.USDC.address;
const FEE_CAP = 2n * 10n ** 18n;
const SPEND_CAP = 1_000_000n;

const permissions = {
  calls: [{ to: usdc, signature: 'transfer(address,uint256)' }],
  spend: [
    { token: usdc, limit: SPEND_CAP, period: 'day' as const },
    { token: zeroAddress, limit: FEE_CAP, period: 'day' as const },
  ],
};

// --- 1. 取或生成 Altana agent 钱包 ---
let agentKey: Hex;
if (existsSync(WALLET_FILE)) {
  agentKey = JSON.parse(readFileSync(WALLET_FILE, 'utf8')).privateKey as Hex;
  console.log(`[wallet] 复用已有 agent 钱包 ${WALLET_FILE}`);
} else {
  agentKey = generatePrivateKey();
  mkdirSync(dirname(WALLET_FILE), { recursive: true, mode: 0o700 });
  writeFileSync(WALLET_FILE, JSON.stringify({ privateKey: agentKey, note: 'Altana Sepolia agent wallet (fresh, required by relay)' }, null, 1), { mode: 0o600 });
  console.log(`[wallet] 新生成 agent 钱包 → ${WALLET_FILE}`);
}
const agent = privateKeyToAccount(agentKey);
const funder = privateKeyToAccount(funderKey);

const reader = createPublicClient({ chain: celoSepolia, transport: http(ACTIVE_RPC, { timeout: 20_000 }) });
const bal = await reader.getBalance({ address: agent.address });

console.log(JSON.stringify({
  network: ACTIVE_NETWORK_NAME, chainId: ACTIVE_CHAIN_ID,
  agentWallet: agent.address, agentBalance: formatEther(bal),
  funder: funder.address, usdc,
}, null, 1));

// --- 2. 给 agent 钱包转 gas ---
const NEED_CELO = parseEther('0.3');
const NEED_USDC = 2_000_000n; // 2 USDC 作为 relay gas 费
const usdcBal = await reader.readContract({
  address: usdc, abi: [{ name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] }] as const,
  functionName: 'balanceOf', args: [agent.address],
}) as bigint;

if (bal < NEED_CELO || usdcBal < NEED_USDC) {
  if (!broadcast) {
    console.log(`\n(dry-run) 需要给 ${agent.address} 转 ${formatEther(NEED_CELO - bal)} CELO + ${Number(NEED_USDC - usdcBal) / 1e6} USDC`);
    process.exit(0);
  }
  const wallet = createWalletClient({ account: funder, chain: celoSepolia, transport: http(ACTIVE_RPC) });
  if (bal < NEED_CELO) {
    console.log(`\n[fund] 转 ${formatEther(NEED_CELO - bal)} CELO → ${agent.address}`);
    const h = await wallet.sendTransaction({ to: agent.address, value: NEED_CELO - bal });
    await reader.waitForTransactionReceipt({ hash: h, timeout: 120_000 });
    console.log(`[fund] CELO tx ${h}`);
  }
  if (usdcBal < NEED_USDC) {
    console.log(`[fund] 转 ${Number(NEED_USDC - usdcBal) / 1e6} USDC → ${agent.address}`);
    const h2 = await wallet.writeContract({
      address: usdc, abi: [{ name: 'transfer', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'v', type: 'uint256' }], outputs: [{ type: 'bool' }] }] as const,
      functionName: 'transfer', args: [agent.address, NEED_USDC - usdcBal],
    });
    await reader.waitForTransactionReceipt({ hash: h2, timeout: 120_000 });
    console.log(`[fund] USDC tx ${h2}`);
  }
}

if (!broadcast) {
  console.log('\n(dry-run) 加 --broadcast 执行 grantSession');
  process.exit(0);
}

// --- 3. grantSession ---
const sessionKey = generatePrivateKey();
const sessionSigner = signerFromPrivateKey(sessionKey);
const expiry = Math.floor(Date.now() / 1000) + 86_400 * 7;

const client = altanaClient(config, false, 'testnet');

// Altana 钱包必须是 smart account：先在 relay 注册（counterfactual，无链上交易）
console.log('\n[0] createWallet（在 relay 注册 smart account）…');
const adminSigner = signerFromPrivateKey(agentKey);
const altanaWallet = await client.createWallet({ signer: adminSigner });
console.log('    wallet address =', altanaWallet.address);

console.log('\n[1] grantSession …');
const granted = await client.grantSession({
  wallet: { address: altanaWallet.address },
  signer: altanaWallet.signer,
  chainId: ACTIVE_CHAIN_ID,
  sessionSigner,
  expiry,
  permissions,
  feeToken: usdc,
});
console.log('[grant] status=%s tx=%s', granted.status, granted.transactionHash);

if (granted.status !== 'granted' || !granted.transactionHash) {
  console.log('❌ grantSession 未成功', JSON.stringify(granted.legs, null, 1));
  process.exit(1);
}

const receipt = await reader.waitForTransactionReceipt({ hash: granted.transactionHash, timeout: 120_000 });
// relay 代发交易，calldata 由 Altana 构造，我们的 ERC-8021 后缀进不去 —— 记录但不阻断
let tags: string[] = [];
try {
  tags = await verifyAttribution(reader as never, granted.transactionHash, altanaCodes(config));
} catch {
  console.log('   ⚠ 归因标签未出现在 relay calldata（Altana relay 架构限制），grantSession 本身已成功');
}

const out = {
  stage: 'grantSession',
  agentWallet: agent.address,
  sessionSigner: sessionSigner.address,
  txHash: granted.transactionHash,
  status: receipt.status,
  block: receipt.blockNumber.toString(),
  gasUsed: receipt.gasUsed.toString(),
  attributionCodes: tags,
  explorer: `https://celo-sepolia.blockscout.com/tx/${granted.transactionHash}`,
  expiry,
};
writeFileSync(SESSION_FILE, JSON.stringify({ ...out, session: serializeSession(granted), sessionPrivateKey: sessionKey }, null, 1), { mode: 0o600 });
console.log(JSON.stringify(out, null, 1));

// --- 4. 用 session 执行一次 USDC.transfer 证明 scoped key 可用 ---
console.log('\n[2] 用 session 执行 USDC.transfer …');
const { executeSessionCall } = await import('../src/integrations/altana.js');
const amount = 1000n;
const transferData = appendAttributionSuffix(
  `0xa9059cbb${agent.address.toLowerCase().replace('0x', '').padStart(64, '0')}${amount.toString(16).padStart(64, '0')}` as Hex,
  altanaCodes(config)
);
try {
  const r = await executeSessionCall(config as never, reader as never, granted, { to: usdc, data: transferData, value: 0n }, (ev, hash) => {
    console.log('   [report]', JSON.stringify(ev));
    if (hash) console.log('   [tx]', hash);
  });
  console.log(JSON.stringify({ stage: 'executeSessionCall', txHash: r.transactionHash, status: r.status, block: r.blockNumber.toString(), explorer: `https://celo-sepolia.blockscout.com/tx/${r.transactionHash}` }, null, 1));
} catch (e) {
  console.log('   execute 失败（grantSession 已成功）：', (e as Error).message.slice(0, 300));
}
process.exit(0);
