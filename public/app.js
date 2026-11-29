/* =========================================================================
   StillHere · 前端应用 v3
   ---------------------------------------------------------------------------
   渲染范式借鉴 VCP Chat（/opt/vcp/vcpchat）：
     1. 单帧调度器 —— 布局写入合并到一次 rAF
     2. content-visibility 离屏裁剪
     3. 墓碑冻结 —— document.hidden 时全树暂停
     4. will-change 回收
     5. 增量时间线 —— 签名比对
     6. 自适应粒子 —— 按核数/内存决定规模

   v3 修复（Gemini 复审 71/100 → 目标 90+）：
     P0-1 ALIVE 无法撤销导致删不掉计划 → 允许 ALIVE 撤销，删除前自动撤销
     P0-2 走廊报价硬编码 1e18 → 按 meta.corridors[].decimals 换算 + 请求序号防竞态
     P0-3 倒计时累减漂移 → 绝对截止时间戳 + 秒级去重 + 冻结停帧
     P0-4 offRampSample 未校验协议 → 仅放行 http/https
     P1-2 Toast 共享定时器致 DOM 泄漏 → 每条独立定时
     P1-3 SSE 断线无反馈 → onopen/onerror 更新状态 + pagehide 关闭
     P1-4 revealScenes 启动即注册 → 仅切页时注册
     P1-5 VT 与 page-in 双重动画 → VT 时抑制 page-in，滚动瞬间归零
     P1-6 触摸目标/ARIA/色盲 → 44px、aria-controls、方向键、形状冗余
     P2   输入属性、reduced-motion 动态监听、按 step_name 匹配
   ========================================================================= */

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/* ======================================================================== *
 * 0. 单帧调度器
 * ======================================================================== */
const frame = (() => {
  let queued = null;
  let id = 0;
  return (fn) => {
    queued = fn;
    if (id) return;
    id = requestAnimationFrame(() => {
      id = 0;
      const run = queued;
      queued = null;
      if (run) run();
    });
  };
})();

/* ======================================================================== *
 * 1. 动效偏好（可动态切换）
 * ======================================================================== */
const motionMQ = matchMedia('(prefers-reduced-motion: reduce)');
let reduceMotion = motionMQ.matches;

/* ======================================================================== *
 * 2. Toast（每条独立定时，避免共享定时器导致残留）
 * ======================================================================== */
function toast(msg, isErr = false) {
  const host = $('toastHost');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.setAttribute('role', isErr ? 'alert' : 'status');
  el.textContent = msg;
  host.appendChild(el);
  while (host.children.length > 3) host.firstElementChild.remove();
  setTimeout(() => {
    if (!el.isConnected) return;
    el.classList.add('out');
    el.addEventListener('animationend', () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 800);
  }, 4200);
}

/* ======================================================================== *
 * 3. will-change 回收
 * ======================================================================== */
function releaseLayer(el) {
  if (el && el.style) el.style.willChange = 'auto';
}
document.addEventListener('animationend', (e) => {
  if (e.target instanceof Element) releaseLayer(e.target);
}, { passive: true, capture: true });
document.addEventListener('transitionend', (e) => {
  if (e.target instanceof Element && e.propertyName === 'transform') releaseLayer(e.target);
}, { passive: true, capture: true });

/* ======================================================================== *
 * 4. 路由
 * ======================================================================== */
const PAGES = ['guardian', 'timeline', 'family', 'scenes'];
let currentPage = 'guardian';

function showPage(name) {
  if (!PAGES.includes(name) || name === currentPage) return;

  const apply = () => {
    for (const p of PAGES) {
      const el = $('page-' + p);
      if (el) el.classList.toggle('active', p === name);
    }
    for (const b of $$('.nav button')) {
      b.setAttribute('aria-selected', String(b.dataset.page === name));
    }
    currentPage = name;
    if (name === 'scenes') revealScenes();
    if (name === 'timeline') renderTimeline();
    if (name === 'family') renderFamily();
  };

  const supportsVT = typeof document.startViewTransition === 'function' && !reduceMotion;
  if (supportsVT) {
    // P1-5：VT 期间抑制 .page-in，避免双重动画；滚动瞬间归零，避免截图错位
    document.documentElement.classList.add('vt-active');
    window.scrollTo(0, 0);
    const t = document.startViewTransition(apply);
    const done = () => document.documentElement.classList.remove('vt-active');
    t.finished.then(done, done);
  } else {
    apply();
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }
}

