import { setTimeout as delay } from 'node:timers/promises';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import type { FacilitatorClient, RoutesConfig } from '@x402/core/server';
import { decodePaymentResponseHeader } from '@x402/core/http';
import type { PaymentRequirements } from '@x402/core/types';
import { authorizationTypes, toFacilitatorEvmSigner } from '@x402/evm';
import { ExactEvmScheme as BuyerScheme } from '@x402/evm/exact/client';
import { ExactEvmScheme as SellerScheme } from '@x402/evm/exact/server';
import { ExactEvmScheme as SettlementScheme } from '@x402/evm/exact/facilitator';
import { paymentMiddleware } from '@x402/express';
import { wrapFetchWithPayment, x402Client } from '@x402/fetch';
import type { RequestHandler } from 'express';
import { isAddressEqual, verifyTypedData } from 'viem';
import type { Address, Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { z } from 'zod';
import { ACTIVE_CHAIN_ID, ACTIVE_FACILITATOR, ACTIVE_NETWORK_CAIP, ACTIVE_NETWORK_NAME, ACTIVE_RPC, DISPATCH_PATH, WELLNESS_PATH, activePaymentTokens, evmAddress, positiveAtomic, required, txHash } from '../config.js';
import type { Config } from '../config.js';
import { appendAttributionSuffix, createTaggedWalletClient, publicClient, verifyAttribution } from './attribution.js';
import type { Report } from './altana.js';
import { makeSelfAgent } from './selfAgent.js';

export const DRY_PAY_TO: Address = '0x000000000000000000000000000000000000dEaD';
const WELLNESS_CENTS = '10000';
const DISPATCH_CENTS = '20000';
const allAssets = Object.values(activePaymentTokens);
export const amountFor = (path: string) => path === WELLNESS_PATH ? WELLNESS_CENTS : DISPATCH_CENTS;
export const assetsFor = (path: string) => path === WELLNESS_PATH ? allAssets : Object.values(activePaymentTokens);
const authorization = z.object({ from: evmAddress, to: evmAddress, value: positiveAtomic,
  validAfter: z.string().regex(/^\d{1,16}$/), validBefore: z.string().regex(/^\d{1,16}$/), nonce: txHash });
const payment = z.object({ authorization, signature: z.string().regex(/^0x[\da-f]{130}$/i).transform(s => s as Hex) });

export const routes = (payTo: Address, mode: Config['mode']): RoutesConfig => Object.fromEntries([WELLNESS_PATH, DISPATCH_PATH].map(path => [
  `POST ${path}`, {
    accepts: assetsFor(path).map(token => ({ scheme: 'exact', network: ACTIVE_NETWORK_CAIP, payTo, maxTimeoutSeconds: 90,
      price: { amount: amountFor(path), asset: token.address,
        extra: { name: token.name, version: token.version, assetTransferMethod: token.assetTransferMethod, paymentFlow: 'upfront' } } })),
    description: path === WELLNESS_PATH ? 'StillHere wellness check' : 'StillHere caregiver notification',
    mimeType: 'application/json', unpaidResponseBody: () => ({ contentType: 'application/json', body: { mode, error: 'payment_required' } }),
  },
]));

function dryFacilitator(): FacilitatorClient {
  const used = new Map<string, number>();
  const verify: FacilitatorClient['verify'] = async (payload, requirements) => {
    const parsed = payment.safeParse(payload.payload);
    const token = allAssets.find(t => t.address.toLowerCase() === requirements.asset.toLowerCase());
    if (!parsed.success || !token) return { isValid: false, invalidReason: 'invalid_dry_payment_payload' };
    const { authorization: a, signature } = parsed.data;
    const now = Math.floor(Date.now() / 1000);
    const validAfter = Number(a.validAfter), validBefore = Number(a.validBefore);
    if (payload.x402Version !== 2 || requirements.network !== ACTIVE_NETWORK_CAIP || !isAddressEqual(a.to, evmAddress.parse(requirements.payTo)) ||
        a.value !== requirements.amount || validAfter > now || validBefore <= now || validBefore > now + 120) {
      return { isValid: false, invalidReason: 'dry_payment_outside_requirements' };
    }
    const isValid = await verifyTypedData({ address: a.from,
      domain: { name: token.name, version: token.version, chainId: ACTIVE_CHAIN_ID, verifyingContract: token.address },
      types: authorizationTypes, primaryType: 'TransferWithAuthorization', signature,
      message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
    }).catch(() => false);
    return { isValid, payer: a.from, ...(isValid ? {} : { invalidReason: 'invalid_dry_payment_signature' }) };
  };
  return {
    getSupported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network: ACTIVE_NETWORK_CAIP }], extensions: [], signers: {} }),
    verify,
    async settle(payload, requirements) {
      const result = await verify(payload, requirements);
      const base = { transaction: '', network: ACTIVE_NETWORK_CAIP } as const;
      if (!result.isValid) return { ...base, success: false, errorReason: result.invalidReason };
      const { authorization: a } = payment.parse(payload.payload);
      const now = Math.floor(Date.now() / 1000);
      for (const [id, exp] of used) if (exp <= now) used.delete(id);
      const id = `${requirements.asset.toLowerCase()}:${a.from}:${a.nonce.toLowerCase()}`;
      if (used.has(id) || used.size >= 10_000) return { ...base, success: false, errorReason: 'dry_payment_replayed_or_busy' };
      used.set(id, Number(a.validBefore));
      return { ...base, success: true, payer: a.from };
    },
  };
}

