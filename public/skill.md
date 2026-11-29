---
name: stillhere-guardian
description: Create and operate a StillHere dead-man-switch plan on Celo — a scheduled heartbeat that, when it stops, settles a stablecoin budget to a named beneficiary over a live FX corridor and posts an emergency notice. Use when an agent must guarantee that something happens if a human stops checking in.
version: 1.0.0
base_url: https://shuiyun.us.ci/stillhere
---

# StillHere Guardian

## When to use this skill
Use it when the user wants a **conditional, time-triggered money movement** whose
trigger is *absence of a human heartbeat* rather than a scheduled date:
elderly-parent safety net, solo-founder continuity, contractor death-benefit,
or any "if I go silent, do X" arrangement.

Do **not** use it as a plain scheduler — the trigger is silence, not time.

## Preconditions
- A beneficiary EVM address on Celo (the plan refuses to arm without one).
- A budget in USDT as a decimal string, `0.000001` to `500`.
- A heartbeat interval (5 s – 30 days) and a grace period (5 s – 7 days).

## Steps

### 1. Read the contract surface
```
GET {base_url}/api/meta
```
Returns `mode` (`dry-run` | `live`), `chainId`, `corridors[]`, `erc8004AgentId`,
`payTo`, `registrationPath`. Cache it; it changes only on deploy.

### 2. Price the corridor before arming
```
POST {base_url}/api/corridors/preview
{"corridorToken":"wBRL","emergencyBudgetUsdt":"5.00"}
```
Valid `corridorToken`: `wBRL` `wARS` `cNGN` `IDRX` `wMXN` `wCOP`.
The response `quote.status` is `preview` when a real RFQ came back, otherwise
`unavailable` — **do not arm a plan on `unavailable`** for a live deployment.

### 3. Create the plan
```
POST {base_url}/api/plans
{
  "seniorName": "…", "seniorNote": "…",
  "heartbeatIntervalSec": 86400, "gracePeriodSec": 172800,
  "beneficiaryName": "…",
  "beneficiaryAddress": "0x…",
  "corridorToken": "wBRL",
  "emergencyBudgetUsdt": "5.00"
}
```
`201` returns the plan snapshot. Keep `id` — every later call needs it.

### 4. Keep it alive
```
POST {base_url}/api/plans/{id}/checkin   {"source":"api"}
```
Any non-2xx means the plan already left `ALIVE`; stop checking in and read
`GET {base_url}/api/plans/{id}` to see the current status.

### 5. Watch the timeline
```
GET {base_url}/api/plans/{id}/events     (text/event-stream, 15 s keepalive)
```

### 6. Stand down
```
POST {base_url}/api/plans/{id}/revoke
```
Permanent. There is no un-revoke; create a new plan instead.

## Failure modes you must handle
| Response | Meaning | Correct action |
|---|---|---|
| `409 Plan cannot be checked in from current status` | plan already fired or was revoked | stop; do not retry |
| `409 Plan not found or not editable while not ALIVE` | PUT after firing | stop; re-create |
| `400 Validation failed` + `details[]` | bad field | fix the named field only |
| `403 Live drill disabled` | `/drill` on mainnet without `ENABLE_LIVE_DRILL=1` | drop the drill, use dry-run |

## Hard limits (do not pretend otherwise)
- The agent observes **heartbeats**, not a living person. A delegated heartbeat
  is indistinguishable from a real one — say this out loud to the user.
- Last-mile off-ramp delivery (Ripio/PIX) is a payment link, not a receipt.
- In `dry-run` mode no funds move at all.

## Verification recipe for a skeptical user
1. `GET /api/meta` → confirm `mode`.
2. Create a plan with `heartbeatIntervalSec: 15`, `gracePeriodSec: 15`.
3. `POST /api/plans/{id}/drill` `{"heartbeatIntervalSec":5,"gracePeriodSec":5}`.
4. Stop checking in; watch `/events` for `GRACE_WARNING` → `EXECUTING` → `SETTLED`.
5. Compare the settlement tx hash on `https://celo.blockscout.com`.