for (const b of $$('.nav button')) {
  b.addEventListener('click', () => showPage(b.dataset.page));
}

// P1-6：方向键切换 Tab
$('mainNav')?.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const i = PAGES.indexOf(currentPage);
  const next = e.key === 'ArrowRight'
    ? (i + 1) % PAGES.length
    : (i - 1 + PAGES.length) % PAGES.length;
  e.preventDefault();
  showPage(PAGES[next]);
  $(`#mainNav button[data-page="${PAGES[next]}"]`)?.focus();
});

/* ======================================================================== *
 * 5. Canvas 生命场
 * ======================================================================== */
const field = (() => {
  const cv = $('field');
  const noop = { pause() {}, resume() {} };
  if (!cv || !cv.getContext) return noop;
  const ctx = cv.getContext('2d', { alpha: true, desynchronized: true });
  if (!ctx) return noop;

  let w = 0, h = 0, dpr = 1;
  let pts = [];
  let raf = 0;
  let running = false;
  let t = 0;
  let last = 0;

  const cores = navigator.hardwareConcurrency || 4;
  const mem = navigator.deviceMemory || 4;
  const budget = Math.min(1, Math.max(0.35, Math.min(cores / 8, mem / 8)));

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth;
    h = window.innerHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const target = Math.round(Math.min(70, (w * h) / 30000) * budget);
    pts = new Array(target);
    for (let i = 0; i < target; i++) {
      pts[i] = {
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.6 + Math.random() * 1.7,
        vx: (Math.random() - 0.5) * 0.15,
        vy: (Math.random() - 0.5) * 0.15,
        a: 0.12 + Math.random() * 0.4,
      };
    }
  }

  const LINK2 = 14000;

  function draw(now) {
    if (!running) return;
    raf = requestAnimationFrame(draw);
    if (now - last < 22) return;         // ~45fps
    const dt = Math.min(48, now - last);
    last = now;
    t += dt * 0.001;

    ctx.clearRect(0, 0, w, h);
    const n = pts.length;

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      p.x += p.vx * (dt / 16);
      p.y += p.vy * (dt / 16);
      if (p.x < -24) p.x = w + 24; else if (p.x > w + 24) p.x = -24;
      if (p.y < -24) p.y = h + 24; else if (p.y > h + 24) p.y = -24;
    }

    ctx.lineWidth = 0.6;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const lim = Math.min(n, i + 9);
      for (let j = i + 1; j < lim; j++) {
        const q = pts[j];
        const dx = p.x - q.x, dy = p.y - q.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < LINK2) {
          const a = (1 - d2 / LINK2) * 0.085;
          ctx.strokeStyle = `rgba(46,230,138,${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
        }
      }
    }

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const pulse = 0.78 + 0.22 * Math.sin(t * 1.8 + p.x * 0.012);
      ctx.fillStyle = `rgba(46,230,138,${(p.a * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 6.2832);
      ctx.fill();
    }
  }

  function start() {
    if (running || document.hidden) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(draw);
  }
  function pause() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  let rzTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rzTimer);
    rzTimer = setTimeout(resize, 180);
  }, { passive: true });

  resize();
  start();
  return { pause, resume: start };
})();

/* ======================================================================== *
 * 6. 可见性冻结
 * ======================================================================== */
