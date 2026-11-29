import { HEADERS, SelfAgent, SelfAgentVerifier, computeSigningMessage } from '@selfxyz/agent-sdk';
import type { RequestHandler } from 'express';
import { getAddress, isAddress, verifyMessage } from 'viem';
import { generatePrivateKey } from 'viem/accounts';
import { required, txHash } from '../config.js';
import type { Config } from '../config.js';

const MAX_AGE_MS = 60_000;
declare global {
  namespace Express { interface Request { rawBody?: Buffer } }
}

export function makeSelfAgent(config: Config, key = config.e.SELF_AGENT_PRIVATE_KEY) {
  return new SelfAgent({ privateKey: required(key, 'SELF_AGENT_PRIVATE_KEY'), network: config.e.SELF_NETWORK,
    registryAddress: config.selfRegistry, rpcUrl: config.selfRpc });
}

export function makeDryBuyerKey(config: Config) {
  return config.mode === 'dry-run' && config.e.SELF_AUTH_MODE === 'dry-run' ? generatePrivateKey() : config.e.SELF_AGENT_PRIVATE_KEY;
}

export function selfGate(config: Config): RequestHandler {
  if (config.mode === 'live' || config.e.SELF_AUTH_MODE !== 'dry-run') {
    const auth = SelfAgentVerifier.create().network(config.e.SELF_NETWORK).registry(config.selfRegistry)
      .rpc(config.selfRpc).requireAge(18).sybilLimit(config.e.SELF_SYBIL_LIMIT).replayProtection(true)
      .maxAge(MAX_AGE_MS).build().auth();
    return (req, res, next) => { void auth(req, res, next).catch(next); };
  }
  // Drills skip the registry, not proof of possession or exact-body verification.
  const seen = new Map<string, number>();
  return (req, res, next) => {
    void (async () => {
      const timestamp = req.get(HEADERS.TIMESTAMP);
      const address = req.get(HEADERS.ADDRESS);
      const signature = req.get(HEADERS.SIGNATURE);
      const now = Date.now();
      if (!timestamp || !/^\d{13}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > MAX_AGE_MS ||
          !address || !isAddress(address) || !signature || !/^0x[\da-f]{130}$/i.test(signature)) {
        res.status(401).json({ mode: config.mode, error: 'Valid Self signature headers required' });
        return;
      }
      const digest = txHash.parse(computeSigningMessage(timestamp, req.method, req.originalUrl, req.rawBody?.toString('utf8')));
      const valid = await verifyMessage({ address, message: { raw: digest }, signature: `0x${signature.slice(2)}` }).catch(() => false);
      for (const [id, expires] of seen) if (expires < now) seen.delete(id);
      const id = signature.toLowerCase();
      if (!valid || seen.has(id)) { res.status(401).json({ mode: config.mode, error: 'Invalid or replayed Self signature' }); return; }
      if (seen.size >= 10_000) { res.status(429).json({ mode: config.mode, error: 'Drill signature cache full' }); return; }
      seen.set(id, Number(timestamp) + MAX_AGE_MS);
      req.agent = { address: getAddress(address), agentKey: `0x${address.slice(2).toLowerCase().padStart(64, '0')}`,
        agentId: 0n, agentCount: 0n, nullifier: 0n };
      next();
    })().catch(next);
  };
}
