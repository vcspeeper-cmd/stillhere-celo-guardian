import { setTimeout as delay } from 'node:timers/promises';
import { startServer } from '../src/server.js';

const srv = await startServer({
  ...process.env,
  STILLHERE_MODE: 'dry-run',
  SELF_AUTH_MODE: 'dry-run',
  PORT: '0',
  DATABASE_PATH: ':memory:',
});

try {
  const createRes = await fetch(`${srv.baseUrl}/api/plans`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      seniorName: 'Grandma Lin',
      seniorNote: 'Smoke drill verification',
      heartbeatIntervalSec: 5,
      gracePeriodSec: 5,
      beneficiaryName: 'Mateo Lin',
      beneficiaryAddress: '0x1111111111111111111111111111111111111111',
      corridorToken: 'wARS',
      emergencyBudgetUsdt: '2',
      agentvaultTargetUrl: 'https://portal.example.org/billing',
      agentvaultAction: 'read_bill',
    }),
  });
  if (!createRes.ok) throw new Error(`Create failed: HTTP ${createRes.status} ${await createRes.text()}`);
  const created = await createRes.json() as { plan: { id: string } };
  const planId = created.plan.id;

  const drillRes = await fetch(`${srv.baseUrl}/api/plans/${planId}/drill`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ heartbeatIntervalSec: 2, gracePeriodSec: 2 }),
  });
  if (!drillRes.ok) throw new Error(`Drill arm failed: HTTP ${drillRes.status}`);

  let finalSnap: { plan: { status: string }; run: { status: string } | null; steps: { step_name: string; track: string; status: string }[] } | undefined;
  for (let i = 0; i < 30; i++) {
    await delay(500);
    const snap = await (await fetch(`${srv.baseUrl}/api/plans/${planId}`)).json() as typeof finalSnap;
    finalSnap = snap;
    if (snap && (snap.plan.status === 'EXECUTED' || snap.plan.status === 'FAILED')) break;
  }

  if (!finalSnap || finalSnap.plan.status !== 'EXECUTED' || finalSnap.run?.status !== 'succeeded') {
    throw new Error(`Unexpected drill outcome: ${JSON.stringify(finalSnap, null, 2)}`);
  }
  console.log(JSON.stringify({
    ok: true,
    baseUrl: srv.baseUrl,
    planStatus: finalSnap.plan.status,
    runStatus: finalSnap.run.status,
    steps: finalSnap.steps.map(s => ({ step: s.step_name, track: s.track, status: s.status })),
  }, null, 2));
} finally {
  await srv.close();
}