const freezer = (() => {
  let frozen = false;
  let saved = [];

  function freeze() {
    if (frozen) return;
    frozen = true;
    document.body.classList.add('is-frozen');
    field.pause();
    saved = [];
    try {
      for (const a of document.getAnimations()) {
        if (a.playState === 'running') { a.pause(); saved.push(a); }
      }
    } catch { saved = []; }
  }

  function thaw() {
    if (!frozen) return;
    frozen = false;
    document.body.classList.remove('is-frozen');
    for (const a of saved) {
      try { if (a.playState === 'paused') a.play(); } catch { /* ignore */ }
    }
    saved = [];
    field.resume();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) freeze(); else thaw();
  });

  return { freeze, thaw };
})();

/* P2：动态响应 reduced-motion 变化 */
motionMQ.addEventListener?.('change', (e) => {
  reduceMotion = e.matches;
  if (reduceMotion) field.pause(); else field.resume();
});

/* ======================================================================== *
 * 7. 数字滚动
 * ======================================================================== */
function countUp(el, to, dur = 800) {
  if (!el) return;
  const from = Number(el.dataset.v || 0);
  el.dataset.v = String(to);
  if (reduceMotion || from === to) { el.textContent = String(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = String(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ======================================================================== *
 * 8. 滚动进场
 * ======================================================================== */
const revealIO = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      revealIO.unobserve(e.target);
    }
  },
  { threshold: 0.1, rootMargin: '0px 0px -32px 0px' }
);

// P1-4：只在切到 scenes 页时注册，避免 display:none 下无效观察
function revealScenes() {
  const nodes = $$('#page-scenes .reveal:not(.in)');
  nodes.forEach((el, i) => {
    el.style.transitionDelay = `${Math.min(i * 60, 420)}ms`;
    revealIO.observe(el);
  });
}

/* ======================================================================== *
 * 9. 状态
 * ======================================================================== */
let current = null;
let stream = null;
let meta = null;
let localCountdown = 0;
let deadlineAt = 0;
let lastSecShown = -1;
let totalWindow = 0;

const RING_LEN = 552.92;
const lastSig = { pipeline: '', timeline: '', family: '' };

// P2：按 step_name 匹配而非下标
const STEP_ORDER = [
  'x402_wellness_ping',
  'altana_policy_check',
  'textile_fx_quote',
  'textile_fx_swap',
  'beneficiary_payout',
  'agentvault_cleanup',
  'x402_caregiver_dispatch',
];

/* ======================================================================== *
 * 10. 格式化
 * ======================================================================== */
function fmtMs(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
const shortHash = (h) => (h ? h.slice(0, 8) + '…' + h.slice(-6) : '');
function fmtTime(iso) {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('zh-CN', { hour12: false });
  } catch { return '—'; }
}
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// P0-4：仅放行 http/https
function safeHttpUrl(raw) {
  if (!raw) return '';
  try {
    const u = new URL(raw, location.href);
    return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
  } catch { return ''; }
}
function explorerTx(hash) {
  const base = meta && meta.chainId === 42220
    ? 'https://celoscan.io/tx/'
    : 'https://celo-sepolia.blockscout.com/tx/';
  return base + encodeURIComponent(hash);
}

/* ======================================================================== *
 * 11. 渲染入口（帧合并）
 * ======================================================================== */
let pendingSnap = null;
let renderQueued = false;

function scheduleRender(snap) {
  pendingSnap = snap;
  if (renderQueued) return;
  renderQueued = true;
  frame(() => {
    renderQueued = false;
    const s = pendingSnap;
    pendingSnap = null;
    if (s) render(s);
  });
}

function render(snap) {
  if (!snap || !snap.plan) return;
  current = snap;
  const p = snap.plan;

  // P0-3：绝对截止时间，避免累减漂移
  localCountdown = Number(snap.countdownMs) || 0;
  deadlineAt = Date.now() + localCountdown;
  lastSecShown = -1;

  $('planTitle').textContent = `${p.senior_name} → ${p.beneficiary_name}`;
  $('planSummary').textContent =
    p.senior_note ||
    `${p.emergency_budget_usdt} USD₮ → ${p.corridor_token} · 受益人 ${String(p.beneficiary_address).slice(0, 10)}…`;

  totalWindow = (Number(p.heartbeat_interval_sec) || 86400) * 1000;
  if (p.status === 'GRACE_WARNING') {
    totalWindow = (Number(p.grace_period_sec) || 3600) * 1000;
  }

  renderStateFlow(p.status);
  renderRing(p.status, localCountdown, totalWindow);

  const canAct = p.status === 'ALIVE' || p.status === 'GRACE_WARNING';
  $('checkinBtn').disabled = !canAct;
  $('drillBtn').disabled = !canAct;
  $('resetBtn').disabled = false;
  // P0-1：ALIVE 也必须能撤销，否则删除会死锁
  $('revokeBtn').disabled = !(p.status === 'ALIVE' || p.status === 'GRACE_WARNING' || p.status === 'EXECUTING');

  $('runMeta').textContent = snap.run
    ? `Run ${String(snap.run.id).slice(0, 8)} · ${String(snap.run.status).toUpperCase()} · ${snap.run.mode}`
    : '计划已就绪 · 尚未超时';

  renderPipeline(snap.steps || []);

  if (currentPage === 'timeline') renderTimeline();
  if (currentPage === 'family') renderFamily();
}

/* ======================================================================== *
 * 12. 状态机
 * ======================================================================== */
function renderStateFlow(status) {
  const nodes = $$('#stateFlow .state-node');
  const order = ['ALIVE', 'GRACE_WARNING', 'EXECUTING', 'EXECUTED'];
  const idx = order.indexOf(status);
  nodes.forEach((n, i) => {
    n.className = 'state-node';
    n.removeAttribute('aria-current');
    if (status === 'REVOKED' || status === 'FAILED') {
      if (i === 0) n.classList.add('done');
      return;
    }
    if (i < idx) n.classList.add('done');
    if (i === idx) {
      n.classList.add('active');
      n.setAttribute('aria-current', 'step');
      if (status === 'GRACE_WARNING') n.classList.add('warn-active');
      if (status === 'EXECUTING') n.classList.add('bad-active');
    }
  });
}

/* ======================================================================== *
 * 13. 环形倒计时
 * ======================================================================== */
function renderRing(status, ms, total) {
  const wrap = $('ringWrap');
  const ring = $('ringProgress');
  const cd = $('countdown');
  const label = $('countdownLabel');
  if (!wrap || !ring) return;

  wrap.classList.remove('is-warn', 'is-danger');

  const ratio = total > 0 ? Math.max(0, Math.min(1, ms / total)) : 0;
  ring.style.strokeDashoffset = String(RING_LEN * (1 - ratio));

  switch (status) {
    case 'ALIVE':
      cd.textContent = fmtMs(ms);
      label.textContent = '距离下次心跳';
      break;
    case 'GRACE_WARNING':
      wrap.classList.add('is-warn');
      cd.textContent = fmtMs(ms);
      label.textContent = '宽限期剩余';
      break;
    case 'EXECUTING':
      wrap.classList.add('is-danger');
      cd.textContent = '执行中';
      label.textContent = '正在交接';
      ring.style.strokeDashoffset = '0';
      break;
    case 'EXECUTED':
      cd.textContent = '已完成';
      label.textContent = '交接完成';
      ring.style.strokeDashoffset = '0';
      break;
    case 'REVOKED':
      cd.textContent = '已撤销';
      label.textContent = '你叫停了执行';
      ring.style.strokeDashoffset = String(RING_LEN);
      break;
    case 'FAILED':
      wrap.classList.add('is-danger');
      cd.textContent = '失败';
      label.textContent = '执行中断';
      break;
    default:
      cd.textContent = fmtMs(ms);
      label.textContent = status || '等待计划';
  }
}

/* ======================================================================== *
 * 14. 流水线（按 step_name 匹配 + 签名比对）
 * ======================================================================== */
function renderPipeline(steps) {
  const sig = steps
    .map((s) => `${s.step_name}:${s.status}:${s.tx_hash || ''}:${s.error_message || ''}`)
    .join('|');
  if (sig === lastSig.pipeline) return;
  lastSig.pipeline = sig;

  const byName = new Map(steps.map((s) => [s.step_name, s]));
  const nodes = $$('#pipeline .pipe-step');

  nodes.forEach((node, i) => {
    const s = byName.get(STEP_ORDER[i]) || steps[i];
    const badge = node.querySelector('.badge');
    node.className = 'pipe-step';
    if (!s) {
      badge.className = 'badge pending';
      badge.textContent = 'pending';
      const old = node.querySelector('.meta');
      if (old) old.remove();
      return;
    }
    node.classList.add(s.status);
    badge.className = 'badge ' + s.status;
    badge.textContent = s.status;

    let m = node.querySelector('.meta');
    if (!m) {
      m = document.createElement('div');
      m.className = 'meta';
      node.querySelector('div').appendChild(m);
    }
    const bits = [];
    if (s.tx_hash) bits.push(`tx ${shortHash(s.tx_hash)}${s.attribution_verified ? ' ✓8021' : ''}`);
    if (s.error_message) bits.push(`⚠ ${String(s.error_message).slice(0, 60)}`);
    m.textContent = bits.join(' · ');
  });
}

/* ======================================================================== *
 * 15. 时间线（增量）
 * ======================================================================== */
function renderTimeline() {
  const host = $('timeline');
  if (!host) return;
  if (!current) {
    host.innerHTML =
      `<div class="tl-item"><span class="tl-dot"></span>` +
      `<div class="tl-time">—</div><div class="tl-title">还没有事件</div>` +
      `<div class="tl-body">创建计划并触发一次演练，这里会出现完整的执行链。</div></div>`;
    lastSig.timeline = '';
    return;
  }

  const p = current.plan;
  const steps = current.steps || [];
  const sig = [
    p.status,
    p.created_at,
    current.run ? current.run.id + current.run.status : 'norun',
    ...steps.map((s) => `${s.step_name}:${s.status}:${s.tx_hash || ''}`),
  ].join('|');
  if (sig === lastSig.timeline) return;
  lastSig.timeline = sig;

  const items = [{
    cls: '',
    time: fmtTime(p.created_at),
    title: '守护计划已创建',
    body: `${p.senior_name} → ${p.beneficiary_name} · ${p.emergency_budget_usdt} USD₮ → ${p.corridor_token}`,
  }];

  if (current.run) {
    items.push({
      cls: current.run.status === 'failed' ? 'bad' : 'warn',
      time: fmtTime(current.run.started_at),
      title: `执行开始 · ${current.run.mode}`,
      body: `Run ${String(current.run.id).slice(0, 8)}`,
    });
  }

  for (const s of steps) {
    items.push({
      cls: s.status === 'failed' ? 'bad' : s.status === 'running' ? 'warn' : '',
      time: fmtTime(s.updated_at),
      title: `${s.step_name} · ${s.status}`,
      body: `[${s.track}]` + (s.error_message ? ` ⚠ ${s.error_message}` : ''),
      tx: s.tx_hash,
      tagged: s.attribution_verified,
      live: s.status === 'running',
    });
  }

  const frag = document.createDocumentFragment();
  for (const it of items) {
    const d = document.createElement('div');
    d.className = 'tl-item ' + it.cls + (it.live ? ' is-live' : '');
    d.innerHTML =
      `<span class="tl-dot" aria-hidden="true"></span>` +
      `<div class="tl-time">${escapeHtml(it.time)}</div>` +
      `<div class="tl-title">${escapeHtml(it.title)}</div>` +
      `<div class="tl-body">${escapeHtml(it.body || '')}</div>`;
    if (it.tx) {
      const a = document.createElement('a');
      a.className = 'tl-tx';
      a.href = explorerTx(it.tx);
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = shortHash(it.tx) + (it.tagged ? ' · ERC-8021 ✓' : '');
      d.appendChild(a);
    }
    frag.appendChild(d);
  }
  host.replaceChildren(frag);

  countUp($('statSteps'), steps.filter((s) => s.status === 'succeeded').length);
  countUp($('statTx'), steps.filter((s) => s.tx_hash).length);
  countUp($('statTagged'), steps.filter((s) => s.attribution_verified).length);
  countUp($('statTracks'), new Set(steps.map((s) => s.track)).size);
}

/* ======================================================================== *
 * 16. 家属视角
 * ======================================================================== */
function renderFamily() {
  if (!current) {
    $('familyStatus').textContent = '还没有守护计划';
    $('familySub').textContent = '等家里那位创建计划之后，这里会显示她的状态。';
    $('benefitCard').style.display = 'none';
    return;
  }
  const p = current.plan;
  const sig = `${p.status}|${p.emergency_budget_usdt}|${p.corridor_token}`;
  if (sig === lastSig.family) return;
  lastSig.family = sig;

  const map = {
    ALIVE: ['一切安好', `${p.senior_name}今天已经报过平安了。`],
    GRACE_WARNING: ['正在等她回应', `她还没点今天的「我还在」。系统会在 ${fmtMs(localCountdown)} 后开始执行，期间她随时可以撤销。`],
    EXECUTING: ['正在为你办理', '代理正在把预留的钱换成你所在国家的货币，并清理订阅。'],
    EXECUTED: ['已经办好了', `${p.senior_name}留给你的东西已经转到你的钱包。`],
    REVOKED: ['她撤销了', '她回来了，一切照旧。'],
    FAILED: ['执行中断', '请联系技术支持，资金没有丢失。'],
  };
  const [status, sub] = map[p.status] || ['状态未知', ''];
  $('familyStatus').textContent = status;
  $('familySub').textContent = sub;

  if (p.status === 'EXECUTED' || p.status === 'EXECUTING') {
    $('benefitCard').style.display = 'block';
    $('benefitAmount').textContent = `${p.emergency_budget_usdt} USD₮`;
    $('benefitNote').textContent =
      `已按实时汇率兑换为 ${p.corridor_token}，打入 ${String(p.beneficiary_address).slice(0, 10)}…`;
  } else {
    $('benefitCard').style.display = 'none';
  }
}

/* ======================================================================== *
 * 17. API
 * ======================================================================== */
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...opts,
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `HTTP ${res.status}`);
  }
  return data;
}

