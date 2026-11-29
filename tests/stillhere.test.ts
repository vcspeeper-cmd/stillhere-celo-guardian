import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { appendAttributionSuffix, verifyAttribution } from '../src/integrations/attribution.js';
import { configFrom, resolveTokenAddress, CONTRACTS, REGISTRATION_PATH, WELLNESS_PATH } from '../src/config.js';
import { Store } from '../src/db.js';
import { startServer } from '../src/server.js';

test('ERC-8021 attribution suffix encodes and verifies cleanly', async () => {
  const codes = ['stillhere', 'celo_hack'];
  const tagged = appendAttributionSuffix('0x12345678', codes);
  assert.ok(tagged.startsWith('0x12345678'));
  assert.ok(tagged.length > 10);

  const mockReader = {
    getTransaction: async () => ({ input: tagged }),
    getTransactionReceipt: async () => ({ status: 'success', logs: [] }),
  } as unknown as Parameters<typeof verifyAttribution>[0];

  const found = await verifyAttribution(mockReader, ('0x' + 'aa'.repeat(32)) as `0x${string}`, codes);
  assert.deepEqual(found, codes);
});

test('config blocks fee-currency adapter addresses from token resolution', () => {
  assert.throws(
    () => resolveTokenAddress('0x0e2a3e05bc9a16f5292a6170456a710cb89c6f72'),
    /fee-currency adapters/i,
  );
  const cfg = configFrom({ STILLHERE_MODE: 'dry-run' });
  assert.equal(cfg.mode, 'dry-run');
  assert.equal(CONTRACTS.identity, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
});

test('SQLite store state machine: check-in resets grace, revoke stops escalation', () => {
  const store = new Store(':memory:', 'dry-run');
  try {
    const plan = store.create({
      seniorName: 'Aunt Mei',
      heartbeatIntervalSec: 10,
      gracePeriodSec: 10,
      beneficiaryName: 'Leo',
      beneficiaryAddress: '0x2222222222222222222222222222222222222222',
      corridorToken: 'wBRL',
      emergencyBudgetUsdt: '5',
      agentvaultAction: 'read_bill',
    }, 1000);

    const graced = store.openGrace(11_000);
    assert.equal(graced.length, 1);
    assert.equal(store.plan(plan.id)?.status, 'GRACE_WARNING');

    const checked = store.checkin(plan.id, 15_000, 'ui_button');
    assert.equal(checked?.status, 'ALIVE');

    const revoked = store.beginRevoke(plan.id, 16_000);
    assert.equal(revoked?.status, 'REVOKED');
    assert.equal(revoked?.revoke_status, 'confirmed');
    assert.equal(store.checkin(plan.id, 17_000), undefined);
  } finally {
    store.close();
  }
});

test('HTTP server serves ERC-8004 metadata and rejects unsigned x402 calls', async () => {
  const srv = await startServer({
    STILLHERE_MODE: 'dry-run',
    SELF_AUTH_MODE: 'dry-run',
    PORT: '0',
    DATABASE_PATH: ':memory:',
  });
  try {
    const health = await (await fetch(`${srv.baseUrl}/healthz`)).json() as { ok: boolean; chainId: number };
    assert.equal(health.ok, true);
    assert.equal(health.chainId, 42220);

    const reg = await (await fetch(`${srv.baseUrl}${REGISTRATION_PATH}`)).json() as { x402Support: boolean; services: unknown[] };
    assert.equal(reg.x402Support, true);
    assert.ok(reg.services.length >= 3);

    const unauth = await fetch(`${srv.baseUrl}${WELLNESS_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ eventId: '11111111-1111-4111-8111-111111111111' }),
    });
    assert.equal(unauth.status, 401);
  } finally {
    await srv.close();
  }
});

test('End-to-end escalation drill runs all 7 steps across all 4 tracks with Self re-sign & x402 dry settlement', async () => {
  const srv = await startServer({
    STILLHERE_MODE: 'dry-run',
    SELF_AUTH_MODE: 'dry-run',
    PORT: '0',
    DATABASE_PATH: ':memory:',
  });
  try {
    const created = await (await fetch(`${srv.baseUrl}/api/plans`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        seniorName: 'Grandma Lin',
        heartbeatIntervalSec: 5,
        gracePeriodSec: 5,
        beneficiaryName: 'Mateo Lin',
        beneficiaryAddress: '0x1111111111111111111111111111111111111111',
        corridorToken: 'wARS',
        emergencyBudgetUsdt: '2',
        agentvaultTargetUrl: 'https://portal.example.org/billing',
        agentvaultAction: 'read_bill',
      }),
    })).json() as { plan: { id: string } };

    const drill = await fetch(`${srv.baseUrl}/api/plans/${created.plan.id}/drill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ heartbeatIntervalSec: 2, gracePeriodSec: 2 }),
    });
    assert.equal(drill.status, 200);

    let snap: { plan: { status: string }; run: { status: string } | null; steps: { step_name: string; status: string }[] } | undefined;
    for (let i = 0; i < 30; i++) {
      await delay(500);
      snap = await (await fetch(`${srv.baseUrl}/api/plans/${created.plan.id}`)).json() as typeof snap;
      if (snap && (snap.plan.status === 'EXECUTED' || snap.plan.status === 'FAILED')) break;
    }

    assert.equal(snap?.plan.status, 'EXECUTED');
    assert.equal(snap?.run?.status, 'succeeded');
    assert.equal(snap?.steps.length, 7);
    assert.ok(snap?.steps.every(s => s.status === 'succeeded'));
  } finally {
    await srv.close();
  }
});
