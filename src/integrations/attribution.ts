import { ERC_8021_MARKER, fromDataSuffix, toDataSuffix, verifyTx, withAttribution } from '@celo/attribution-tags';
import { concatHex, createPublicClient, createWalletClient, http, size, sliceHex, stringToHex } from 'viem';
import type { Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { celo, celoSepolia } from 'viem/chains';

export { codeFromRepo, fromDataSuffix, toDataSuffix, verifyTx, withAttribution } from '@celo/attribution-tags';

export function appendAttributionSuffix(data: Hex, codes: readonly string[]): Hex {
  const existing = fromDataSuffix(data);
  if (!existing) {
    if (data.toLowerCase().endsWith(ERC_8021_MARKER.slice(2))) throw new Error('Malformed ERC-8021 suffix');
    return concatHex([data, toDataSuffix(codes)]);
  }
  if (codes.every(code => existing.codes.includes(code))) return data;
  if (existing.schemaId !== 0) throw new Error('Cannot replace a role-based ERC-8021 attribution suffix');
  return concatHex([
    sliceHex(data, 0, size(data) - size(toDataSuffix(existing.codes))),
    toDataSuffix([...new Set([...existing.codes, ...codes])]),
  ]);
}

export function createTaggedWalletClient(privateKey: Hex, rpcUrl: string, network: 'mainnet' | 'testnet', codes: readonly string[]) {
  return createWalletClient({ account: privateKeyToAccount(privateKey), chain: network === 'mainnet' ? celo : celoSepolia,
    transport: http(rpcUrl, { timeout: 12_000, retryCount: 0 }),
  }).extend(withAttribution(codes));
}
export function publicClient(rpcUrl: string, network: 'mainnet' | 'testnet' = 'mainnet') {
  return createPublicClient({ chain: network === 'mainnet' ? celo : celoSepolia, transport: http(rpcUrl, { timeout: 12_000, retryCount: 0 }) });
}
export type ChainReader = ReturnType<typeof publicClient>;
export async function verifyAttribution(client: ChainReader, hash: Hex, codes: readonly string[], orchestrators?: readonly string[]) {
  const decoded = await verifyTx({ client, hash, orchestrators });
  if (!decoded || !codes.every(code => decoded.codes.includes(code))) throw new Error(`ERC-8021 verification failed for ${hash}`);
  return decoded.codes;
}
export const drillCalldata = (step: string, codes: readonly string[]) => appendAttributionSuffix(stringToHex(`StillHere:dry-run:${step}`), codes);
