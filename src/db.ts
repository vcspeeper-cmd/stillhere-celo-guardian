import { randomUUID } from 'node:crypto';
import { mkdirSync, openSync, closeSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Address, Hex } from 'viem';
import type { Corridor, Mode, VaultAction } from './config.js';

export const steps = {
  x402_wellness_ping: 'self_agent_id', altana_policy_check: 'altana', textile_fx_quote: 'textile_fx',
  textile_fx_swap: 'textile_fx', beneficiary_payout: 'textile_fx', agentvault_cleanup: 'agent_vault',
  x402_caregiver_dispatch: 'self_agent_id',
} as const;
export type StepName = keyof typeof steps;
export type PlanStatus = 'ALIVE' | 'GRACE_WARNING' | 'EXECUTING' | 'EXECUTED' | 'REVOKED' | 'FAILED';
export type StepStatus = 'pending' | 'running' | 'succeeded' | 'skipped' | 'failed';
export type PlanInput = {
  seniorName: string; seniorNote?: string; heartbeatIntervalSec: number; gracePeriodSec: number;
  beneficiaryName: string; beneficiaryAddress: Address; corridorToken: Corridor; emergencyBudgetUsdt: string;
  agentvaultTargetUrl?: string; agentvaultAction: VaultAction; x402DispatchUrl?: string;
};
export type Plan = {
  id: string; mode: Mode; senior_name: string; senior_note: string | null; heartbeat_interval_sec: number;
  grace_period_sec: number; last_checkin_at: number; status: PlanStatus; beneficiary_name: string;
  beneficiary_address: Address; corridor_token: Corridor; emergency_budget_usdt: string;
  altana_wallet_address: Address | null; altana_session_json: string | null; altana_session_key: Hex | null;
  agentvault_target_url: string | null; agentvault_action: VaultAction; x402_dispatch_url: string | null;
  self_agent_id: string | null; erc8004_agent_id: string | null; created_at: number; updated_at: number;
  deleted_at: number | null; revoke_status: 'pending' | 'confirmed' | 'failed' | null; revoke_tx_hash: Hex | null; revoke_error: string | null;
};
export type Run = {
  id: string; plan_id: string; mode: Mode; status: 'running' | 'succeeded' | 'partial' | 'failed';
  started_at: number; finished_at: number | null; summary_json: string | null;
};
type Step = {
  id: number; run_id: string; plan_id: string; step_name: StepName; track: typeof steps[StepName];
  status: StepStatus; tx_hash: Hex | null; attribution_verified: 0 | 1; evidence_json: string | null;
  error_message: string | null; idempotency_key: string; created_at: number; updated_at: number;
};
export type RunContext = { plan: Plan; run: Run };
export type Evidence = Record<string, unknown>;
type SessionBinding = { wallet: Address; serialized: string; publicKey: Hex; selfId: string; erc8004Id: number };

const schema = `
  CREATE TABLE IF NOT EXISTS guardian_plans (
    id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('live','dry-run')), senior_name TEXT NOT NULL,
    senior_note TEXT, heartbeat_interval_sec INTEGER NOT NULL CHECK(heartbeat_interval_sec > 0),
    grace_period_sec INTEGER NOT NULL CHECK(grace_period_sec > 0), last_checkin_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('ALIVE','GRACE_WARNING','EXECUTING','EXECUTED','REVOKED','FAILED')),
    beneficiary_name TEXT NOT NULL, beneficiary_address TEXT NOT NULL, corridor_token TEXT NOT NULL,
    emergency_budget_usdt TEXT NOT NULL, altana_wallet_address TEXT, altana_session_json TEXT,
    altana_session_key TEXT UNIQUE, agentvault_target_url TEXT, agentvault_action TEXT NOT NULL,
    x402_dispatch_url TEXT, self_agent_id TEXT, erc8004_agent_id TEXT, created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, revoke_status TEXT CHECK(revoke_status IN ('pending','confirmed','failed')),
    revoke_tx_hash TEXT, revoke_error TEXT, deleted_at INTEGER
  ) STRICT;
  CREATE INDEX IF NOT EXISTS plans_due ON guardian_plans(mode, status, last_checkin_at);
  CREATE TABLE IF NOT EXISTS checkins (
    id INTEGER PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES guardian_plans(id), checked_in_at INTEGER NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('ui_button','api','self_verified'))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS execution_runs (
    id TEXT PRIMARY KEY, plan_id TEXT NOT NULL UNIQUE REFERENCES guardian_plans(id), mode TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('running','succeeded','partial','failed')), started_at INTEGER NOT NULL,
    finished_at INTEGER, summary_json TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS execution_steps (
    id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES execution_runs(id),
    plan_id TEXT NOT NULL REFERENCES guardian_plans(id), step_name TEXT NOT NULL, track TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending','running','succeeded','skipped','failed')),
    tx_hash TEXT, attribution_verified INTEGER NOT NULL DEFAULT 0 CHECK(attribution_verified IN (0,1)),
    evidence_json TEXT, error_message TEXT, idempotency_key TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL, UNIQUE(run_id, step_name)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS rfq_claims (
    rfq_id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES execution_runs(id), claim_token TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS dispatches (
    agent TEXT NOT NULL, event_id TEXT NOT NULL, receipt_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL CHECK(status IN ('sending','delivered','failed')), tx_hash TEXT, PRIMARY KEY(agent,event_id)
  ) STRICT;
`;