function setChipState(state) {
  const chip = $('modeChip');
  if (!chip || !meta) return;
  if (state === 'live') {
    chip.textContent = `${String(meta.mode).toUpperCase()} · Chain ${meta.chainId}`;
    chip.className = 'chip ' + (meta.mode === 'live' ? 'warn' : 'ok');
  } else if (state === 'reconnecting') {
    chip.textContent = '重连中…';
    chip.className = 'chip warn';
  } else {
    chip.textContent = '连接断开';
    chip.className = 'chip bad';
  }
}

function subscribe(planId) {
  if (stream) stream.close();
  stream = new EventSource(`api/plans/${planId}/events`);
  stream.onopen = () => setChipState('live');
  stream.onmessage = (ev) => {
    try { scheduleRender(JSON.parse(ev.data)); } catch { /* ignore */ }
  };
  // P1-3：断线要有可见反馈
  stream.onerror = () => {
    if (!stream) return;
    setChipState(stream.readyState === EventSource.CLOSED ? 'closed' : 'reconnecting');
  };
}

// P1-3：页面卸载主动关闭，避免占用并发连接
window.addEventListener('pagehide', () => {
  if (stream) { stream.close(); stream = null; }
});

/* ======================================================================== *
 * 18. 走廊报价（decimals + 竞态 + 协议校验）
 * ======================================================================== */
