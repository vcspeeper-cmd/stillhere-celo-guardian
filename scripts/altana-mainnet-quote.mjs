// 主网 Altana 会话授权报价（零成本，不广播）。
// 目的：拿到 Celo mainnet 上 createWallet + grantSession 的真实花费，判断能否负担。
import 'dotenv/config';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { createPublicClient, http, formatUnits, zeroAddress } from 'viem';
import { celo } from 'viem/chains';
import { createClient, CELO, signerFromPrivateKey } from '@altananetwork/sdk';

const WALLET_FILE = '/root/.secrets/altana-mainnet-wallet.json';
const USDT = '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e';
const REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';
const RPC = process.env.CELO_RPC_URL || 'https://forno.celo.org';

let key;
if (existsSync(WALLET_FILE)) {
  key = JSON.parse(readFileSync(WALLET_FILE, 'utf8')).privateKey;
  console.log('[wallet] 复用', WALLET_FILE);
} else {
  key = generatePrivateKey();
  mkdirSync('/root/.secrets', { recursive: true, mode: 0o700 });
  writeFileSync(WALLET_FILE, JSON.stringify({ privateKey: key, note: 'Altana Celo mainnet admin (fresh EOA, nonce 0)' }, null, 1), { mode: 0o600 });
  console.log('[wallet] 新建', WALLET_FILE);
}
const admin = privateKeyToAccount(key);
const reader = createPublicClient({ chain: celo, transport: http(RPC, { timeout: 30_000 }) });

const [celoBal, usdtBal, nonce] = await Promise.all([
  reader.getBalance({ address: admin.address }),
  reader.readContract({ address: USDT, abi: [{ name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'a', type: 'address' }], outputs: [{ type: 'uint256' }] }], functionName: 'balanceOf', args: [admin.address] }),
  reader.getTransactionCount({ address: admin.address }),
]);
console.log(JSON.stringify({ admin: admin.address, nonce, celo: formatUnits(celoBal, 18), usdt: formatUnits(usdtBal, 6) }, null, 1));

const client = createClient({ chains: [CELO], appCode: 'stillhere' });
const wallet = await client.createWallet({ signer: signerFromPrivateKey(key) });
console.log('[createWallet] address =', wallet.address, '(counterfactual, 无链上交易)');

const sessionKey = generatePrivateKey();
const sessionSigner = signerFromPrivateKey(sessionKey);
const expiry = Math.floor(Date.now() / 1000) + 86_400 * 7;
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

const quote = await client.quoteGrantSession({
  wallet: { address: wallet.address },
  signer: wallet.signer,
  chainId: 42220,
  sessionSigner,
  expiry,
  permissions,
  feeToken: USDT,
});
const show = JSON.parse(JSON.stringify(quote, (k, v) => (typeof v === 'bigint' ? v.toString() : v)));
console.log('[quoteGrantSession]', JSON.stringify(show, null, 1));
writeFileSync('/tmp/altana-mainnet-quote.json', JSON.stringify({ wallet: wallet.address, sessionKey, quote: show }, null, 1), { mode: 0o600 });