export function remainingMs(plan: Plan, now: number) {
  if (plan.status !== 'ALIVE' && plan.status !== 'GRACE_WARNING') return 0;
  const seconds = plan.heartbeat_interval_sec + (plan.status === 'GRACE_WARNING' ? plan.grace_period_sec : 0);
  return Math.max(0, plan.last_checkin_at + seconds * 1000 - now);
}

export class Store {
  #db: DatabaseSync;
  readonly mode: Mode;

  constructor(path: string, mode: Mode) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      closeSync(openSync(path, 'a', 0o600));
    }
    this.mode = mode;
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
    this.#db.exec(schema);
  }
  close() { this.#db.close(); }
  journalMode() { return this.#db.prepare('PRAGMA journal_mode').get()?.journal_mode; }
  #atomic<T>(action: () => T): T {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }
  plan(id: string) {
    return this.#db.prepare('SELECT * FROM guardian_plans WHERE id=? AND mode=? AND deleted_at IS NULL').get(id, this.mode) as Plan | undefined;
  }
  plans() {
    return this.#db.prepare('SELECT * FROM guardian_plans WHERE mode=? AND deleted_at IS NULL ORDER BY created_at DESC, id LIMIT 200').all(this.mode) as Plan[];
  }
  create(p: PlanInput, now = Date.now(), binding?: SessionBinding) {
    const id = randomUUID();
    this.#db.prepare(`INSERT INTO guardian_plans (id,mode,senior_name,senior_note,heartbeat_interval_sec,
      grace_period_sec,last_checkin_at,status,beneficiary_name,beneficiary_address,corridor_token,emergency_budget_usdt,
      altana_wallet_address,altana_session_json,altana_session_key,agentvault_target_url,agentvault_action,x402_dispatch_url,
      self_agent_id,erc8004_agent_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'ALIVE',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, this.mode, p.seniorName, p.seniorNote ?? null, p.heartbeatIntervalSec, p.gracePeriodSec, now,
        p.beneficiaryName, p.beneficiaryAddress, p.corridorToken, p.emergencyBudgetUsdt, binding?.wallet ?? null,
        binding?.serialized ?? null, binding?.publicKey ?? null, p.agentvaultTargetUrl ?? null, p.agentvaultAction,
        p.x402DispatchUrl ?? null, binding?.selfId ?? null, binding ? String(binding.erc8004Id) : null, now, now);
    return this.plan(id)!;
  }
  edit(id: string, p: PlanInput, now = Date.now()) {
    return this.#db.prepare(`UPDATE guardian_plans SET senior_name=?,senior_note=?,heartbeat_interval_sec=?,grace_period_sec=?,
      beneficiary_name=?,beneficiary_address=?,corridor_token=?,emergency_budget_usdt=?,agentvault_target_url=?,agentvault_action=?,
      x402_dispatch_url=?,updated_at=? WHERE id=? AND mode=? AND deleted_at IS NULL AND status='ALIVE' RETURNING *`)
      .get(p.seniorName, p.seniorNote ?? null, p.heartbeatIntervalSec, p.gracePeriodSec, p.beneficiaryName, p.beneficiaryAddress,
        p.corridorToken, p.emergencyBudgetUsdt, p.agentvaultTargetUrl ?? null, p.agentvaultAction, p.x402DispatchUrl ?? null,
        now, id, this.mode) as Plan | undefined;
  }
  checkin(id: string, now = Date.now(), source: 'ui_button' | 'api' | 'self_verified' = 'api') {
    return this.#atomic(() => {
      const plan = this.#db.prepare(`UPDATE guardian_plans SET last_checkin_at=?,status='ALIVE',updated_at=? WHERE id=? AND mode=?
        AND deleted_at IS NULL AND status IN ('ALIVE','GRACE_WARNING') AND last_checkin_at<=? RETURNING *`).get(now, now, id, this.mode, now) as Plan | undefined;
      if (plan) this.#db.prepare('INSERT INTO checkins(plan_id,checked_in_at,source) VALUES (?,?,?)').run(id, now, source);
      return plan;
    });
  }
  drill(id: string, heartbeat: number, grace: number, now = Date.now()) {
    return this.#db.prepare(`UPDATE guardian_plans SET status='ALIVE',last_checkin_at=?,heartbeat_interval_sec=?,grace_period_sec=?,updated_at=?
      WHERE id=? AND mode=? AND deleted_at IS NULL AND status IN ('ALIVE','GRACE_WARNING') RETURNING *`).get(now, heartbeat, grace, now, id, this.mode) as Plan | undefined;
  }
  openGrace(now: number) {
    return this.#db.prepare(`UPDATE guardian_plans SET status='GRACE_WARNING',updated_at=? WHERE mode=? AND status='ALIVE'
      AND deleted_at IS NULL AND last_checkin_at+heartbeat_interval_sec*1000 <= ? RETURNING id`).all(now, this.mode, now) as { id: string }[];
  }
  claimDue(now: number): RunContext | undefined {
    return this.#atomic(() => {
      const plan = this.#db.prepare(`UPDATE guardian_plans SET status='EXECUTING',updated_at=? WHERE status='GRACE_WARNING'
        AND id=(SELECT id FROM guardian_plans WHERE mode=? AND status='GRACE_WARNING' AND deleted_at IS NULL
          AND last_checkin_at+(heartbeat_interval_sec+grace_period_sec)*1000 <= ?
          ORDER BY last_checkin_at+(heartbeat_interval_sec+grace_period_sec)*1000,id LIMIT 1) RETURNING *`)
        .get(now, this.mode, now) as Plan | undefined;
      if (!plan) return;
      const run: Run = { id: randomUUID(), plan_id: plan.id, mode: this.mode, status: 'running', started_at: now,
        finished_at: null, summary_json: null };
      this.#db.prepare("INSERT INTO execution_runs (id,plan_id,mode,status,started_at) VALUES (?,?,?,'running',?)")
        .run(run.id, plan.id, this.mode, now);
      const insert = this.#db.prepare(`INSERT INTO execution_steps (run_id,plan_id,step_name,track,status,idempotency_key,created_at,updated_at)
        VALUES (?,?,?,?,'pending',?,?,?)`);
      for (const [name, track] of Object.entries(steps)) insert.run(run.id, plan.id, name, track, `${run.id}:${name}`, now, now);
      return { plan, run };
    });
  }
  startStep(run: string, name: StepName) {
    return this.#db.prepare("UPDATE execution_steps SET status='running',updated_at=? WHERE run_id=? AND step_name=? AND status='pending'")
      .run(Date.now(), run, name).changes === 1;
  }
  recordEvidence(run: string, name: StepName, evidence: Evidence, hash?: Hex, attributed = false) {
    const result = this.#db.prepare(`UPDATE execution_steps SET evidence_json=json_patch(coalesce(evidence_json,'{}'),?),
      tx_hash=coalesce(?,tx_hash), attribution_verified=max(?,attribution_verified), updated_at=?
      WHERE run_id=? AND step_name=? AND status='running'`).run(JSON.stringify(evidence), hash ?? null, Number(attributed), Date.now(), run, name);
    if (result.changes !== 1) throw new Error('Cannot record evidence outside a claimed step');
  }
  finishStep(run: string, name: StepName, status: 'succeeded' | 'failed' | 'skipped', evidence: Evidence, error?: string) {
    const result = this.#db.prepare(`UPDATE execution_steps SET status=?,evidence_json=json_patch(coalesce(evidence_json,'{}'),?),
      error_message=?,updated_at=? WHERE run_id=? AND step_name=? AND status='running'`)
      .run(status, JSON.stringify(evidence), error ?? null, Date.now(), run, name);
    if (result.changes !== 1) throw new Error('Cannot complete an unclaimed step');
  }
  finish(run: Run, now = Date.now()) {
    return this.#atomic(() => {
      const rows = this.#steps(run.id);
      if (rows.some(s => s.status === 'pending' || s.status === 'running')) throw new Error('Run has unfinished steps');
      const succeeded = rows.filter(s => s.status === 'succeeded').length;
      const status = succeeded === rows.length ? 'succeeded' : succeeded ? 'partial' : 'failed';
      const changed = this.#db.prepare("UPDATE execution_runs SET status=?,finished_at=?,summary_json=? WHERE id=? AND status='running'")
        .run(status, now, JSON.stringify({ succeeded, total: rows.length, mode: run.mode }), run.id).changes;
      if (changed !== 1) throw new Error('Run not claimed');
      this.#db.prepare("UPDATE guardian_plans SET status=?,updated_at=? WHERE id=? AND status='EXECUTING'")
        .run(status === 'succeeded' ? 'EXECUTED' : 'FAILED', now, run.plan_id);
    });
  }
  saveClaim(run: string, rfqId: string, claim: string) {
    this.#db.prepare('INSERT INTO rfq_claims(rfq_id,run_id,claim_token,created_at) VALUES (?,?,?,?)').run(rfqId, run, claim, Date.now());
  }
  beginRevoke(id: string, now = Date.now()) {
    return this.#db.prepare(`UPDATE guardian_plans SET status='REVOKED',revoke_status=?,revoke_error=NULL,updated_at=?
      WHERE id=? AND mode=? AND deleted_at IS NULL AND (status IN ('ALIVE','GRACE_WARNING','EXECUTING','EXECUTED','FAILED') OR
      (status='REVOKED' AND revoke_status='failed')) RETURNING *`)
      .get(this.mode === 'live' ? 'pending' : 'confirmed', now, id, this.mode) as Plan | undefined;
  }
  finishRevoke(id: string, hash?: Hex, error?: string) {
    return this.#db.prepare(`UPDATE guardian_plans SET revoke_status=?,revoke_tx_hash=coalesce(?,revoke_tx_hash),revoke_error=?,updated_at=?
      WHERE id=? AND mode=? AND status='REVOKED' AND revoke_status='pending' RETURNING *`)
      .get(error ? 'failed' : 'confirmed', hash ?? null, error ?? null, Date.now(), id, this.mode) as Plan | undefined;
  }
  #steps(run: string) {
    return this.#db.prepare('SELECT * FROM execution_steps WHERE run_id=? ORDER BY id').all(run) as Step[];
  }
  remove(id: string, now = Date.now()) {
    return this.#db.prepare(`UPDATE guardian_plans SET deleted_at=?,updated_at=? WHERE id=? AND mode=? AND deleted_at IS NULL
      AND ((status='REVOKED' AND revoke_status='confirmed') OR (mode='dry-run' AND status='ALIVE'))
      AND NOT EXISTS (SELECT 1 FROM execution_runs WHERE plan_id=? AND status='running')`)
      .run(now, now, id, this.mode, id).changes === 1;
  }
  acceptsDispatch(runId: string) {
    return Boolean(this.#db.prepare(`SELECT 1 FROM execution_runs AS r JOIN guardian_plans AS p ON r.plan_id=p.id
      WHERE r.id=? AND r.mode=? AND r.status='running' AND p.status='EXECUTING'`).get(runId, this.mode));
  }
  snapshot(plan: Plan, now = Date.now()) {
    const run = this.#db.prepare('SELECT * FROM execution_runs WHERE plan_id=?').get(plan.id) as Run | undefined;
    const { altana_session_json: _session, altana_session_key: _key, ...publicPlan } = plan;
    return { plan: publicPlan, countdownMs: remainingMs(plan, now), run: run ?? null,
      steps: run ? this.#steps(run.id).map(({ evidence_json, ...step }) => ({ ...step, evidence: evidence_json ? JSON.parse(evidence_json) as Evidence : null })) : [] };
  }
  reserveDispatch(agent: string, event: string) {
    const receipt = randomUUID();
    const result = this.#db.prepare("INSERT INTO dispatches (agent,event_id,receipt_id,status) VALUES (?,?,?,'sending') ON CONFLICT DO NOTHING").run(agent, event, receipt);
    return result.changes === 1 ? receipt : undefined;
  }
  recordDispatchPayment(receipt: string, hash: Hex) {
    this.#db.prepare("UPDATE dispatches SET tx_hash=? WHERE receipt_id=? AND status='sending'").run(hash, receipt);
  }
  finishDispatch(receipt: string, delivered: boolean) {
    this.#db.prepare("UPDATE dispatches SET status=? WHERE receipt_id=? AND status='sending'").run(delivered ? 'delivered' : 'failed', receipt);
  }
  dispatchState(agent: string, event: string) {
    return this.#db.prepare('SELECT receipt_id,status FROM dispatches WHERE agent=? AND event_id=?').get(agent, event);
  }
}
