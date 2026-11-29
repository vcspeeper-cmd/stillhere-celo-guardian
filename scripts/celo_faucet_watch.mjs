// 盯黑客松两个 Celo 主网水龙头：余额 > 0 且 claim_amount > 0 才算真的能领。
// 这两个字段是分开的 —— 2026-11-29 实测 CELO 池里躺着 63.589 CELO，但 claim_amount 是 0。
const SLUGS = {
  CELO: 'celo-agentic-hackathons-celo-3585',
  USDT: 'celo-agentic-hackathons-usdt-c654',
};
const API = 'https://faucetdrops-backend.onrender.com/api/faucet/slug/';

async function check(slug) {
  const r = await fetch(API + slug, {
    headers: { origin: 'https://app.faucetdrops.io', 'user-agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) return { slug, error: `HTTP ${r.status}` };
  const j = await r.json();
  const bal = BigInt(j.balance || '0');
  const claim = BigInt(j.claim_amount || '0');
  return {
    slug,
    symbol: j.token_symbol,
    balance: Number(bal) / 10 ** j.token_decimals,
    claimAmount: Number(claim) / 10 ** j.token_decimals,
    live: claim > 0n && bal >= claim && j.is_claim_active && !j.is_paused,
  };
}

const out = [];
for (const slug of Object.values(SLUGS)) out.push(await check(slug));
const stamp = new Date().toISOString();
for (const o of out) {
  const line = o.error
    ? `${stamp} ${o.slug} ERROR ${o.error}`
    : `${stamp} ${o.slug} balance=${o.balance} claim=${o.claimAmount} ${o.live ? 'LIVE' : 'DEAD'}`;
  console.log(line);
}
if (out.some((o) => o.live)) {
  console.log(`${stamp} *** FAUCET LIVE — claim now: ${out.filter(o=>o.live).map(o=>o.slug).join(', ')}`);
  process.exitCode = 10; // 让调用方（systemd/cron）能区分
}
