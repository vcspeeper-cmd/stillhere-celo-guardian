// Celo 主网 Altana 注册 + 会话授权（默认只报价，不花钱）。
//   node scripts/altana-mainnet-grant.mjs            # 报价，打印缺口
//   node scripts/altana-mainnet-grant.mjs --broadcast # 真的有 8.7 CELO 之后才用
//
// 前置：钱包 /root/.secrets/altana-mainnet-wallet.json 里必须已有 >= 9.56 CELO
// （8.6926 注册费 + 10% 缓冲，缓冲由 controller 全额退回）。
import 'dotenv/config';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createPublicClient, http, formatUnits, zeroAddress } from 'viem';
import { celo } from 'viem/chains';
import { createClient, CELO, signerFromPrivateKey, serializeSession } from '@altananetwork/sdk';

const WALLET_FILE = '/root/.secrets/altana-mainnet-wallet.json';
const OUT = '/root/.secrets/altana-mainnet-session.json';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const CONTROLLER = '0x47bA5fc2A5b0CcB24BA3fAC9D4B59400eE9fd1D6';
const RPC = process.env.CELO_RPC_URL || 'https://forno.celo.org';
const broadcast = process.argv.includes('--broadcast');

if (!existsSync(WALLET_FILE)) throw new Error(`missing ${WALLET_FILE} — run scripts/altana-mainnet-quote.mjs first`);
const { privateKey } = JSON.parse(readFileSync(WALLET_FILE, 'utf8'));
const reader = createPublicClient({ chain: celo, transport: http(RPC, { timeout: 30_000, retryCount: 5, retryDelay: 900 }) });

const fee = await reader.readContract({
  address: CONTROLLER,
  abi: [{ name: 'getRegistrationFeeInWei', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] }],
  functionName: 'getRegistrationFeeInWei',
});
const client = createClient({ chains: [CELO], appCode: 'stillhere' });
const wallet = await client.createWallet({ signer: signerFromPrivateKey(privateKey) });

const bal = await reader.getBalance({ address: wallet.address });
const need = (fee * 110n) / 100n;
console.log(JSON.stringify({
  wallet: wallet.address,
  registrationFeeCelo: formatUnits(fee, 18),
  sdkWillSendCelo: formatUnits(need, 18),
  balanceCelo: formatUnits(bal, 18),
  shortfallCelo: bal >= need ? '0' : formatUnits(need - bal, 18),
}, null, 1));
if (!broadcast) {
  if (bal < need) console.log('\n资金不足，未广播。缺口见 shortfallCelo。');
  else console.log('\n资金足够，加 --broadcast 执行 grantSession。');
  process.exit(0);
}
if (bal < need) throw new Error(`insufficient CELO: have ${formatUnits(bal, 18)}, need ${formatUnits(need, 18)}`);

const { generatePrivateKey } = await import('viem/accounts');
const sessionKey = generatePrivateKey();
const expiry = Math.floor(Date.now() / 1000) + 86_400 * 30;
const permissions = {
  calls: [
    { to: USDT, signature: 'transfer(address,uint256)' },
    { to: REACTOR, signature: 'execute((bytes,bytes))' },
  ],
  spend: [
    { token: USDT, limit: 2_000_000n, period: 'day' },
    { token: zeroAddress, limit: 2n * 10n ** 18n, period: 'day' },
  ],
};
const granted = await client.grantSession({
  wallet: { address: wallet.address },
  signer: wallet.signer,
  chainId: 42220,
  sessionSigner: signerFromPrivateKey(sessionKey),
  expiry,
  permissions,
  // 手续费用原生 CELO 付：钱包里没有 USD₮ 时 feeToken=USDT 会在 relay 侧失败。
});
console.log('[grantSession]', granted.status, granted.transactionHash);
if (granted.transactionHash) {
  const rc = await reader.waitForTransactionReceipt({ hash: granted.transactionHash, timeout: 180_000 });
  const out = {
    wallet: wallet.address,
    txHash: granted.transactionHash,
    status: rc.status,
    block: rc.blockNumber.toString(),
    gasUsed: rc.gasUsed.toString(),
    explorer: `https://celoscan.io/tx/${granted.transactionHash}`,
    altanaExplorer: `https://explorer.altana.network/account/${wallet.address}`,
    expiry,
  };
  writeFileSync(OUT, JSON.stringify({ ...out, session: serializeSession(granted), sessionPrivateKey: sessionKey }, null, 1), { mode: 0o600 });
  console.log(JSON.stringify(out, null, 1));
}
