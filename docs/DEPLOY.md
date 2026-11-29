# StillHere — Deployment Runbook (self-hosted, HTTPS behind nginx)

This is the exact procedure used for the live demo instance.

## 0. Requirements

- Node.js 24 (`node:sqlite` built-in)
- nginx with an existing `listen 443 ssl` vhost for your domain
- ~200 MB RAM (the service is capped at 768 MB by systemd)

## 1. Build

```bash
cd /opt/stillhere-agent
npm ci --cache .npm-cache --offline   # or: npm install
npm run typecheck && npm run build && npm test
```

## 2. Environment

```bash
cp .env.example .env && chmod 600 .env
```

Minimum for a **public dry-run demo** (zero on-chain transactions):

```ini
STILLHERE_MODE=dry-run
HOST=127.0.0.1
PORT=3402
DATABASE_PATH=/opt/stillhere-agent/data/stillhere.sqlite
PUBLIC_BASE_URL=https://<your-domain>/stillhere
SELF_NETWORK=mainnet
SELF_AUTH_MODE=dry-run
SELF_SYBIL_LIMIT=1
CELO_RPC_URL=https://forno.celo.org
```

`PUBLIC_BASE_URL` may contain **one** path prefix. The server derives `basePath` from it and mounts
every route under that prefix, so `GET /stillhere/healthz` → app route `/healthz`.

## 3. systemd

```bash
install -m 0644 deploy/stillhere.service /etc/systemd/system/stillhere.service
systemctl daemon-reload
systemctl enable --now stillhere
systemctl status stillhere --no-pager
journalctl -u stillhere -n 30 --no-pager
```

## 4. nginx

Include `deploy/nginx-stillhere.conf` inside your HTTPS server block, then:

```bash
nginx -t && systemctl reload nginx
```

**Never** use `proxy_pass http://127.0.0.1:3402/;` (trailing slash) — stripping the prefix breaks
Self Agent ID signature verification, because the signed canonical URL is `pathname + search`.

## 5. Verify

```bash
curl -s https://<domain>/stillhere/healthz
curl -s https://<domain>/stillhere/.well-known/agent-registration.json
timeout 3 curl -sN https://<domain>/stillhere/api/plans/<id>/events | head -c 120
```

Full public escalation drill (creates a plan, arms a 30 s drill, polls to completion):

```bash
python3 - <<'PY'
import json, time, urllib.request
B = "https://<domain>/stillhere"
def req(p, d=None):
    body = json.dumps(d).encode() if d is not None else None
    r = urllib.request.Request(B+p, data=body, method="POST" if body else "GET",
                               headers={"content-type": "application/json"})
    return json.load(urllib.request.urlopen(r, timeout=30))
plan = req("/api/plans", {"seniorName":"Demo","heartbeatIntervalSec":60,"gracePeriodSec":60,
    "beneficiaryName":"Beneficiary","beneficiaryAddress":"0x1111111111111111111111111111111111111111",
    "corridorToken":"wARS","emergencyBudgetUsdt":"2",
    "agentvaultTargetUrl":"https://portal.example.org/billing","agentvaultAction":"read_bill"})
pid = plan["plan"]["id"]
req(f"/api/plans/{pid}/drill", {"heartbeatIntervalSec":2,"gracePeriodSec":2})
for _ in range(45):
    time.sleep(1)
    s = req(f"/api/plans/{pid}")
    if s["plan"]["status"] in ("EXECUTED", "FAILED"): break
print(s["plan"]["status"], (s.get("run") or {}).get("status"))
for st in s["steps"]:
    print(f'  {st["step_name"]:<26} {st["track"]:<14} {st["status"]}')
PY
```

Expected: `EXECUTED succeeded` and all 7 steps `succeeded`.

## 6. Going live (mainnet)

1. Set `STILLHERE_MODE=live`, `SELF_AUTH_MODE=verify`, `PUBLIC_BASE_URL` must be `https://`.
2. Provide `CELO_ATTRIBUTION_CODE` (Loops-issued), `STILLHERE_OPERATOR_TOKEN` (24+ chars),
   `X402_PAY_TO`, `X402_API_KEY`, `X402_SETTLER_PRIVATE_KEY`.
3. `npm run register:erc8004 -- --broadcast` → record `ERC8004_AGENT_ID`.
4. `npm run setup:altana -- --broadcast` → writes `data/altana-session.json`.
5. Keep `ALTANA_ADMIN_PRIVATE_KEY` off the server; run the owner socket separately for live revoke.
6. `systemctl restart stillhere` and re-run the drill with `ENABLE_LIVE_DRILL=1` **temporarily**.

## 7. Operational notes

- Data lives in `data/stillhere.sqlite` (WAL). Back it up with `sqlite3 ... ".backup"` or a file copy while stopped.
- `systemctl restart stillhere` is safe: in-flight runs are finalized on shutdown (`orchestrator.drain()`).
- Logs: `journalctl -u stillhere -f`. The service never prints secrets; `safeError()` redacts `*_KEY`/`*_TOKEN`/`*_URL` values.