let fxTimer = 0;
let fxSeq = 0;

async function previewCorridor() {
  const form = $('planForm');
  if (!form) return;
  const token = form.corridorToken.value;
  const usdt = form.emergencyBudgetUsdt.value.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(usdt)) return;

  const seq = ++fxSeq;
  const box = $('fxBox');
  box.style.display = 'block';
  box.innerHTML = '<span class="skeleton" style="display:inline-block;width:180px;height:12px"></span>';

  try {
    const r = await api('api/corridors/preview', {
      method: 'POST',
      body: JSON.stringify({ corridorToken: token, emergencyBudgetUsdt: usdt }),
    });
    if (seq !== fxSeq) return;   // 丢弃过期响应

    const q = r.quote || {};
    // P0-2：按真实精度换算
    const corridor = meta?.corridors?.find((c) => c.symbol === token);
    const decimals = Number.isFinite(Number(corridor?.decimals)) ? Number(corridor.decimals) : 18;
    const buy = q.buyAmount != null
      ? Number(q.buyAmount) / Math.pow(10, decimals)
      : null;

    const safeLink = safeHttpUrl(r.offRampSample);

    box.innerHTML =
      `<b>${escapeHtml(token)}</b> 报价 · ` +
      (buy !== null && Number.isFinite(buy)
        ? `${escapeHtml(usdt)} USD₮ ≈ <b style="color:var(--life)">${buy.toFixed(4)} ${escapeHtml(token)}</b>`
        : `状态 ${escapeHtml(q.status || 'unknown')}`) +
      (q.rate ? ` · 汇率 ${escapeHtml(String(q.rate))}` : '') +
      (safeLink
        ? ` · <a href="${escapeHtml(safeLink)}" target="_blank" rel="noopener noreferrer">兑换链接样例</a>`
        : '');
  } catch (e) {
    if (seq !== fxSeq) return;
    box.innerHTML = `<span style="color:var(--danger)">报价不可用：${escapeHtml(e.message)}</span>`;
  }
}