export function liveFacilitator(config: Config): FacilitatorClient {
  const key = required(config.e.X402_API_KEY, 'X402_API_KEY');
  const hosted = new HTTPFacilitatorClient({ url: ACTIVE_FACILITATOR, timeoutMs: 20_000, createAuthHeaders: async () => {
    const h = { 'X-API-Key': key };
    return { verify: h, settle: h, supported: h };
  } });
  // Celo's hosted /supported does not advertise builder-code. Validate remotely but settle with a dedicated tagged gas signer.
  const wallet = createTaggedWalletClient(required(config.e.X402_SETTLER_PRIVATE_KEY, 'X402_SETTLER_PRIVATE_KEY'), ACTIVE_RPC, ACTIVE_NETWORK_NAME === 'sepolia' ? 'testnet' : 'mainnet', config.codes);
  const reader = publicClient(ACTIVE_RPC, ACTIVE_NETWORK_NAME === 'sepolia' ? 'testnet' : 'mainnet');
  const local = new SettlementScheme(toFacilitatorEvmSigner({ address: wallet.account.address,
    readContract: args => reader.readContract(args),
    verifyTypedData: async ({ address, signature, domain, message, primaryType }) => {
      if (primaryType !== 'TransferWithAuthorization') return false;
      const parsedDomain = z.object({ name: z.string(), version: z.string(), chainId: z.coerce.number().pipe(z.literal(ACTIVE_CHAIN_ID)), verifyingContract: evmAddress }).parse(domain);
      const parsed = z.object({ from: evmAddress, to: evmAddress, value: z.coerce.bigint(),
        validAfter: z.coerce.bigint(), validBefore: z.coerce.bigint(), nonce: txHash }).parse(message);
      return reader.verifyTypedData({ address, signature, domain: parsedDomain, types: authorizationTypes,
        primaryType: 'TransferWithAuthorization', message: parsed });
    },
    getCode: args => reader.getCode(args), waitForTransactionReceipt: args => reader.waitForTransactionReceipt({ ...args, checkReplacement: false }),
    writeContract: args => wallet.writeContract(args),
    sendTransaction: args => wallet.sendTransaction({ ...args, data: appendAttributionSuffix(args.data, config.codes) }),
  }, { confirmationTimeoutMs: 30_000 }));
  return {
    getSupported: () => hosted.getSupported(), verify: (p, r) => hosted.verify(p, r),
    async settle(p, r) {
      const result = await local.settle(p, r);
      if (result.success) await verifyAttribution(reader, txHash.parse(result.transaction), config.codes);
      return result;
    },
  };
}

type PaymentContext = { path: string; agent: string; reserve: () => boolean };
export function sellerGate(config: Config, current: () => PaymentContext | undefined, testFacilitator?: FacilitatorClient): RequestHandler {
  if (config.mode === 'live' && (!config.e.X402_PAY_TO || !config.e.X402_API_KEY || !config.e.X402_SETTLER_PRIVATE_KEY)) {
    return (_req, res) => { res.status(503).json({ mode: config.mode, error: 'Configure X402_PAY_TO, X402_API_KEY and a funded X402_SETTLER_PRIVATE_KEY' }); };
  }
  const facilitator = config.mode === 'live' ? liveFacilitator(config) : testFacilitator ?? dryFacilitator();
  const server = new x402ResourceServer(facilitator).register(ACTIVE_NETWORK_CAIP, new SellerScheme());
  server.onBeforeSettle(async ({ paymentPayload, phase }) => {
    const context = current();
    const details = payment.safeParse(paymentPayload.payload);
    if (!context || phase !== 'before-handler' || !details.success || details.data.authorization.from.toLowerCase() !== context.agent.toLowerCase()) {
      return { abort: true, reason: 'payer_must_match_self_agent' };
    }
    if (context.path === DISPATCH_PATH && !context.reserve()) return { abort: true, reason: 'dispatch_already_claimed' };
  });
  const middleware = paymentMiddleware(routes(config.e.X402_PAY_TO ?? DRY_PAY_TO, config.mode), server);
  return (req, res, next) => { void middleware(req, res, next).catch(next); };
}

