import { randomBytes } from 'node:crypto';
import { decodeFunctionData, encodeFunctionData, erc20Abi, formatUnits, isAddressEqual, parseAbi, parseEventLogs } from 'viem';
import type { Address, Hex } from 'viem';
import { z } from 'zod';
import { atomic, CHAIN_ID, CONTRACTS, corridors, evmAddress, hexData, positiveAtomic, TEXTILE_URL, USDT } from '../config.js';
import type { Corridor } from '../config.js';
import { appendAttributionSuffix } from './attribution.js';
import type { ChainReader } from './attribution.js';
import type { ChainCall, Report } from './altana.js';

export const REQUEST_TIMEOUT_MS = 75_000;
// Verified Celo LimitOrderReactor ABI (Blockscout). RFQ wallet execution does not use callback selectors.
export const reactorAbi = parseAbi([
  'function execute((bytes order, bytes sig) order) payable',
  'function executeBatch((bytes order, bytes sig)[] orders) payable',
]);
const noQuote = z.object({ status: z.literal('no_quote'), reason: z.string().max(120), availableSellAmount: atomic.optional(),
  reservedUntil: z.string().optional(), retryAfterMs: z.number().nonnegative().optional(), routing: z.record(z.unknown()).optional() });
const preview = z.discriminatedUnion('status', [noQuote, z.object({
  status: z.literal('preview'), sellAmount: positiveAtomic, buyAmount: positiveAtomic, feeAmount: atomic,
  takerPays: positiveAtomic, rateRay: positiveAtomic, availableSellAmount: atomic.optional(), routing: z.record(z.unknown()).optional(),
})]);
const transaction = z.object({ to: evmAddress, data: hexData, value: z.literal('0'), chainId: z.literal(CHAIN_ID) });
const quoted = z.object({ status: z.literal('quoted'), quote: z.object({
  reactor: evmAddress, taker: evmAddress, takerPays: positiveAtomic, buyAmount: positiveAtomic, feeAmount: atomic,
  expiresAt: z.string().datetime({ offset: true }), orderDeadline: z.string().datetime({ offset: true }),
}), transactions: z.object({ approval: transaction.nullish(), swap: transaction }) });
const firmQuote = z.discriminatedUnion('status', [quoted, noQuote]);
export type Quote = z.infer<typeof quoted> & { rfqId: string; claimToken: string };
const auth = (key?: string): Record<string, string> => key ? { authorization: `Bearer ${key}` } : {};
const input = (symbol: Corridor, sellAmount: bigint) => ({ chainId: CHAIN_ID, sellToken: USDT, buyToken: corridors[symbol].address, sellAmount: sellAmount.toString() });

export const takerTypes = { TakerControl: [
  { name: 'taker', type: 'address' }, { name: 'chainId', type: 'uint256' },
  { name: 'nonce', type: 'bytes32' }, { name: 'issuedAt', type: 'uint256' },
] } as const;
export function takerControl(taker: Address, issuedAt: number, nonce: Hex) {
  return { domain: { name: 'Textile Taker Control', version: '1', chainId: CHAIN_ID }, types: takerTypes,
    primaryType: 'TakerControl', message: { taker, chainId: BigInt(CHAIN_ID), nonce, issuedAt: BigInt(issuedAt) } } as const;
}