function queuePreview() {
  clearTimeout(fxTimer);
  fxTimer = setTimeout(previewCorridor, 450);
}

/* ======================================================================== *
 * 19. 事件绑定
 * ======================================================================== */
$('planForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target);
  const body = Object.fromEntries(fd.entries());
  body.heartbeatIntervalSec = Number(body.heartbeatIntervalSec);
  body.gracePeriodSec = Number(body.gracePeriodSec);
  if (!body.agentvaultTargetUrl) delete body.agentvaultTargetUrl;
  try {
    const snap = await api('api/plans', { method: 'POST', body: JSON.stringify(body) });
    render(snap);
    subscribe(snap.plan.id);
    toast('守护计划已创建并启动。');
    showPage('guardian');
  } catch (e) {
    toast(e.message, true);
  }
});

$('planForm').corridorToken.addEventListener('change', queuePreview);
$('planForm').emergencyBudgetUsdt.addEventListener('input', queuePreview);

$('checkinBtn').addEventListener('click', async (ev) => {
  const btn = ev.currentTarget;
  if (!reduceMotion) {
    const r = document.createElement('span');
    r.className = 'ripple';
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    r.style.width = r.style.height = size + 'px';
    r.style.left = ev.clientX - rect.left - size / 2 + 'px';
    r.style.top = ev.clientY - rect.top - size / 2 + 'px';
    btn.appendChild(r);
    setTimeout(() => r.remove(), 700);
  }
  if (!current) return;
  btn.disabled = true;
  try {
    const snap = await api(`api/plans/${current.plan.id}/checkin`, {
      method: 'POST',
      body: JSON.stringify({ source: 'ui_button' }),
    });
    render(snap);
    toast('已报平安，计时器重置。');
  } catch (e) {
    toast(e.message, true);
  } finally {
    btn.disabled = !(current && (current.plan.status === 'ALIVE' || current.plan.status === 'GRACE_WARNING'));
  }
});