export async function payForEmergencyRequest(options: {
  config: Config; key: Hex; url: string; payTo: Address; path: typeof WELLNESS_PATH | typeof DISPATCH_PATH;
  input: { eventId: string }; report: Report; fetcher?: typeof fetch;
}) {
  const { config, key, payTo, path, url, input, report, fetcher = fetch } = options;
  const self = makeSelfAgent(config, key);
  const matches = (r: PaymentRequirements) => assetsFor(path).some(t => t.address.toLowerCase() === r.asset.toLowerCase() &&
    r.extra.name === t.name && r.extra.version === t.version) && r.network === ACTIVE_NETWORK_CAIP && r.scheme === 'exact' &&
    r.payTo.toLowerCase() === payTo.toLowerCase() && r.amount === amountFor(path) && r.maxTimeoutSeconds > 0 && r.maxTimeoutSeconds <= 90 &&
    (!r.extra.assetTransferMethod || r.extra.assetTransferMethod === 'eip3009');
  const client = new x402Client().setSpendControls({ maxAmountPerPayment: '$5',
    allowedAssets: assetsFor(path).map(t => ({ network: ACTIVE_NETWORK_CAIP, asset: t.address, maxAmountPerPayment: amountFor(path) })),
  }).register(ACTIVE_NETWORK_CAIP, new BuyerScheme(privateKeyToAccount(key), { rpcUrl: ACTIVE_RPC }))
    .registerPolicy((version, options) => version === 2 ? options.filter(matches) : []);
  const body = JSON.stringify(input);
  // wrapFetchWithPayment makes two HTTP requests. Signing outside this wrapper replays the first Self signature.
  let lastSigned = 0;
  const signedFetch: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    if (req.url !== url || req.method !== 'POST') throw new Error('Unexpected x402 request destination or method');
    if (Date.now() <= lastSigned) await delay(2);
    const headers = new Headers(req.headers);
    lastSigned = Date.now();
    for (const [name, value] of Object.entries(await self.signRequest('POST', url, body))) headers.set(name, value);
    return fetcher(new Request(req, { headers, redirect: 'error' }));
  };
  const payFetch = wrapFetchWithPayment(signedFetch, client);
  const response = await payFetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body,
    redirect: 'error', signal: AbortSignal.timeout(65_000) });
  const header = response.headers.get('payment-response');
  const settled = header ? decodePaymentResponseHeader(header) : undefined;
  const actualHash = settled?.transaction ? txHash.parse(settled.transaction) : undefined;
  if (config.mode === 'live' && actualHash) report({ settlementNetwork: settled?.network }, actualHash);
  if (config.mode === 'dry-run' && actualHash) throw new Error('Dry run received an unexpected on-chain hash');
  if (!response.ok || !settled?.success || settled.network !== ACTIVE_NETWORK_CAIP) {
    await response.body?.cancel();
    throw new Error(`x402 ${path} HTTP ${response.status}: confirmed settlement receipt required`);
  }
  if (config.mode === 'live') {
    const hash = required(actualHash, 'x402 settlement transaction hash');
    const tags = await verifyAttribution(publicClient(ACTIVE_RPC, ACTIVE_NETWORK_NAME === 'sepolia' ? 'testnet' : 'mainnet'), hash, config.codes);
    report({ attributionCodes: tags }, hash, true);
  }
  const result = z.object({ receiptId: z.string().uuid(), mode: z.enum(['dry-run', 'live']),
    action: z.enum(['wellness-ping', 'dispatch']), delivered: z.boolean().optional(), selfAgentId: z.string().regex(/^\d+$/),
  }).parse(await response.json());
  if (result.mode !== config.mode || result.action !== (path === WELLNESS_PATH ? 'wellness-ping' : 'dispatch') ||
      (path === DISPATCH_PATH && result.delivered !== true)) throw new Error('x402 endpoint returned a mismatched receipt');
  return { ...result, paid: config.mode === 'live', simulatedSettlement: config.mode === 'dry-run', agentAddress: self.address };
}