export class Textile {
  constructor(private readonly fetcher: typeof fetch = fetch, private readonly key?: string) {}
  async #post(path: string, body: unknown, timeout: number, headers?: Record<string, string>) {
    const response = await this.fetcher(`${TEXTILE_URL}/rfq/${path}`, { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(timeout), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Textile ${path.split('/').at(-1)} HTTP ${response.status}${response.status === 401 ? '; check partner key or TakerControl' : ''}`);
    }
    return response;
  }
  async previewCorridorQuote(symbol: Corridor, sellAmount: bigint) {
    const response = await this.#post('preview', input(symbol, sellAmount), 30_000);
    return z.object({ data: preview }).parse(await response.json()).data;
  }
  async requestFirmQuote(symbol: Corridor, sellAmount: bigint, taker: Address,
    sign: (typed: ReturnType<typeof takerControl>) => Promise<Hex>, saveClaim: (rfqId: string, token: string) => void): Promise<Quote> {
    const credentials = this.key ? { includeAttribution: false } : { takerProof: await signTakerControlProof(taker, sign) };
    const response = await this.#post('request', { ...input(symbol, sellAmount), taker, ...credentials }, REQUEST_TIMEOUT_MS, auth(this.key));
    const { data } = z.object({ data: z.record(z.unknown()) }).parse(await response.json());
    // The claim is never replayed, including a no_quote result; persist it before validation or any other I/O.
    const claim = z.object({ rfqId: z.string().regex(/^rfq_[a-zA-Z0-9_-]+$/), claimToken: z.string().min(1).max(512) }).parse({
      ...data, rfqId: data.rfqId ?? data.id,
    });
    saveClaim(claim.rfqId, claim.claimToken);
    const firm = firmQuote.parse(data);
    if (firm.status === 'no_quote') throw new Error(`Textile no_quote: ${firm.reason}`);
    if (!isAddressEqual(firm.quote.taker, taker) || !isAddressEqual(firm.quote.reactor, CONTRACTS.reactor) || BigInt(firm.quote.takerPays) > sellAmount) {
      throw new Error('Textile taker, reactor or spend exceeds the requested scope');
    }
    return { ...firm, ...claim };
  }
  async submit(q: Quote, hash: Hex) {
    const response = await this.#post(`${q.rfqId}/submit`, { txHash: hash }, 20_000, { 'X-Rfq-Claim': q.claimToken });
    await response.body?.cancel();
  }
}
export function assertUnexpired(quote: Quote, now = Date.now()) {
  if (now >= Math.min(Date.parse(quote.quote.expiresAt), Date.parse(quote.quote.orderDeadline))) throw new Error('Textile quote expired; no swap sent');
}
export function textileSwap(quote: Pick<Quote, 'transactions'>, codes: readonly string[]) {
  const swap = quote.transactions.swap;
  if (!isAddressEqual(swap.to, CONTRACTS.reactor) || swap.chainId !== CHAIN_ID || swap.value !== '0') throw new Error('Unexpected Textile swap target, value or chain');
  decodeFunctionData({ abi: reactorAbi, data: swap.data });
  return { to: swap.to, data: appendAttributionSuffix(swap.data, codes), value: 0n };
}
export function textileApproval(quote: Quote) {
  const approval = quote.transactions.approval;
  if (!approval || !isAddressEqual(approval.to, USDT)) throw new Error('Textile approval missing or not for the real USDT token');
  const decoded = decodeFunctionData({ abi: erc20Abi, data: approval.data });
  if (decoded.functionName !== 'approve' || !isAddressEqual(decoded.args[0], CONTRACTS.reactor) || decoded.args[1] !== BigInt(quote.quote.takerPays)) {
    throw new Error('Textile approval exceeds the exact quoted USDT allowance');
  }
  return { to: approval.to, data: approval.data, value: 0n };
}
export function ripioLink(symbol: Corridor, amount: bigint, address: Address) {
  const t = corridors[symbol];
  if (!('country' in t)) return undefined;
  const query = new URLSearchParams({ country: t.country, chain: String(CHAIN_ID), token: symbol.toUpperCase(), amount: formatUnits(amount, t.decimals), address });
  return `https://ramp.ripio.com/?${query}`;
}

export async function signTakerControlProof(taker: Address, sign: (typed: ReturnType<typeof takerControl>) => Promise<Hex>) {
  const nonce: Hex = `0x${randomBytes(32).toString('hex')}`;
  const issuedAt = Date.now();
  return { nonce, issuedAt, signature: await sign(takerControl(taker, issuedAt, nonce)) };
}

type SendScoped = (call: ChainCall, report: Report) => Promise<Awaited<ReturnType<ChainReader['waitForTransactionReceipt']>>>;

export async function executeCorridorPayout(options: {
  textile: Textile; quote: Quote; taker: Address; corridor: Corridor; codes: readonly string[];
  reader: ChainReader; send: SendScoped; report: Report; localCap: bigint; ensureAllowed: () => void;
}) {
  const { textile, quote, taker, corridor, codes, reader, send, report, localCap, ensureAllowed } = options;
  const buy = BigInt(quote.quote.buyAmount);
  if (buy > localCap) throw new Error('Textile quote exceeds the owner-approved local-token cap');
  const swap = textileSwap(quote, codes);
  const allowance = await reader.readContract({ address: USDT, abi: erc20Abi, functionName: 'allowance', args: [taker, CONTRACTS.reactor] });
  const approve = async (call: ChainCall, label: 'approvalReset' | 'approval') => {
    assertUnexpired(quote);
    ensureAllowed();
    await send(call, (data, hash, verified) => report({ [label]: { ...data, ...(hash ? { hash, verified } : {}) } }));
  };
  if (allowance < BigInt(quote.quote.takerPays)) {
    const approval = textileApproval(quote);
    if (allowance > 0n) await approve({ to: USDT, value: 0n,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [CONTRACTS.reactor, 0n] }) }, 'approvalReset');
    await approve(approval, 'approval');
  }
  assertUnexpired(quote);
  ensureAllowed();
  const receipt = await send(swap, report);
  // A lost RFQ reporting response cannot invalidate a mined fill or justify a second swap.
  try { await textile.submit(quote, receipt.transactionHash); report({ rfqSubmit: 'reported' }); }
  catch { report({ rfqSubmit: 'unconfirmed; reconcile same hash with Textile' }); }
  const token = corridors[corridor].address;
  const credits = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs.filter(log => isAddressEqual(log.address, token)) })
    .filter(log => isAddressEqual(log.args.to, taker) && !isAddressEqual(log.args.from, taker))
    .reduce((sum, log) => sum + log.args.value, 0n);
  if (credits !== buy) throw new Error('Swap receipt did not transfer the quoted corridor amount to the Altana wallet; payout blocked');
  return credits;
}

export function beneficiaryTransfer(symbol: Corridor, amount: bigint, address: Address): ChainCall {
  return { to: corridors[symbol].address, value: 0n,
    data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [address, amount] }) };
}