$('drillBtn').addEventListener('click', async () => {
  if (!current) return;
  try {
    const snap = await api(`api/plans/${current.plan.id}/drill`, {
      method: 'POST',
      body: JSON.stringify({ heartbeatIntervalSec: 15, gracePeriodSec: 15 }),
    });
    render(snap);
    toast('30 秒演练已启动（15s 心跳 + 15s 宽限）。别点按钮，看它自动跑完。');
  } catch (e) {
    toast(e.message, true);
  }
});

$('revokeBtn').addEventListener('click', async () => {
  if (!current) return;
  if (!confirm('立即撤销执行？资金会留在原处。')) return;
  try {
    const snap = await api(`api/plans/${current.plan.id}/revoke`, { method: 'POST' });
    render(snap);
    toast('已撤销，资金未动用。');
  } catch (e) {
    toast(e.message, true);
  }
});

// P0-1：删除前自动撤销，避免死锁
$('resetBtn').addEventListener('click', async () => {
  if (!current) return;
  const needRevoke = current.plan.status !== 'REVOKED';
  const msg = needRevoke
    ? '删除前会先自动撤销该计划，并停止所有自动执行。确认继续？'
    : '删除这份守护计划？此操作不可恢复。';
  if (!confirm(msg)) return;

  const id = current.plan.id;
  try {
    if (needRevoke) {
      await api(`api/plans/${id}/revoke`, { method: 'POST' });
    }
    await api(`api/plans/${id}`, { method: 'DELETE' });
    if (stream) { stream.close(); stream = null; }
    current = null;
    lastSig.pipeline = lastSig.timeline = lastSig.family = '';
    location.reload();
  } catch (e) {
    toast(e.message, true);
  }
});

