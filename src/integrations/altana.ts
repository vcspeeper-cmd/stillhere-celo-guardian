import { request } from 'node:http';
import { readFileSync } from 'node:fs';
import { CELO, CELO_SEPOLIA, createClient, deserializeSession, getKey, keyHashForSessionOrKey, signerFromPrivateKey } from '@altananetwork/sdk';
import type { SerializedSession, Session, SessionPermissions } from '@altananetwork/sdk';
import { createPublicClient, http, isAddressEqual, zeroAddress } from 'viem';
import type { Address, Hex } from 'viem';
import { z } from 'zod';
import { ACTIVE_CHAIN_ID, ACTIVE_NETWORK_NAME, attributionCode, budgetAtomic, CHAIN_ID, CONTRACTS, corridors, evmAddress, hexData, positiveAtomic, required, txHash, USDT } from '../config.js';
import type { Config, Corridor } from '../config.js';
import type { Evidence, Plan } from '../db.js';
import { appendAttributionSuffix, verifyAttribution } from './attribution.js';
import type { ChainReader } from './attribution.js';

const calls = (corridor: Corridor) => [
  { to: USDT, signature: 'approve(address,uint256)' },
  { to: CONTRACTS.reactor, signature: 'execute((bytes,bytes))' },
  { to: CONTRACTS.reactor, signature: 'executeBatch((bytes,bytes)[])' },
  { to: corridors[corridor].address, signature: 'transfer(address,uint256)' },
];
export const FEE_CAP = 2n * 10n ** 18n; // CELO/day; do not charge relay gas against the USDT RFQ budget.
export const sessionPermissions = (corridor: Corridor, budget: bigint, localCap: bigint): SessionPermissions => ({
  calls: calls(corridor), spend: [
    { token: USDT, limit: budget, period: 'day' },
    { token: corridors[corridor].address, limit: localCap, period: 'day' },
    { token: zeroAddress, limit: FEE_CAP, period: 'day' },
  ],
});
const bindingSchema = z.object({
  chainId: z.literal(CHAIN_ID), beneficiary: evmAddress, corridor: z.enum(['wBRL', 'wARS', 'cNGN', 'IDRX', 'wMXN', 'wCOP']),
  grantTx: txHash, session: z.object({
    walletAddress: evmAddress, publicKey: hexData.refine(k => /^0x04[0-9a-fA-F]{128}$/.test(k)), expiry: z.number().int().positive(),
    permissions: z.object({
      calls: z.array(z.object({ to: evmAddress, signature: z.string().min(1) }).strict()).length(4),
      spend: z.array(z.object({ token: z.union([evmAddress, z.literal(zeroAddress)]), limit: positiveAtomic, period: z.literal('day') }).strict()).length(3),
    }).strict(),
  }).strict(),
}).strict();
export type AltanaBinding = z.infer<typeof bindingSchema>;
export function readBinding(config: Config) {
  return bindingSchema.parse(JSON.parse(readFileSync(config.e.ALTANA_SESSION_FILE, 'utf8')));
}
export function restoreSession(config: Config, serialized: SerializedSession) {
  return deserializeSession(serialized, signerFromPrivateKey(required(config.e.ALTANA_SESSION_PRIVATE_KEY, 'ALTANA_SESSION_PRIVATE_KEY')));
}
export function validateBinding(b: AltanaBinding, corridor: Corridor, budget: string, beneficiary: Address) {
  if (b.corridor !== corridor || !isAddressEqual(b.beneficiary, beneficiary)) throw new Error('Plan corridor and beneficiary must match the owner-approved Altana session');
  if (isAddressEqual(b.session.walletAddress, beneficiary)) throw new Error('Beneficiary must not be the Altana wallet');
  const rules = new Set(b.session.permissions.calls.map(c => `${c.to.toLowerCase()}:${c.signature}`));
  if (!calls(corridor).every(c => rules.has(`${c.to.toLowerCase()}:${c.signature}`))) throw new Error('Altana session does not match the StillHere call allowlist');
  const spend = new Map(b.session.permissions.spend.map(p => [p.token.toLowerCase(), BigInt(p.limit)]));
  if (spend.get(USDT.toLowerCase()) !== budgetAtomic(budget) || spend.get(zeroAddress) !== FEE_CAP) throw new Error('Plan budget or relay fee cap does not match the Altana session');
  return required(spend.get(corridors[corridor].address.toLowerCase()), 'Altana local-token cap');
}
export function altanaClient(config: Config, alreadyTagged = false, network: 'mainnet' | 'testnet' = 'mainnet') {
  const chain = network === 'mainnet' ? { ...CELO, publicRpcUrl: config.e.CELO_RPC_URL }
    : { ...CELO_SEPOLIA, publicRpcUrl: config.e.CELO_SEPOLIA_RPC_URL };
  return createClient({ chains: [chain], appCode: ['stillhere', attributionCode.parse(config.code)],
    agentIdentity: false, ...(alreadyTagged ? { attribution: false as const } : {}) });
}
export const altanaCodes = (config: Config) => [...new Set(['altana', 'stillhere', config.code])];
export async function checkSession(config: Config, session: Session) {
  if (session.expiry <= Math.floor(Date.now() / 1000)) throw new Error('Altana session has expired');
  const keyHash = keyHashForSessionOrKey(session);
  const reader = createPublicClient({ transport: http(config.e.CELO_RPC_URL, { timeout: 12_000, retryCount: 0 }) });
  const key = await getKey(reader, session.walletAddress, keyHash);
  if (key.isSuperAdmin || key.expiry !== session.expiry) throw new Error('Altana session chain policy does not match the staged grant');
  return keyHash;
}
export type ChainCall = { to: Address; data: Hex; value: bigint };
export type Report = (evidence: Evidence, hash?: Hex, attributed?: boolean) => void;
export async function executeSessionCall(config: Config, reader: ChainReader, session: Session, call: ChainCall, report: Report) {
  // SDK 1.2.0 concatenates an existing suffix rather than merging it; this client submits our exact pretagged call.
  const data = appendAttributionSuffix(call.data, altanaCodes(config));
  report({ to: call.to, calldata: data });
  const result = await altanaClient(config, true, ACTIVE_NETWORK_NAME === 'sepolia' ? 'testnet' : 'mainnet').execute({ session, chainId: ACTIVE_CHAIN_ID, calls: { ...call, data }, feeToken: zeroAddress });
  report({ callsId: result.callsId, relayStatus: result.status }, result.transactionHash);
  if (result.status !== 'CONFIRMED' || !result.transactionHash) throw new Error(`Altana execute ${result.status} (${result.callsId}); reconcile before any manual retry`);
  const receipt = await reader.waitForTransactionReceipt({ hash: result.transactionHash, timeout: 30_000, checkReplacement: false });
  if (receipt.status !== 'success') throw new Error(`Altana transaction reverted: ${result.transactionHash}`);
  const codes = await verifyAttribution(reader, result.transactionHash, altanaCodes(config));
  report({ attributionCodes: codes, blockNumber: receipt.blockNumber.toString() }, result.transactionHash, true);
  return receipt;
}

export function ownerRevoke(config: Config, plan: Plan) {
  const resultSchema = z.object({ txHash: txHash.optional(), alreadyRevoked: z.boolean() });
  const socketPath = config.e.ALTANA_OWNER_SOCKET;
  const body = JSON.stringify({ wallet: plan.altana_wallet_address, publicKey: plan.altana_session_key });
  return new Promise<z.infer<typeof resultSchema>>((resolve, reject) => {
    const req = request({ socketPath, path: '/revoke', method: 'POST', signal: AbortSignal.timeout(210_000),
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 4096) response.destroy(new Error('Altana owner response exceeded 4 KiB'));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        try {
          if (response.statusCode !== 200) throw new Error(`Altana owner rejected revocation (HTTP ${response.statusCode}); check owner process and wallet gas`);
          resolve(resultSchema.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
        } catch (error) { reject(error); }
      });
    });
    req.on('error', error => reject(new Error(`Altana owner socket unavailable (${socketPath}): ${error.message}`)));
    req.end(body);
  });
}