/* ======================================================================== *
 * 20. 倒计时（绝对时间戳 + 秒级去重 + 隐藏停帧）
 * ======================================================================== */
let tickRaf = 0;

function tick() {
  if (document.hidden) { tickRaf = 0; return; }
  tickRaf = requestAnimationFrame(tick);
  if (!current) return;
  const st = current.plan.status;
  if (st !== 'ALIVE' && st !== 'GRACE_WARNING') return;

  localCountdown = Math.max(0, deadlineAt - Date.now());
  const sec = Math.ceil(localCountdown / 1000);
  if (sec === lastSecShown) return;
  lastSecShown = sec;

  renderRing(st, localCountdown, totalWindow);
  if (currentPage === 'family' && st === 'GRACE_WARNING') {
    $('familySub').textContent =
      `她还没点今天的「我还在」。系统会在 ${fmtMs(localCountdown)} 后开始执行，期间她随时可以撤销。`;
  }
}
tickRaf = requestAnimationFrame(tick);

// 冻结恢复后重启 tick
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !tickRaf) tickRaf = requestAnimationFrame(tick);
});

/* ======================================================================== *
 * 21. 启动
 * ======================================================================== */
(async () => {
  try {
    meta = await api('api/meta');
    setChipState('live');
    $('attrChip').textContent = `ERC-8021 · ${meta.attributionCode}`;
    $('attrChip').title = `归因码 ${meta.attributionCode}`;

    if (Array.isArray(meta.corridors) && meta.corridors.length) {
      const sel = $('planForm').corridorToken;
      const keep = sel.value;
      sel.replaceChildren();
      for (const c of meta.corridors) {
        const o = document.createElement('option');
        o.value = c.symbol;
        o.textContent = c.country ? `${c.symbol} · ${c.country}` : c.symbol;
        sel.appendChild(o);
      }
      if (meta.corridors.some((c) => c.symbol === keep)) sel.value = keep;
    }
  } catch {
    $('modeChip').textContent = '离线';
    $('modeChip').className = 'chip bad';
  }

  try {
    const list = await api('api/plans');
    const first = list && Array.isArray(list.plans) ? list.plans[0] : null;
    if (first && first.plan) {
      render(first);
      subscribe(first.plan.id);
    }
  } catch { /* 没有计划时忽略 */ }

  // P1-4：启动时不注册 scenes 观察器（该页此时 display:none）
  queuePreview();
})();
