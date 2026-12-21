// Trading Desk: shared shell + page renderers.
// Every page is a thin HTML file with <body data-page="...">; this script draws the nav bar and the
// page. The desk holds Nathan's own layer only: what he types (scorecard, kill switches, levels, notes,
// ideas) is saved to ./data/ through GitHub; the one thing it reads is a small live price file, used
// to hold his entries against the market. It shows no data he is already sent elsewhere.

// Four sections: Today (the brief), My Book (building my biases and ideas), Markets (what the data says, to back an
// idea) and Knowledge (what I am learning: the course framework, my technical rules). My Book, Markets and
// Knowledge open their row of pages in the bar; Today is one page.
const SECTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'book', label: 'My Book' },
  { id: 'markets', label: 'Markets' },
  { id: 'knowledge', label: 'Knowledge' },
];
const PAGES = [
  { id: 'hub', href: 'index.html', label: 'Today', section: 'today' },
  { id: 'regime', href: 'regime.html', label: 'Regime', section: 'markets' },
  { id: 'bonds', href: 'bonds.html', label: 'Bonds & Credit', section: 'markets' },
  { id: 'drivers', href: 'drivers.html', label: 'Drivers', section: 'markets' },
  { id: 'positioning', href: 'positioning.html', label: 'Positioning', section: 'markets' },
  { id: 'holdings', href: 'holdings.html', label: 'Holdings', section: 'markets' },
  { id: 'countries', href: 'countries.html', label: 'Countries', section: 'markets' },
  { id: 'cbwatch', href: 'cbwatch.html', label: 'Central Banks', section: 'markets' },
  { id: 'pricing', href: 'pricing.html', label: 'Rates Pricing', section: 'markets' },
  { id: 'scorecard', href: 'scorecard.html', label: 'Scorecard', section: 'book' },
  { id: 'bias', href: 'bias.html', label: 'Bias', section: 'book' },
  { id: 'trades', href: 'trades.html', label: 'Trades', section: 'book' },
  { id: 'killswitches', href: 'kill-switches.html', label: 'Kill Switches', section: 'book' },
  { id: 'levels', href: 'levels.html', label: 'Key Levels', section: 'book' },
  { id: 'review', href: 'review.html', label: 'Review', section: 'book' },
  { id: 'backtest', href: 'backtest.html', label: 'Backtest', section: 'book' },
  { id: 'ideas', href: 'ideas.html', label: 'Ideas', section: 'book' },
  { id: 'playbook', href: 'playbook.html', label: 'Playbook', section: 'knowledge' },
  { id: 'technical', href: 'technical.html', label: 'Technical Setup', section: 'knowledge' },
];

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Market Context's direction is its projection, not the recent prints. US readings also carry a FRED cross-check
// (scripts/fred-check.mjs): the latest print, its period and its real trend, flagged when it differs.
const mcLabel = (e) => `${esc(e.level)} · ${esc(e.dir)} <span class="faint">projected</span>`;
const fredNote = (e) => (!e?.check ? '' : `<div class="small ${e.check.differs ? 'warn-t' : 'faint'}">FRED ${esc(e.check.value)} (${esc(e.check.period)})${e.check.trend ? `, last print ${esc(e.check.trend)}` : ''}${e.check.differs ? ' · Market Context is behind or different' : ''}</div>`);
const cache = {};

// Local test mode: `?store=local` keeps every save in this browser (the flag lives in sessionStorage, so it
// survives moving between pages); `?store=github` switches back. Nothing is committed while it is on.
const STORE_KEY = 'desk.store';
(() => {
  const s = new URLSearchParams(location.search).get('store');
  try { if (s === 'local') sessionStorage.setItem(STORE_KEY, 'local'); else if (s === 'github') sessionStorage.removeItem(STORE_KEY); } catch { /* storage blocked */ }
})();
const localMode = () => { try { return sessionStorage.getItem(STORE_KEY) === 'local'; } catch { return false; } };
const localKey = (name) => `desk.local.${name}`;
const canSave = () => localMode() || !!ghToken.get();

async function load(name, optional = false) {
  if (!cache[name]) {
    cache[name] = fetch(`data/${name}.json`, { cache: 'no-store' }).then((r) => {
      if (!r.ok) {
        if (optional && r.status === 404) return null;
        throw new Error(`data/${name}.json: HTTP ${r.status}`);
      }
      return r.json();
    });
  }
  return cache[name];
}

// ---------- GitHub-backed store (kill switches Nathan types in) ----------
// Pages is static, so edits are committed straight to the repo through the GitHub contents API
// with a fine-grained token (Contents read/write on this repo only) that Nathan pastes once per
// device; it stays in this browser's localStorage and is sent only to api.github.com. Without a
// token the page is read-only and reads the repo's current file (fresh, not the Pages copy).
const GH = { owner: 'NathanVuillemin', repo: 'my-trading-project', branch: 'main', dir: 'dashboard/desk/data' };
const TOKEN_KEY = 'desk.gh.token';
const ghToken = {
  get() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } },
  set(v) { try { v ? localStorage.setItem(TOKEN_KEY, v) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ } },
};
const ghUrl = (name) => `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.dir}/${name}.json`;
const ghHeaders = () => ({ Accept: 'application/vnd.github+json', Authorization: `Bearer ${ghToken.get()}`, 'X-GitHub-Api-Version': '2022-11-28' });
const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const b64encode = (s) => { let bin = ''; new TextEncoder().encode(s).forEach((b) => { bin += String.fromCharCode(b); }); return btoa(bin); };
async function ghRead(name) {
  if (localMode()) {
    const it = localStorage.getItem(localKey(name));
    if (it) return { data: JSON.parse(it), sha: null };
    return { data: await load(name, true), sha: null };
  }
  const r = await fetch(`${ghUrl(name)}?ref=${GH.branch}&t=${Date.now()}`, { headers: ghHeaders(), cache: 'no-store' });
  if (!r.ok) {
    if (r.status === 404) return { data: null, sha: null };
    throw new Error(`GitHub read ${name}: HTTP ${r.status}`);
  }
  const j = await r.json();
  return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
}
// Re-reads the latest file, applies one change and commits it, so a data snapshot the daily
// job committed in between is never overwritten. Retries once if the file moved under us.
async function ghUpdate(name, change, message) {
  if (localMode()) {
    const { data } = await ghRead(name);
    const next = change(data == null ? null : structuredClone(data));
    localStorage.setItem(localKey(name), JSON.stringify(next));
    cache[`live:${name}`] = Promise.resolve(next);
    return { data: next, commit: 'local' };
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, sha } = await ghRead(name);
    const next = change(data == null ? null : structuredClone(data));
    const body = { message, content: b64encode(JSON.stringify(next, null, 2) + '\n'), branch: GH.branch };
    if (sha) body.sha = sha;
    const r = await fetch(ghUrl(name), {
      method: 'PUT', headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok) { const j = await r.json(); cache[`live:${name}`] = Promise.resolve(next); return { data: next, commit: j.commit?.sha?.slice(0, 7) }; }
    if (r.status !== 409 && r.status !== 422) throw new Error(`GitHub save: HTTP ${r.status}${r.status === 401 || r.status === 403 ? ' (token missing or lacks Contents write on this repo)' : ''}`);
  }
  throw new Error('GitHub save: file kept changing, try again');
}
// Freshest copy: GitHub API with a token, else raw.githubusercontent (up to ~5 min CDN cache),
// else the copy deployed with the site.
async function loadLive(name, optional = false) {
  if (localMode()) {
    const { data } = await ghRead(name);
    if (data === null && !optional) throw new Error(`data/${name}.json: not found`);
    return data;
  }
  if (!cache[`live:${name}`]) {
    cache[`live:${name}`] = (async () => {
      try { if (ghToken.get()) { const { data } = await ghRead(name); if (data !== null) return data; } } catch { /* fall through */ }
      try {
        const r = await fetch(`https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/${GH.branch}/${GH.dir}/${name}.json?t=${Date.now()}`, { cache: 'no-store' });
        if (r.ok) return await r.json();
      } catch { /* fall through */ }
      return load(name, optional);
    })();
  }
  return cache[`live:${name}`];
}

// ---------- live prices (read-only) ----------
// The desk uses prices only to hold Nathan's own entries against the market: are his pairs moving his
// way, how far is price from his levels, how did past calls work out. Two inputs, combined in the browser:
//  1. Live quotes, fetched straight from a public keyless endpoint every minute (Coinbase's exchange
//     rates: reference rates that update every minute or two and sit within about 0.02% of the
//     interbank quote. Fine for moves and distances, not an executable price).
//  2. Reference closes: three months of daily closes for the seven USD pairs, written by
//     scripts/desk-live.mjs in CI onto the `desk-live` branch. They only change once a day, so it does
//     not matter that GitHub starts scheduled jobs hours late.
const REF_URL = `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/desk-live/live.json`;
const QUOTES_URL = 'https://api.coinbase.com/v2/exchange-rates?currency=USD';
const IS_LOCALHOST = ['localhost', '127.0.0.1'].includes(location.hostname);
let prices = null;   // what pages read: { pairs, currencies, history, liveUsd, quoteTime, refAsOf, refStale }
let refData = null, refLoadedAt = 0, quotes = null;

// Sources for the reference file, newest wins: the GitHub API when a token is connected (no CDN delay),
// the raw file (cached by GitHub's CDN for up to five minutes), and on a local preview the file written
// by `npm run desk:live`.
async function loadRef() {
  const get = (u, init = {}) => fetch(u, { cache: 'no-store', ...init }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const got = await Promise.all([
    get(`${REF_URL}?t=${Date.now()}`),
    ghToken.get() ? get(`https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/live.json?ref=desk-live&t=${Date.now()}`, { headers: { ...ghHeaders(), Accept: 'application/vnd.github.raw+json' } }) : null,
    IS_LOCALHOST ? get(`data/live.json?t=${Date.now()}`) : null,
  ]);
  const best = got.filter((j) => j?.history?.dates?.length).sort((a, b) => (a.asOf < b.asOf ? 1 : -1))[0];
  if (best && (!refData || best.asOf >= refData.asOf)) refData = best;
  refLoadedAt = Date.now();
}
// Rates come as units of each currency per USD; the desk works in USD per unit.
async function loadQuotes() {
  try {
    const r = await fetch(QUOTES_URL, { cache: 'no-store' });
    if (!r.ok) return;
    const rates = (await r.json())?.data?.rates || {}, usd = { USD: 1 };
    for (const c of CCYS) if (c !== 'USD') { const v = Number(rates[c]); if (!(v > 0)) return; usd[c] = 1 / v; }
    quotes = { t: Date.now(), usd };
  } catch { /* keep the last quotes */ }
}
// Spot FX trades from Sunday 17:00 to Friday 17:00 New York time. Outside that the quote source keeps drifting on
// thin weekend rates, so while the market is shut the desk holds Friday's close and "today" means Friday's session.
function fxClosed(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  const h = Number(p.hour);
  return (p.weekday === 'Fri' && h >= 17) || p.weekday === 'Sat' || (p.weekday === 'Sun' && h < 17);
}
// Every figure the pages show is worked out here from the reference closes and the latest quotes.
function derivePrices() {
  const H = refData?.history, dates = H?.dates || [], N = dates.length;
  if (N < 25) { prices = null; return; }
  const hv = (c, i) => (c === 'USD' ? 1 : H.usd[c][i]);
  const pct = (a, b) => (a / b - 1) * 100, mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const now = new Date(), todayUtc = now.toISOString().slice(0, 10);
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7))).toISOString().slice(0, 10);
  const closed = fxClosed(now);
  let prev = N - 1; while (prev > 0 && dates[prev] >= todayUtc) prev--;   // last session before today
  if (closed) prev = N - 2;                                                // FX shut: today = the last session, against the one before
  let wk = prev; while (wk > 0 && dates[wk] >= monday) wk--;               // last close before this week
  const mo = Math.max(0, prev - 20), lo = Math.max(1, prev - 19);
  // Without live quotes, fall back to the newest value in the reference file.
  const liveUsd = (!closed && quotes?.usd) || Object.fromEntries(CCYS.map((c) => [c, hv(c, N - 1)]));
  const stat = (b, q) => {
    const s = (i) => hv(b, i) / hv(q, i), px = liveUsd[b] / liveUsd[q];
    const moves = [], win = [];
    for (let k = lo; k <= prev; k++) { moves.push(Math.abs(pct(s(k), s(k - 1)))); win.push(s(k)); }
    const typicalPct = mean(moves), dayPct = pct(px, s(prev));
    return { last: px, dayPct, wtdPct: pct(px, s(wk)), m1Pct: pct(px, s(mo)), typicalPct, x: Number((Math.abs(dayPct) / typicalPct).toFixed(1)), hi20: Math.max(...win), lo20: Math.min(...win) };
  };
  const pairs = Object.fromEntries(ALL_PAIRS.map((p) => [p, stat(p.slice(0, 3), p.slice(3))]));
  const currencies = {};
  for (const c of CCYS) {
    const o = CCYS.filter((x) => x !== c).map((x) => stat(c, x));
    currencies[c] = { dayPct: mean(o.map((s) => s.dayPct)), wtdPct: mean(o.map((s) => s.wtdPct)), m1Pct: mean(o.map((s) => s.m1Pct)) };
  }
  for (const [key, rank] of [['dayPct', 'rankDay'], ['wtdPct', 'rankWtd'], ['m1Pct', 'rankM1']]) {
    [...CCYS].sort((a, b) => currencies[b][key] - currencies[a][key]).forEach((c, i) => { currencies[c][rank] = i + 1; });
  }
  // The close for `prev` is final only if the file was written after that day ended.
  const refStale = refData.asOf.slice(0, 10) <= dates[prev];
  prices = { pairs, currencies, history: H, liveUsd, quoteTime: quotes?.t || null, refAsOf: refData.asOf, refStale: !closed && refStale, closed, lastClose: dates[N - 1] };
}
async function loadPrices() {
  await Promise.all([Date.now() - refLoadedAt > 10 * 60000 ? loadRef() : null, loadQuotes()]);
  derivePrices();
  return prices;
}
const pxFmt = (pair, v) => (v == null ? '—' : Number(v).toFixed(String(pair).endsWith('JPY') ? 3 : 5));
const pctHtml = (n, d = 2) => (n == null ? '<span class="faint">—</span>' : `<span class="num ${n > 0.004 ? 'up' : n < -0.004 ? 'down' : 'muted'}">${n > 0.004 ? '+' : ''}${Number(n).toFixed(d)}%</span>`);
function priceAge() {
  if (!prices) return '<span class="pill warn">prices not reachable</span>';
  const stale = prices.refStale ? ' <span class="pill warn" title="Yesterday\'s final close has not been published yet, so the day change is measured from an earlier price">day change approximate</span>' : '';
  if (prices.closed) return `<span class="pill flat" title="Spot FX is shut from Friday 17:00 to Sunday 17:00 New York time; weekend quotes are not real trading">FX closed · prices at ${esc(fmtDate(prices.lastClose))} close</span>`;
  if (!prices.quoteTime) return `<span class="pill warn" title="Live quotes could not be fetched; showing the last published prices">live quotes unreachable · prices from ${new Date(prices.refAsOf).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>${stale}`;
  const min = Math.max(0, Math.round((Date.now() - prices.quoteTime) / 60000));
  return `<span class="pill ${min > 5 ? 'warn' : 'flat'}" title="Quotes are re-read every minute; the source updates every minute or two">quotes ${min < 1 ? 'just now' : `${min} min ago`}</span>${stale}`;
}
// Value of one unit of a currency in USD on reference day i (daily closes).
const histUsd = (c, i) => (c === 'USD' ? 1 : prices.history.usd[c][i]);

// ---------- small shared pieces ----------
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const SESSIONS = [['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
function sessionState(now = new Date()) {
  return SESSIONS.map(([name, timeZone, open, close]) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
    return { name, open: !['Sat', 'Sun'].includes(p.weekday) && Number(p.hour) >= open && Number(p.hour) < close };
  });
}
// One place to connect GitHub, shown on every page that saves. The handler lives on document.
function connectPanel() {
  if (localMode()) return '';
  return ghToken.get()
    ? `<div class="note">Connected to GitHub on this device: saves are committed to ${esc(GH.repo)}. <button class="link-btn" data-gh="forget">Forget token on this device</button></div>`
    : `<section class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Connect GitHub to save</h2></div>
        <p class="small muted" style="margin:0 0 8px">Read-only until connected. Create a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token ↗</a>: repository access <b>only ${esc(GH.repo)}</b>, permission <b>Contents: Read and write</b>. Paste it here once per device; it stays in this browser and is only sent to api.github.com. To try the desk without saving to GitHub, add <code>?store=local</code> to the address.</p>
        <div class="form-actions"><input type="password" id="gh-token" placeholder="github_pat_…" autocomplete="off" style="flex:1;min-width:200px"><button class="btn primary" data-gh="connect">Connect</button><span class="error small" id="gh-err"></span></div></section>`;
}
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-gh]'); if (!b) return;
  ev.preventDefault();
  if (b.dataset.gh === 'forget') { ghToken.set(''); location.reload(); return; }
  const v = $('#gh-token')?.value.trim(); if (!v) return;
  ghToken.set(v);
  try { await ghRead('killswitches'); location.reload(); }
  catch (e) { ghToken.set(''); const el = $('#gh-err'); if (el) el.textContent = `Token did not work: ${e.message}`; }
});
// Light or dark (2026-12-18): dark unless this device chose light with the top-bar button. The page head sets
// data-theme from localStorage before paint; this reads it back.
const deskTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function paintThemeBtn() {
  const b = $('#theme-btn'); if (!b) return;
  const light = deskTheme() === 'light';
  b.setAttribute('aria-label', light ? 'Switch to dark mode' : 'Switch to light mode');
  b.title = b.getAttribute('aria-label');
  b.innerHTML = light
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
}
// TradingView's free embeddable mini chart: the one tick-live element on the desk. Redrawn when the theme changes.
function tvMini(el, symbol) {
  el.classList.add('tradingview-widget-container'); el.dataset.tv = symbol;
  el.innerHTML = '<div class="tradingview-widget-container__widget"></div>';
  const s = document.createElement('script');
  s.src = 'https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js'; s.async = true;
  s.innerHTML = JSON.stringify({ symbol, width: '100%', height: 170, locale: 'en', dateRange: '5D', colorTheme: deskTheme(), isTransparent: true, autosize: false });
  el.appendChild(s);
}

// ---------- formatting ----------
const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
const tone = (n) => (n > 0 ? 'bull' : n < 0 ? 'bear' : 'flat');
const scoreChip = (n, big = false) => `<span class="score ${tone(n)}${big ? ' big' : ''}">${sign(n)}</span>`;
const TRIG_TONE = { fired: 'bear', near: 'warn', armed: 'flat' };
const trigPill = (s) => `<span class="pill ${TRIG_TONE[s] || 'flat'}">${esc(s)}</span>`;
// '16 Dec': the date on pricing lines (retrieval date always visible).
const shortDay = (iso) => (iso ? new Date(iso.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
const fmtDate = (iso) => new Date(iso + (iso.length === 10 ? 'T12:00:00Z' : '')).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

// ---------- shell ----------
function shell(page) {
  const here = PAGES.find((p) => p.id === page)?.section || 'today';
  // Top row: the sections. Today is a link; the others open their row of pages below without
  // leaving the page. The row of the section you are in shows from the start.
  const top = SECTIONS.map((s) => (s.id === 'today'
    ? `<a href="index.html" class="${here === 'today' ? 'active' : ''}">${s.label}</a>`
    : `<button type="button" data-sec="${s.id}" class="${here === s.id ? 'active' : ''}" aria-expanded="${here === s.id}">${s.label} <span class="nav-caret">▾</span></button>`)).join('');
  const rows = SECTIONS.filter((s) => s.id !== 'today').map((s) => `<nav class="subnav" data-row="${s.id}" ${here === s.id ? '' : 'hidden'}>${PAGES.filter((p) => p.section === s.id).map((p) => `<a href="${p.href}" class="${p.id === page ? 'active' : ''}">${p.label}</a>`).join('')}</nav>`).join('');
  const mockBar = localMode() ? '<div class="mockbar">LOCAL TEST MODE: saves stay in this browser. Nothing is committed to GitHub.</div>' : '';
  document.body.insertAdjacentHTML('afterbegin', `
    <header class="topbar"><div class="topbar-inner">
      <a class="brand" href="index.html">Trading <span>Desk</span></a>
      <nav class="nav">${top}</nav>
      <button type="button" class="theme-btn" id="theme-btn"></button>
    </div><div class="subnav-wrap">${rows}</div></header>
    ${mockBar}`);
  paintThemeBtn();
  $('#theme-btn').addEventListener('click', () => {
    const next = deskTheme() === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    root.classList.add('theme-anim'); setTimeout(() => root.classList.remove('theme-anim'), 600);
    root.dataset.theme = next;
    try { localStorage.setItem('desk.theme', next); } catch (e) { /* private mode: this visit only */ }
    paintThemeBtn();
    document.querySelectorAll('.tradingview-widget-container[data-tv]').forEach((el) => tvMini(el, el.dataset.tv));
  });
  document.querySelector('.topbar .nav').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-sec]'); if (!b) return;
    const open = b.getAttribute('aria-expanded') !== 'true';
    document.querySelectorAll('.topbar button[data-sec]').forEach((x) => x.setAttribute('aria-expanded', 'false'));
    document.querySelectorAll('.subnav').forEach((r) => { r.hidden = true; });
    if (open) { b.setAttribute('aria-expanded', 'true'); document.querySelector(`.subnav[data-row="${b.dataset.sec}"]`).hidden = false; }
  });
}
function head(title, blurb, right = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${blurb ? `<p>${blurb}</p>` : ''}</div>${right}</div>`;
}
// The date of the newest data in a box, shown small in its bottom-right corner (DD/MM/YYYY), so its age reads at a
// glance; the box's own text still says what was measured when. Accepts any mix of 'YYYY-MM-DD' (or a full ISO
// time), 'YYYY-MM' (month: its last day), 'YYYY-Qn' (quarter: its last day) and epoch milliseconds.
function dataDay(x) {
  if (x == null || x === '') return null;
  if (typeof x === 'number') return Number.isFinite(x) ? ymd(new Date(x)) : null;
  const s = String(x), q = s.match(/^(\d{4})-Q([1-4])$/), m = s.match(/^(\d{4})-(\d{2})$/);
  if (q) return ymd(new Date(Date.UTC(+q[1], +q[2] * 3, 0, 12)));
  if (m) return ymd(new Date(Date.UTC(+m[1], +m[2], 0, 12)));
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}
// Where each source code can be checked by hand (Nathan, 2026-12-01: a small link next to each date).
// Codes: fred:ID, treasury:nominal|real|both, nyfed:rrp, yahoo:SYMBOL, cftc, mof, tic, imf:gold|cofer, coinbase,
// mc (Market Context), cb2y:CCY, gdt.
const CB2Y_URL = { USD: 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve',
  CAD: 'https://www.bankofcanada.ca/rates/interest-rates/canadian-bonds/', GBP: 'https://www.bankofengland.co.uk/statistics/yield-curves',
  AUD: 'https://www.rba.gov.au/statistics/tables/#interest-rates', JPY: 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/',
  EUR: 'https://www.bundesbank.de/en/statistics/money-and-capital-markets/interest-rates-and-yields' };
function srcLink(code, d) {
  const [kind, id = ''] = String(code).split(/:(.*)/s), ym = String(d || ymd()).slice(0, 7).replace('-', '');
  const tsy = (t) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=${t}&field_tdr_date_value_month=${ym}`;
  switch (kind) {
    case 'fred': return { label: `FRED ${id}`, url: `https://fred.stlouisfed.org/series/${encodeURIComponent(id)}` };
    case 'treasury': return id === 'real' ? { label: 'Treasury real curve', url: tsy('daily_treasury_real_yield_curve') }
      : { label: id === 'both' ? 'Treasury curves' : 'Treasury curve', url: tsy('daily_treasury_yield_curve') };
    case 'nyfed': return { label: 'NY Fed reverse repo', url: 'https://www.newyorkfed.org/markets/desk-operations/reverse-repo' };
    case 'yahoo': return { label: id.replace(/^\^/, ''), url: `https://finance.yahoo.com/quote/${encodeURIComponent(id)}` };
    case 'cftc': return { label: 'CFTC COT', url: 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm' };
    case 'mof': return { label: 'Japan MoF flows', url: 'https://www.mof.go.jp/english/policy/international_policy/reference/itn_transactions_in_securities/index.htm' };
    case 'tic': return { label: 'Treasury TIC', url: 'https://ticdata.treasury.gov/resource-center/data-chart-center/tic/Documents/slt_table5.txt' };
    case 'imf': return id === 'cofer' ? { label: 'IMF COFER', url: 'https://data.imf.org/en/datasets/IMF.STA:COFER' } : { label: 'IMF gold reserves', url: 'https://data.imf.org/en/datasets/IMF.STA:IRFCL' };
    case 'coinbase': return { label: 'Live quotes (Coinbase)', url: QUOTES_URL };
    case 'mc': return { label: 'Market Context', url: 'https://marketcontext.com/market-flow' };
    case 'cb2y': return { label: `${id} 2Y`, url: CB2Y_URL[id] || `https://www.google.com/search?q=${encodeURIComponent(id + ' 2 year government bond yield')}` };
    case 'tv': return { label: `TradingView ${id.split(':').pop()}`, url: `https://www.tradingview.com/symbols/${id.replace(':', '-')}/` };
    case 'cb': return { label: { EUR: 'Bundesbank', GBP: 'Bank of England', JPY: 'Japan MoF', CAD: 'Bank of Canada', AUD: 'RBA' }[id] || id, url: CB2Y_URL[id] || '#' };
    case 'gdt': return { label: 'Global Dairy Trade', url: 'https://www.globaldairytrade.info/en/product-results/' };
    default: return null;
  }
}
// FRED id -> the source the collector actually used this run (a collector writes `src` when the Treasury or the
// NY Fed was a day ahead of FRED).
const srcOf = (json, id) => json?.src?.[id] || `fred:${id}`;
const sd = (d, ...src) => ({ d, src: src.flat().filter(Boolean) });   // a sourced date for asOfStamp
// Date stamp at the foot of a box. Plain dates: the newest one, as before. Sourced dates ({ d, src }) also list each
// source with its own date and a link, so a slow source shows instead of hiding behind the newest date.
function asOfStamp(...xs) {
  const all = xs.flat(Infinity).filter((x) => x != null && x !== '');
  const dayOf = (x) => dataDay(typeof x === 'object' ? x.d : x);
  const d = all.map(dayOf).filter(Boolean).sort().at(-1);
  if (!d) return '';
  const dm = (s) => { const [y, mo, da] = s.split('-'); return `${da}/${mo}/${y}`; };
  const bySrc = new Map();
  all.filter((x) => typeof x === 'object' && dayOf(x)).forEach((x) => x.src.forEach((code) => {
    const l = srcLink(code, dayOf(x)); if (!l) return;
    const prev = bySrc.get(l.label); if (!prev || prev.day < dayOf(x)) bySrc.set(l.label, { ...l, day: dayOf(x) });
  }));
  if (!bySrc.size) return `<div class="asof" title="Newest data in this box">${dm(d)}</div>`;
  const links = [...bySrc.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
    .map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener" title="Open the source to check it is current">${esc(l.label)} ${dm(l.day).slice(0, 5)} ↗</a>`);
  // Oldest first, so the slowest sources are the ones always in view; a long list folds after six.
  const more = links.length > 6 ? `<details class="asof-more"><summary>+${links.length - 6} more</summary>${links.slice(6).join(' · ')}</details>` : '';
  return `<div class="asof-src" title="Newest data in this box, then each source with its own date, oldest first">${dm(d)} · ${links.slice(0, 6).join(' · ')}${more}</div>`;
}
// Day of the prices on screen: the live quote's day, else the last reference close.
const priceDay = () => (!prices ? null : prices.quoteTime && !prices.closed ? prices.quoteTime : prices.lastClose);
function panel(title, body, link, cls = '', asOf = null) {
  const stamp = asOf == null ? '' : asOfStamp(asOf);
  return `<section class="panel ${cls}"><div class="panel-head"><h2>${esc(title)}</h2>${link ? `<a href="${link.href}">${esc(link.label)} →</a>` : ''}</div>${body}${stamp}</section>`;
}

function strengthBars(currencies) {
  const rows = [...currencies].sort((a, b) => b.net - a.net).map((c) => {
    const pct = (Math.abs(c.net) / 2) * 50;
    const left = c.net >= 0 ? 50 : 50 - pct;
    const color = c.net > 0 ? 'var(--bull)' : c.net < 0 ? 'var(--bear)' : 'var(--flat)';
    return `<div class="bar-row"><span class="ccy">${c.code}</span>
      <div class="bar-track"><div class="bar-fill" style="left:${left}%;width:${Math.max(pct, 1)}%;background:${color}"></div></div>
      ${scoreChip(c.net)}</div>`;
  });
  return `<div class="bars">${rows.join('')}</div>`;
}

// ---------- pages ----------
const render = {};

// ---------- hub: today ----------
// Nothing here repeats what Nathan is sent. The top is the summary (overnight releases, my biases, pairs to look
// at, daily numbers); below it his pairs and calls against live prices and his kill switches.
// Usual reaction (drivers.json reaction): each market's last move against what its 20-session sensitivity to the
// US 10y and WTI explains. Shown inside the Hub's unusual-moves panel.
const RX_PILL = { 'in line': 'flat', 'above expected': 'warn', 'below expected': 'warn', 'drivers not in charge': 'flat' };
const rxChg = (v) => (v == null ? '–' : `<span class="num ${v > 0 ? 'up' : v < 0 ? 'down' : 'muted'}">${sgn(v)}%</span>`);
const rxCorr = (c) => `<span class="num small" style="white-space:nowrap">${[c.d5, c.d20, c.d60].map((v) => (v == null ? '–' : v.toFixed(2))).join(' / ')}</span>${c.trend === 'strengthening' ? ' <span class="up" title="20-day link stronger than 60-day">↑</span>' : c.trend === 'weakening' ? ' <span class="down" title="20-day link weaker than 60-day">↓</span>' : ''}`;
function rxTableHtml(rx) {
  const row = (r) => `<tr><td><b>${esc(r.name)}</b> <span class="faint small">${esc(r.group)}</span></td><td>${rxChg(r.move)}</td><td>${rxChg(r.expected)}</td>
    <td>${rxChg(r.gap)}${r.gapPts != null ? `<div class="small faint">${sgn(r.gapPts, 1)} pts</div>` : ''}</td><td class="num">${r.gapZ == null ? '–' : `${Math.abs(r.gapZ).toFixed(1)}×`}</td><td>${rxChg(r.gap5d)}</td>
    <td class="num small" title="share of the last 20 days' moves the 10y and oil explain">${Math.round(r.r2 * 100)}%</td><td>${rxCorr(r.corr.rate)}</td><td>${rxCorr(r.corr.oil)}</td>
    <td><span class="pill ${RX_PILL[r.read] || 'flat'}">${esc(r.read)}</span></td></tr>`;
  return `<p class="small">Last session ${esc(fmtDate(rx.asOf))}${rx.drivers ? `: US 10y ${sgn(rx.drivers.rateBp, 1)}bp, WTI ${sgn(rx.drivers.oilPct, 2)}%` : ''}. <b>Expected</b> is the move each market's last-20-session sensitivity to those two would give; <b>gap</b> is what is left over.</p>
    <div class="table-wrap"><table class="bc-table"><thead><tr><th>Market</th><th>Move</th><th>Expected</th><th>Gap</th><th title="gap divided by the fit's usual miss">Gap ×</th><th>5-day gap</th><th>Explained</th><th>Corr. to 10y<div class="small faint">5 / 20 / 60d</div></th><th>Corr. to oil<div class="small faint">5 / 20 / 60d</div></th><th>Read</th></tr></thead>
    <tbody>${[...rx.rows].sort((a, b) => Math.abs(b.gapZ ?? 0) - Math.abs(a.gapZ ?? 0)).map(row).join('')}</tbody></table></div>
    <p class="small faint">Small gap: rates and oil explain the day. Big gap (1× or more): something else drove it, such as positioning, a sector story or a currency's own news. A gap that repeats over 5 days means the market is shrugging off (or overreacting to) its usual drivers. "Drivers not in charge": rates and oil explained under 10% of the last 20 days, so the gap means little. ↑/↓: the 20-day link is stronger/weaker than the 60-day one. DAX closes before New York, so its day misses the US afternoon. ${esc(rx.method)}</p>`;
}

// Crowded markets (COT): one compact read of where positioning sits at an extreme. Used by Positioning and Scorecard;
// the full gauges stay on the Positioning page. Crowded = a group's net in the top or bottom fifth of its 3-year range.
function crowdedStrip(pos) {
  if (!pos) return '<div class="empty small">No COT data yet.</div>';
  const all = [...Object.entries(pos.currencies || {}).map(([k, v]) => ({ name: k, groups: v.groups || [] })), ...(pos.markets || []).map((m) => ({ name: m.label || m.key, groups: m.groups || [] }))];
  const who = (g) => (g.role === 'slow' ? 'real money' : 'fast money');
  const pick = (tag) => all.flatMap((m) => m.groups.filter((g) => g.tag === tag && g.role !== 'hedging').map((g) => ({ m: m.name, g })));
  const chips = (xs) => xs.map(({ m, g }) => `<span class="crowd-chip"><b>${esc(m)}</b> <span class="faint">${who(g)} ${g.index}</span></span>`).join('') || '<span class="faint small">none</span>';
  const busy = new Set([...pick('crowded-long'), ...pick('crowded-short')].map((x) => x.m));
  const calm = all.map((m) => m.name).filter((n) => !busy.has(n));
  return `<div class="crowd-line"><span class="pill warn">Crowded long</span>${chips(pick('crowded-long'))}</div>
    <div class="crowd-line"><span class="pill warn">Crowded short</span>${chips(pick('crowded-short'))}</div>
    <div class="small faint" style="margin-top:4px">Not at an extreme: ${calm.map(esc).join(', ') || 'none'}.</div>
    <p class="small faint" style="margin:6px 0 0">Number = where that group's net sits in its 3-year range (80+ crowded long, 20 or less crowded short). Real money = asset managers; fast money = leveraged funds or managed money. Crowded is not a signal by itself: extremes can last months. CFTC, weekly: COT of ${esc(fmtDate(pos.cotDate))}.</p>`;
}
// Sections outside the routine (the routine note's skip list) sit at the bottom of a page, closed. Nothing is removed:
// open it to read them, and say which to promote or drop.
const foldExtra = (html, n) => (!html ? '' : `<details class="fold-extra"><summary>Outside the routine${n ? ` · ${n} section${n === 1 ? '' : 's'}` : ''} <span class="small faint">(open when a pair or a call sends you here)</span></summary>${html}</details>`);

// Regime dial (MMH 04/05): each currency placed from its own scorecard fields. Shown on the Regime page.
function regimeDialHtml(card0) {
  const DIRV = { rising: 1, steady: 0, falling: -1 }, LEVV = { high: 1, normal: 0, low: -1 };
  const card = { ...card0, active: CCYS.filter((c) => (card0.active || ['USD', 'EUR', 'JPY', 'GBP']).includes(c)) };
  const rows = CCYS.map((c) => ({ c, r: card.currencies[c] })).filter(({ r }) => r.growth.dir || r.inflation.dir);
  if (!rows.length) return '';
  const momentum = regimeDialSvg(rows.filter(({ r }) => r.growth.dir && r.inflation.dir).map(({ c, r }) => ({ code: c, x: DIRV[r.growth.dir] ?? 0, y: DIRV[r.inflation.dir] ?? 0, dim: !card.active.includes(c) })),
    { title: 'Growth momentum by inflation momentum', xLabels: ['growth slowing', 'growth rising'], yLabels: ['inflation falling', 'inflation rising'], quads: ['Stagflation', 'Reflation', 'Deflationary slowdown', 'Goldilocks'] });
  const level = regimeDialSvg(rows.filter(({ r }) => r.inflation.level && r.inflation.dir).map(({ c, r }) => ({ code: c, x: DIRV[r.inflation.dir] ?? 0, y: LEVV[r.inflation.level] ?? 0, dim: !card.active.includes(c) })),
    { title: 'Inflation level by direction', xLabels: ['falling', 'rising'], yLabels: ['level low', 'level high'], quads: ['Disinflation', 'Overheat', 'Deflation scare', 'Reflation'] });
  return `<section class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Regime dial</h2><a href="playbook.html#pb-quadrant">Playbook →</a></div>
    <div class="rd-grid"><div><div class="small muted">Growth momentum × inflation momentum</div>${momentum}
      <ul class="small muted rd-keys"><li><b>Goldilocks</b>: equities and credit lead, duration fine, volatility sold</li><li><b>Reflation / overheat</b>: commodities and commodity FX lead, bonds suffer</li><li><b>Stagflation</b>: gold and energy hold, stocks and bonds both struggle</li><li><b>Deflationary slowdown</b>: long bonds and havens lead</li></ul></div>
    <div><div class="small muted">Inflation level × direction</div>${level}
      <ul class="small muted rd-keys"><li><b>Disinflation from a peak</b>: duration rallies, quality equities lead (2023)</li><li><b>Overheat</b>: commodities and cash lead, stock-bond hedge fails (2022)</li><li><b>Deflation scare</b>: long bonds and gold lead (2008, 2020)</li><li><b>Reflation</b>: cyclicals, value, commodity FX lead</li></ul></div></div>
    <p class="small faint">Placed from this card's growth and inflation fields (steady sits on the middle line). Tendencies from the course, not laws. Dimmed currencies are not in this build.</p>${asOfStamp(sd(card.autoFill?.readAt, 'mc'))}</section>`;
}

// Market regimes (drivers.json regimes): trend × volatility per market and how long such states last. Regime page.
function marketRegimesPanel(rg) {
  const RG_STATES = [['up-calm', 'Rising, calm', 'bull'], ['up-volatile', 'Rising, volatile', 'bull'], ['down-calm', 'Falling, calm', 'bear'], ['down-volatile', 'Falling, volatile', 'bear']];
  const rgPct = (p) => (p == null ? '—' : `${Math.round(p * 100)}%<div style="height:5px;background:var(--line);border-radius:3px;margin-top:3px;max-width:90px"><i style="display:block;height:5px;width:${Math.round(p * 100)}%;background:var(--muted);border-radius:3px"></i></div>`);
  const rgRow = (r) => {
    const st = RG_STATES.find(([k]) => k === r.state), old = r.usualRun != null && r.days > r.usualRun;
    return `<tr><td><b>${esc(r.name)}</b> <span class="faint small">${esc(r.group)}</span></td>
      <td><span class="pill ${st?.[2] || 'flat'}" style="white-space:nowrap">${esc(st?.[1] || r.regime)}</span></td>
      <td class="num">${r.days}${old ? '<div class="small faint">past usual</div>' : ''}</td><td class="num">${rgPct(r.pStay)}</td><td class="num">${rgPct(r.p21)}</td>
      <td class="num">${r.usualRun == null ? '—' : `${r.usualRun} days`}</td><td class="num ${r.distPct > 0 ? 'up' : r.distPct < 0 ? 'down' : 'muted'}">${sgn(r.distPct)}%</td></tr>`;
  };
  const rgOrder = (r) => (r.name === 'DXY' ? 0 : { FX: 1, Equity: 2, Commodity: 3, Crypto: 4 }[r.group] ?? 5);
  return !rg?.rows?.length ? '' : panel('Market regimes: trend × volatility, and how long they last', `
    <div class="kpis">${RG_STATES.map(([k, label, cls]) => `<div><label><span class="pill ${cls}">${label}</span></label><span class="num big">${rg.rows.filter((r) => r.state === k).length}</span><span class="small faint"> markets</span></div>`).join('')}</div>
    <div class="table-wrap"><table class="bc-table"><thead><tr><th>Market</th><th>Regime now</th><th>Days in it</th><th title="share of days in this state still in it the next day">Holds tomorrow</th><th title="share of days in this state that were in the same state 21 sessions later">Same state in a month</th><th>Usual run</th><th>vs 21-day avg</th></tr></thead>
      <tbody>${[...rg.rows].sort((a, b) => rgOrder(a) - rgOrder(b)).map(rgRow).join('')}</tbody></table></div>
    <p class="small faint">Module 00.9: trend state × volatility state = four regimes with different behaviour. Continuation setups tend to suit calm trends; reversals suit volatile ones. "Holds tomorrow" near 85% is normal: states are sticky day to day. "Same state in a month" shows how often it was still there 21 sessions on. "Past usual": the current stretch is already longer than this state's average run. ${esc(rg.method)}</p>`, null, '', sd(rg.asOf, 'yahoo'));
}

render.hub = async (main) => {
  const today = ymd(), target = scMonday();
  const since = lastSession(new Date());
  const opt = (name) => loadLive(name, true).catch(() => null);
  const [index, ks, lv, news, drv, biasFile, checklist, corr, reads, pos, tradesFile, , pricing, bondsCi, bondsTv] = await Promise.all([loadLive('scorecard-index', true), loadLive('killswitches', true), loadLive('levels', true), opt('news'), opt('drivers'), opt('biases'), opt('bias-checklist'), opt('correlations'), opt('country-reads'), opt('positioning'), opt('trades'), loadPrices().catch(() => null), opt('pricing'), opt('bonds'), opt('bonds-tv')]);
  let attrKey = 'wtdPct', moveKey = 'z5d';
  // Unusual moves (Alfie's vol-adjusted ranking): each market's move against its own normal day, biggest first.
  const movesHtml = (k) => {
    const mv = drv?.moves;
    if (!mv?.rows?.length) return '<div class="empty small">No move data yet.</div>';
    const rows = [...mv.rows].sort((a, b) => Math.abs(b[k]) - Math.abs(a[k])), cap = 4;
    const rxOf = (name) => drv?.reaction?.rows?.find((x) => x.name === name);
    const why = (r) => { const x = rxOf(r.name); if (!x) return '';
      return k === 'z1d' ? `<span class="mv-why small">rates + oil explain ${rxChg(x.expected)} · gap ${rxChg(x.gap)} <span class="pill ${RX_PILL[x.read] || 'flat'}">${esc(x.read)}</span></span>`
        : `<span class="mv-why small">5-day gap vs rates + oil ${rxChg(x.gap5d)}</span>`; };
    const row = (r) => { const z = r[k], m = k === 'z1d' ? r.move1d : r.move5d, w = Math.min(Math.abs(z), cap) / cap * 50;
      return `<div class="mv-row ${Math.abs(z) >= 2 ? 'hot' : ''}"><span class="mv-name">${esc(r.name)} <span class="faint small">${esc(r.group)}</span></span>
        <span class="mv-track"><span class="mv-fill ${z >= 0 ? 'up' : 'down'}" style="${z >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></span></span>
        <span class="num small ${m > 0 ? 'up' : m < 0 ? 'down' : 'muted'}">${m > 0 ? '+' : ''}${m}${r.unit === 'bp' ? 'bp' : '%'}</span><span class="num small mv-z" title="times its normal move">${Math.abs(z).toFixed(1)}×</span>${why(r)}</div>`; };
    return `${rows.slice(0, 6).map(row).join('')}<details class="mv-all"><summary class="small">All ${rows.length} markets</summary>${rows.slice(6).map(row).join('')}</details>
      <p class="small faint">Bar and × = the move divided by that market's typical ${k === 'z1d' ? 'day' : 'week'} over the last three months; 2× or more (amber edge) happens about one ${k === 'z1d' ? 'day' : 'week'} in twenty. Under a market: how much of the move the US 10y and oil explain, from its last 20 sessions; a big gap means something else drove it. Last close ${esc(fmtDate(mv.asOf))}.</p>${drv?.reaction?.rows?.length ? `<details class="mv-all"><summary class="small">Usual reaction: full table (sensitivity and correlations)</summary>${rxTableHtml(drv.reaction)}</details>` : ''}
      <p class="small"><a href="drivers.html">What is driving each currency →</a></p>`;
  };
  // News stays where it is published: links out, plus a short written brief (data/news.json) of what happened and
  // what to look for. No feed on the desk.
  const newsHtml = () => {
    const b = news?.brief, w = news?.week, groups = [...new Set((news?.links || []).map((l) => l.group))];
    const list = (xs) => `<ul class="list">${(xs || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const srcs = (xs) => ((xs || []).length ? `<div class="small faint">Read in full: ${xs.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>`).join(' · ')}</div>` : '');
    // Two briefs, refreshed daily: the last session(s) with today's watch list, and the week (on a weekend, the week
    // just gone and the one ahead). "old" when the daily brief is more than a day behind.
    const day = b ? `<div class="news-brief"><div class="pc-h">Today <span class="small muted">· written ${esc(fmtDate(b.date))}</span>${b.date < ymd(new Date(Date.now() - 864e5)) ? ' <span class="pill warn">old</span>' : ''}</div>
        <div class="nb-cols"><div><div class="small muted">What happened</div>${list(b.summary)}</div><div><div class="small muted">What to look for</div>${list(b.watch)}</div></div>${srcs(b.sources)}</div>` : '';
    const week = w ? `<div class="news-brief"><div class="pc-h">Week of ${esc(fmtDate(w.weekOf))}</div>
        <div class="nb-cols"><div><div class="small muted">What has happened</div>${list(w.happened)}</div><div><div class="small muted">What is ahead</div>${list(w.ahead)}</div></div>${srcs(w.sources)}</div>` : '';
    return `${day + week || '<div class="empty small">No brief yet. The daily news task writes one here; or ask Claude for "today\'s news brief".</div>'}
      <div class="news-links">${groups.map((g) => `<div><div class="small muted">${esc(g)}</div>${news.links.filter((l) => l.group === g).map((l) => `<a class="chip-link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)} ↗</a>`).join('')}</div>`).join('')}</div>`;
  };
  const weeks = index?.weeks || [];
  const wk = weeks.find((w) => w.monday === target) || weeks.find((w) => w.monday < target) || null;
  const card = wk ? await loadLive(`scorecard-${wk.monday}`, true) : null;
  const myPairs = card?.pairs || [], events = card?.events || [];
  const kills = ks?.killSwitches || [], levels = lv?.levels || [];
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const wayPill = (way) => `<span class="pill ${way > 0 ? 'bull' : way < 0 ? 'bear' : 'flat'}">${way > 0 ? 'with me' : way < 0 ? 'against me' : 'flat'}</span>`;
  const signOf = (n) => (Math.abs(n) < 0.05 ? 0 : Math.sign(n));

  // ---------- summary at the top: overnight releases, my biases, pairs to look at, daily numbers ----------
  // Each box shows the date of its newest data; amber only when that date is older than today. A missing file
  // gives "No data yet" in its own box and the rest still draws.
  const biases = biasFile?.biases || [];
  const dayOf = (iso) => (iso ? String(iso).slice(0, 10) : '');
  const dateTag = (label, iso) => (iso ? `<span class="${dayOf(iso) < today ? 'pill warn' : 'small muted'}">${label} ${esc(fmtDate(dayOf(iso)))}</span>` : '');
  const noData = '<span class="muted">No data yet</span>';
  const weekday = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' });
  const ov = overnight(reads, biases, since);
  const overnightDetail = () => {
    const releases = !reads ? noData : !ov.rows.length ? `<div class="muted">Nothing new since ${esc(weekday(since))}.</div>`
      : `<ul class="list">${ov.rows.map((r) => `<li><span class="ccy">${esc(r.ccy)}</span><span class="grow">${esc(r.print.series)} <span class="muted">${esc(r.print.period)}</span> <b class="num">${esc(r.print.actual)}</b>
          <span class="muted">${r.print.consensus === null || r.print.consensus === undefined ? '(no consensus)' : `vs ${esc(r.print.consensus)}`} ${r.print.previous === null || r.print.previous === undefined ? '' : ` · previous ${esc(r.print.previous)}`}${r.print.released ? ` · released ${esc(fmtDate(dayOf(r.print.released)))}` : ''}</span></span>${r.touchesBias ? '<span class="pill flat">my bias</span>' : ''}</li>`).join('')}</ul>`;
    return `<div class="pc-h">Releases ${reads?.updated ? `<span class="small muted">· country reads updated ${esc(fmtDate(dayOf(reads.updated)))}</span>` : ''}</div>${releases}<div class="tdy-news">${newsHtml()}</div>`;
  };
  const biasRowsHtml = () => (!biasFile ? noData : `<div class="tdy-rows">${biasRows(biases, checklist, corr?.links || [], reads, today, since).map((r) => `<a class="tdy-row" href="bias.html#${esc(r.ccy)}">
      <span class="ccy">${esc(r.ccy)}</span>${r.score === null ? '' : scoreChip(r.score)}${r.age === null ? '' : `<span class="pill ${r.age > 7 ? 'warn' : 'flat'}">${ageWords(r.age)}</span>`}
      ${r.flag === 'no bias' ? '<span class="muted small">no bias yet</span>' : `<span class="small ${r.flag === 'not holding' ? 'warn-t' : r.flag === 'new data' ? 'tdy-new' : 'muted'}">${esc(r.flag)}</span>${r.detail ? `<span class="small muted">${esc(r.detail)}</span>` : ''}`}</a>`).join('')}</div>`);
  const pairs = biasFile ? pairsToLook(biases, card) : [];
  // Where the pairs come from: the newest currency bias behind the gaps, and the scorecard week (amber unless it is this week's).
  const gapDate = biases.filter((b) => b.group === 'currency').map((b) => b.history?.[0]?.date).filter(Boolean).sort().at(-1);
  const pairsFrom = () => [dateTag('biases', gapDate), card ? `<span class="${card.monday === target ? 'small muted' : 'pill warn'}">scorecard wk ${esc(dateOr(card.monday))}</span>` : ''].filter(Boolean).join(' · ');
  const FROM = { gap: 'score gap', scorecard: 'scorecard' };
  // Planned trades from my journal follow the score-gap rows: distance to the planned entry against the live price, with its age.
  const plannedTrades = (tradesFile?.trades || []).filter((t) => tradeStatus(t) === 'planned');
  const plannedRow = (t) => { const p = livePx(t.instrument), d = p == null ? null : distToEntry(t, p);
    const px = !prices ? '<span class="small muted tdy-px">prices not reachable</span>'
      : p == null ? `<span class="small faint tdy-px">No price for ${esc(t.instrument)} here.</span>`
      : `<span class="tdy-px">${d ? `<span class="small muted">to entry</span> ${pctHtml(d.pct)} ` : ''}<span class="num">${pxFmt(t.instrument, p)}</span> ${priceAge()}</span>`;
    return `<a class="tdy-row" href="trades.html#${encodeURIComponent(t.id)}"><span class="ccy">${esc(t.instrument)}</span><span class="pill ${t.direction === 'long' ? 'bull' : 'bear'}">${esc(t.direction)}</span>
      <span class="small muted">planned</span>${t.entry == null || t.entry === '' ? '' : `<span class="num">entry ${esc(t.entry)}</span>`}${pastWeek(t, today) ? '<span class="pill warn" title="Its planned week has gone by. It stays Planned until I mark it Skipped or Expired.">past its week</span>' : ''}${px}</a>`; };
  const lookPairsHtml = () => {
    const gaps = !biasFile ? noData : !pairs.length ? (plannedTrades.length ? '' : '<span class="muted">No pair stands out.</span>') : `<div class="tdy-rows">${pairs.map((p) => { const st = prices?.pairs?.[p.pair];
      return `<a class="tdy-row" href="bias.html#${esc(p.pair)}"><span class="ccy">${esc(p.pair)}</span><span class="pill ${p.dir === 'LONG' ? 'bull' : 'bear'}">${esc(p.dir)}</span>
      <span class="num">gap ${Math.abs(p.gap)}</span><span class="small muted">${p.from.map((f) => FROM[f]).join(' + ')}</span>
      ${st ? `<span class="tdy-px num">${pxFmt(p.pair, st.last)} ${pctHtml(st.dayPct)}</span>` : prices ? '' : '<span class="small muted tdy-px">prices not reachable</span>'}</a>`; }).join('')}</div>`;
    return plannedTrades.length ? `${gaps}<div class="tdy-rows">${plannedTrades.map(plannedRow).join('')}</div>` : gaps;
  };
  const cell = (label, body, dateText, href) => `<${href ? `a href="${href}"` : 'div'} class="tdy-cell"><div class="small muted">${label}</div><div>${body}</div><div class="small muted">${dateText || '&nbsp;'}</div></${href ? 'a' : 'div'}>`;
  const dayText = (iso) => (iso ? esc(fmtDate(dayOf(iso))) : '');
  const latestCell = (label, l, digits) => cell(label, l ? `<span class="num">${l.value.toFixed(digits)}</span> ${l.chg1d == null ? '' : pctHtml(l.chg1d)}` : noData, dayText(l?.asOf));
  const bpTone = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted');
  const rateCell = (label, r) => cell(label, r?.value == null ? noData : `<span class="num">${r.value.toFixed(2)}%</span> ${r.chg21bp == null ? '' : `<span class="num small ${bpTone(r.chg21bp)}">${r.chg21bp > 0 ? '+' : ''}${r.chg21bp}bp 21d</span>`}`, dayText(r?.asOf));
  // Alfie's four risk-off checks and the credit vs equity test (Bonds & Credit page), one line. No HY number here:
  // the Stress cell already carries it.
  const bondsCell = () => {
    const B = window.BondsLogic;
    if (!B || (!bondsCi && !bondsTv)) return cell('Risk-off checks', noData, '', 'bonds.html');
    const m = B.mergeSeries(bondsCi, bondsTv, today), rc = B.riskChecks(m), w = B.creditVsEquity(m).word;
    const short = { 'stocks down, credit holding: positioning': 'credit holding', 'credit falling with stocks: real break': 'credit breaking with stocks', 'credit not confirming the bounce': 'credit not confirming', 'no signal': 'credit: no signal' }[w] || w;
    const newest = ['US10Y', 'HYG', 'VIX'].map((k) => m[k]?.asOf).filter(Boolean).sort().at(-1);
    return cell('Risk-off checks', `<span class="num">${rc.day.score}/${rc.day.of}</span> (5d <span class="num">${rc.week.score}/${rc.week.of}</span>) · ${esc(short)}`, dayText(newest), 'bonds.html');
  };
  const dailyHtml = () => {
    const link = (id) => corr?.links?.find((l) => l.id === id);
    const nom = corr?.rates?.nominal, vix = corr?.vol?.gauges?.find((g) => g.key === 'vix'), ratio = corr?.vol?.term?.vixOverVix3m;
    const priced = pricedRows(card, pricing).filter((r) => r.priced12m !== null), bp = (n) => `${n > 0 ? '+' : ''}${n}bp`;
    const autoTag = (src) => (src === 'auto' ? ' <span class="auto-tag" title="From rate futures (Rates pricing), not typed">auto</span>' : '');
    const autoDay = priced.find((r) => r.source === 'auto' || r.weekSource === 'auto')?.asOf;
    const scDate = card ? (card.updated ? dayText(card.updated) : `week of ${dayText(card.monday)}`) : '';
    const pricedDate = [priced.some((r) => r.source === 'mine') ? scDate : '', autoDay ? `auto ${esc(shortDay(autoDay))}` : ''].filter(Boolean).join(' · ');
    const cot = cotLine(pos, today), st = stressRead(corr, drv);
    const stDates = st.ratio?.asOf && st.hy?.asOf && dayOf(st.ratio.asOf) !== dayOf(st.hy.asOf) ? `ratio ${dayText(st.ratio.asOf)} · HY ${dayText(st.hy.asOf)}` : dayText(st.ratio?.asOf || st.hy?.asOf);
    return `<div class="tdy-cells">${latestCell('DXY', link('dxy-us2y')?.lastT, 2)}${rateCell('US 2Y', nom?.y2)}${rateCell('US 10Y', nom?.y10)}
      ${cell('VIX', vix?.value == null ? noData : `<span class="num">${vix.value.toFixed(2)}</span>`, dayText(vix?.asOf))}
      ${cell('VIX/VIX3M', ratio?.value == null ? noData : `<span class="num">${ratio.value.toFixed(2)}</span>`, dayText(ratio?.asOf))}
      ${latestCell('Gold', link('gold-dxy')?.lastT, 1)}${latestCell('Oil', link('usdcad-wti')?.lastD, 2)}
      ${cell('Priced per bank', !card ? noData : priced.length ? priced.map((r) => `${esc(r.ccy)} <span class="num">${bp(r.priced12m)}</span>${autoTag(r.source)}${r.weekChange === null ? '' : `, wk <span class="num">${bp(r.weekChange)}</span>${autoTag(r.weekSource)}`}`).join(' · ') : 'not filled', priced.length ? pricedDate : '', !priced.length && card ? 'scorecard.html' : 'pricing.html')}
      ${cell('COT', cot.fresh ? 'Latest report in' : pos ? esc(cot.text) : noData, dayText(cot.fresh ? cot.date : pos?.cotDate), cot.fresh ? 'positioning.html' : '')}
      ${bondsCell()}
      ${cell('Stress', st.word === 'no data yet' ? noData : `${esc(st.word)}${st.ratio ? ` · ratio <span class="num">${st.ratio.value.toFixed(2)}</span>` : ''}${st.hy ? ` · HY <span class="num">${st.hy.value.toFixed(2)}%</span> (${st.hy.chg4w > 0 ? '+' : st.hy.chg4w < 0 ? '−' : ''}${Math.abs(st.hy.chg4w).toFixed(2)}pp 4w)` : ''}`, stDates, 'regime.html')}</div>`;
  };
  const summaryHtml = () => `<div class="tdy">
      <div class="grid sc-grid"><section class="panel"><div class="panel-head"><h2>My biases</h2><span class="small">${[dateTag('links', corr?.asOf), dateTag('prints', reads?.updated)].filter(Boolean).join(' · ')}</span></div>${biasRowsHtml()}</section>
        <section class="panel"><div class="panel-head"><h2>Pairs to look at</h2><span class="small">${pairsFrom()}</span><span id="tdy-age">${priceAge()}</span></div><div id="tdy-pairs">${lookPairsHtml()}</div></section></div>
      <section class="panel"><div class="panel-head"><h2>Daily numbers</h2></div>${dailyHtml()}</section></div>`;

  const statusHtml = () => {
    const next = events.filter((e) => e.date >= today).sort(byDate)[0];
    return `<span class="grow"></span>` +
      (next ? `<span class="small">Next of my events: <b>${esc(next.event)}</b> <span class="ccy">${esc(next.currency)}</span> · ${next.date === today ? 'today' : fmtDate(next.date)}</span>` : '') + priceAge();
  };

  const pairLive = (p) => {
    const s = prices?.pairs?.[p.pair];
    if (!s) return '<div class="empty">No price for this pair yet.</div>';
    const near = levels.filter((l) => l.instrument === p.pair && l.status !== 'historical' && Number.isFinite(Number(l.level)))
      .map((l) => ({ l, pct: (Number(l.level) / s.last - 1) * 100 })).sort((a, b) => Math.abs(a.pct) - Math.abs(b.pct)).slice(0, 2);
    return `<div class="kpis">
        <div><label>Last</label><span class="num big">${pxFmt(p.pair, s.last)}</span></div>
        <div><label>Today</label>${pctHtml(s.dayPct)}<div class="small ${s.x >= 1.75 ? 'warn-t' : 'faint'}">${s.x}× a typical day</div></div>
        <div><label>This week</label>${pctHtml(s.wtdPct)}</div>
        <div><label>1 month</label>${pctHtml(s.m1Pct)}</div>
        <div><label>Week vs my call</label>${wayPill(signOf(s.wtdPct) * (p.dir === 'LONG' ? 1 : -1))}</div>
      </div>
      ${near.length ? `<div class="small muted" style="margin-bottom:8px">My levels: ${near.map(({ l, pct }) => `<span class="num">${esc(l.level)}</span> ${esc(l.type)} <span class="faint">(${pct > 0 ? '+' : ''}${pct.toFixed(2)}% away)</span>`).join(' · ')}</div>` : ''}`;
  };
  const pairMine = (p) => {
    const b = p.pair.slice(0, 3), q = p.pair.slice(3);
    const k = kills.filter((x) => x.currency === b || x.currency === q), hot = k.filter((x) => x.status !== 'armed');
    const ev = events.filter((e) => (e.currency === b || e.currency === q) && e.date >= today).sort(byDate).slice(0, 3);
    return `<ul class="list">
      ${ev.map((e) => `<li><span class="small nowrap">${e.date === today ? '<b>today</b>' : fmtDate(e.date)}</span><span class="grow"><b>${esc(e.event)}</b> <span class="ccy">${esc(e.currency)}</span><div class="small muted">${esc(e.ifThen)}</div></span></li>`).join('') || '<li class="small faint">No event written for this pair.</li>'}
      ${hot.map((x) => `<li>${trigPill(x.status)}<span class="grow small">${esc(x.condition)}</span><span class="ccy">${esc(x.currency)}</span></li>`).join('')}
      <li class="small muted"><a href="kill-switches.html">${k.length ? `${k.length} kill switch${k.length > 1 ? 'es' : ''} on ${b} / ${q}` : `No kill switch on ${b} or ${q} yet: write one`}</a></li></ul>`;
  };
  const pairsHtml = () => (myPairs.length
    ? `<div class="grid sc-grid">${myPairs.map((p) => `<section class="panel pcard" data-pair="${esc(p.pair)}">
        <div class="panel-head"><h2><span class="ccy">${esc(p.pair)}</span> <span class="pill ${p.dir === 'LONG' ? 'bull' : 'bear'}">${esc(p.dir)}</span></h2><span class="small muted">gap ${esc(p.diff)}</span></div>
        <div data-live>${pairLive(p)}</div><div class="tv" data-symbol="FX:${esc(p.pair)}"></div>${pairMine(p)}${asOfStamp(sd(priceDay(), 'coinbase'))}</section>`).join('')}</div>`
    : `<section class="panel"><div class="empty">${card ? 'No pairs confirmed on this week\'s scorecard.' : 'No scorecard yet.'} <a href="scorecard.html?week=${target}">Do the weekly build →</a></div></section>`);

  const callsHtml = () => {
    const order = prices ? [...CCYS].sort((a, b) => prices.currencies[a].rankWtd - prices.currencies[b].rankWtd) : CCYS;
    return `<div class="table-wrap"><table><thead><tr><th>Ccy</th><th>My score</th><th>Today</th><th>This week</th><th title="Where the currency's move over the last month ranks against the other seven: 1 = strongest, 8 = weakest">1-month move rank</th><th>Week vs my call</th></tr></thead><tbody>${order.map((c) => {
      const sc = card && card.active?.includes(c) ? scScore(card.currencies[c]) : null, s = prices?.currencies?.[c];
      return `<tr><td><span class="ccy">${c}</span></td><td>${sc == null ? '<span class="faint">no call</span>' : scoreChip(sc)}</td><td>${pctHtml(s?.dayPct)}</td><td>${pctHtml(s?.wtdPct)}</td>
        <td class="num small">${s ? `${s.rankM1} of 8` : '—'}</td><td>${sc && s ? wayPill(Math.sign(sc) * signOf(s.wtdPct)) : '<span class="faint">—</span>'}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="small faint" style="margin:8px 0 0">Each currency against the other seven, averaged. Strongest this week first.</p>`;
  };

  const hot = kills.filter((x) => x.status !== 'armed');
  // ---------- hero (2026-12-18, liquid glass): the finding as the headline, one line, one button, strength bars ----------
  // The headline follows the strength toggle (today / this week / 1 month); the bars slide to the new values.
  let heroKey = 'wtdPct';
  const HERO_KEYS = [['dayPct', 'Today'], ['wtdPct', 'This week'], ['m1Pct', '1 month']];
  const heroDate = () => { const open = sessionState().filter((x) => x.open).map((x) => x.name);
    const d = new Date(`${today}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    return `${esc(d)} · ${open.length ? `${open.join(open.length > 2 ? ', ' : ' and ')} open` : 'all sessions closed'}`; };
  const heroTitle = () => todayHeadline(prices?.currencies, heroKey)?.text || `Today · ${fmtDate(today)}`;
  const heroOrder = () => (prices ? [...CCYS].sort((a, b) => prices.currencies[a].rankWtd - prices.currencies[b].rankWtd) : CCYS);
  const heroBar = (c) => { const v = prices?.currencies?.[c]?.[heroKey];
    const scale = Math.max(0.5, ...CCYS.map((x) => Math.abs(prices?.currencies?.[x]?.[heroKey] ?? 0)));
    const w = Number.isFinite(v) ? Math.abs(v) / scale * 50 : 0;
    return { v, left: `${v >= 0 ? 50 : 50 - w}%`, width: `${w}%`, cls: v >= 0 ? 'up' : 'down', txt: Number.isFinite(v) ? `${v > 0 ? '+' : ''}${v.toFixed(2)}%` : '–' }; };
  const heroBarsHtml = () => (!prices ? '<div class="empty small">Prices not reachable right now.</div>' : heroOrder().map((c) => { const b = heroBar(c);
    return `<a class="hb-row" href="bias.html#${c}" data-ccy="${c}"><span class="ccy">${c}</span><span class="hb-track"><i class="hb-mid"></i><i class="hb-fill ${b.cls}" style="left:${b.left};width:${b.width}"></i></span><span class="num hb-v ${b.cls}">${b.txt}</span></a>`; }).join(''));
  const setHero = () => {   // in place, so the bars glide instead of redrawing
    if (!prices) return;
    main.querySelectorAll('.hb-row').forEach((row) => { const b = heroBar(row.dataset.ccy), f = $('.hb-fill', row), t = $('.hb-v', row);
      f.style.left = b.left; f.style.width = b.width; f.className = `hb-fill ${b.cls}`; t.textContent = b.txt; t.className = `num hb-v ${b.cls}`; });
    $('#hero-h1').textContent = heroTitle();
    const seg = $('#hero-seg'); seg.style.setProperty('--i', HERO_KEYS.findIndex(([k]) => k === heroKey));
    seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.k === heroKey)));
  };
  const heroLine = () => todayLine({ pairs: pairs.length + plannedTrades.length, releases: reads ? ov.rows.length : null, since: weekday(since), hot: hot.length });
  const heroHtml = () => `<section class="hero">
      <div class="hero-text">
        <p class="hero-date" id="hero-date">${heroDate()}</p>
        <h1 id="hero-h1">${esc(heroTitle())}</h1>
        <p class="hero-line">${esc(heroLine())}</p>
        <div class="hero-btns"><a class="btn primary big" href="scorecard.html?week=${target}">Open weekly build</a><button type="button" class="btn big" data-act="overnight" aria-expanded="false" aria-controls="tdy-detail">News brief</button></div>
      </div>
      <section class="panel hero-card">
        <div class="panel-head"><h2>Currency strength</h2>
          <div class="seg" id="hero-seg" role="group" aria-label="Period" style="--i:${HERO_KEYS.findIndex(([k]) => k === heroKey)}"><i class="seg-thumb"></i>${HERO_KEYS.map(([k, l]) => `<button type="button" data-act="hero" data-k="${k}" aria-pressed="${k === heroKey}">${l}</button>`).join('')}</div></div>
        <div class="hb" id="hero-bars">${heroBarsHtml()}</div>
        <p class="small faint" style="margin:10px 0 0">Each currency against the other seven, averaged. Strongest this week at the top.</p>${asOfStamp(sd(priceDay(), 'coinbase'))}
      </section>
    </section>
    <section class="panel tdy-overnight" id="tdy-detail" hidden>${overnightDetail()}${asOfStamp(sd(reads?.updated, 'mc'))}</section>`;
  const draw = () => {
    main.innerHTML = heroHtml() +
      summaryHtml() +
      `<div class="statusbar" id="hub-status">${statusHtml()}</div>
      <div class="panel-head"><h2>My pairs${wk ? ` · week of ${fmtDate(wk.monday)}` : ''}</h2>${wk && wk.monday !== target ? `<a href="scorecard.html?week=${target}">No build yet for the week of ${fmtDate(target)} →</a>` : ''}</div>
      <div id="hub-pairs">${pairsHtml()}</div>
      <div class="grid sc-grid" style="margin-top:14px">
        ${panel('My calls against price', `<div id="hub-calls">${callsHtml()}</div>`, { href: 'review.html', label: 'Review' }, '', sd(priceDay(), 'coinbase'))}
        ${panel('Kill switches fired or near', `<ul class="list">${hot.map((x) => `<li><span class="ccy">${esc(x.currency)}</span><span class="grow">${esc(x.condition)}<div class="small faint">${esc(x.now || '')}</div></span>${trigPill(x.status)}</li>`).join('') || `<div class="empty">None. ${kills.length} armed.</div>`}</ul>`, { href: 'kill-switches.html', label: 'Kill switches' })}
      </div>
      <section class="panel" style="margin-top:14px"><div class="panel-head"><h2>Whose story is it? Each currency against each other</h2>
        <span>${[['dayPct', 'Today'], ['wtdPct', 'This week'], ['m1Pct', '1 month']].map(([k, l]) => `<button class="chip ${attrKey === k ? 'on' : ''}" data-act="attr" data-k="${k}">${l}</button>`).join('')}</span></div>
        <div id="hub-attr">${attributionHtml(attrKey)}</div>${asOfStamp(sd(priceDay(), 'coinbase'))}</section>
      <section class="panel" style="margin-top:14px"><div class="panel-head"><h2>Unusual moves, and how much rates and oil explain</h2>
        <span>${[['z1d', 'Last day'], ['z5d', '5 days']].map(([k, l]) => `<button class="chip ${moveKey === k ? 'on' : ''}" data-act="moves" data-k="${k}">${l}</button>`).join('')}</span></div>
        <div id="hub-moves">${movesHtml(moveKey)}</div>${asOfStamp(sd(drv?.moves?.asOf, 'yahoo:^GSPC', 'yahoo:GC=F', 'yahoo:CL=F'))}</section>`;
    main.querySelectorAll('.tv[data-symbol]').forEach((el) => tvMini(el, el.dataset.symbol));
  };
  // Live parts only: the forms and the charts are left alone.
  const paint = () => {
    $('#hub-status').innerHTML = statusHtml();
    $('#hero-date').innerHTML = heroDate(); setHero();
    $('#tdy-age').innerHTML = priceAge(); $('#tdy-pairs').innerHTML = lookPairsHtml();
    main.querySelectorAll('.pcard').forEach((el) => { const p = myPairs.find((x) => x.pair === el.dataset.pair); if (p) $('[data-live]', el).innerHTML = pairLive(p); });
    $('#hub-calls').innerHTML = callsHtml();
    $('#hub-attr').innerHTML = attributionHtml(attrKey);
  };

  main.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    ev.preventDefault();
    if (b.dataset.act === 'overnight') {
      const open = $('#tdy-detail').hidden;
      $('#tdy-detail').hidden = !open; b.setAttribute('aria-expanded', String(open));
      if (open) $('#tdy-detail').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
    } else if (b.dataset.act === 'hero') {
      heroKey = b.dataset.k; setHero();
    } else if (b.dataset.act === 'attr') {
      attrKey = b.dataset.k;
      b.parentElement.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
      $('#hub-attr').innerHTML = attributionHtml(attrKey);
    } else if (b.dataset.act === 'moves') {
      moveKey = b.dataset.k;
      b.parentElement.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b));
      $('#hub-moves').innerHTML = movesHtml(moveKey);
    }
  });
  draw();
  setInterval(async () => { await loadPrices(); paint(); }, 60000);
};

// ---------- scorecard (weekly build) ----------
// One card per trading week, named by its Monday. Data fields are filled from Market Context; "My view" comes from
// the Countries page (data/views.json); the call and the rest Nathan types here.
// Files: data/scorecard-<monday>.json (the card) and data/scorecard-index.json (weeks, newest first).
const SC_LEVELS = ['low', 'normal', 'high'], SC_DIRS = ['rising', 'steady', 'falling'], SC_LEANS = ['hawkish', 'neutral', 'dovish'];
const SC_CALLS = { tooLittle: 'too little priced', aboutRight: 'about right', tooMuch: 'too much priced' };
const scBlankRow = () => ({ growth: { level: '', dir: '' }, inflation: { level: '', dir: '' }, labour: { level: '', dir: '' }, sentence: '', lean: '', priced12m: null, weekChange: null, call: '', strong: false, crowded: false, rank1m: null });
const scBlankCard = (monday) => ({ monday, updated: null, active: ['USD', 'EUR', 'JPY', 'GBP'], currencies: Object.fromEntries(CCYS.map((c) => [c, scBlankRow()])), pairs: [], events: [] });
// Score: the call gives the sign (+ = the market prices too little tightening, so the currency is underpriced);
// "strong" doubles it; crowded positioning pulls it one notch towards zero. No call = no score.
function scScore(row) {
  const base = { tooLittle: 1, aboutRight: 0, tooMuch: -1 }[row.call];
  if (base == null) return null;
  const mag = Math.max(0, Math.abs(base) * (row.strong ? 2 : 1) - (row.crowded ? 1 : 0));
  return mag === 0 ? 0 : Math.sign(base) * mag;
}
// Monday (YYYY-MM-DD, local time) of the trading week a build belongs to: on Saturday and Sunday, the coming Monday.
function scMonday(d = new Date()) {
  const day = d.getDay();
  const shift = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(m.getDate()).padStart(2, '0')}`;
}
// Every pair of scored, active currencies whose scores differ, widest gap first. `top` marks highest-vs-lowest.
function scPairs(card) {
  const scored = card.active.map((code) => ({ code, score: scScore(card.currencies[code]) })).filter((c) => c.score != null);
  if (scored.length < 2) return [];
  const max = Math.max(...scored.map((c) => c.score)), min = Math.min(...scored.map((c) => c.score));
  const out = [];
  for (let i = 0; i < PAIR_ORDER.length; i++) for (let j = i + 1; j < PAIR_ORDER.length; j++) {
    const b = scored.find((c) => c.code === PAIR_ORDER[i]), q = scored.find((c) => c.code === PAIR_ORDER[j]);
    if (!b || !q || b.score === q.score) continue;
    const diff = b.score - q.score;
    out.push({ pair: b.code + q.code, dir: diff > 0 ? 'LONG' : 'SHORT', diff: Math.abs(diff), top: Math.max(b.score, q.score) === max && Math.min(b.score, q.score) === min });
  }
  return out.sort((x, y) => y.diff - x.diff || (y.top - x.top));
}

// ---------- my view per currency (written on Countries, shown on the Scorecard) ----------
// data/views.json: { views: { CCY: [{ date, text }] } }, newest first. One entry per day; a later save that day replaces it.
const VIEW_PLACEHOLDER = 'Growth is __, inflation is __, labour is __, so the bank leans __.';
const loadViews = async () => { const d = await loadLive('views', true).catch(() => null); return { views: {}, ...(d || {}) }; };
// The view in force for a scorecard week: newest entry dated on or before that week's Friday.
function viewFor(views, code, monday) {
  const fri = new Date(Date.parse(monday + 'T12:00:00Z') + 4 * 864e5).toISOString().slice(0, 10);
  return (views?.views?.[code] || []).find((v) => v.date <= fri) || null;
}
const ageWords = (n) => (n <= 0 ? 'today' : n === 1 ? '1 day old' : `${n} days old`);
const viewAge = (date) => ageWords(Math.round((Date.parse(ymd() + 'T12:00:00Z') - Date.parse(date + 'T12:00:00Z')) / 864e5));
const saveView = (code, text) => ghUpdate('views', (d) => {
  const next = { views: {}, ...(d || {}) }, date = ymd();
  next.views[code] = [{ date, text }, ...(next.views[code] || []).filter((v) => v.date !== date)];
  return next;
}, `View: ${code} (desk)`);

render.scorecard = async (main) => {
  let index = (await loadLive('scorecard-index', true)) || { weeks: [] };
  index.weeks = index.weeks || [];
  // The week is the hash (#2026-11-30); with no hash ?week= (links from other pages); with neither, this week or the newest.
  const monday = scorecardWeek({ hash: hashItem(), asked: new URLSearchParams(location.search).get('week') || '', today: ymd(), weeks: index.weeks });
  const [pos, drv, views, biasesData, book, , pricing] = await Promise.all([loadLive('positioning', true).catch(() => null), loadLive('drivers', true).catch(() => null), loadViews(),
    loadLive('biases', true).catch(() => null), loadBook(), loadPrices(), loadLive('pricing', true).catch(() => null)]);
  const PC = pos?.currencies || {}, biases = biasesData?.biases || [];
  // Only weeks listed in the index have a file; a new week starts blank without asking for one.
  const inIndex = index.weeks.some((w) => w.monday === monday), loaded = inIndex ? await loadLive(`scorecard-${monday}`, true) : null;
  const fileMissing = inIndex && !loaded;
  const card = loaded || scBlankCard(monday);
  card.currencies = card.currencies || {};
  for (const c of CCYS) card.currencies[c] = { ...scBlankRow(), ...(card.currencies[c] || {}) };
  card.active = CCYS.filter((c) => (card.active || ['USD', 'EUR', 'JPY', 'GBP']).includes(c));
  card.pairs = card.pairs || [];
  card.events = card.events || [];
  let dirty = false, msg = '';

  const opts = (list, sel) => '<option value="">—</option>' + list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const same = (list) => list.map((v) => [v, v]);
  const pick = (label, f, list, cur, cls = '') => `<label class="${cls}">${label}<select data-f="${f}">${opts(list, cur)}</select></label>`;
  const num = (label, f, cur, attrs = 'step="any"') => `<label>${label}<input type="number" ${attrs} data-f="${f}" value="${cur == null ? '' : esc(cur)}"></label>`;
  // Priced boxes: when empty, the futures value shows as a placeholder tagged auto with its date. Untouched, it
  // saves as empty (null): only a number Nathan types is stored as his.
  const autoNum = (label, f, cur, auto, asOf) => (cur != null || auto == null ? num(label, f, cur)
    : `<label>${label} <span class="auto-tag" title="From rate futures (Rates pricing). Type a number to use your own.">auto · ${esc(shortDay(asOf))}</span><input type="number" step="any" data-f="${f}" value="" placeholder="${esc(auto)}"></label>`);
  const pc = (code) => pricing?.currencies?.[code];
  const scoreHtml = (code) => { const s = scScore(card.currencies[code]); return s == null ? '<span class="pill flat">no call</span>' : scoreChip(s); };

  // Confirmed pairs follow the scores: a pair whose two sides no longer differ drops out.
  const prune = () => {
    const live = new Map(scPairs(card).map((p) => [p.pair, p]));
    card.pairs = card.pairs.filter((p) => live.has(p.pair)).map((p) => { const l = live.get(p.pair); return { pair: l.pair, dir: l.dir, diff: l.diff }; });
  };

  // Fields filled for Nathan (scripts/desk-fill.mjs) keep their evidence in `row.auto`: the figure behind each
  // label, where it was read and when. A dropdown that no longer matches what was filled is marked as his change.
  const AUTO_ROWS = [['inflation', 'Inflation'], ['growth', 'Growth'], ['labour', 'Unemployment']];
  const evidence = (code) => {
    const r = card.currencies[code], a = r.auto;
    if (!a) return '';
    const line = ([key, label]) => {
      const e = a[key]; if (!e) return '';
      const mine = r[key].level !== e.level || r[key].dir !== e.dir;
      return `<li><span class="grow"><b>${label}</b> <span class="muted">${esc(e.name || '')}</span> <span class="num">${esc(e.value ?? '')}</span>${e.projection != null && e.projection !== '' ? ` <span class="faint">projected ${esc(e.projection)}</span>` : ''}${fredNote(e)}</span>
        <span class="small ${mine ? 'warn-t' : 'muted'}">${mcLabel(e)}${mine ? ' (I changed it)' : ''}</span></li>`;
    };
    const b = a.rates, leanMine = b && r.lean !== b.stance;
    const bank = b ? `<li><span class="grow"><b>Bank</b> <span class="muted">policy</span> <span class="num">${esc(b.policy ?? '')}</span> <span class="muted">2Y</span> <span class="num">${esc(b.y2 ?? '')}</span>${b.spreadBp != null ? ` <span class="faint">${b.spreadBp > 0 ? '+' : ''}${esc(b.spreadBp)}bp${b.priced ? `, ${esc(String(b.priced).toLowerCase())}` : ''}</span>` : ''}</span>
        <span class="small ${leanMine ? 'warn-t' : 'muted'}">${esc(b.stance || '')}${leanMine ? ' (I changed it)' : ''}</span></li>` : '';
    return `<ul class="list sc-evidence">${AUTO_ROWS.map(line).join('')}${bank}</ul>
      <p class="small faint" style="margin:4px 0 10px">${esc(a.source)}, read ${new Date(a.readAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Unemployment "low" means a tight jobs market.</p>`;
  };
  // The 1-month rank comes from the desk's own live prices unless Nathan types another; it is stored on save.
  const liveRank = (code) => prices?.currencies?.[code]?.rankM1 ?? null;

  // COT positioning (data/positioning.json). "COT crowded my way" fills itself once a call is made: yes when asset
  // managers or leveraged funds already sit at an extreme in the call's direction. Once Nathan ticks or unticks the
  // box himself (crowdedBy: 'me'), his choice stands and the hint shows where COT disagrees.
  const callSign = (r) => ({ tooLittle: 1, tooMuch: -1 }[r.call] || 0);
  const cotFor = (code) => posCrowdedMyWay(PC[code], callSign(card.currencies[code]));
  const applyCot = () => {
    let changed = false;
    for (const c of card.active) {
      const r = card.currencies[c], v = cotFor(c);
      if (!v || r.crowdedBy === 'me') continue;
      if (r.crowded !== v.yes || r.crowdedBy !== 'cot') { changed = changed || r.crowded !== v.yes; r.crowded = v.yes; r.crowdedBy = 'cot'; }
    }
    return changed;
  };
  const cotHint = (code) => {
    if (!PC[code]) return '';
    const r = card.currencies[code], v = cotFor(code);
    if (!v) return '<span class="cot-hint faint">fills from COT once I make a call</span>';
    const said = v.yes ? `yes: ${esc(v.why)}` : 'no extreme my way';
    if (r.crowdedBy === 'me' && r.crowded !== v.yes) return `<span class="cot-hint warn-t">my override; COT says ${said}</span>`;
    return `<span class="cot-hint ${v.yes ? 'warn-t' : 'muted'}">${r.crowdedBy === 'me' ? 'my choice' : 'from COT'}: ${said}</span>`;
  };
  const cotBlock = (code) => (PC[code] ? `<div class="sc-cot">${posGauge(PC[code], { compact: true })}<div class="pos-legend">${posLegend(PC[code])}</div>${posSqueeze(PC[code])}</div>` : '');
  const posMap = () => (!pos ? '' : `<section class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Crowded markets</h2><a href="positioning.html">Positioning →</a></div>${crowdedStrip(pos)}
    <p class="small faint" style="margin:6px 0 0">"COT crowded my way" in each currency fills itself from COT once I make a call; ticking it myself overrides.</p>${asOfStamp(sd(pos.cotDate, 'cftc'))}</section>`);
  // On load the COT value is applied to the card without marking it dirty (only typed edits count); the card in memory
  // carries it, so the next real save writes it.
  applyCot();

  // The course's five layers against my call for this currency. Each layer reads one thing already on the card:
  //   Country = context only (link). Data = growth, inflation, unemployment directions (rising growth and inflation,
  //   falling unemployment lean bullish). Markets = 1-month move rank (top 3 / bottom 3). Expectations = the bank's
  //   lean against my call. Positioning = COT: crowded my way is a risk, positioned against me is room.
  const FUNNEL = ['Country', 'Economic data', 'Markets', 'Expectations', 'Positioning'];
  const layerReads = (code) => {
    const r = card.currencies[code], s = callSign(r);
    const d = { rising: 1, falling: -1 }, dataSum = (d[r.growth.dir] || 0) + (d[r.inflation.dir] || 0) - (d[r.labour.dir] || 0);
    const dataKnown = r.growth.dir || r.inflation.dir || r.labour.dir;
    const rank = r.rank1m ?? liveRank(code), mk = rank == null ? null : rank <= 3 ? 1 : rank >= 6 ? -1 : 0;
    const lean = { hawkish: 1, dovish: -1, neutral: 0 }[r.lean];
    const cot = cotFor(code), pc = PC[code];
    const against = pc && s ? posPair(pc).some((g) => (s > 0 ? g.index <= 20 : g.index >= 80)) : false;
    const vs = (v) => (v == null || !s ? 'flat' : v === 0 ? 'flat' : Math.sign(v) === s ? 'bull' : 'bear');
    return [
      { tone: 'flat', text: `<a href="countries.html#${code}">profile →</a>` },
      { tone: dataKnown ? vs(Math.sign(dataSum)) : 'flat', text: !dataKnown ? 'not filled' : dataSum > 0 ? 'data leans stronger' : dataSum < 0 ? 'data leans weaker' : 'data mixed' },
      { tone: vs(mk), text: rank == null ? 'no price yet' : `ranked ${rank} of 8 over a month` },
      { tone: vs(lean), text: lean == null ? 'bank lean not set' : `bank ${r.lean}${s ? ` vs ${s > 0 ? 'too little' : 'too much'} priced` : ''}` },
      { tone: !s || !pc ? 'flat' : cot?.yes ? 'warn' : against ? 'bull' : 'flat', text: !pc ? 'no COT data' : !s ? 'make a call' : cot?.yes ? 'crowded my way: late' : against ? 'positioned against me: room' : 'no extreme' },
    ];
  };
  const funnelBlock = (code) => {
    const reads = layerReads(code), s = callSign(card.currencies[code]);
    const lined = reads.slice(1).filter((x) => x.tone === 'bull').length, opposed = reads.slice(1).filter((x) => x.tone === 'bear').length;
    return `<div class="sc-funnel">${pbFunnel(FUNNEL.map((name) => ({ name })), { tones: reads.map((x) => x.tone), compact: true, links: false })}
      <ol class="fn-reads">${reads.map((x, i) => `<li><span class="fn-dot ${x.tone}"></span><b>${FUNNEL[i]}</b> <span class="small muted">${x.text}</span></li>`).join('')}</ol>
      <div class="small fn-sum">${s ? `<b>${lined} of 4</b> layers line up with my call${opposed ? `, <span class="down">${opposed} against</span>` : ''}` : '<span class="faint">Make a call to see which layers line up.</span>'}</div></div>`;
  };

  // The view line is the Economy summary of my bias for the currency (Growth, Labour, Inflation), with its date.
  // With no bias yet the older line shows instead (data/views.json, or a sentence typed on an older card), labelled with
  // its own date, and "Write a bias" opens the Bias page on that currency.
  const viewBlock = (code) => {
    const b = econLine(biases, code, addDays(monday, 6));
    if (b) return `<div class="sc-view"><div class="sc-view-head"><span class="sc-view-label">My bias</span> <span class="pill ${viewBeforeWeek(b.date, monday) ? 'warn' : 'flat'}">written ${esc(fmtDate(b.date))} · ${viewAge(b.date)}</span> <a class="small" href="bias.html#${code}">open bias →</a></div><p class="sc-view-text">${esc(b.text)}</p></div>`;
    const v = viewFor(views, code, monday), old = card.currencies[code].sentence;
    const meta = v ? `<span class="pill ${viewBeforeWeek(v.date, monday) ? 'warn' : 'flat'}">older view, written ${esc(fmtDate(v.date))} · ${viewAge(v.date)}</span>`
      : old ? `<span class="pill flat">older line${card.updated ? `, saved ${esc(fmtDate(card.updated))}` : ''}</span>` : '<span class="faint">No bias written.</span>';
    return `<div class="sc-view"><div class="sc-view-head"><span class="sc-view-label">My view</span> ${meta} <a class="small" href="bias.html#${code}">Write a bias →</a></div>${v || old ? `<p class="sc-view-text">${esc(v ? v.text : old)}</p>` : ''}</div>`;
  };

  const rowPanel = (code) => {
    const r = card.currencies[code];
    return `<section class="panel sc-row" data-ccy="${code}">
      <div class="panel-head"><h2><span class="ccy">${code}</span></h2><span data-score>${scoreHtml(code)}</span></div>
      <div data-funnel>${funnelBlock(code)}</div>
      <div data-evidence>${evidence(code)}</div>
      ${cotBlock(code)}
      <div class="form-grid">
        ${pick('Growth level', 'growth.level', same(SC_LEVELS), r.growth.level)}${pick('Growth direction', 'growth.dir', same(SC_DIRS), r.growth.dir)}
        ${pick('Inflation level', 'inflation.level', same(SC_LEVELS), r.inflation.level)}${pick('Inflation direction', 'inflation.dir', same(SC_DIRS), r.inflation.dir)}
        ${pick('Unemployment level', 'labour.level', same(SC_LEVELS), r.labour.level)}${pick('Unemployment direction', 'labour.dir', same(SC_DIRS), r.labour.dir)}
        ${pick('Bank leans', 'lean', same(SC_LEANS), r.lean)}${num(r.rank1m == null && liveRank(code) != null ? '1-month move rank (live, 1 = strongest)' : '1-month move rank (1 = strongest)', 'rank1m', r.rank1m ?? liveRank(code), 'min="1" max="8" step="1" title="From the desk\'s own live prices unless you type another; stored when you save"')}
        <div class="full">${viewBlock(code)}</div>
        ${autoNum('Priced 12m (bp)', 'priced12m', r.priced12m, pc(code)?.priced?.m12, pc(code)?.asOf)}${autoNum("Week's change (bp)", 'weekChange', r.weekChange, pc(code)?.change?.w1, pc(code)?.asOf)}
        ${pick('My call', 'call', Object.entries(SC_CALLS), r.call, 'wide')}
        <label class="check"><input type="checkbox" data-f="strong" ${r.strong ? 'checked' : ''}> Strong</label>
        <label class="check"><input type="checkbox" data-f="crowded" ${r.crowded ? 'checked' : ''}> COT crowded my way</label>
        <div class="full" data-cothint>${cotHint(code)}</div>
      </div>${asOfStamp(sd(r.auto?.readAt, 'mc'), PC[code] ? sd(pos?.cotDate, 'cftc') : null, liveRank(code) != null ? sd(priceDay(), 'coinbase') : null)}</section>`;
  };

  // Regime dial (MMH 04/05): every currency placed from its own fields on this card. Dimmed = not in this build.
  const DIRV = { rising: 1, steady: 0, falling: -1 };
  // Pages in the book (MMH 10): independent reasons for a pair. One page is a guess, five a book.
  const dataLean = (c) => { const r = card.currencies[c]; return (DIRV[r.growth.dir] || 0) + (DIRV[r.inflation.dir] || 0) - (DIRV[r.labour.dir] || 0); };
  const leanOf = (c) => ({ hawkish: 1, dovish: -1 }[card.currencies[c].lean] || 0);
  const pagesOf = (p) => {
    const b = p.pair.slice(0, 3), q = p.pair.slice(3), s = p.dir === 'LONG' ? 1 : -1;
    const pr = prices?.pairs?.[p.pair], tr = drv?.regimes?.rows?.find((r) => r.name === p.pair), ps = pos ? posPairState(PC, p.pair, p.dir) : null;
    const wkEnd = new Date(Date.parse(monday + 'T12:00:00Z') + 5 * 864e5).toISOString().slice(0, 10);
    const ev = card.events.filter((e) => (e.currency === b || e.currency === q) && e.date >= monday && e.date <= wkEnd);
    return [
      { name: 'Data', ok: (dataLean(b) - dataLean(q)) * s > 0, why: `data lean ${b} ${dataLean(b)} vs ${q} ${dataLean(q)}` },
      { name: 'Banks', ok: (leanOf(b) - leanOf(q)) * s > 0, why: `${card.currencies[b].lean || '?'} vs ${card.currencies[q].lean || '?'}` },
      { name: 'Price', ok: pr ? pr.m1Pct * s > 0 : false, why: pr ? `1 month ${sgn(pr.m1Pct)}%` : 'no price' },
      { name: 'Trend', ok: tr ? (tr.trend === 'up') === (s > 0) : false, why: tr ? tr.regime : 'no trend data' },
      { name: 'Positioning', ok: ps ? ps.against && !ps.mine : false, bad: ps?.mine, why: !ps ? 'no COT' : ps.mine ? 'crowded my way' : ps.against ? 'positioned against me: room' : 'no extreme' },
      { name: 'Catalyst', ok: ev.length > 0, why: ev.length ? ev.map((e) => e.event).join(', ') : 'no event written this week' },
    ];
  };
  const pagesHtml = (p) => {
    const pg = pagesOf(p), n = pg.filter((x) => x.ok).length;
    return `<div class="pages"><b class="small">${n} of ${pg.length} pages</b> ${pg.map((x) => `<span class="page ${x.ok ? 'on' : x.bad ? 'bad' : ''}" title="${esc(x.name)}: ${esc(x.why)}">${esc(x.name)}</span>`).join('')}</div>`;
  };

  const rankBody = () => {
    const scored = card.active.map((code) => ({ code, net: scScore(card.currencies[code]) })).filter((c) => c.net != null);
    const pairs = scPairs(card), chosen = new Set(card.pairs.map((p) => p.pair));
    return `<div class="grid sc-grid">
      <div>${scored.length >= 2 ? strengthBars(scored) : '<div class="empty">Make a call on at least two currencies.</div>'}</div>
      <div>${pairs.length ? `<ul class="list">${pairs.map((p) => `<li><label class="check"><input type="checkbox" data-act="pair" data-pair="${p.pair}" ${chosen.has(p.pair) ? 'checked' : ''}></label>
          <span class="grow"><b>${p.pair}</b> <span class="pill ${p.dir === 'LONG' ? 'bull' : 'bear'}">${p.dir}</span> <span class="small muted">gap ${p.diff}</span>
            ${pos ? `<div class="pos-pairline">${posPairBar(PC, p.pair)} ${posPairVerdict(PC, p.pair, p.dir)}</div>` : ''}${pagesHtml(p)}</span>
          ${p.top ? '<span class="pill warn">top vs bottom</span>' : ''}</li>`).join('')}</ul>` : '<div class="empty">No pairs yet: two currencies need different scores.</div>'}
        ${card.pairs.length > 3 ? '<div class="note" style="margin:10px 0 0">More than three pairs. The routine says two or three.</div>' : ''}</div>
    </div>`;
  };

  const eventsPanel = () => `<section class="panel" style="margin-top:14px"><div class="panel-head"><h2>Week ahead: events and if / then</h2></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Ccy</th><th>Event</th><th>If / then</th><th title="Print against consensus, for the currency (beat = better for it). The price reaction is read from the desk's closes.">Reaction</th><th></th></tr></thead>
    <tbody>${[...card.events].sort((a, b) => (a.date < b.date ? -1 : 1)).map((e) => { const done = e.date <= ymd(), r = done ? reactionOf(e) : null; return `<tr>
      <td class="small nowrap">${fmtDate(e.date)}</td><td><span class="ccy">${esc(e.currency)}</span></td><td>${esc(e.event)}</td><td class="small">${esc(e.ifThen)}</td>
      <td class="small">${done ? `<select data-act="rx" data-id="${esc(e.id)}"><option value="">print?</option>${Object.entries(RX_PRINT).map(([k, l]) => `<option value="${k}" ${e.reaction?.print === k ? 'selected' : ''}>${l}</option>`).join('')}</select> ${rxCell(r)}<div>${rxMove(r)}</div>` : '<span class="faint">after the release</span>'}</td>
      <td><button class="link-btn" data-act="del-event" data-id="${esc(e.id)}">Delete</button></td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">No events yet.</td></tr>'}</tbody></table></div>
    <p class="small faint" style="margin:6px 0 0">Reaction: pick how the print landed against consensus for the currency (Market Context shows it). The desk reads how the currency moved against the other seven that day, in σ of a normal day, whether it held, and the next three days. Contradictions are the signal; the Review page tallies them.</p>
    <div class="form-grid" style="margin-top:12px">
      <label>Date<input type="date" id="ev-date"></label>
      <label>Currency<select id="ev-ccy">${card.active.map((c) => `<option>${c}</option>`).join('')}</select></label>
      <label class="wide">Event<input id="ev-event" placeholder="e.g. US CPI"></label>
      <label class="wide">If / then<textarea id="ev-ifthen" rows="2" placeholder="If the print is above __, pricing moves __, the pair should __"></textarea></label>
    </div>
    <div class="form-actions"><button class="btn" data-act="add-event">+ Add event</button></div></section>`;

  // Shown twice: in the page head (always in reach on a long page) and after the events. Ctrl+S saves too.
  const saveBar = (top = false) => `<div class="form-actions" style="${top ? 'margin:0' : 'margin-top:14px'}">
    <button class="btn primary" data-act="save" title="Ctrl+S">${localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)'}</button>
    ${dirty ? '<span class="pill warn">unsaved changes</span>' : ''}${card.updated && !top ? `<span class="small faint">last saved ${fmtDate(card.updated)}</span>` : ''}</div>`;
  const say = (html) => { msg = html; $('#sc-msg').innerHTML = html ? `<div class="note">${html}</div>` : ''; };

  // Left: the weeks, newest first, with the pair count. This week's build (scMonday) is listed as new until it is saved.
  const navHtml = () => {
    const saved = new Map(index.weeks.map((w) => [w.monday, w]));
    const all = [...new Set([monday, scMonday(), ...saved.keys()])].sort().reverse();
    const items = all.map((m) => { const n = saved.get(m)?.pairs?.length || 0;
      return { id: m, label: fmtDate(m), meta: saved.has(m) ? (n ? `${n} pair${n > 1 ? 's' : ''}` : 'no pairs') : 'new' }; });
    return bookNavHtml([{ title: 'Weeks', items }], monday, { label: 'Weeks', empty: 'No data yet', labelClass: 'nav-text' });
  };
  // Right: what the book says about this week (levels with a catalyst dated this week, kill switches on the week's pairs,
  // trades planned for it) and the trades planned for it. Each row opens its item.
  const dayOfItem = (x) => x?.edited || x?.updated || x?.created || null;
  const sideHtml = () => {
    const rows = weekIfThens({ monday, pairs: card.pairs }, book);
    const src = { level: book.levels, killswitch: book.killSwitches, trade: book.trades };
    const list = rows.length ? `<ul class="list">${rows.map((r) => `<li><span class="grow"><a href="${BOOK_PAGE[r.kind]}#${encodeURIComponent(r.id)}">${esc(r.label)}</a>${r.date ? ` <span class="small muted nowrap">${esc(fmtDate(r.date))}</span>` : ''}<div class="small muted">${esc(r.text)}</div></span></li>`).join('')}</ul>`
      : '<p class="small faint">Nothing from the book this week</p>';
    const planned = book.trades.filter((t) => t.plannedWeek === monday);
    const used = planned.length ? `<ul class="list">${planned.map((t) => `<li><a href="trades.html#${encodeURIComponent(t.id)}">${esc(tradeLabel(t))}</a> <span class="small faint">${esc(tradeStatus(t))}</span></li>`).join('')}</ul>` : '<p class="small faint">No trades planned this week</p>';
    const stamp = (xs) => xs.map(dayOfItem).filter(Boolean).sort().at(-1) || null;
    return panel('From the book this week', list, null, '', stamp(rows.map((r) => src[r.kind].find((x) => x.id === r.id)))) + panel('Used by', used, null, '', stamp(planned));
  };

  const draw = () => {
    prune();
    main.innerHTML = head(`Scorecard · week of ${fmtDate(monday)}`, 'Weekly build. First my own read of each economy, then what is priced, then rank and pair. Only the gap pays.',
      `<div class="form-actions" style="margin:0;align-items:center"><span id="sc-save-top">${saveBar(true)}</span></div>`) +
      bookPanesHtml({ nav: navHtml(), side: `<div id="sc-side">${sideHtml()}</div>`, mid: editorHtml() });
  };
  const editorHtml = () => {
    return `<div id="sc-msg">${msg ? `<div class="note">${msg}</div>` : ''}</div>` +
      (fileMissing ? `<p class="empty">No data yet: could not load scorecard-${esc(monday)}.json. Saving writes a new file for this week.</p>` : '') +
      (canSave() ? '' : connectPanel()) +
      (card.autoFill ? `<div class="note"><b>Data fields filled from ${esc(card.autoFill.source)}</b>, read ${new Date(card.autoFill.readAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, for ${esc((card.autoFill.currencies || []).join(', '))}.
        Level and direction for inflation, growth and unemployment, and the bank's lean, are ${esc(card.autoFill.source)}'s own labels, copied as they stood. Check them, then make the call yourself. My bias for each economy is written on Bias.${(card.autoFill.missing || []).length ? ` <span class="warn-t">Not filled: ${esc(card.autoFill.missing.join('; '))}.</span>` : ''}</div>` : '') +
      `<div class="filters"><span class="small muted">Currencies in this build</span>${CCYS.map((c) => `<button class="chip ${card.active.includes(c) ? 'on' : ''}" data-act="toggle" data-ccy="${c}">${c}</button>`).join('')}</div>
      <div class="grid sc-grid">${card.active.map(rowPanel).join('')}</div><div style="margin-top:14px">${posMap()}</div><p class="small" style="margin:0 0 14px">Each currency on the growth × inflation dial, with the market regime from other markets: <a href="regime.html">Regime →</a></p>
      <section class="panel" style="margin-top:14px"><div class="panel-head"><h2>Rank and pairs</h2></div><div id="sc-rank">${rankBody()}</div></section>` +
      eventsPanel() + `<div id="sc-save">${saveBar()}</div>`;
  };
  // After a field changes: scores, ranking and the save bar update in place, so typing focus is never lost.
  const refresh = () => {
    applyCot();
    prune();
    main.querySelectorAll('.sc-row').forEach((el) => {
      const code = el.dataset.ccy;
      $('[data-score]', el).innerHTML = scoreHtml(code); $('[data-evidence]', el).innerHTML = evidence(code);
      $('[data-f="crowded"]', el).checked = !!card.currencies[code].crowded;
      const hint = $('[data-cothint]', el); if (hint) hint.innerHTML = cotHint(code);
      $('[data-funnel]', el).innerHTML = funnelBlock(code);
    });
    $('#sc-rank').innerHTML = rankBody();
    $('#sc-save').innerHTML = saveBar();
    $('#sc-save-top').innerHTML = saveBar(true);
    $('#sc-side').innerHTML = sideHtml();
  };

  main.addEventListener('input', (ev) => {
    const el = ev.target.closest('.sc-row [data-f]'); if (!el) return;
    const row = card.currencies[el.closest('.sc-row').dataset.ccy], path = el.dataset.f.split('.');
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
    if (path.length === 2) row[path[0]][path[1]] = v; else row[path[0]] = v;
    if (el.dataset.f === 'crowded') row.crowdedBy = 'me';
    dirty = true; refresh();
  });
  main.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.dataset.act === 'rx') {
      const e = card.events.find((x) => x.id === t.dataset.id);
      if (e) { if (t.value) e.reaction = { print: t.value }; else delete e.reaction; }
      dirty = true; draw();
    } else if (t.dataset.act === 'pair') {
      const p = scPairs(card).find((x) => x.pair === t.dataset.pair);
      card.pairs = card.pairs.filter((x) => x.pair !== t.dataset.pair);
      if (t.checked && p) card.pairs.push({ pair: p.pair, dir: p.dir, diff: p.diff });
      dirty = true; refresh();
    }
  });
  main.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    ev.preventDefault();
    const act = b.dataset.act;
    if (act === 'toggle') {
      const c = b.dataset.ccy, on = card.active.includes(c);
      card.active = CCYS.filter((x) => (x === c ? !on : card.active.includes(x)));
      dirty = true; draw();
    } else if (act === 'add-event') {
      const date = $('#ev-date').value, event = $('#ev-event').value.trim();
      if (!date || !event) { say('<span class="error">An event needs a date and a name.</span>'); return; }
      card.events.push({ id: `e-${Date.now().toString(36)}`, date, currency: $('#ev-ccy').value, event, ifThen: $('#ev-ifthen').value.trim() });
      dirty = true; msg = ''; draw();
    } else if (act === 'del-event') {
      card.events = card.events.filter((e) => e.id !== b.dataset.id);
      dirty = true; draw();
    } else if (act === 'save') {
      await save();
    }
  });
  const save = async () => {
    {
      if (!canSave()) { say('<span class="error">Connect GitHub first (Kill Switches page), or use local test mode.</span>'); return; }
      say('Saving…');
      try {
        prune();
        for (const c of card.active) if (card.currencies[c].rank1m == null && liveRank(c) != null) card.currencies[c].rank1m = liveRank(c);
        card.updated = new Date().toISOString().slice(0, 10);
        const res = await ghUpdate(`scorecard-${monday}`, () => card, `Scorecard: week of ${monday} (desk)`);
        const entry = { monday, pairs: card.pairs.map(({ pair, dir }) => ({ pair, dir })), scores: Object.fromEntries(card.active.map((c) => [c, scScore(card.currencies[c])]).filter(([, s]) => s != null)) };
        const idx = await ghUpdate('scorecard-index', (d) => { const i = d || { weeks: [] }; i.weeks = [entry, ...i.weeks.filter((w) => w.monday !== monday)].sort((a, b) => (a.monday < b.monday ? 1 : -1)); return i; }, `Scorecard index: week of ${monday} (desk)`);
        index = idx.data; dirty = false;
        msg = res.commit === 'local' ? 'Saved in this browser (local test mode). Nothing was committed.' : `Saved to GitHub (commit ${esc(res.commit || '')}).`;
      } catch (e) { msg = `<span class="error">${esc(e.message)}</span>`; }
      draw();
    }
  };
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); if (dirty) save(); }
  });
  // Week links are hashes: the shared route asks before leaving unsaved edits (LEAVE_TEXT), also for links out of the page and
  // for closing the tab. An accepted week change reloads the page on the new week.
  bookRoute({ guard: { dirty: () => dirty, clear: () => { dirty = false; } }, onItem: () => location.reload() });
  draw();
};

// ---------- key levels (Nathan's own list, held against live price) ----------
// Role (stored as `side`): cap / floor / pivot for most types; a liquidity level is buy-side (bsl) or sell-side (ssl).
// A liquidity level reads the same status keys in its own words, and names its pool instead of who acts there.
// Any level may carry a catalyst: the data print or event that could push price to it (Nathan, 2026-11-30).
const LV_ROLES = [['cap', 'resistance (sellers expected, above price)'], ['floor', 'support (buyers expected, below price)'], ['pivot', 'pivot (either way)']];
const LV_LIQ_ROLES = [['bsl', 'buy-side liquidity (above highs: short stops, breakout buys)'], ['ssl', 'sell-side liquidity (below lows: long stops, breakout sells)']];
const LV_ROLE_SHORT = { cap: 'resistance', floor: 'support', pivot: 'pivot', bsl: 'buy-side liquidity', ssl: 'sell-side liquidity' };
const LV_LIQ_STATUS = { untested: ['resting', 'Not taken yet'], defended: ['swept', 'Taken, then reversed'], broken: ['run', 'Taken, and price kept going'] };
const LV_POOLS = ['prior day high/low', 'prior week high/low', 'prior month high/low', 'equal highs/lows', 'Asia session high/low',
  'London session high/low', 'New York session high/low', 'swing high/low', 'trendline', 'other'];
const isLiq = (type) => type === 'liquidity';
const lvStatusLabel = (l) => (isLiq(l.type) && LV_LIQ_STATUS[l.status] ? LV_LIQ_STATUS[l.status][0] : l.status);
// short = the list row: the date only (the full text is in the title and the middle pane).
function lvCatalystHtml(l, short = false) {
  if (!l.catalyst && !l.catalystDate) return '';
  const days = l.catalystDate ? Math.round((Date.parse(l.catalystDate + 'T12:00:00Z') - Date.parse(ymd() + 'T12:00:00Z')) / 864e5) : null;
  const tone = days == null ? 'flat' : days < 0 ? 'flat faint' : days <= 2 ? 'warn' : 'flat';
  const text = short ? (l.catalystDate ? fmtDate(l.catalystDate) : 'catalyst') : `${l.catalyst || 'catalyst'}${l.catalystDate ? ` · ${fmtDate(l.catalystDate)}` : ''}`;
  const title = `Catalyst: what could push price to this level${days != null && days < 0 ? ' (passed)' : ''}${short && l.catalyst ? `: ${l.catalyst}` : ''}`;
  return `<span class="pill lv-cat ${tone}" title="${esc(title)}">⚡ ${esc(text)}</span>`;
}
render.levels = async (main) => {
  const [lvData, biasesData, ideasData, book, index] = await Promise.all([loadLive('levels', true), loadLive('biases', true), loadLive('ideas', true), loadBook(), loadLive('scorecard-index', true)]);
  let data = lvData || { note: '', families: {}, types: {}, statuses: {}, levels: [] };
  const missing = !lvData, biases = biasesData?.biases || [], ideas = ideasData?.ideas || [], flt = bookFilter(biases, ideas);
  const instruments = [...new Set([...ALL_PAIRS, ...biases.map((b) => b.instrument)])];
  const q = new URLSearchParams(location.search);
  // A currency bias (USD) has no price of its own: the level goes on one of its pairs, so the instrument starts empty.
  const instrFor = (b) => (b && b.group !== 'currency' ? b.instrument : '');
  // ?bias= / ?idea= prefill a new level (the "+ level" links from Bias and Ideas arrive as ?bias=<id>&new=1).
  const preset = () => { const b = biases.find((x) => x.id === q.get('bias'));
    return { ideaId: q.get('idea') || '', ...(b ? { biasId: b.id, instrument: instrFor(b) } : {}) }; };
  const fams = data.families || {}, typeOf = (k) => data.types[k] || {};
  const stTone = { defended: 'bull', broken: 'bear', untested: 'flat', reference: 'flat', historical: 'flat' };
  const today = () => new Date().toISOString().slice(0, 10);

  const dist = (l) => {
    const s = prices?.pairs?.[l.instrument], lv = Number(l.level);
    if (!s || !Number.isFinite(lv)) return null;
    const pct = (lv / s.last - 1) * 100;
    return { last: s.last, pct, days: s.typicalPct ? Math.abs(pct) / s.typicalPct : null };
  };
  // Family filter: ?fam=<key>. An old family link (levels.html#<key>) lands here too; the hash itself names the opened level.
  let fam = fams[q.get('fam')] ? q.get('fam') : 'all';
  const takeFam = () => { const h = hashItem(); if (!fams[h]) return false; fam = h; return true; };
  const famQuery = (f) => { const p = new URLSearchParams(location.search); p.delete('new'); if (f === 'all') p.delete('fam'); else p.set('fam', f); const s = p.toString(); return s ? `?${s}` : ''; };
  const chipHref = (f) => location.pathname.split('/').pop() + famQuery(f);
  const chips = () => (Object.keys(fams).length ? bookChipsHtml([['all', 'All'], ...Object.entries(fams)].map(([k, v]) => ({ label: v, href: chipHref(k), on: fam === k }))) : '');

  const shown = () => data.levels.filter((l) => flt.keep(l) && (fam === 'all' || typeOf(l.type).family === fam)).map((l) => ({ l, d: dist(l) }))
    .sort((a, b) => (a.d ? Math.abs(a.d.pct) : 1e9) - (b.d ? Math.abs(b.d.pct) : 1e9));
  const firstId = () => shown()[0]?.l.id || '';
  const usedBook = () => ({ ...book, levels: data.levels, weeks: index?.weeks || [] });

  let item = takeFam() ? '' : hashItem(q.get('new') === '1' ? 'new' : ''), editing = false, vals = null, msg = null, busy = false, lastNav = '';
  const guard = formGuard('#lv-form');
  let goTo;
  // A family hash becomes ?fam=<key> and the hash is cleared, so the hash only ever names a level.
  const landFam = () => { history.replaceState(null, '', location.pathname + famQuery(fam)); goTo(''); };
  goTo = bookRoute({ guard, onItem: () => { const wasFam = takeFam(); item = wasFam ? '' : hashItem(); if (wasFam) landFam(); editing = false; vals = null; msg = null; draw(); } });
  if (!item && fam !== 'all' && fams[hashItem()]) landFam();
  const selected = () => item || firstId();
  const current = () => (selected() === 'new' ? null : data.levels.find((l) => l.id === selected()));

  // ----- left list: nearest to price first. Rebuilt by the price refresh, so it holds no form.
  const pctText = (p) => `${p > 0 ? '+' : ''}${p.toFixed(2)}%`;
  const navHtml = () => {
    const cur = current();
    const items = shown().map(({ l, d }) => ({ id: l.id, label: l.instrument, meta: `${l.level}${d ? ` · ${pctText(d.pct)}` : ''}`, pill: lvCatalystHtml(l, true) }));
    const empty = missing ? 'No data yet' : data.levels.length ? 'None match this filter' : 'No levels yet';
    return bookNavHtml([{ title: `Nearest first${priceNote()}`, items }], cur ? cur.id : '', { label: 'Key levels', empty });
  };
  // ----- right pane live price: the number, its distance to the level, and how old it is
  const pxInner = (l) => {
    if (!prices) return priceAge();
    const d = dist(l);
    const body = d ? `<div class="lv-px"><span class="num lv-px-v">${pxFmt(l.instrument, d.last)}</span><span class="small muted">to ${esc(l.level)}</span>${pctHtml(d.pct)}${d.days == null ? '' : ` <span class="small ${d.days < 1 ? 'warn-t' : 'faint'}">${d.days.toFixed(1)} typical days</span>`}</div>`
      : `<p class="small faint">No price for ${esc(l.instrument)} here.</p>`;
    return `${body}<div>${priceAge()}</div>${asOfStamp(sd(priceDay(), 'coinbase'))}`;
  };
  const pxPanel = (l) => panel(prices && prices.quoteTime && !prices.closed ? 'Live price' : 'Last price', pxInner(l));
  const pxBox = (l) => `<div id="lv-price">${pxPanel(l)}</div>`;

  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const form = (k, isEdit) => {
    const type = k.type || Object.keys(data.types)[0], liq = isLiq(type), cb = biases.find((x) => x.id === k.biasId && x.group === 'currency');
    const list = cb ? ALL_PAIRS.filter((p) => p.includes(cb.instrument)) : instruments;
    return `<form class="panel ks-form" id="lv-form"><div class="panel-head"><h2>${isEdit ? 'Edit level' : 'New level'}</h2></div>
    <div class="form-grid">
      ${bookSelects(k, biases, ideas).replace('>For bias<', '>For bias (optional)<').replace('>For idea<', '>For idea (optional)<')}
      <label>Instrument<input name="instrument" list="lv-instr" value="${esc(k.instrument ?? 'USDJPY')}" placeholder="${cb ? `a ${esc(cb.instrument)} pair, e.g. ${esc(list[0] || '')}` : 'EURUSD, Gold'}"><datalist id="lv-instr">${list.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
      <label>Level<input type="number" step="any" name="level" value="${esc(k.level ?? '')}"></label>
      <label>Type<select name="type">${opts(Object.entries(data.types).map(([v, t]) => [v, `${v} · ${fams[t.family] || t.family}`]), type)}</select></label>
      <label class="wide">Role<select name="side">${opts(liq ? LV_LIQ_ROLES : LV_ROLES, k.side || (liq ? 'bsl' : 'cap'))}</select></label>
      ${liq ? `<label class="wide">Pool<select name="pool">${opts(LV_POOLS.map((p) => [p, p]), k.pool || LV_POOLS[0])}</select></label>`
        : `<label class="wide">Who acts here<input name="who" value="${esc(k.who || '')}" placeholder="e.g. Japan MoF / BoJ"></label>`}
      <label>Status<select name="status">${opts(Object.keys(data.statuses || {}).map((v) => [v, liq && LV_LIQ_STATUS[v] ? `${LV_LIQ_STATUS[v][0]} (${LV_LIQ_STATUS[v][1].toLowerCase()})` : v]), k.status || 'untested')}</select></label>
      <label>Last touch<input type="date" name="lastTouch" value="${esc(/^\d{4}-/.test(k.lastTouch || '') ? k.lastTouch : '')}"></label>
      <label class="wide">Catalyst (optional)<input name="catalyst" value="${esc(k.catalyst || '')}" placeholder="Data print or event that could push price here, e.g. US CPI"></label>
      <label>Catalyst date<input type="date" name="catalystDate" value="${esc(k.catalystDate || '')}"></label>
      <label class="full">Evidence (why this level matters)<textarea name="evidence" rows="2" placeholder="${liq ? 'Which highs or lows, whose stops sit there, and what I expect when price gets there' : 'What happened here, and what I read into it'}">${esc(k.evidence || '')}</textarea></label>
    </div>
    <div class="form-actions">
      <button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)'}</button>
      <button type="button" class="btn" data-act="cancel">Cancel</button>
    </div></form>`;
  };
  // Only the fields the form currently shows, so a type switch keeps hidden ones (e.g. who) as they were.
  const readForm = () => { const f = $('#lv-form'), out = {};
    ['biasId', 'ideaId', 'instrument', 'level', 'type', 'side', 'who', 'pool', 'status', 'lastTouch', 'catalyst', 'catalystDate', 'evidence']
      .forEach((n) => { const el = f?.querySelector(`[name="${n}"]`); if (el) out[n] = el.value.trim(); });
    return out; };
  const reform = (patch = {}) => { const f = $('#lv-form'); if (!f) return;
    vals = { ...(vals || (selected() === 'new' ? preset() : current())), ...readForm(), ...patch }; f.outerHTML = form(vals, selected() !== 'new'); };

  const view = (l) => `<div class="bias-view"><header class="bias-head"><h2>${esc(l.instrument)} ${esc(l.level)}</h2><span class="pill flat">${esc(LV_ROLE_SHORT[l.side] || l.side || '')}</span>
      <span class="pill ${stTone[l.status] || 'flat'}" title="${esc(isLiq(l.type) ? LV_LIQ_STATUS[l.status]?.[1] || '' : data.statuses?.[l.status] || '')}">${esc(lvStatusLabel(l))}</span></header>
    ${l.evidence ? `<p class="bias-text">${esc(l.evidence)}</p>` : ''}
    ${bookFactsHtml([['Type', `<span class="pill flat">${esc(l.type)}</span> <span class="small muted">${esc(typeOf(l.type).desc || '')}</span>`],
      [isLiq(l.type) ? 'Pool' : 'Who', esc(isLiq(l.type) ? l.pool : l.who)], ['Catalyst', lvCatalystHtml(l)],
      ['Last touch', /^\d{4}-/.test(l.lastTouch || '') ? esc(fmtDate(l.lastTouch)) : ''],
      ['Linked', [bookRef('bias', l.biasId, biases, 'bias.html'), bookRef('idea', l.ideaId, ideas, 'ideas.html')].filter(Boolean).join(' · ')],
      ['Added', l.created ? esc(fmtDate(l.created)) : ''], ['Edited', l.edited ? esc(fmtDate(l.edited)) : '']])}
    <div class="form-actions"><button type="button" class="btn" data-act="edit">Edit</button><button type="button" class="btn danger" data-act="delete"${busy ? ' disabled' : ''}>Delete</button></div></div>`;

  const reference = () => Object.entries(fams).map(([f, label]) => panel(label, `<ul class="list">${Object.entries(data.types).filter(([, t]) => t.family === f).map(([k, t]) => `<li><span class="pill flat">${esc(k)}</span><span class="grow small muted">${esc(t.desc)}</span></li>`).join('')}</ul>`)).join('')
    + (data.statuses ? panel('Status', `<ul class="list">${Object.entries(data.statuses).map(([k, v]) => `<li><span class="pill ${stTone[k] || 'flat'}">${esc(k)}</span><span class="grow small muted">${esc(v)}${LV_LIQ_STATUS[k] ? ` <span class="faint">· on a liquidity level: <b>${LV_LIQ_STATUS[k][0]}</b>, ${esc(LV_LIQ_STATUS[k][1].toLowerCase())}</span>` : ''}</span></li>`).join('')}</ul>`) : '');

  const draw = () => {
    // No hash: pin the nearest level now. Distances change every minute, so "first" must not be recomputed later
    // (save, delete and the refresh would otherwise act on a different level than the one on screen).
    if (!item) item = firstId();
    const sel = selected(), cur = current();
    let mid;
    if (missing) mid = '<p class="empty">No data yet: could not load levels.json.</p>';
    else if (sel === 'new') mid = form(vals || preset(), false);
    else if (cur) mid = editing ? form(vals || cur, true) : view(cur);
    else if (sel) mid = '<p>No level with that name. <a href="#">Back to the list</a></p>';
    else mid = `<p class="empty">${data.levels.length ? 'No level matches this filter.' : 'No levels yet. Add the ones you watch: intervention zones, forced-hand levels, cost-basis levels.'}</p><a class="btn primary" href="#new">+ New level</a>`;
    lastNav = navHtml();
    main.innerHTML = head('Key Levels', `My own levels: where big players showed their hand, their cost basis, their reference points, levels that force a central bank's hand, and the liquidity I trade around. Nearest to price first.${flt.note}`,
        missing ? '' : '<a class="btn primary" href="#new">+ New level</a>') +
      bookPanesHtml({ top: chips(), nav: lastNav,
        mid: (!canSave() || msg?.auth ? connectPanel() : '') + bookMsgHtml(msg) + mid,
        side: missing ? '' : (cur ? bookUsedByHtml(usedBy('level', cur.id, usedBook())) + pxBox(cur) : '') + reference() });
    if ($('#lv-form')) guard.arm(); else guard.clear();
  };

  // Each save re-reads the file, changes one thing and commits it (ghUpdate). Returns true when it saved; on a failure the form keeps its text.
  const run = async (change, label) => {
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return false; }
    busy = true; msg = null; draw();
    try { const res = await ghUpdate('levels', change, `Key level: ${label} (desk)`); data = res.data; msg = { text: savedText(res.commit) }; return true; }
    catch (e) { if (e.stale) { data = e.stale; vals = null; editing = false; } msg = { text: e.message, bad: true, auth: isAuthError(e) }; return false; }
    finally { busy = false; }
  };
  const save = async () => {
    if (busy) return;
    const isNew = selected() === 'new', id = selected();
    const k = { ...(vals || (isNew ? preset() : current())), ...readForm() };
    vals = k;                                                // kept if a check below fails, so nothing typed is lost
    const instrument = String(k.instrument || '').toUpperCase().replace(/[\s/]/g, '');
    const fail = (text) => { msg = { text, bad: true }; draw(); };
    if (k.level === '' || k.level == null || !Number.isFinite(Number(k.level))) return fail('Give the level as a number.');
    if (!instrument) return fail('Name the instrument.');
    if (CCYS.includes(instrument)) return fail(`A level needs a price: pick a ${instrument} pair, e.g. ${ALL_PAIRS.find((p) => p.includes(instrument))}.`);
    const liq = isLiq(k.type);
    const fields = { biasId: k.biasId || null, ideaId: k.ideaId || null, instrument, level: Number(k.level), type: k.type, side: k.side, who: k.who || '',
      pool: liq ? k.pool || null : null, status: k.status, lastTouch: k.lastTouch || null, catalyst: k.catalyst || '', catalystDate: k.catalystDate || null, evidence: k.evidence || '' };
    const newId = isNew ? `l-${fields.instrument.toLowerCase()}-${Date.now().toString(36)}` : id;
    const ok = await run(isNew
      ? (d) => ({ ...d, levels: [...(d.levels || []), { id: newId, ...fields, created: today() }] })
      : (d) => { if (!d.levels.some((l) => l.id === id)) throw Object.assign(new Error('This level was deleted elsewhere — reloaded.'), { stale: d });
        return { ...d, levels: d.levels.map((l) => (l.id === id ? { ...l, ...fields, edited: today() } : l)) }; },
    isNew ? `add ${fields.instrument} ${fields.level}` : `edit ${id}`);
    if (ok) { vals = null; editing = false; item = newId; goTo(newId); }
    draw();
  };
  const remove = async () => {
    const l = current(); if (!l || busy) return;
    const n = usedBy('level', l.id, usedBook()).length;
    if (!confirm(`Delete the ${l.instrument} ${l.level} level? This can't be undone from the desk.${n ? ` ${n} item${n > 1 ? 's use' : ' uses'} it; ${n > 1 ? 'they keep' : 'it keeps'} pointing at it.` : ''}`)) return;
    if (await run((d) => ({ ...d, levels: d.levels.filter((x) => x.id !== l.id) }), `delete ${l.id}`)) { item = ''; goTo(''); }
    draw();
  };

  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'edit') { editing = true; msg = null; draw(); }
    else if (act === 'cancel') {
      if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return;
      guard.clear(); editing = false; vals = null; msg = null;
      if (selected() === 'new') { item = ''; goTo(''); }
      draw();
    } else if (act === 'delete') remove();
  });
  main.addEventListener('submit', (ev) => { ev.preventDefault(); if (ev.target.id === 'lv-form') save(); });
  main.addEventListener('change', (ev) => {
    if (!ev.target.closest('#lv-form')) return;
    // Type switch: redraw the form with that type's Role / Status / Pool choices, keeping what is typed.
    if (ev.target.name === 'type') reform();
    // Picking a bias fills its instrument; a currency bias empties it and lists that currency's pairs.
    else if (ev.target.name === 'biasId') { const b = biases.find((x) => x.id === ev.target.value); if (b) reform({ instrument: instrFor(b) }); }
  });
  draw();
  // Every minute: the left distances and the right live price only. The middle pane (an open form) is never redrawn.
  setInterval(async () => {
    try { await loadPrices(); } catch { /* keep the last prices; their age shows */ }
    const nav = main.querySelector('.book-nav'), html = navHtml();
    if (nav && html !== lastNav) { const { scrollLeft, scrollTop } = nav; nav.outerHTML = html; lastNav = html; const n = main.querySelector('.book-nav'); n.scrollLeft = scrollLeft; n.scrollTop = scrollTop; }
    const box = $('#lv-price'), cur = current();
    if (box && cur) box.innerHTML = pxPanel(cur);
  }, 60000);
};

// ---------- shared My Book shell: three panes (list, item, evidence) ----------
// For the My Book pages other than Bias, which keeps its own markup (the CSS grid is shared: .bias-page, .book-page).
// The opened item lives in the hash (<page>.html#<id>, #new); no hash opens the first item. Pieces:
//   bookPanesHtml({ nav, mid, side, top })  the grid; top (chips) sits above it
//   bookNavHtml(groups, sel, { label, empty })  left list; groups = [{ title, items: [{ id, label, meta, pill }] }]
//   bookChipsHtml(chips)  filter row; chips = [{ label, href, on }]
//   bookFactsHtml(rows)  label / value list; rows = [[label, html]], empty values left out
//   bookUsedByHtml(list)  right-pane "Used by" box from usedBy()
//   bookMsgHtml(msg)  status line; msg = { text, bad } (bad = error)
//   hashItem(fallback)  the opened item's name from the hash
//   formGuard(selector) + bookRoute({ guard, onItem })  unsaved-text prompt and hash routing, see below
const bookPanesHtml = ({ nav = '', mid = '', side = '', top = '' }) => `${top}<div class="book-page">${nav}<div class="book-mid">${mid}</div><aside class="book-side">${side}</aside></div>`;
const hashItem = (fallback = '') => { let h = ''; try { h = decodeURIComponent(location.hash.slice(1)); } catch { /* bad escape */ } return h || fallback; };
// Item text is escaped here; pill is ready-made html (trigPill and the like).
// labelClass: the label's style; 'ccy' (mono, for currency codes) by default, 'nav-text' for long free text.
function bookNavHtml(groups, sel, { label = 'Items', empty = 'No data yet', labelClass = 'ccy' } = {}) {
  const row = (it) => `<a class="nav-row${sel === it.id ? ' on' : ''}" href="#${encodeURIComponent(it.id)}"${sel === it.id ? ' aria-current="page"' : ''}><span class="${labelClass}">${esc(it.label)}</span>${it.meta ? `<span class="small muted grow">${esc(it.meta)}</span>` : ''}${it.pill || ''}</a>`;
  const body = groups.filter((g) => g.items.length).map((g) => `<div class="nav-title">${esc(g.title)}</div>${g.items.map(row).join('')}`).join('');
  return `<nav class="book-nav" aria-label="${esc(label)}">${body || `<p class="empty">${esc(empty)}</p>`}</nav>`;
}
const bookChipsHtml = (chips) => `<div class="book-chips">${chips.map((c) => `<a class="chip${c.on ? ' on' : ''}" href="${esc(c.href)}"${c.on ? ' aria-current="true"' : ''}>${esc(c.label)}</a>`).join('')}</div>`;
// Values are html: escape data text yourself.
const bookFactsHtml = (rows) => { const r = rows.filter(([, v]) => v); return r.length ? `<dl class="book-facts">${r.map(([l, v]) => `<dt>${esc(l)}</dt><dd>${v}</dd>`).join('')}</dl>` : ''; };
const BOOK_PAGE = { trade: 'trades.html', level: 'levels.html', killswitch: 'kill-switches.html', week: 'scorecard.html' };
const BOOK_WORD = { trade: 'trade', level: 'level', killswitch: 'kill switch', week: 'week' };
const bookUsedByHtml = (list) => panel('Used by', list.length
  ? `<ul class="list">${list.map((u) => `<li><a href="${BOOK_PAGE[u.kind]}#${encodeURIComponent(u.id)}">${esc(u.label)}</a> <span class="small faint">${BOOK_WORD[u.kind]}</span></li>`).join('')}</ul>`
  : '<p class="small faint">Not used yet</p>');
const bookMsgHtml = (msg) => (!msg ? '' : msg.bad ? `<p class="error" role="alert">${esc(msg.text)}</p>` : `<div class="note" role="status">${esc(msg.text)}</div>`);
// Unsaved text: remembers the form's values when it first shows (arm) and compares later. FormData skips disabled fields.
// Call arm() after every draw that has the form, clear() when it is gone; arm() keeps the first snapshot until clear().
function formGuard(selector) {
  const snap = () => { const f = $(selector); return f ? JSON.stringify([...new FormData(f)]) : null; };
  let base = null;
  return { arm() { if (base === null) base = snap(); }, clear() { base = null; }, dirty() { const s = snap(); return base !== null && s !== null && s !== base; } };
}
// Hash routing with the unsaved-text prompt, once per page load (the pages are separate documents, so nothing to remove).
// Another hash: with unsaved text, confirm, else put the old hash back. A link out of the page asks too; closing the tab
// asks via beforeunload. onItem() runs after an accepted change (read hashItem() there and redraw).
// Returns goTo(id): sets the hash without firing hashchange ('' clears it).
function bookRoute({ guard, onItem }) {
  // ?new=1 only opens the blank form on arrival (the page already read it, with the prefill params it kept). Drop it from the
  // address so Cancel, a save or a reload does not reopen the form: #new stands in while no item is picked.
  const u = new URLSearchParams(location.search);
  if (u.has('new')) { const wasNew = u.get('new') === '1'; u.delete('new'); const qs = u.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : '') + (location.hash || (wasNew ? '#new' : ''))); }
  let shown = location.hash, leaving = false;
  window.addEventListener('hashchange', () => {
    if (guard.dirty() && !confirm(LEAVE_TEXT)) { history.replaceState(null, '', location.pathname + location.search + shown); return; }
    guard.clear(); shown = location.hash; onItem(); window.scrollTo(0, 0);
  });
  document.addEventListener('click', (ev) => {
    if (!guard.dirty() || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target.closest('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.getAttribute('href').startsWith('#')) return;
    if (confirm(LEAVE_TEXT)) { leaving = true; guard.clear(); } else { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  window.addEventListener('beforeunload', (ev) => { if (!leaving && guard.dirty()) { ev.preventDefault(); ev.returnValue = ''; } });
  return (id) => { history.replaceState(null, '', location.pathname + location.search + (id ? `#${encodeURIComponent(id)}` : '')); shown = location.hash; };
}

render.killswitches = async (main) => {
  const [ksData, biasesData, ideasData, book, index] = await Promise.all([loadLive('killswitches', true), loadLive('biases', true), loadLive('ideas', true), loadBook(), loadLive('scorecard-index', true)]);
  let data = ksData || { kinds: {}, effects: {}, killSwitches: [] };
  const missing = !ksData, biases = biasesData?.biases || [], ideas = ideasData?.ideas || [], flt = bookFilter(biases, ideas);
  const q = new URLSearchParams(location.search), want = q.get('ccy');
  // ?bias= / ?idea= prefill a new switch (the "+ kill switch" links from Bias and Ideas arrive as ?bias=<id>&new=1).
  const preset = () => ({ biasId: q.get('bias') || '', ideaId: q.get('idea') || '' });
  const GROUPS = [['fired', 'Fired'], ['near', 'Near'], ['armed', 'Armed']];
  const stage = (k) => (k.status === 'fired' || k.status === 'near' ? k.status : 'armed');
  const shown = () => data.killSwitches.filter((k) => (!want || k.currency === want) && flt.keep(k));
  const groups = () => GROUPS.map(([s, title]) => ({ title, items: shown().filter((k) => stage(k) === s).map((k) => ({ id: k.id, label: k.currency || '—', meta: k.kind, pill: trigPill(k.status) })) }));
  const firstId = () => groups().flatMap((g) => g.items)[0]?.id || '';
  const usedBook = () => ({ ...book, killSwitches: data.killSwitches, weeks: index?.weeks || [] });

  let item = hashItem(q.get('new') === '1' ? 'new' : ''), editing = false, vals = null, msg = null, busy = false;
  const guard = formGuard('#ks-form');
  const goTo = bookRoute({ guard, onItem: () => { item = hashItem(); editing = false; vals = null; msg = null; draw(); } });
  const selected = () => item || firstId();

  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const form = (k, isEdit) => `<form class="panel ks-form" id="ks-form"><div class="panel-head"><h2>${isEdit ? 'Edit kill switch' : 'New kill switch'}</h2></div>
    <div class="form-grid">
      ${bookSelects(k, biases, ideas)}
      <label>Currency<select name="currency">${opts([['', '— (from the bias)'], ...[...CCYS, 'XAU'].map((c) => [c, c])], k.currency ?? (want || ''))}</select></label>
      <label>Kind<select name="kind">${opts(Object.entries(data.kinds).map(([v, d]) => [v, `${v} · ${d}`]), k.kind || 'data')}</select></label>
      <label>Effect<select name="effect">${opts(Object.entries(data.effects).map(([v, d]) => [v, `${v} · ${d}`]), k.effect || 'freeze')}</select></label>
      <label>Status<select name="status">${opts([['armed', 'armed'], ['near', 'near'], ['fired', 'fired']], k.status || 'armed')}</select></label>
      <label class="wide">Condition (what kills or changes the bias)<textarea name="condition" rows="2" placeholder="e.g. US core CPI above 0.4% m/m">${esc(k.condition || '')}</textarea></label>
      <label class="wide">Now (current reading, optional)<input name="now" value="${esc(k.now || '')}" placeholder="e.g. last print 0.3%"></label>
      <label>Fired on<input type="date" name="firedOn" value="${esc(k.firedOn || '')}"></label>
    </div>
    <div class="form-actions">
      <button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)'}</button>
      <button type="button" class="btn" data-act="cancel">Cancel</button>
    </div></form>`;

  const view = (k) => `<div class="bias-view"><header class="bias-head"><h2>${esc(k.currency || '—')} · ${esc(k.kind)}</h2>${trigPill(k.status)}${k.by === 'manual' ? '<span class="pill flat">mine</span>' : ''}</header>
    <p class="bias-text">${esc(k.condition)}</p>
    ${bookFactsHtml([['Now', esc(k.now)], ['Effect', k.effect ? `<span class="pill flat">${esc(k.effect)}</span> <span class="small muted">${esc(data.effects[k.effect])}</span>` : ''],
      ['Kind', `${esc(k.kind)} <span class="small muted">${esc(data.kinds[k.kind])}</span>`], ['Fired', k.firedOn ? esc(fmtDate(k.firedOn)) : ''],
      ['Linked', [bookRef('bias', k.biasId, biases, 'bias.html'), bookRef('idea', k.ideaId, ideas, 'ideas.html')].filter(Boolean).join(' · ')],
      ['Added', k.created ? esc(fmtDate(k.created)) : ''], ['Edited', k.edited ? esc(fmtDate(k.edited)) : '']])}
    <div class="form-actions"><button type="button" class="btn" data-act="edit">Edit</button><button type="button" class="btn danger" data-act="delete"${busy ? ' disabled' : ''}>Delete</button></div></div>`;

  const reference = () => panel('Kill switch kinds', `<ul class="list">${Object.entries(data.kinds).map(([k, v]) => `<li><b class="small">${esc(k)}</b><span class="grow small muted">${esc(v)}</span></li>`).join('')}</ul>`)
    + panel('Effects', `<ul class="list">${Object.entries(data.effects).map(([k, v]) => `<li><span class="pill flat">${esc(k)}</span><span class="grow small muted">${esc(v)}</span></li>`).join('')}</ul>`);
  const chipHref = (c) => { const p = new URLSearchParams(location.search); p.delete('new'); if (c) p.set('ccy', c); else p.delete('ccy');
    const s = p.toString(); return location.pathname.split('/').pop() + (s ? `?${s}` : '') + (item ? `#${encodeURIComponent(item)}` : ''); };
  const chips = () => { const ccys = [...new Set([...data.killSwitches.map((k) => k.currency), want].filter(Boolean))].sort();
    return ccys.length > 1 || want ? bookChipsHtml([{ label: 'All', href: chipHref(''), on: !want }, ...ccys.map((c) => ({ label: c, href: chipHref(c), on: c === want }))]) : ''; };

  const draw = () => {
    if (!item) item = firstId();
    const sel = selected(), cur = sel === 'new' ? null : data.killSwitches.find((k) => k.id === sel);
    let mid;
    if (missing) mid = '<p class="empty">No data yet: could not load killswitches.json.</p>';
    else if (sel === 'new') mid = form(vals || preset(), false);
    else if (cur) mid = editing ? form(vals || cur, true) : view(cur);
    else if (sel) mid = '<p>No kill switch with that name. <a href="#">Back to the list</a></p>';
    else mid = '<p class="empty">No kill switches yet.</p><a class="btn primary" href="#new">+ New kill switch</a>';
    const empty = missing ? 'No data yet' : data.killSwitches.length ? 'None match this filter' : 'No kill switches yet';
    main.innerHTML = head('Kill Switches', `What kills or changes my bias. Each kill switch = condition + effect on the bias.${flt.note}`, missing ? '' : '<a class="btn primary" href="#new">+ New kill switch</a>') +
      bookPanesHtml({ top: chips(), nav: bookNavHtml(groups(), cur ? cur.id : '', { label: 'Kill switches', empty }),
        mid: (!canSave() || msg?.auth ? connectPanel() : '') + bookMsgHtml(msg) + mid,
        side: missing ? '' : (cur ? bookUsedByHtml(usedBy('killswitch', cur.id, usedBook())) : '') + reference() });
    if ($('#ks-form')) guard.arm(); else guard.clear();
  };

  // Each save re-reads the file, changes one thing and commits it (ghUpdate). Returns true when it saved; on a failure the form keeps its text.
  const run = async (change, label) => {
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return false; }
    busy = true; msg = null; draw();
    try { const res = await ghUpdate('killswitches', change, `Kill switch: ${label} (desk)`); data = res.data; msg = { text: savedText(res.commit) }; return true; }
    catch (e) { if (e.stale) { data = e.stale; vals = null; editing = false; } msg = { text: e.message, bad: true, auth: isAuthError(e) }; return false; }
    finally { busy = false; }
  };
  const save = async (f) => {
    if (busy) return;
    const raw = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v).trim()]));
    if (!raw.condition) { vals = raw; msg = { text: 'Write the condition first.', bad: true }; draw(); return; }
    const fields = { biasId: raw.biasId || null, ideaId: raw.ideaId || null, currency: raw.currency, kind: raw.kind, effect: raw.effect, status: raw.status, condition: raw.condition, now: raw.now, firedOn: raw.firedOn || null };
    if (fields.status === 'fired' && !fields.firedOn) fields.firedOn = ymd();
    if (fields.status !== 'fired') fields.firedOn = null;
    // No currency picked: take the linked bias's currency (a pair gives its base), so it shows on Today and in the Scorecard week.
    if (!fields.currency) fields.currency = ksCurrency(biases.find((x) => x.id === fields.biasId));
    vals = raw;
    const isNew = selected() === 'new', id = isNew ? `k-${(fields.currency || 'x').toLowerCase()}-${Date.now().toString(36)}` : selected();
    const ok = await run(isNew
      ? (d) => ({ ...d, killSwitches: [...d.killSwitches, { id, ...fields, by: 'manual', created: ymd() }] })
      : (d) => { if (!d.killSwitches.some((k) => k.id === id)) throw Object.assign(new Error('This kill switch was deleted elsewhere — reloaded.'), { stale: d });
        return { ...d, killSwitches: d.killSwitches.map((k) => (k.id === id ? { ...k, ...fields, edited: ymd() } : k)) }; },
    isNew ? `add ${fields.currency} ${fields.kind}` : `edit ${id}`);
    if (ok) { vals = null; editing = false; item = id; goTo(id); }
    draw();
  };
  const remove = async () => {
    const k = data.killSwitches.find((x) => x.id === selected()); if (!k || busy) return;
    const n = usedBy('killswitch', k.id, usedBook()).length;
    if (!confirm(`Delete the ${k.currency || ''} ${k.kind} kill switch? This can't be undone from the desk.${n ? ` ${n} item${n > 1 ? 's use' : ' uses'} it; ${n > 1 ? 'they keep' : 'it keeps'} pointing at it.` : ''}`)) return;
    if (await run((d) => ({ ...d, killSwitches: d.killSwitches.filter((x) => x.id !== k.id) }), `delete ${k.id}`)) { item = ''; goTo(''); }
    draw();
  };

  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'edit') { editing = true; msg = null; draw(); }
    else if (act === 'cancel') {
      if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return;
      guard.clear(); editing = false; vals = null; msg = null;
      if (selected() === 'new') { item = ''; goTo(''); }
      draw();
    } else if (act === 'delete') remove();
  });
  main.addEventListener('submit', (ev) => { ev.preventDefault(); if (ev.target.id === 'ks-form') save(ev.target); });
  draw();
};

// ---------- ideas (inbox for what Nathan picks up from podcasts, videos, calls) ----------
// Three panes (bookPanesHtml): left list by status (Open, Kept, Dropped), middle the opened idea, right Used by, positioning, research.
// The idea is in the hash (ideas.html#<id>, #new); with no hash ?idea=<id> (links from other pages) opens it, else the first one.
render.ideas = async (main) => {
  const [ideasData, pos, book] = await Promise.all([loadLive('ideas', true), loadLive('positioning', true).catch(() => null), loadBook()]);
  let data = ideasData || { ideas: [] };
  const missing = !ideasData;
  const TONE = { open: 'warn', kept: 'bull', dropped: 'flat' };
  const GROUPS = [['open', 'Open'], ['kept', 'Kept'], ['dropped', 'Dropped']];
  const NEXT = { open: [['kept', 'Keep'], ['dropped', 'Drop']], kept: [['open', 'Reopen'], ['dropped', 'Drop']], dropped: [['open', 'Reopen'], ['kept', 'Keep']] };
  const today = () => new Date().toISOString().slice(0, 10);
  const q = new URLSearchParams(location.search);
  // Newest first within a group; an unknown status is listed with Open so nothing drops out of the list.
  const stage = (i) => (i.status === 'kept' || i.status === 'dropped' ? i.status : 'open');
  const groups = () => GROUPS.map(([s, title]) => ({ title, items: data.ideas.filter((i) => stage(i) === s).sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1))
    .map((i) => ({ id: i.id, label: ideaLabel(i) || '(no heading)', meta: i.date ? fmtDate(i.date) : '' })) }));
  const firstId = () => groups().flatMap((g) => g.items)[0]?.id || '';
  const usedBook = () => ({ ...book, ideas: data.ideas });

  let item = hashItem(q.get('idea') || ''), editing = false, vals = null, msg = null, busy = false;
  const guard = formGuard('#id-form');
  const goTo = bookRoute({ guard, onItem: () => { item = hashItem(); editing = false; vals = null; msg = null; draw(); } });
  const selected = () => item;
  const current = () => data.ideas.find((i) => i.id === item);

  const opts = (list, sel) => list.map((v) => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
  const form = (k, isEdit) => `<form class="panel ks-form" id="id-form"><div class="panel-head"><h2>${isEdit ? 'Edit idea' : 'New idea'}</h2></div>
    <div class="form-grid">
      <label>Date<input type="date" name="date" value="${esc(k.date || today())}"></label>
      <label class="wide">Source<input name="source" list="id-sources" value="${esc(k.source || '')}" placeholder="podcast, video, call, own">
        <datalist id="id-sources">${['Podcast', 'YouTube', 'Coaching call', 'Markets Desk', 'Market Context', 'Own idea'].map((s) => `<option value="${s}">`).join('')}</datalist></label>
      <label>Status<select name="status">${opts(['open', 'kept', 'dropped'], k.status || 'open')}</select></label>
      <label class="full">Heading<input name="title" value="${esc(k.title || '')}" placeholder="A few words that name the idea"></label>
      <label class="full">The idea<textarea name="text" rows="3" placeholder="One idea, in my own words. What would I check to see if it holds?">${esc(k.text || '')}</textarea></label>
    </div>
    <div class="form-actions">
      <button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${busy ? 'Saving…' : localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)'}</button>
      <button type="button" class="btn" data-act="cancel">Cancel</button>
    </div></form>`;

  const view = (i) => `<div class="bias-view"><header class="bias-head"><h2>${esc(i.title || '(no heading)')}</h2><span class="pill ${TONE[i.status] || 'flat'}">${esc(i.status || 'open')}</span></header>
    <p class="bias-text">${esc(i.text)}</p>
    ${bookFactsHtml([['Date', i.date ? esc(fmtDate(i.date)) : ''], ['Source', esc(i.source)]])}
    <div class="form-actions">${(NEXT[stage(i)] || []).map(([s, l]) => `<button type="button" class="btn" data-act="status" data-s="${s}"${busy ? ' disabled' : ''}>${l}</button>`).join('')}<button type="button" class="btn" data-act="edit">Edit</button><button type="button" class="btn danger" data-act="delete"${busy ? ' disabled' : ''}>Delete</button></div></div>`;

  // "+ ..." links start a new linked item on the other pages (they read ?idea=<id>&new=1).
  const addLinks = (i) => `<p class="small">Add for this idea: ${[['kill-switches.html', 'kill switch'], ['levels.html', 'level'], ['trades.html', 'trade']].map(([p, w]) => `<a href="${p}?idea=${encodeURIComponent(i.id)}&new=1">+ ${w}</a>`).join(' · ')}</p>`;
  // Once an idea is researched, how capital is positioned in its markets shows beside it, as cards, with the COT date.
  const positioning = (i) => (!i.research || !pos ? '' : `<p class="small">Positioning in this idea's markets: <a href="positioning.html">Positioning →</a> (crowded markets at the top; this idea's cards under Outside the routine → My ideas). COT of ${esc(fmtDate(pos.cotDate))}.</p>`);

  // Research written by the idea-researcher agent (scripts/idea-research.mjs). Evidence and a suggestion; the
  // decision stays Nathan's, so it is read-only here and survives his edits of the idea.
  const VTONE = { holds: 'bull', breaks: 'bear', unclear: 'flat' }, STONE = { keep: 'bull', drop: 'bear', watch: 'warn' };
  const ul = (xs) => (xs || []).length ? `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<span class="faint">none</span>';
  const research = (r) => !r ? '' : panel('Research', `<details class="research"><summary>${esc(fmtDate(r.researchedAt))} · suggests <span class="pill ${STONE[r.suggest] || 'flat'}">${esc(r.suggest)}</span></summary>
    <p class="thesis"><b>Thesis.</b> ${esc(r.thesis)}</p>
    <p class="small muted">${(r.instruments || []).map((t) => `<code>${esc(t)}</code>`).join(' ')}${r.horizon ? ` · horizon ${esc(r.horizon)}` : ''}</p>
    <dl><dt>Claims</dt><dd><ul>${(r.claims || []).map((c) => `<li><span class="pill ${VTONE[c.verdict] || 'flat'}">${esc(c.verdict)}</span> ${esc(c.claim)}<div class="small muted">${esc(c.evidence)}${c.source ? ` <span class="faint">(${esc(c.source)})</span>` : ''}</div></li>`).join('')}</ul></dd>
    <dt>Priced</dt><dd>${esc(r.priced)}</dd>
    <dt>Confirms</dt><dd>${ul(r.confirm)}</dd>
    <dt>Kills</dt><dd>${ul(r.kill)}</dd>
    <dt>My routine</dt><dd>${esc(r.routineFit)}</dd>
    <dt>Watch</dt><dd>${(r.watch || []).length ? `<ul>${r.watch.map((w) => `<li>${esc(w.what)} <span class="faint">${esc(w.when)}</span></li>`).join('')}</ul>` : '<span class="faint">none</span>'}</dd>
    <dt>Why</dt><dd>${esc(r.why)}</dd>
    <dt>Sources</dt><dd class="small">${(r.sources || []).map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title)).join(' · ')}</dd></dl></details>`, null, '', r.researchedAt);

  const draw = () => {
    // Pin the shown idea once: with no hash the first one is open, and save / status / delete act on that one.
    if (!item) item = firstId();
    const sel = selected(), cur = sel === 'new' ? null : current();
    let mid;
    if (missing) mid = '<p class="empty">No data yet: could not load ideas.json.</p>';
    else if (sel === 'new') mid = form(vals || {}, false);
    else if (cur) mid = editing ? form(vals || cur, true) : view(cur);
    else if (sel) mid = '<p>No idea with that name. <a href="#">Back to the list</a></p>';
    else mid = '<p class="empty">No ideas yet.</p><a class="btn primary" href="#new">+ New idea</a>';
    const empty = missing ? 'No data yet' : 'No ideas yet';
    main.innerHTML = head('Ideas', 'Things I pick up from podcasts, videos and calls, in my own words. Open until I have checked them; then kept or dropped.', missing ? '' : '<a class="btn primary" href="#new">+ New idea</a>') +
      bookPanesHtml({ nav: bookNavHtml(groups(), cur ? cur.id : '', { label: 'Ideas', empty, labelClass: 'nav-text' }),
        mid: (!canSave() || msg?.auth ? connectPanel() : '') + bookMsgHtml(msg) + mid,
        side: missing || !cur ? '' : bookUsedByHtml(usedBy('idea', cur.id, usedBook())) + addLinks(cur) + positioning(cur) + research(cur.research) });
    if ($('#id-form')) guard.arm(); else guard.clear();
  };

  // Each save re-reads the file, changes one thing and commits it (ghUpdate). Returns true when it saved; on a failure the form keeps its text.
  const run = async (change, label) => {
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return false; }
    busy = true; msg = null; draw();
    try { const res = await ghUpdate('ideas', (d) => change(d || { ideas: [] }), `Idea: ${label} (desk)`); data = res.data; msg = { text: savedText(res.commit) }; return true; }
    catch (e) { if (e.stale) { data = e.stale; vals = null; editing = false; } msg = { text: e.message, bad: true, auth: isAuthError(e) }; return false; }
    finally { busy = false; }
  };
  const save = async (f) => {
    if (busy) return;
    const raw = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v).trim()]));
    if (!raw.title || !raw.text) { vals = raw; msg = { text: 'Give the idea a heading and write it first.', bad: true }; draw(); return; }
    const fields = { date: raw.date || today(), title: raw.title, source: raw.source, status: raw.status, text: raw.text };
    vals = raw;
    const isNew = selected() === 'new', id = isNew ? `i-${Date.now().toString(36)}` : selected();
    const ok = await run(isNew
      ? (d) => ({ ...d, ideas: [...d.ideas, { id, ...fields }] })
      : (d) => { if (!d.ideas.some((i) => i.id === id)) throw Object.assign(new Error('This idea was deleted elsewhere — reloaded.'), { stale: d });
        return { ...d, ideas: d.ideas.map((i) => (i.id === id ? { ...i, ...fields } : i)) }; },
    isNew ? 'add' : `edit ${id}`);
    if (ok) { vals = null; editing = false; item = id; goTo(id); }
    draw();
  };
  const setStatus = async (status) => {
    const i = current(); if (!i || busy) return;
    await run((d) => ({ ...d, ideas: d.ideas.map((x) => (x.id === i.id ? { ...x, status } : x)) }), `edit ${i.id}`);
    draw();
  };
  const remove = async () => {
    const i = current(); if (!i || busy) return;
    const n = usedBy('idea', i.id, usedBook()).length;
    if (!confirm(`Delete this idea?${n ? ` ${n} item${n > 1 ? 's' : ''} linked to it stay${n > 1 ? '' : 's'}, marked as linked to a deleted idea, and re-adding it later will not re-attach ${n > 1 ? 'them' : 'it'}.` : ''} This can't be undone from the desk.`)) return;
    if (await run((d) => ({ ...d, ideas: d.ideas.filter((x) => x.id !== i.id) }), `delete ${i.id}`)) { item = ''; goTo(''); }
    draw();
  };

  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'edit') { editing = true; msg = null; draw(); }
    else if (act === 'cancel') {
      if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return;
      guard.clear(); editing = false; vals = null; msg = null;
      if (selected() === 'new') { item = ''; goTo(''); }
      draw();
    } else if (act === 'status') setStatus(b.dataset.s);
    else if (act === 'delete') remove();
  });
  main.addEventListener('submit', (ev) => { ev.preventDefault(); if (ev.target.id === 'id-form') save(ev.target); });
  draw();
};

// ---------- bias (my bias per currency, combined pairs, equities, commodities) ----------
// data/biases.json: { biases: [{ id, instrument, group, history: [{ date, direction, conviction, timeframe, text, watch, legs }] }] },
// history newest first. One entry per instrument per day: a same-day edit replaces it, a later day adds one.
// FX is written per currency (group 'currency'). The desk scores each currency -5..+5 (conviction 1-5, signed by
// direction), suggests the pairs with a wide gap, and Nathan confirms them into pair biases (group 'pair'); a pair
// entry keeps `legs`, both currencies' views at the time, so the page can flag when one of them has moved since.
// Nathan, 2026-11-30. Separate from the Scorecard on purpose (Nathan, 2026-11-29).
const BIAS_GROUPS = [['pair', 'Currency pairs'], ['equity', 'Equities'], ['commodity', 'Commodities']];
// Bias checklist (data/bias-checklist.json, by hand): per step the title, the question, what to ask, where to look and
// this currency's data points. Ticks live in this browser for the day only.
const checkKey = (ccy) => `desk.biasCheck.${ccy}.${ymd()}`;
const checkTicks = (ccy) => { try { return new Set(JSON.parse(localStorage.getItem(checkKey(ccy)) || '[]')); } catch { return new Set(); } };
const checkSave = (ccy, set) => { try { localStorage.setItem(checkKey(ccy), JSON.stringify([...set])); } catch { /* storage blocked */ } };
function biasChecklistHtml(cl, ccy, country, mc) {
  if (!cl?.steps) return '<div class="empty">No data yet (data/bias-checklist.json).</div>';
  const items = cl.currencies?.[ccy] || {};
  const ticks = checkTicks(ccy), total = cl.steps.reduce((n, s) => n + (items[s.key] || []).length, 0);
  const m = mc?.auto, v = (e) => (e ? `${esc(e.name)} <b>${esc(e.value)}</b> <span class="faint">${esc(e.level)} · ${esc(e.dir)}</span>` : '');
  const now = m ? `<div class="small bias-check-now"><b>Market Context this week:</b> ${[v(m.inflation), v(m.growth), v(m.labour)].filter(Boolean).join(' · ')}${m.rates ? ` · policy ${esc(m.rates.policy)}, 2Y ${esc(m.rates.y2)} (${esc(m.rates.priced)})` : ''}</div>` : '';
  return `<div class="bias-check list" data-ccy="${esc(ccy)}">
    <div class="bias-check-head"><b>${esc(ccy)} checklist</b>${country ? ` <span class="small muted">${esc(country.name)} · ${esc(country.bank)}</span> <a class="small" href="countries.html#${esc(ccy)}">country profile →</a>` : ''}
      ${total ? `<span class="pill ${ticks.size >= total ? 'bull' : ticks.size ? 'warn' : 'flat'}">${ticks.size} of ${total}</span>` : ''}</div>${now}
    <ol class="bias-steps">${cl.steps.map((s) => `<li><div><b>${esc(s.title)}</b>${s.link ? ` <a class="small" href="${esc(s.link)}">open →</a>` : ''}
      ${s.question ? `<div>${esc(s.question)}</div>` : ''}<div class="small muted">${esc(s.ask)}</div>
      ${s.where?.length ? `<details class="bias-where"><summary>Where to look</summary><ul>${s.where.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></details>` : ''}</div>
      <ul class="checks">${(items[s.key] || []).map((t, i) => { const id = `${s.key}:${i}`;
        return `<li><input type="checkbox" data-tick="${esc(id)}" ${ticks.has(id) ? 'checked' : ''}><span class="grow">${esc(t)}</span></li>`; }).join('')}</ul></li>`).join('')}</ol>
    ${cl.sentence ? `<p class="small bias-watch"><b>Then write it as:</b> ${esc(cl.sentence)}</p>` : ''}</div>`;
}

// The page has three panes: the left list (currencies, pairs, other markets), the middle view of the opened item, and
// the right evidence (linked markets and the economy's latest prints). The item is in the hash: bias.html#USD, #EURUSD,
// #<bias id>, #new. ?bias=<id> (links from other pages) opens that bias when there is no hash; no hash opens USD.
const biasItemFromUrl = () => { let h = ''; try { h = decodeURIComponent(location.hash.slice(1)); } catch { /* bad escape */ }
  return h || new URLSearchParams(location.search).get('bias') || 'USD'; };
// What an item name means: its saved bias, which kind it is, whether it is no market at all.
function biasItem(biases, item) {
  const bias = biases.find((b) => b.history?.length && (b.instrument === item || b.id === item)) || null;
  const instrument = bias?.instrument || item;
  const isCcy = CCYS.includes(instrument), isPair = isMajorPair(instrument) && (!bias || bias.group === 'pair');
  return { bias, instrument, isCcy, isPair, isNew: item === 'new', unknown: !bias && item !== 'new' && !isCcy && !isMajorPair(item) };
}
const signedNum = (n) => (n > 0 ? `+${n}` : String(n));
const scoreHtml = (s) => (s == null ? '<span class="faint">·</span>' : `<span class="num ${s > 0 ? 'up' : s < 0 ? 'down' : 'muted'}">${signedNum(s)}</span>`);
function biasNavHtml(biases, sel) {
  const row = (id, label, right) => `<a class="nav-row${sel === id ? ' on' : ''}" href="#${encodeURIComponent(id)}"${sel === id ? ' aria-current="page"' : ''}><span class="ccy">${esc(label)}</span>${right}</a>`;
  const live = (b) => b.history?.length;
  const confirmed = biases.filter((b) => b.group === 'pair' && live(b));
  const suggested = pairSuggestions(biases).filter((s) => !confirmed.some((b) => b.instrument === s.pair));
  const other = biases.filter((b) => (b.group === 'equity' || b.group === 'commodity') && live(b));
  return `<nav class="bias-nav" aria-label="Bias items"><div class="nav-title">Currencies</div>
    ${CCYS.map((c) => row(c, c, scoreHtml(ccyBias(biases, c) ? ccyScore(biases, c) : null))).join('')}
    <div class="nav-title">Pairs</div>
    ${confirmed.map((b) => row(b.instrument, b.instrument, scoreHtml(entryScore(b.history[0])))).join('')}
    ${suggested.map((s) => row(s.pair, s.pair, '<span class="pill flat">suggested</span>')).join('')}
    <div class="nav-title">Other</div>
    ${other.map((b) => row(b.id, b.instrument, scoreHtml(entryScore(b.history[0])))).join('')}
    ${row('new', '+ New', '')}</nav>`;
}
const dateOr = (d) => (d ? fmtDate(d) : 'no date');
const capFirst = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const ageOf = (d) => Math.round((Date.parse(ymd() + 'T12:00:00Z') - Date.parse(d + 'T12:00:00Z')) / 864e5);
function biasHeadHtml(ccy, e) {
  return `<header class="bias-head"><h2>${esc(ccy)}</h2>${e ? `<span class="pill ${BIAS_DIR[e.direction] || 'flat'}">${esc(capFirst(e.direction))}</span>
    <span class="small muted">conviction ${convNum(e.conviction)}/5 · ${esc(e.timeframe)}</span>
    <span class="pill ${ageOf(e.date) > 7 ? 'warn' : 'flat'}">written ${esc(fmtDate(e.date))} · ${viewAge(e.date)}</span>` : ''}</header>`;
}
// One section: its first sentence, opening to the full text.
const biasRowHtml = (title, text) => `<details class="bias-row"><summary><span class="bias-row-title">${esc(title)}</span><span class="bias-row-sum">${esc(summaryLine(text))}</span></summary><p class="bias-text">${esc(text)}</p></details>`;
// This week's scorecard line for one currency. ccy names it when two are shown together.
function biasWeekHtml(week, ccy) {
  if (!week) return `<p class="small faint bias-week">${ccy ? `${esc(ccy)}: no` : 'No'} scorecard this week</p>`;
  // An older card is shown as the fallback, never as "this week": amber, with its own week.
  const label = week.monday === scMonday() ? `<b>This week</b> <span class="small muted">(${ccy ? `${esc(ccy)} ` : ''}scorecard ${esc(dateOr(week.monday))})</span>`
    : `<b>Last scorecard</b> <span class="pill warn">${ccy ? `${esc(ccy)}, ` : ''}week of ${esc(dateOr(week.monday))}</span>`;
  return `<a class="bias-week" href="scorecard.html">${label}
    ${week.line ? `<span class="bias-week-line">${esc(week.line)}</span>` : ''}${week.ifThens.map((t) => `<span class="small muted">${t.date ? `${esc(fmtDate(t.date))}: ` : ''}${esc(t.text)}</span>`).join('')}</a>`;
}
const historyLine = (e) => { const first = e.text || e.sections?.economy || Object.values(econOf(e)).find(Boolean) || ''; return first ? summaryLine(first) : ''; };
// The opened item's reading view: header, a line per section, watch, buttons, history, week. `pre` goes under the header
// (a pair's side-by-side views); week is left out for a pair, which shows both of its own.
function biasViewHtml(bias, ccy, checklist, { week, pre = '', canCheck = false } = {}) {
  const e = bias?.history?.[0];
  const buttons = (extra) => `<div class="bias-actions"><button type="button" data-act="update">${e ? 'Update' : 'Write a bias'}</button>${canCheck ? '<button type="button" data-act="check">Checklist</button>' : ''}${extra}</div>`;
  const weekHtml = week === undefined ? '' : biasWeekHtml(week);
  if (!e) return `<div class="bias-view">${biasHeadHtml(ccy)}${pre}<p>No bias yet.</p>${buttons('')}${weekHtml}</div>`;
  const title = (k) => (checklist?.steps || []).find((s) => s.key === k)?.title || capFirst(k), econ = econOf(e), earlier = bias.history.slice(1);
  const hasSections = BIAS_SECTIONS.some((k) => (k === 'economy' ? ECON_PARTS.some(([p]) => econ[p]) : e.sections?.[k]));
  const sections = BIAS_SECTIONS.map((k) => {
    if (k === 'economy') { const parts = ECON_PARTS.filter(([p]) => econ[p]);
      return parts.length ? `<div class="bias-section"><h3>${esc(title(k))}</h3>${parts.map(([p, l]) => biasRowHtml(l, econ[p])).join('')}</div>` : ''; }
    return e.sections?.[k] ? `<div class="bias-section">${biasRowHtml(title(k), e.sections[k])}</div>` : '';
  }).join('');
  return `<div class="bias-view">${biasHeadHtml(ccy, e)}${pre}
    ${hasSections ? sections : `<p class="bias-text">${esc(e.text)}</p>`}
    ${e.notes ? `<div class="bias-section"><h3>Also</h3><p class="bias-text">${esc(e.notes)}</p></div>` : ''}
    ${e.watch ? `<p class="bias-watch"><b>Watch:</b> ${esc(e.watch)}</p>` : ''}
    ${buttons(`<button type="button" data-act="history" aria-expanded="false">History (${earlier.length})</button>`)}
    <ul class="bias-history" hidden>${earlier.map((h) => `<li><span class="nowrap muted">${esc(fmtDate(h.date))}</span> <span class="pill ${BIAS_DIR[h.direction] || 'flat'}">${esc(capFirst(h.direction))}</span> <span class="small muted">${convNum(h.conviction)}/5</span> ${esc(historyLine(h))}</li>`).join('') || '<li class="faint">No earlier entries.</li>'}</ul>
    ${weekHtml}</div>`;
}
// A pair: both currencies side by side, their week strips, drift warnings, the suggestion, then the pair's own view.
function biasPairHtml(pair, biases, pairBias, checklist, weeks) {
  const base = pair.slice(0, 3), quote = pair.slice(3), diff = ccyScore(biases, base) - ccyScore(biases, quote), gap = Math.abs(diff);
  const title = (k) => (checklist?.steps || []).find((s) => s.key === k)?.title || capFirst(k);
  const col = (c) => { const e = ccyBias(biases, c)?.history[0], econ = econOf(e);
    const lines = [...ECON_PARTS.filter(([k]) => econ[k]).map(([k, l]) => [l, econ[k]]), ...BIAS_SECTIONS.filter((k) => k !== 'economy' && e?.sections?.[k]).map((k) => [title(k), e.sections[k]])];
    if (!lines.length && e?.text) lines.push(['', e.text]);   // an entry written before sections existed
    return `<section class="pair-col" aria-label="${esc(c)} view"><header class="bias-head"><h3>${esc(c)}</h3>${e ? `<span class="pill ${BIAS_DIR[e.direction] || 'flat'}">${esc(capFirst(e.direction))}</span>
      <span class="small muted">conviction ${convNum(e.conviction)}/5 · ${esc(e.timeframe)}</span> <span class="small muted">written ${esc(fmtDate(e.date))}</span>` : ''}</header>
      ${e ? lines.map(([l, t]) => `<p class="pair-line">${l ? `<b>${esc(l)}</b> ` : ''}${esc(summaryLine(t))}</p>`).join('') : '<p class="faint">No bias yet.</p>'}</section>`; };
  const drift = pairBias ? pairDrift(biases, pairBias) : [], sug = pairBias ? null : pairSuggestions(biases).find((s) => s.pair === pair);
  const pre = `<p><span class="pill flat">gap ${diff > 0 ? `+${diff}` : diff < 0 ? `-${gap}` : 0}</span> <span class="small muted">${base} score minus ${quote} score</span></p>
    <div class="pair-cols">${col(base)}${col(quote)}</div>
    <div class="pair-weeks">${biasWeekHtml(weeks.base, base)}${biasWeekHtml(weeks.quote, quote)}</div>
    ${drift.length ? `<p>${drift.map((d) => `<span class="pill warn">${esc(d)}</span>`).join(' ')}</p>` : ''}
    ${sug ? `<div class="pair-suggest"><p>Suggested: <span class="pill ${BIAS_DIR[sug.dir]}">${sug.dir === 'bullish' ? 'long' : 'short'}</span> conviction ${sug.conviction}/5 (the two views are ${gap} apart).</p>
      <button type="button" data-act="confirm" data-pair="${esc(pair)}"${canSave() ? '' : ' disabled'}>Confirm as pair bias</button></div>` : ''}`;
  return biasViewHtml(pairBias, pair, checklist, { pre });
}
// ---- right pane ----
const linkValue = (v, kind) => (kind !== 'yield' && Math.abs(v) < 10 ? v.toFixed(4) : v.toFixed(2));
const linkChange = (v, kind) => (v == null ? '' : `${v > 0 ? '+' : ''}${v.toFixed(2)}${kind === 'yield' ? '' : '%'}`);
const linkSide = (label, last, kind) => (last ? `<span class="link-side">${esc(label)} <b>${linkValue(last.value, kind)}</b> ${linkChange(last.chg1d, kind)} <span class="faint">(${esc(dateOr(last.asOf))})</span></span>` : `<span class="link-side">${esc(label)} <span class="faint">no value</span></span>`);
// -1..1 bar: the usual range (p10 to p90) shaded, the 20-day reading as a dot (amber when it needs a look).
function linkMeter(r, normal, warn) {
  const x = (v) => ((Math.max(-1, Math.min(1, v)) + 1) / 2) * 200;
  return `<svg class="meter" viewBox="0 0 200 14" role="img" aria-label="r ${r.toFixed(2)}, usual range ${normal.p10.toFixed(2)} to ${normal.p90.toFixed(2)}"><rect class="meter-track" x="0" y="5" width="200" height="4" rx="2"/>
    <rect class="meter-band" x="${x(normal.p10)}" y="3" width="${x(normal.p90) - x(normal.p10)}" height="8" rx="2"/><line class="meter-zero" x1="100" x2="100" y1="1" y2="13"/>
    <circle class="meter-dot${warn ? ' warn' : ''}" cx="${x(r)}" cy="7" r="5"/></svg>`;
}
const PRINT_KINDS = [['inflation', 'Inflation'], ['growth', 'Growth'], ['labour', 'Labour']];
function printsHtml(ccy, label, reads) {
  const p = reads?.currencies?.[ccy], rows = PRINT_KINDS.filter(([k]) => p?.[k]);
  if (!rows.length) return '';
  return `${label ? `<h3 class="bias-sub">${esc(label)}</h3>` : ''}<ul class="print-list">${rows.map(([k, name]) => { const x = p[k];
    return `<li><b>${esc(x.series)}</b> <span class="muted">${esc(x.period)}</span><div>${esc(x.actual)} vs ${x.consensus == null ? 'no consensus' : `${esc(x.consensus)} expected`} · previous ${esc(x.previous)}</div>
      <div class="small muted">${name} · released ${esc(dateOr(x.released))}</div></li>`; }).join('')}</ul>`;
}
// ids: link ids from bias-checklist.json links[CCY], joined over both legs for a pair.
function linkedMarketsHtml(ccys, ids, corr) {
  if (!corr?.links) return panel('Markets that test this view', '<div class="empty">No data yet.</div>');
  const byId = new Map(corr.links.map((l) => [l.id, l])), shown = [...new Set(ids)].map((id) => byId.get(id)).filter(Boolean);
  const body = shown.length ? `<ul class="link-list">${shown.map((l) => { const st = linkStatus(l);
    return `<li class="link-row"><div class="link-values">${linkSide(l.labelT, l.lastT, l.kindT)}${linkSide(l.labelD, l.lastD, l.kindD)}</div><p class="link-story small muted">${esc(l.story)}</p>
      <div class="link-meter">${l.r20?.normal ? linkMeter(l.r20.r, l.r20.normal, st.tone === 'warn') : ''}<span class="pill ${st.tone === 'warn' ? 'warn' : 'flat'}">${esc(st.word)}</span></div></li>`; }).join('')}</ul>`
    : `<div class="empty">No linked markets for ${esc(ccys.join(' and '))}.</div>`;
  return panel('Markets that test this view', body, null, '', newestDate(shown));
}
function biasPrintsHtml(ccys, reads) {
  const body = ccys.map((c) => printsHtml(c, ccys.length > 1 ? `${c} latest prints` : '', reads)).join('');
  return panel(ccys.length > 1 ? 'Latest prints' : "This economy's latest prints", body || '<div class="empty">No data yet.</div>', null, '', reads?.updated);
}

// ---- writing ----
// Every keystroke in the form is kept as a draft in this browser (one per instrument), so a closed tab loses nothing.
const draftKey = (instrument) => `desk.draft.${instrument}`;
const draftLoad = (instrument) => { try { const d = JSON.parse(localStorage.getItem(draftKey(instrument)) || 'null'); return d && typeof d === 'object' && !Array.isArray(d) ? d : null; } catch { return null; } };
const draftSave = (instrument, v) => { try { localStorage.setItem(draftKey(instrument), JSON.stringify(v)); } catch { /* storage blocked */ } };
const draftClear = (instrument) => { try { localStorage.removeItem(draftKey(instrument)); } catch { /* storage blocked */ } };
const LEAVE_TEXT = 'You have unsaved changes. Leave without saving?';
const isAuthError = (e) => /HTTP (401|403)/.test(e?.message || '');
const savedText = (commit) => (commit === 'local' ? 'Saved in this browser (local test).' : `Saved to GitHub (${commit}).`);
const cleanName = (s) => s.toUpperCase().replace(/[\s/]/g, '');
// f = the open form: { instrument, group, biasId, vals, err, auth, busy }. The step's question and this currency's
// data points sit beside each box.
function biasFormHtml(f, checklist) {
  const isCcy = f.group === 'currency', v = f.vals, step = (k) => (checklist?.steps || []).find((s) => s.key === k);
  const ta = (name, label, val, ph = '') => `<textarea name="${name}" rows="3" aria-label="${esc(label)}" placeholder="${esc(ph)}">${esc(val)}</textarea>`;
  const sel = (name, label, list, cur) => `<label>${label}<select name="${name}">${list.map(([o, l]) => `<option value="${o}"${o === cur ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`;
  const help = (k) => { const s = step(k); if (!s || !isCcy) return ''; const items = checklist.currencies?.[f.instrument]?.[k] || [];
    return `<details class="bias-help" open><summary>What to put in</summary><p class="small muted">${esc(s.ask)}</p>${items.length ? `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</details>`; };
  const row = (title, question, body, k) => `<div class="form-row"><div class="form-field"><div class="form-title">${esc(title)}${question ? ` <span class="muted">· ${esc(question)}</span>` : ''}</div>${body}</div>${help(k)}</div>`;
  const legacy = isCcy && !!f.current?.text && !f.current.sections;
  const notesLabel = !isCcy ? 'My reasoning' : legacy ? 'My reasoning (written before the sections; move it into them, or keep it here)' : 'Also';
  const sections = isCcy ? BIAS_SECTIONS.map((k) => row(step(k)?.title || k, step(k)?.question,
    k === 'economy' ? `<div class="bias-econ">${ECON_PARTS.map(([p, l]) => `<label class="bias-econ-part"><span>${esc(l)}</span>${ta(`econ.${p}`, l, v.econ[p] ?? '')}</label>`).join('')}</div>`
      : ta(`sec.${k}`, step(k)?.title || k, v.sections[k] ?? ''), k)).join('') : '';
  return `${!canSave() || f.auth ? connectPanel() : ''}
    <form class="bias-form" id="bias-form" aria-label="Write bias for ${esc(f.instrument)}"><h3>${f.biasId ? 'Update' : 'Write'} ${esc(f.instrument)}</h3>
      <div class="form-grid">${sel('direction', 'Direction', ['bullish', 'bearish', 'neutral'].map((d) => [d, d]), v.direction)}${sel('conviction', 'Conviction', [1, 2, 3, 4, 5].map((n) => [String(n), `${n} / 5`]), v.conviction)}${sel('timeframe', 'Timeframe', ['days', 'weeks', 'months'].map((t) => [t, t]), v.timeframe)}</div>
      ${sections}
      <div class="form-row"><div class="form-field"><div class="form-title">${esc(notesLabel)}</div>${ta('notes', notesLabel, v.notes, isCcy ? 'Optional: what the sections above add up to.' : 'Why I lean this way: the data, the central bank, what is priced in.')}</div></div>
      ${row(isCcy ? step('week')?.title || 'Week ahead' : 'Watch', isCcy ? step('week')?.question : '', ta('watch', 'Watch', v.watch, 'The releases and meetings that confirm or kill this view.'), 'week')}
      ${f.err ? `<p class="error" role="alert">${esc(f.err)}</p>` : ''}
      <div class="form-actions"><button type="submit" class="btn primary"${!canSave() || f.busy ? ' disabled' : ''}>${f.busy ? 'Saving…' : localMode() ? 'Save (local test)' : 'Save'}</button>
        <button type="button" class="btn" data-act="cancel">Cancel</button>${f.biasId ? `<button type="button" class="btn danger" data-act="delete"${!canSave() || f.busy ? ' disabled' : ''}>Delete</button>` : ''}
        <span class="small muted">Saving replaces today's entry if there is one; earlier days are kept.</span></div></form>`;
}

render.bias = async (main) => {
  const [biasLoaded, book, index, checklist, countries, corr, reads] = await Promise.all([loadLive('biases', true), loadBook(), loadLive('scorecard-index', true),
    ...['bias-checklist', 'countries', 'correlations', 'country-reads'].map((n) => load(n, true).catch(() => null))]);
  let biasData = biasLoaded, biases = biasData?.biases || [];
  const store = (data) => { biasData = data; biases = data.biases || []; };
  // This week's scorecard (same week the Today page uses): the "This week" strip and the checklist's Market Context numbers.
  const target = scMonday(), weeks = index?.weeks || [];
  const wk = weeks.find((w) => w.monday === target) || weeks.find((w) => w.monday < target) || null;
  const card = wk ? await loadLive(`scorecard-${wk.monday}`, true) : null;
  // picked: the mode chosen by a button ('read' | 'checklist' | 'write'); null = the item's default. form: the open form.
  let item = biasItemFromUrl(), picked = null, form = null, msg = null, shownHash = location.hash;
  let newPick = { group: 'equity', name: '', started: false };
  // A currency with no bias opens on the form when it can be saved, else on the checklist.
  const modeOf = (it) => picked ?? (!it.bias && it.isCcy ? (canSave() ? 'write' : 'checklist') : 'read');
  const dirty = () => !!form && biasFormSnap(form.vals) !== form.baseSnap;
  const openForm = (instrument, group, current, biasId, isPair) => {
    const base = biasFormStart(current, group === 'currency');
    form = { instrument, group, current, biasId, isPair, baseSnap: biasFormSnap(base), vals: biasFormDraft(base, draftLoad(instrument)), err: '', auth: false, busy: false };
  };
  // Another item or the page being left: with unsaved text, ask first. Returns false when the user stays.
  // A save in flight is the exception: no prompt and the draft stays, so a failed save can still be recovered (its outcome shows in msg).
  const leave = () => { if (form?.busy) { form = null; return true; } if (dirty() && !confirm(LEAVE_TEXT)) return false; if (form) draftClear(form.instrument); form = null; return true; };
  const goTo = (id) => { item = id; picked = null; history.replaceState(null, '', `#${encodeURIComponent(id)}`); shownHash = location.hash; };

  const msgHtml = () => (!msg ? '' : msg.bad ? `<p class="error" role="alert">${esc(msg.text)}</p>${msg.auth ? connectPanel() : ''}` : `<div class="note" role="status">${esc(msg.text)}</div>`);
  const draftHtml = (instrument) => (draftLoad(instrument) ? `<div class="note" role="status">Unsaved draft: text you typed here was not saved. <button type="button" data-act="resume">Resume</button> <button type="button" data-act="discard">Discard</button></div>` : '');
  const newCheck = () => { const name = cleanName(newPick.name), ex = biases.find((b) => b.instrument === name), own = CCYS.includes(name) || isMajorPair(name);
    const hint = !name ? '' : ex ? `${esc(name)} already has a bias. <a href="#${encodeURIComponent(ex.group === 'currency' || ex.group === 'pair' ? ex.instrument : ex.id)}">Open it</a> to update it.` : own ? `${esc(name)} has its own page in the lists on the left.` : '';
    return { name, ok: !!name && !ex && !own, hint }; };
  const newHtml = () => { const st = newPick.started, c = newCheck();
    return `<h2>New bias</h2><form class="bias-new-pick" id="new-pick"><label>Group <select name="group"${st ? ' disabled' : ''}>${[['equity', 'Equity'], ['commodity', 'Commodity']].map(([v, l]) => `<option value="${v}"${v === newPick.group ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Instrument <input name="name" value="${esc(newPick.name)}" placeholder="SPX, GOLD, WTI"${st ? ' disabled' : ''}></label>
      ${st ? '<button type="button" data-act="new-change">Change</button>' : `<button type="submit"${c.ok ? '' : ' disabled'}>Start</button>`}</form>
      <p class="small muted" id="new-hint">${st ? '' : c.hint}</p>${st && form ? biasFormHtml(form, checklist) : ''}`; };

  const middleHtml = (it, mode) => {
    if (!biasData && !canSave()) return '<p class="empty">No data yet: could not load biases.</p>';
    if (it.unknown) return '<p>No market with that name. <a href="#USD">Back to USD</a></p>';
    if (it.isNew) return newHtml();
    if (mode === 'checklist') return `<p><button type="button" data-act="back">Back</button></p>${biasChecklistHtml(checklist, it.instrument, (countries?.countries || []).find((x) => x.code === it.instrument), card?.currencies?.[it.instrument])}`;
    if (mode === 'write') return biasFormHtml(form, checklist);
    const view = it.isPair ? biasPairHtml(it.instrument, biases, it.bias, checklist, { base: weekStrip(card, it.instrument.slice(0, 3)), quote: weekStrip(card, it.instrument.slice(3)) })
      : biasViewHtml(it.bias, it.instrument, checklist, { week: it.isCcy ? weekStrip(card, it.instrument) : undefined, canCheck: it.isCcy });
    return msgHtml() + draftHtml(it.instrument) + view + (it.bias ? bookLinksHtml('biasId', it.bias.id, book) : '');
  };
  const sideHtml = (it) => {
    if (!biasData || it.unknown || it.isNew) return '';
    const ccys = it.isPair ? [it.instrument.slice(0, 3), it.instrument.slice(3)] : it.isCcy ? [it.instrument] : [];
    const links = linkedMarketsHtml(ccys.length ? ccys : [it.instrument], ccys.flatMap((c) => checklist?.links?.[c] || []), corr);
    return ccys.length ? links + `<p class="small">Latest prints for each economy: <a href="scorecard.html">Scorecard →</a></p>` + foldExtra(biasPrintsHtml(ccys, reads), 1) : links;
  };
  const draw = () => {
    const it = biasItem(biases, item), mode = modeOf(it);
    if (mode === 'write' && !it.unknown && !it.isNew && form?.instrument !== it.instrument) openForm(it.instrument, it.bias?.group ?? (it.isCcy ? 'currency' : 'pair'), it.bias?.history?.[0] ?? null, it.bias?.id, it.isPair);
    const sel = it.bias && (it.bias.group === 'equity' || it.bias.group === 'commodity') ? it.bias.id : it.instrument;
    main.innerHTML = head('Bias', 'One view per market: FX per currency, then the desk ranks them and suggests the pairs. Each update is dated and the earlier ones are kept. Amber = not updated for over a week.') +
      `<div class="bias-page">${biasNavHtml(biases, it.unknown ? item : sel)}<div class="bias-mid">${middleHtml(it, mode)}</div><aside class="bias-side">${sideHtml(it)}</aside></div>`;
  };

  // The saves. Each re-reads the file, changes one thing and commits it (ghUpdate); a failure keeps the form and its text.
  const saveForm = async () => {
    if (!form || form.busy || !canSave()) return;
    const f = form, entry = biasFormEntry(f.vals, f.group === 'currency', checklist, ymd());
    if (!entry) { f.err = 'Write something first: fill a section or the reasoning box.'; f.auth = false; draw(); return; }
    f.err = ''; f.auth = false; f.busy = true; draw();
    try {
      const { data, commit } = await ghUpdate('biases', (d) => upsertBias(d, f.instrument, f.group,
        f.isPair ? { ...entry, legs: { base: legOf(d?.biases || [], f.instrument.slice(0, 3)), quote: legOf(d?.biases || [], f.instrument.slice(3)) } } : entry), `Bias: update ${f.instrument} (desk)`);
      draftClear(f.instrument); store(data);
      if (form !== f) msg = { text: `${f.instrument}: ${savedText(commit)}` };   // left the page mid-save: leave the open form and item alone
      else { form = null; msg = { text: savedText(commit) };
        if (item === 'new') { newPick = { group: 'equity', name: '', started: false }; goTo(biases.find((b) => b.instrument === f.instrument).id); } else picked = 'read'; }
    } catch (e) {
      if (form !== f) msg = { text: `${f.instrument} was not saved: ${e.message} Your text is kept as a draft.`, bad: true, auth: isAuthError(e) };
      else { f.err = e.message; f.auth = isAuthError(e); f.busy = false; }
    }
    draw();
  };
  const deleteBias = async () => {
    if (!form?.biasId || form.busy) return;
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return; }
    const f = form, id = f.biasId;
    if (!confirm(`Delete the ${f.instrument} bias and its history? This can't be undone from the desk.${linkedCountText('biasId', id, book)}`)) return;
    f.err = ''; f.auth = false; f.busy = true; draw();
    try {
      const { data } = await ghUpdate('biases', (d) => ({ ...d, biases: (d?.biases || []).filter((x) => x.id !== id) }), `Bias: delete ${f.instrument} (desk)`);
      draftClear(f.instrument); store(data); msg = { text: `Deleted ${f.instrument}.` };
      if (form === f) { form = null; goTo('USD'); window.scrollTo(0, 0); }
    } catch (e) {
      if (form !== f) msg = { text: `${f.instrument} was not deleted: ${e.message}`, bad: true, auth: isAuthError(e) };
      else { f.err = e.message; f.auth = isAuthError(e); f.busy = false; }
    }
    draw();
  };
  const confirmPair = async (pair) => {
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return; }
    try {
      const { data, commit } = await ghUpdate('biases', (d) => {
        const s = pairSuggestions(d?.biases || []).find((x) => x.pair === pair);
        if (!s) throw new Error(`${pair} is not suggested any more: the currency views changed.`);
        return upsertBias(d, pair, 'pair', confirmEntry(d.biases, s, ymd()));
      }, `Bias: confirm ${pair} (desk)`);
      store(data); msg = { text: `Confirmed ${pair}. ${savedText(commit)}` };
    } catch (e) { msg = { text: e.message, bad: true, auth: isAuthError(e) }; }
    draw();
  };

  window.addEventListener('hashchange', () => {
    if (!leave()) { history.replaceState(null, '', location.pathname + location.search + shownHash); return; }
    item = biasItemFromUrl(); picked = null; msg = null; shownHash = location.hash; newPick = { group: 'equity', name: '', started: false };
    draw(); window.scrollTo(0, 0);
  });
  // Links that leave the page (the top bar) ask too; hash links are covered by hashchange. Closing the tab asks via beforeunload.
  document.addEventListener('click', (ev) => {
    if (!dirty() || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    const a = ev.target.closest('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.getAttribute('href').startsWith('#')) return;
    if (!leave()) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  window.addEventListener('beforeunload', (ev) => { if (dirty()) { ev.preventDefault(); ev.returnValue = ''; } });

  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'history') {
      const ul = b.parentElement.nextElementSibling, open = ul.hidden;
      ul.hidden = !open; b.setAttribute('aria-expanded', String(open));
    } else if (act === 'update' || act === 'resume') { picked = 'write'; msg = null; draw(); }
    else if (act === 'discard') { draftClear(biasItem(biases, item).instrument); draw(); }
    else if (act === 'check') { picked = 'checklist'; draw(); }
    else if (act === 'back') { picked = 'read'; draw(); }
    else if (act === 'cancel') { if (form?.busy) return; if (dirty() && !confirm(LEAVE_TEXT)) return; if (form) draftClear(form.instrument); form = null; picked = 'read'; if (item === 'new') newPick.started = false; draw(); }
    else if (act === 'delete') deleteBias();
    else if (act === 'confirm') { b.disabled = true; confirmPair(b.dataset.pair); }
    else if (act === 'new-change') {
      if (draftLoad(form.instrument) && !confirm('You have unsaved text for this market. Throw it away and change the name?')) return;
      draftClear(form.instrument); form = null; newPick.started = false; draw();
    }
  });
  main.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (ev.target.id === 'bias-form') saveForm();
    else if (ev.target.id === 'new-pick') { const c = newCheck(); if (!c.ok) return; newPick.started = true; openForm(c.name, newPick.group, null, undefined, false); draw(); }
  });
  // Every edit goes to the draft; the new-bias pick only updates its hint and Start button in place.
  main.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.closest('#new-pick')) {
      newPick[t.name] = t.value; const c = newCheck();
      $('#new-hint').innerHTML = c.hint; $('#new-pick button[type="submit"]').disabled = !c.ok; return;
    }
    if (!form || !t.closest('#bias-form') || !t.name) return;
    const [k, sub] = t.name.split('.');
    if (sub) form.vals[k === 'sec' ? 'sections' : 'econ'][sub] = t.value; else form.vals[k] = t.value;
    if (dirty()) draftSave(form.instrument, form.vals); else draftClear(form.instrument);
  });
  // Ticking a line saves it for today and updates the count without redrawing the page.
  main.addEventListener('change', (ev) => {
    const box = ev.target.closest('input[data-tick]'), wrap = box?.closest('.bias-check'); if (!box || !wrap) return;
    const ccy = wrap.dataset.ccy, ticks = checkTicks(ccy);
    box.checked ? ticks.add(box.dataset.tick) : ticks.delete(box.dataset.tick);
    checkSave(ccy, ticks);
    const total = wrap.querySelectorAll('input[data-tick]').length, pill = wrap.querySelector('.bias-check-head .pill');
    pill.textContent = `${ticks.size} of ${total}`; pill.className = `pill ${ticks.size >= total ? 'bull' : ticks.size ? 'warn' : 'flat'}`;
  });
  draw();
};

// ---------- links between My Book items (biases, ideas, kill switches, levels, trades) ----------
// Kill switches, levels and trades may carry a biasId and an ideaId. A link whose target was deleted still shows,
// as "(deleted bias)" / "(deleted idea)", so nothing breaks when a bias or idea goes.
const biasLabel = (b) => `${b.instrument}${b.history?.[0]?.direction ? ` ${b.history[0].direction}` : ''}`;
const ideaLabel = (i) => { const t = String(i.title || i.text || '').replace(/\s+/g, ' ').trim(); return t.length > 48 ? `${t.slice(0, 47)}…` : t; };
function bookRef(kind, id, list, page) {
  if (!id) return '';
  const it = (list || []).find((x) => x.id === id);
  if (!it) return `<span class="pill flat">(deleted ${kind})</span>`;
  const label = kind === 'bias' ? biasLabel(it) : ideaLabel(it);
  return `<a class="small" href="${page}?${kind}=${encodeURIComponent(id)}" title="${esc(kind)}">${kind === 'bias' ? '◆' : '✎'} ${esc(label)}</a>`;
}
// The bias / idea selects used on the kill switch, level and trade forms.
// A link to a deleted bias or idea stays as a "(deleted …)" choice, so editing the item keeps it unless changed.
const deadOpt = (id, list, kind) => (id && !(list || []).some((x) => x.id === id) ? `<option value="${esc(id)}" selected>(deleted ${kind})</option>` : '');
const bookSelects = (k, biases, ideas) => `
      <label>For bias<select name="biasId"><option value="">—</option>${deadOpt(k.biasId, biases, 'bias')}${(biases || []).filter((b) => b.history?.length).map((b) => `<option value="${esc(b.id)}" ${b.id === k.biasId ? 'selected' : ''}>${esc(biasLabel(b))}</option>`).join('')}</select></label>
      <label class="wide">For idea<select name="ideaId"><option value="">—</option>${deadOpt(k.ideaId, ideas, 'idea')}${(ideas || []).map((i) => `<option value="${esc(i.id)}" ${i.id === k.ideaId ? 'selected' : ''}>${esc(ideaLabel(i))}</option>`).join('')}</select></label>`;
// ?bias=<id> and ?idea=<id> on a My Book list page.
function bookFilter(biases, ideas) {
  const q = new URLSearchParams(location.search), bias = q.get('bias'), idea = q.get('idea');
  const keep = (x) => (!bias || x.biasId === bias) && (!idea || x.ideaId === idea);
  const b = bias && (biases || []).find((x) => x.id === bias), i = idea && (ideas || []).find((x) => x.id === idea);
  const what = [bias ? `bias <b>${esc(b ? biasLabel(b) : '(deleted)')}</b>` : '', idea ? `idea <b>${esc(i ? ideaLabel(i) : '(deleted)')}</b>` : ''].filter(Boolean).join(' and ');
  return { active: !!(bias || idea), keep, note: what ? ` Showing ${what} · <a href="${location.pathname.split('/').pop()}">show all</a>` : '' };
}
function bookLinksHtml(field, id, book) {
  const c = linkCounts(field, id, book), q = `${field === 'biasId' ? 'bias' : 'idea'}=${encodeURIComponent(id)}`;
  const one = (n, page, word) => (n ? `<a href="${page}?${q}">${n} ${word}${n > 1 ? (word.endsWith('switch') ? 'es' : 's') : ''}</a>` : `<a class="faint" href="${page}?${q}&new=1">+ ${word}</a>`);
  const open = (book.trades || []).filter((t) => t[field] === id && isOpen(t)).map((t) => ({ t, r: liveR(t, livePx(t.instrument)) }));
  return `<div class="small">${one(c.ks, 'kill-switches.html', 'kill switch')} · ${one(c.lv, 'levels.html', 'level')} · ${one(c.tr, 'trades.html', 'trade')}${open.length ? ` · open now: ${open.map((x) => `${esc(x.t.instrument)} ${rHtml(x.r)}`).join(', ')}` : ''}</div>`;
}
const linkedCountText = (field, id, book) => { const c = linkCounts(field, id, book), n = c.ks + c.lv + c.tr;
  return n ? ` It has ${c.ks} kill switch(es), ${c.lv} level(s) and ${c.tr} trade(s) linked; they stay, marked as linked to a deleted item, and re-adding it later will not re-attach them.` : ''; };
async function loadBook() {
  const [ks, lv, tr] = await Promise.all([loadLive('killswitches', true), loadLive('levels', true), loadLive('trades', true), loadPrices().catch(() => null)]);
  return { killSwitches: ks?.killSwitches || [], levels: lv?.levels || [], trades: tr?.trades || [] };
}
const rHtml = (r) => (r == null ? '<span class="faint">—</span>' : `<span class="num ${r > 0.005 ? 'up' : r < -0.005 ? 'down' : 'muted'}">${r > 0.005 ? '+' : ''}${r.toFixed(2)}R</span>`);
const livePx = (instrument) => prices?.pairs?.[String(instrument || '').toUpperCase()]?.last ?? null;
// Words after a list title when the prices behind it are not live.
// True only for a live quote: no market-closed flag and a quote time. Anything else is the last price, not live.
const pxLive = () => !!prices && !prices.closed && !!prices.quoteTime;
const priceNote = () => (!prices ? ' · no prices' : prices.closed ? ' · at close' : !prices.quoteTime ? ' · not live' : '');
const rText = (r) => (r == null ? '—' : `${r > 0.005 ? '+' : ''}${r.toFixed(2)}R`);
const signedPct = (p) => `${p > 0 ? '+' : ''}${p.toFixed(2)}%`;
const nowLocal = () => { const d = new Date(); return `${ymd(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };   // local "YYYY-MM-DDTHH:mm", what datetime-local gives
const fmtDT = (s) => (String(s).length > 10 ? new Date(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : fmtDate(s));
// A link from data: only http(s), so a stored javascript: address never becomes a link.
const safeLink = (url, label) => (/^https?:\/\//i.test(url || '') ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)} ↗</a>` : esc(url || ''));

// ---------- trades (my trade journal: planned -> open -> closed; results in R, worked out, never stored) ----------
// data/trades.json: { setups?, tags?, trades: [{ id, instrument, group, direction, biasId, ideaId, biasDirection, biasDate, opened,
// entry, stop, target (planned), status, reason, levelIds, killSwitchId, setup, risk, session, plannedWeek, fillPrice, fillTime,
// manage[{date,text}], exit, exitTime, closed, followedPlan, wentRight, change, tag, afterChart, chart, notes }] }.
// Old trades have no status: tradeStatus() reads them as open or closed. biasDirection / biasDate are copied from the bias when the
// trade is logged (or re-linked), so Review knows which view it was taken under. Times are local "YYYY-MM-DDTHH:mm"; `closed` is the date of exitTime.
// Three panes: left list by stage, middle the trade (plan / fill / notes / close form), right links, used by, live price.
// The trade is in the hash (trades.html#<id>, #new); ?bias= / ?idea= filter the list, with &new=1 they prefill #new.
const TR_SESSIONS = [['', '—'], ['asia', 'Asia'], ['london', 'London'], ['ny', 'New York']];
const TR_GROUPS = [['planned', 'Planned'], ['open', 'Open'], ['closed', 'Closed'], ['skipped', 'Skipped / expired']];
const dtv = (s) => String(s || '').slice(0, 16);
render.trades = async (main) => {
  const [tradesData, biasesData, ideasData, book, index] = await Promise.all([loadLive('trades', true), loadLive('biases', true), loadLive('ideas', true), loadBook(), loadLive('scorecard-index', true)]);
  let data = tradesData || { trades: [] };
  const missing = !tradesData, biases = biasesData?.biases || [], ideas = ideasData?.ideas || [];
  const flt = bookFilter(biases, ideas), q = new URLSearchParams(location.search);
  const today = () => ymd();
  const setups = () => (data.setups?.length ? data.setups : TRADE_SETUPS), tags = () => (data.tags?.length ? data.tags : TRADE_TAGS);
  const instruments = [...new Set([...ALL_PAIRS, ...biases.map((b) => b.instrument)])];
  const px = (t) => livePx(t.instrument);
  const usedBook = () => ({ ...book, trades: data.trades, weeks: index?.weeks || [] });

  // ----- form values: one shape (strings, levelIds array) for the form, a failed save and the presets
  const rawOf = (t) => { const s = t.setup || '', known = setups().includes(s), n = (v) => v ?? '';
    return { biasId: t.biasId || '', ideaId: t.ideaId || '', instrument: n(t.instrument), group: t.group || 'pair', direction: t.direction || 'long', reason: n(t.reason),
      levelIds: t.levelIds || [], killSwitchId: t.killSwitchId || '', setupChoice: known ? s : s ? '__other' : '', setupOther: known ? '' : s, session: n(t.session),
      entry: n(t.entry), stop: n(t.stop), target: n(t.target), risk: n(t.risk), plannedWeek: n(t.plannedWeek), chart: n(t.chart), opened: n(t.opened),
      fillPrice: n(t.fillPrice), fillTime: dtv(t.fillTime), exit: n(t.exit), exitTime: dtv(t.exitTime), closedDate: n(t.closed),
      followedPlan: t.followedPlan === true ? 'yes' : t.followedPlan === false ? 'no' : '', wentRight: n(t.wentRight), change: n(t.change), tag: n(t.tag), afterChart: n(t.afterChart), notes: n(t.notes) }; };
  // ?bias= / ?idea= prefill a new trade (the "+ trade" links from Bias and Ideas arrive as ?bias=<id>&new=1 / ?idea=<id>&new=1).
  const preset = () => { const b = biases.find((x) => x.id === q.get('bias'));
    return { ...rawOf({}), plannedWeek: scMonday(), ideaId: q.get('idea') || '',
      ...(b ? { biasId: b.id, instrument: b.group === 'currency' ? '' : b.instrument, group: b.group === 'currency' ? 'pair' : b.group, direction: b.history?.[0]?.direction === 'bullish' ? 'long' : 'short' } : {}) }; };
  const readForm = (f) => { const fd = new FormData(f), o = {}; for (const k of new Set(fd.keys())) o[k] = String(fd.get(k)).trim(); o.levelIds = fd.getAll('levelIds'); return o; };

  // ----- left list: stage groups. Planned nearest to entry first; the others newest first.
  const when = (t) => String(t.closed || t.exitTime || t.fillTime || t.opened || t.plannedWeek || '');
  const grouped = () => {
    const all = data.trades.filter(flt.keep), by = (g) => all.filter((t) => tradeGroup(t) === g), newest = (a, b) => when(b).localeCompare(when(a));
    const near = (t) => { const d = distToEntry(t, px(t)); return d ? Math.abs(d.pct) : 1e9; };
    return { planned: by('planned').sort((a, b) => near(a) - near(b)), open: by('open').sort(newest), closed: by('closed').sort(newest), skipped: by('skipped').sort(newest) };
  };
  const dirPill = (t) => `<span class="pill ${t.direction === 'long' ? 'bull' : 'bear'}">${esc(t.direction)}</span>`;
  const weekPill = (t) => (pastWeek(t, today()) ? '<span class="pill warn" title="Its planned week has gone by. It stays Planned until I mark it Skipped or Expired.">past its week</span>' : '');
  const navItem = (t) => { const g = tradeGroup(t); let meta;
    if (g === 'planned') { const d = distToEntry(t, px(t)); meta = `${t.entry}${d ? ` · ${signedPct(d.pct)}` : ''}`; }
    else if (g === 'open') { const r = liveR(t, px(t)); meta = r == null ? 'no live price' : rText(r) + (pxLive() ? '' : ' · last price'); }
    else if (g === 'closed') meta = rText(tradeR(t).resultR);
    else meta = tradeStatus(t);
    return { id: t.id, label: t.instrument, meta, pill: `<span class="tr-pills">${dirPill(t)}${weekPill(t)}</span>` }; };
  const firstId = () => Object.values(grouped()).flat()[0]?.id || '';

  let item = hashItem(q.get('new') === '1' ? 'new' : ''), editing = false, sub = null, vals = null, msg = null, busy = false, noteDraft = '', lastNav = '';
  const guard = formGuard('form.tr-guard');
  const goTo = bookRoute({ guard, onItem: () => { item = hashItem(); editing = false; sub = null; vals = null; msg = null; noteDraft = ''; draw(); } });
  const current = () => (item === 'new' ? null : data.trades.find((t) => t.id === item));

  const navHtml = () => { const g = grouped(), cur = current(), live = (k) => (k === 'planned' || k === 'open' ? priceNote() : '');
    return bookNavHtml(TR_GROUPS.map(([k, title]) => ({ title: `${title}${live(k)}`, items: g[k].map(navItem) })), cur ? cur.id : '', { label: 'Trades', empty: missing ? 'No data yet' : data.trades.length ? 'None match this filter' : 'No trades yet' }); };

  // ----- right pane: the live price (with its age), what the trade is linked to
  const pxInner = (t) => {
    if (!prices) return priceAge();
    const p = px(t), st = tradeStatus(t);
    if (p == null) return `<p class="small faint">No price for ${esc(t.instrument)} here.</p><div>${priceAge()}</div>`;
    const d = st === 'planned' ? distToEntry(t, p) : null;
    const extra = d ? `<span class="small muted">to entry ${esc(t.entry)}</span>${pctHtml(d.pct)}` : st === 'open' ? `<span class="small muted">${pxLive() ? 'live' : 'last price'}</span>${rHtml(liveR(t, p))}` : '';
    return `<div class="lv-px"><span class="num lv-px-v">${pxFmt(t.instrument, p)}</span>${extra}</div><div>${priceAge()}</div>${asOfStamp(sd(priceDay(), 'coinbase'))}`;
  };
  const pxPanel = (t) => panel(prices && prices.quoteTime && !prices.closed ? 'Live price' : 'Last price', pxInner(t));
  const pxBox = (t) => `<div id="tr-price">${pxPanel(t)}</div>`;
  const linkedHtml = (t) => {
    const b = biases.find((x) => x.id === t.biasId), p = px(t), now = b?.history?.[0];
    const bias = !t.biasId ? '' : `${bookRef('bias', t.biasId, biases, 'bias.html')}${t.biasDirection ? ` <span class="small muted">at the time</span> <span class="pill ${BIAS_DIR[t.biasDirection] || 'flat'}">${esc(t.biasDirection)}</span>${t.biasDate ? ` <span class="small faint">${esc(fmtDate(t.biasDate))}</span>` : ''}` : ''}${againstBias(t) ? ' <span class="pill warn" title="Taken against the bias it is linked to">against bias</span>' : ''}${now && now.direction !== t.biasDirection ? ` <span class="small muted">now ${esc(now.direction)}</span>` : ''}`;
    const levels = (t.levelIds || []).map((id) => { const l = book.levels.find((x) => x.id === id);
      if (!l) return '<span class="pill flat">(deleted level)</span>';
      const d = p != null && l.instrument === t.instrument && Number(l.level) ? ((Number(l.level) / p - 1) * 100) : null;
      return `<a class="small" href="levels.html#${encodeURIComponent(l.id)}">${esc(l.instrument)} ${esc(l.level)}</a>${d == null ? '' : ` ${pctHtml(d)}`}`; }).join('<br>');
    const ks = !t.killSwitchId ? '' : (() => { const k = book.killSwitches.find((x) => x.id === t.killSwitchId);
      return k ? `<a class="small" href="kill-switches.html#${encodeURIComponent(k.id)}">${esc(k.currency || '—')} ${esc(k.kind)}</a> ${trigPill(k.status)}<div class="small muted">${esc(k.condition)}</div>` : '<span class="pill flat">(deleted kill switch)</span>'; })();
    const facts = bookFactsHtml([['Bias', bias], ['Levels', levels], ['Kill switch', ks], ['Idea', bookRef('idea', t.ideaId, ideas, 'ideas.html')]]);
    return panel('Linked', facts || '<p class="small faint">Nothing linked</p>');
  };

  // ----- middle pane
  const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const submitLabel = (text) => (busy ? 'Saving…' : text);
  const saveWhere = () => (localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)');
  // The levels picker: levels on the typed instrument first. Redrawn alone when the instrument changes, so the rest of the form keeps its focus.
  const levelsSelect = (v) => {
    const lvOpt = (l) => `<option value="${esc(l.id)}" ${v.levelIds.includes(l.id) ? 'selected' : ''}>${esc(l.instrument)} ${esc(l.level)} · ${esc(l.type)}</option>`;
    const instr = String(v.instrument).toUpperCase(), same = book.levels.filter((l) => instr && l.instrument === instr), other = book.levels.filter((l) => !same.includes(l));
    const deadLv = v.levelIds.filter((id) => !book.levels.some((l) => l.id === id)).map((id) => `<option value="${esc(id)}" selected>(deleted level)</option>`).join('');
    return `<select name="levelIds" multiple size="4">${same.length ? `<optgroup label="${esc(instr)}">${same.map(lvOpt).join('')}</optgroup>` : ''}${other.length ? `<optgroup label="Other levels">${other.map(lvOpt).join('')}</optgroup>` : ''}${deadLv}</select>`;
  };
  const form = (v) => {
    const cur = current(), isEdit = !!cur, st = isEdit ? tradeStatus(cur) : 'planned', legacyClosed = isEdit && st === 'closed' && !cur.exitTime;
    const ksOpt = (k) => `<option value="${esc(k.id)}" ${k.id === v.killSwitchId ? 'selected' : ''}>${esc(k.currency || '—')} ${esc(k.kind)} · ${esc(k.status)}</option>`;
    const deadKs = v.killSwitchId && !book.killSwitches.some((k) => k.id === v.killSwitchId) ? `<option value="${esc(v.killSwitchId)}" selected>(deleted kill switch)</option>` : '';
    const tagList = [...new Set([...tags(), ...(v.tag ? [v.tag] : [])])];
    const inp = (label, name, type = 'text', extra = '', cls = '') => `<label${cls ? ` class="${cls}"` : ''}>${label}<input ${type === 'number' ? 'type="number" step="any" ' : type === 'text' ? '' : `type="${type}" `}name="${name}" value="${esc(v[name])}"${extra ? ` ${extra}` : ''}></label>`;
    return `<form class="panel ks-form tr-guard" id="tr-form"><div class="panel-head"><h2>${isEdit ? `Edit trade · ${esc(cur.instrument)}` : 'Plan a trade'}</h2></div>
    <div class="form-grid">
      ${bookSelects(v, biases, ideas)}
      <label>Instrument<input name="instrument" list="tr-instr" value="${esc(v.instrument)}" placeholder="USDJPY, NVDA, Gold"><datalist id="tr-instr">${instruments.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></label>
      <label>Group<select name="group">${opts(BIAS_GROUPS, v.group)}</select></label>
      <label>Direction<select name="direction">${opts([['long', 'long'], ['short', 'short']], v.direction)}</select></label>
      <label class="full">Reason (why this trade)<textarea name="reason" rows="2" placeholder="What I expect and why: the level, the story, the trigger">${esc(v.reason)}</textarea></label>
      <label class="wide">Levels (same instrument first)${levelsSelect(v)}</label>
      <label class="wide">Kill switch<select name="killSwitchId"><option value="">—</option>${deadKs}${book.killSwitches.map(ksOpt).join('')}</select></label>
      <label>Setup<select name="setupChoice"><option value="">—</option>${setups().map((s) => `<option value="${esc(s)}" ${s === v.setupChoice ? 'selected' : ''}>${esc(s)}</option>`).join('')}<option value="__other" ${v.setupChoice === '__other' ? 'selected' : ''}>Other…</option></select></label>
      ${v.setupChoice === '__other' ? inp('Other setup', 'setupOther', 'text', 'placeholder="Name the setup"') : ''}
      <label>Session<select name="session">${opts(TR_SESSIONS, v.session)}</select></label>
      ${inp('Planned entry', 'entry', 'number')}${inp('Stop', 'stop', 'number')}${inp('Target', 'target', 'number', 'placeholder="optional"')}${inp('Risk (% of account)', 'risk', 'number', 'placeholder="optional"')}
      ${inp('Planned week (any day in it)', 'plannedWeek', 'date')}
      ${inp('Chart link', 'chart', 'text', 'placeholder="TradingView link, optional"', 'wide')}
      ${isEdit && !cur.fillTime && (st === 'open' || st === 'closed') ? inp('Opened', 'opened', 'date') : ''}
      ${st === 'open' || st === 'closed' ? `${inp('Fill price', 'fillPrice', 'number', 'placeholder="blank = planned entry"')}${inp('Fill time', 'fillTime', 'datetime-local')}` : ''}
      ${st === 'closed' ? `${inp('Exit price', 'exit', 'number')}${legacyClosed ? inp('Closed (date)', 'closedDate', 'date') : inp('Exit time', 'exitTime', 'datetime-local')}
        <label>Followed my plan<select name="followedPlan">${opts([['', '—'], ['yes', 'yes'], ['no', 'no']], v.followedPlan)}</select></label>
        <label>Tag<select name="tag"><option value="">—</option>${tagList.map((x) => `<option value="${esc(x)}" ${x === v.tag ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="full">What went right<textarea name="wentRight" rows="2">${esc(v.wentRight)}</textarea></label>
        <label class="full">What I would change<textarea name="change" rows="2">${esc(v.change)}</textarea></label>
        ${inp('After chart', 'afterChart', 'text', 'placeholder="TradingView link, optional"', 'wide')}` : ''}
      ${isEdit && cur.notes ? `<label class="full">Notes (old)<textarea name="notes" rows="2">${esc(v.notes)}</textarea></label>` : ''}
    </div>
    <div class="form-actions">
      <button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${submitLabel(saveWhere())}</button>
      <button type="button" class="btn" data-act="cancel">Cancel</button>
      <span class="small muted">R is worked out from the fill (or entry), stop and exit. Scaled out? Type the average exit.</span>
    </div></form>`;
  };
  const fillForm = (t) => { const v = vals || { fillPrice: t.entry, fillTime: nowLocal() };
    return `<form class="panel tr-sub tr-guard" id="tr-fill"><div class="panel-head"><h2>Filled</h2></div><div class="form-grid">
      <label>Fill price<input type="number" step="any" name="fillPrice" value="${esc(v.fillPrice)}"></label>
      <label class="wide">Fill time<input type="datetime-local" name="fillTime" value="${esc(v.fillTime)}"></label></div>
      <div class="form-actions"><button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${submitLabel('Mark filled')}</button><button type="button" class="btn" data-act="cancel">Cancel</button></div></form>`; };
  const closeForm = (t) => { const v = vals || { exit: '', exitTime: nowLocal(), followedPlan: '', wentRight: '', change: '', tag: '', afterChart: '' };
    return `<form class="panel tr-sub tr-guard" id="tr-close"><div class="panel-head"><h2>Close ${esc(t.instrument)}</h2></div><div class="form-grid">
      <label>Exit price<input type="number" step="any" name="exit" value="${esc(v.exit)}"></label>
      <label class="wide">Exit time<input type="datetime-local" name="exitTime" value="${esc(v.exitTime)}"></label>
      <label>Followed my plan<select name="followedPlan">${opts([['', '—'], ['yes', 'yes'], ['no', 'no']], v.followedPlan)}</select></label>
      <label class="wide">Tag<select name="tag"><option value="">—</option>${tags().map((x) => `<option value="${esc(x)}" ${x === v.tag ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="full">What went right<textarea name="wentRight" rows="2">${esc(v.wentRight)}</textarea></label>
      <label class="full">What I would change<textarea name="change" rows="2">${esc(v.change)}</textarea></label>
      <label class="full">After chart<input name="afterChart" value="${esc(v.afterChart)}" placeholder="TradingView link, optional"></label></div>
      <div class="form-actions"><button type="submit" class="btn primary"${busy ? ' disabled' : ''}>${submitLabel('Close trade')}</button><button type="button" class="btn" data-act="cancel">Cancel</button>
      <span class="small muted">R is worked out, never typed.</span></div></form>`; };

  const manageHtml = (t, canAdd) => { const m = t.manage || [];
    return `<h3 class="tr-h">Management notes</h3>${m.length ? `<ul class="list">${m.map((n) => `<li><span class="small muted nowrap">${esc(fmtDT(n.date))}</span><span class="grow">${esc(n.text)}</span></li>`).join('')}</ul>` : '<p class="small faint">No notes yet</p>'}
      ${canAdd ? `<form id="tr-note" class="form-actions"><input name="noteText" value="${esc(noteDraft)}" placeholder="Moved stop to break-even, scaled out…" style="flex:1;min-width:180px"><button type="submit" class="btn"${busy ? ' disabled' : ''}>Add note</button></form>` : ''}`; };
  const view = (t) => {
    const st = tradeStatus(t), r = tradeR(t), planned = st === 'planned', open = st === 'open', closed = st === 'closed';
    const has = (x) => x != null && x !== '';
    const btn = (act, label, cls = '', extra = '') => `<button type="button" class="btn ${cls}" data-act="${act}"${extra}${busy ? ' disabled' : ''}>${label}</button>`;
    const buttons = planned ? btn('fill', 'Filled', 'primary') + btn('skipped', 'Skipped') + btn('expired', 'Expired')
      : open ? btn('close', 'Close trade', 'primary') : closed ? '' : btn('planned', 'Back to planned');
    const rows = [['Entry', esc(t.entry)], ['Stop', esc(t.stop)], ['Target', has(t.target) ? `${esc(t.target)}${r.plannedR != null ? ` <span class="small muted">planned ${r.plannedR.toFixed(1)}R</span>` : ''}` : ''],
      ['Risk', has(t.risk) ? `${esc(t.risk)}% of account` : ''], ['Setup', esc(t.setup)], ['Session', esc(TR_SESSIONS.find(([k]) => k === t.session)?.[1] || '')],
      ['Week', t.plannedWeek ? `${esc(fmtDate(t.plannedWeek))} ${weekPill(t)}` : ''],
      ['Filled', has(t.fillPrice) ? `${esc(t.fillPrice)}${t.fillTime ? ` · ${esc(fmtDT(t.fillTime))}` : ''}` : (!t.fillTime && t.opened && (open || closed) ?`opened ${esc(fmtDate(t.opened))}` : '')],
      [pxLive() ? 'Live R' : 'R at last price', open ? `<span id="tr-live">${rHtml(liveR(t, px(t)))}</span>` : ''],
      ['Exit', closed ? `${esc(t.exit)}${t.exitTime ? ` · ${esc(fmtDT(t.exitTime))}` : t.closed ? ` · ${esc(fmtDate(t.closed))}` : ''}` : ''],
      ['Result', closed ? rHtml(r.resultR) : ''], ['Plan', closed && t.followedPlan != null ? (t.followedPlan ? 'followed' : 'not followed') : ''],
      ['Went right', esc(t.wentRight)], ['Change', esc(t.change)], ['Tag', t.tag ? `<span class="pill flat">${esc(t.tag)}</span>` : ''],
      ['After chart', t.afterChart ? safeLink(t.afterChart, 'chart') : ''], ['Chart', t.chart ? safeLink(t.chart, 'chart') : ''], ['Notes', esc(t.notes)],
      ['Added', t.created ? esc(fmtDate(t.created)) : ''], ['Edited', t.edited ? esc(fmtDate(t.edited)) : '']];
    return `<div class="bias-view"><header class="bias-head"><h2>${esc(t.instrument)}</h2>${dirPill(t)}<span class="pill flat">${esc(st)}</span></header>
      ${t.reason ? `<p class="bias-text">${esc(t.reason)}</p>` : ''}
      ${bookFactsHtml(rows)}
      ${open || closed || (t.manage || []).length ? manageHtml(t, open) : ''}
      ${sub === 'fill' && planned ? fillForm(t) : sub === 'close' && open ? closeForm(t) : ''}
      <div class="form-actions">${sub ? '' : buttons + btn('edit', 'Edit') + btn('delete', 'Delete', 'danger')}</div></div>`;
  };

  const draw = () => {
    // Pin the shown trade once: with no hash the first one is open, and every action acts on that one even after the price refresh reorders the list.
    if (!item) item = firstId();
    const cur = current();
    let mid;
    if (missing) mid = '<p class="empty">No data yet: could not load trades.json.</p>';
    else if (item === 'new') mid = form(vals || preset());
    else if (cur) mid = editing ? form(vals || rawOf(cur)) : view(cur);
    else if (item) mid = '<p>No trade with that name. <a href="#">Back to the list</a></p>';
    else mid = '<p class="empty">No trades yet.</p><a class="btn primary" href="#new">Plan a trade</a>';
    lastNav = navHtml();
    main.innerHTML = head('Trades', `My trade journal: plan it, mark it filled, manage it, close it with a review. Results in R: what the trade made, in units of what it risked.${flt.note}`,
        missing ? '' : '<a class="btn primary" href="#new">+ Plan a trade</a>') +
      bookPanesHtml({ nav: lastNav, mid: (!canSave() || msg?.auth ? connectPanel() : '') + bookMsgHtml(msg) + mid,
        side: missing || !cur ? '' : `<div id="tr-linked">${linkedHtml(cur)}</div>${bookUsedByHtml(usedBy('trade', cur.id, usedBook()))}${pxBox(cur)}` });
    if ($('form.tr-guard')) guard.arm(); else guard.clear();
  };

  // Each save re-reads the file, changes one thing and commits it (ghUpdate). Returns true when it saved; on a failure the form keeps its text.
  const run = async (change, label) => {
    if (!canSave()) { msg = { text: 'Connect GitHub first, or use local test mode.', bad: true, auth: true }; draw(); return false; }
    const f = $('form.tr-guard'); if (f && !vals) vals = readForm(f);
    busy = true; msg = null; draw();
    try { const res = await ghUpdate('trades', (d) => change(d || { trades: [] }), `Trade: ${label} (desk)`); data = res.data; msg = { text: savedText(res.commit) }; return true; }
    catch (e) { if (e.stale) { data = e.stale; vals = null; sub = null; } msg = { text: e.message, bad: true, auth: isAuthError(e) }; return false; }
    finally { busy = false; }
  };
  // A journal action: the patch is built from the freshly read trade (so nothing another device saved is overwritten), and only
  // when the trade is still at a stage the action starts from; else nothing is saved and the page redraws from the fresh file.
  const patchOne = (id, action, makePatch) => (d) => {
    const x = (d.trades || []).find((y) => y.id === id);
    if (!x || !actionAllowed(action, tradeStatus(x))) throw Object.assign(new Error('This trade changed elsewhere — reloaded.'), { stale: d });
    return { ...d, trades: d.trades.map((y) => (y.id === id ? { ...y, ...makePatch(y), edited: today() } : y)) };
  };
  const fail = (text) => { msg = { text, bad: true }; draw(); };
  // keep: a note leaves an open fill / close form and its typed text as they are.
  const act = async (action, makePatch, label, keep = false) => { const t = current(); if (!t || busy) return;
    if (await run(patchOne(t.id, action, makePatch), `${label} ${t.instrument}`)) { if (keep) noteDraft = ''; else { vals = null; sub = null; } } draw(); };

  const saveForm = async (f) => {
    if (busy) return;
    const v = readForm(f), isNew = item === 'new', old = isNew ? null : current(), id = isNew ? `t-${Date.now().toString(36)}` : item;
    vals = v;                                              // kept if a check below fails, so nothing typed is lost
    const instrument = v.instrument.toUpperCase(), n = (k) => (v[k] === '' || v[k] == null ? '' : Number(v[k]));
    if (!instrument || v.entry === '' || v.stop === '') return fail('Instrument, entry and stop are needed.');
    if (!Number.isFinite(n('entry')) || !Number.isFinite(n('stop')) || (v.target !== '' && !Number.isFinite(n('target'))) || (v.risk !== '' && !Number.isFinite(n('risk')))) return fail('Entry, stop, target and risk must be numbers.');
    const fields = { biasId: v.biasId || null, ideaId: v.ideaId || null, instrument, group: v.group, direction: v.direction, reason: v.reason, levelIds: v.levelIds, killSwitchId: v.killSwitchId || null,
      setup: setupValue(v.setupChoice, v.setupOther), session: v.session, entry: n('entry'), stop: n('stop'), target: n('target'), risk: v.risk === '' ? null : n('risk'),
      plannedWeek: v.plannedWeek ? weekMonday(v.plannedWeek) : '', chart: v.chart };
    if ('opened' in v) fields.opened = v.opened;
    if ('fillPrice' in v) { fields.fillPrice = v.fillPrice === '' ? null : Number(v.fillPrice); fields.fillTime = v.fillTime || null; }
    if ('exit' in v) {
      if (v.exit === '' || !Number.isFinite(Number(v.exit))) return fail('A closed trade needs its exit price.');
      const day = v.exitTime ? v.exitTime.slice(0, 10) : v.closedDate;
      if (!day) return fail('Add when the trade closed, so it lands in the right month.');
      Object.assign(fields, { exit: Number(v.exit), closed: day, followedPlan: v.followedPlan === 'yes' ? true : v.followedPlan === 'no' ? false : null, wentRight: v.wentRight, change: v.change, tag: v.tag, afterChart: v.afterChart });
      if (v.exitTime) fields.exitTime = v.exitTime;
    }
    if ('notes' in v) fields.notes = v.notes;
    // Snapshot of the bias's view, taken when the trade is logged or re-linked to another bias.
    const snap = (biasId, date) => { const h = biasViewAt(biases.find((x) => x.id === biasId), date); return h ? { biasDirection: h.direction, biasDate: h.date } : { biasDirection: null, biasDate: null }; };
    const ok = await run(isNew
      ? (d) => ({ ...d, trades: [{ id, ...fields, status: 'planned', opened: today(), created: today(), ...snap(fields.biasId, today()) }, ...(d.trades || [])] })
      : (d) => { if (!(d.trades || []).some((x) => x.id === id)) throw Object.assign(new Error('This trade was deleted elsewhere — reloaded.'), { stale: d });
        return { ...d, trades: (d.trades || []).map((x) => (x.id === id ? { ...x, ...fields, edited: today(), ...(old && old.biasId !== fields.biasId ? snap(fields.biasId, fields.opened || old.opened) : {}) } : x)) }; },
    isNew ? `plan ${instrument}` : `edit ${instrument}`);
    if (ok) { vals = null; editing = false; item = id; goTo(id); }
    draw();
  };
  const doFill = (f) => { const v = readForm(f), p = fillPatch(v.fillPrice, v.fillTime); vals = v;
    if (!p) return fail('Give the fill price and time.');
    return act('fill', () => ({ ...p, opened: p.fillTime.slice(0, 10) }), 'fill'); };
  const doClose = (f) => { const v = readForm(f), p = closePatch(v); vals = v;
    if (!p) return fail('Give the exit price and time.');
    return act('close', () => p, 'close'); };
  const doNote = (f) => { const t = current(), text = String(new FormData(f).get('noteText') || '').trim(), date = nowLocal(); noteDraft = text;
    if (!t || busy || !text) return;
    return act('note', (x) => ({ manage: addNote(x, text, date) }), 'note', true); };
  const remove = async () => {
    const t = current(); if (!t || busy) return;
    const n = usedBy('trade', t.id, usedBook()).length;
    if (!confirm(`Delete this ${t.instrument} ${t.direction} trade? This can't be undone from the desk.${n ? ` It is listed in ${n} week${n > 1 ? 's' : ''} of the scorecard.` : ''}`)) return;
    if (await run((d) => ({ ...d, trades: (d.trades || []).filter((x) => x.id !== t.id) }), `delete ${t.instrument}`)) { item = ''; editing = false; sub = null; vals = null; goTo(''); }
    draw();
  };

  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'edit') { if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return; guard.clear(); editing = true; sub = null; msg = null; vals = null; draw(); }
    else if (a === 'fill' || a === 'close') { if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return; guard.clear(); sub = a; msg = null; vals = null; draw(); }
    else if (a === 'cancel') {
      if (busy || (guard.dirty() && !confirm(LEAVE_TEXT))) return;
      guard.clear(); editing = false; sub = null; vals = null; msg = null;
      if (item === 'new') { item = ''; goTo(''); }
      draw();
    } else if (a === 'skipped' || a === 'expired' || a === 'planned') act(a, () => ({ status: a }), a === 'planned' ? 'back to planned' : `mark ${a}`);
    else if (a === 'delete') remove();
  });
  main.addEventListener('submit', (ev) => { ev.preventDefault(); const id = ev.target.id;
    if (id === 'tr-form') saveForm(ev.target); else if (id === 'tr-fill') doFill(ev.target); else if (id === 'tr-close') doClose(ev.target); else if (id === 'tr-note') doNote(ev.target); });
  main.addEventListener('input', (ev) => { if (ev.target.name === 'noteText') noteDraft = ev.target.value; });
  // Redraw the form where its choices depend on another field: a bias fills instrument, group and direction; the instrument orders the levels; Other opens a text box.
  main.addEventListener('change', (ev) => {
    const f = ev.target.closest('#tr-form'), name = ev.target.name; if (!f || !['biasId', 'instrument', 'setupChoice'].includes(name)) return;
    const patch = {};
    if (name === 'biasId') { const b = biases.find((x) => x.id === ev.target.value);
      if (b) { patch.instrument = b.group === 'currency' ? '' : b.instrument; patch.group = BIAS_GROUPS.some(([g]) => g === b.group) ? b.group : 'pair';
        const d = b.history?.[0]?.direction; if (d === 'bullish' || d === 'bearish') patch.direction = d === 'bullish' ? 'long' : 'short'; } }
    vals = { ...readForm(f), ...patch };
    // Typing an instrument only reorders the levels: swap that picker, keep the form (and the Save click) as is.
    const lv = name === 'instrument' && f.querySelector('select[name="levelIds"]');
    if (lv) lv.outerHTML = levelsSelect(vals); else f.outerHTML = form(vals);
  });
  draw();
  // Every minute: the left list, the right pane and the live R only. The middle pane (an open form) is never redrawn.
  setInterval(async () => {
    try { await loadPrices(); } catch { /* keep the last prices; their age shows */ }
    const nav = main.querySelector('.book-nav'), html = navHtml();
    if (nav && html !== lastNav) { const { scrollLeft, scrollTop } = nav; nav.outerHTML = html; lastNav = html; const n = main.querySelector('.book-nav'); n.scrollLeft = scrollLeft; n.scrollTop = scrollTop; }
    const cur = current(), box = $('#tr-price'), lk = $('#tr-linked'), live = $('#tr-live');
    if (cur && box) box.innerHTML = pxPanel(cur);
    if (cur && lk) lk.innerHTML = linkedHtml(cur);
    if (cur && live) live.innerHTML = rHtml(liveR(cur, px(cur)));
  }, 60000);
};

// ---------- positioning (how capital is positioned in my currencies, pairs and ideas) ----------
// Read-only. scripts/desk-positioning.mjs writes data/positioning.json in CI from CFTC COT (TFF for FX and
// financials, disaggregated for commodities) and Japan's MoF weekly flows. Every number is an index: where a
// group's net sits in its own three-year range. Tags follow fixed rules shown at the foot of the page, so the
// page reports positioning and never makes a call.
const POS_TAG = {
  'crowded-long': ['crowded long', 'warn'], 'crowded-short': ['crowded short', 'warn'],
  'unwinding-long': ['longs unwinding', 'bear'], 'unwinding-short': ['shorts covering', 'bull'],
  'building-long': ['building long', 'bull'], 'building-short': ['building short', 'bear'], neutral: ['no extreme', 'flat'],
};
// Words in an idea that point at a market on this page. Uranium has no CFTC futures, so it is named, not matched.
const POS_IDEA_MARKETS = [
  [/\bgold\b|xau|precious/i, ['GOLD']], [/silver|xag/i, ['SILVER']], [/copper/i, ['COPPER']], [/platinum/i, ['PLATINUM']],
  [/\boil\b|crude|\bwti\b|brent|opec/i, ['WTI', 'BRENT']], [/natural gas|nat ?gas|\blng\b/i, ['NATGAS']],
  [/nasdaq|\bndx\b|\bnq\b|nvidia|nvda|semis|\bsmh\b|\bsox\b|\bai\b|tech/i, ['NDX']], [/s&p|\bspx\b|\bes\b|equities|stocks/i, ['SPX']],
  [/\bvix\b|volatility/i, ['VIX']], [/treasur|\b10y\b|10-year|yields?\b/i, ['UST10']], [/\b2y\b|2-year/i, ['UST2']],
];
const POS_NO_MARKET = [[/uranium|\bura\b|urnm|cameco|\bccj\b/i, 'Uranium: no regulated futures positioning is published.']];
const POS_CCY_WORDS = [[/dollar|greenback|\bdxy\b/i, 'USD'], [/\byen\b/i, 'JPY'], [/\beuro\b/i, 'EUR'], [/sterling|\bpound\b/i, 'GBP'], [/\bfranc\b/i, 'CHF'], [/loonie/i, 'CAD'], [/aussie/i, 'AUD'], [/\bkiwi\b/i, 'NZD']];

function posLinks(idea) {
  const text = [idea.text, ...(idea.research?.instruments || [])].join(' \n ');
  const markets = new Set(), ccys = new Set(), pairs = new Set(), none = [];
  for (const [re, keys] of POS_IDEA_MARKETS) if (re.test(text)) keys.forEach((k) => markets.add(k));
  for (const [re, msg] of POS_NO_MARKET) if (re.test(text)) none.push(msg);
  for (const [re, c] of POS_CCY_WORDS) if (re.test(text)) ccys.add(c);
  for (const m of text.matchAll(/\b(USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD)(USD|EUR|GBP|JPY|CHF|CAD|AUD|NZD)?\b/g)) {
    ccys.add(m[1]); if (m[2]) { ccys.add(m[2]); pairs.add(m[1] + m[2]); }
  }
  return { markets: [...markets], ccys: [...ccys], pairs: [...pairs], none };
}

// ---- shared positioning visuals (Positioning, Scorecard, Ideas) ----
const posGrp = (x, role) => x?.groups?.find((g) => g.role === role) || null;
// Tags read the 3-year index, not the sign of the position: "crowded long" means the most long (or least short) in
// three years. When the actual net sits on the other side, say so, so the label is never read as the position itself.
const posTagPill = (t, net) => {
  if (!t || !POS_TAG[t]) return '';
  const against = (t === 'crowded-long' && net < 0) ? ' · still net short' : (t === 'crowded-short' && net > 0) ? ' · still net long' : '';
  return `<span class="pill ${POS_TAG[t][1]}" title="3-year index ${against ? 'extreme; the position itself is on the other side' : 'extreme'}">${POS_TAG[t][0]}${against}</span>`;
};
const POS_ROLE = { slow: { shape: 'circle', color: 'var(--pos-slow)' }, fast: { shape: 'diamond', color: 'var(--pos-fast)' } };
// Who is slow and who is fast differs by report: TFF has asset managers, commodities only managed money (fast).
const posPair = (x) => [posGrp(x, 'slow'), posGrp(x, 'fast')].filter(Boolean);
const posMarker = (role, x, y, r, attrs = '') => (POS_ROLE[role].shape === 'circle'
  ? `<circle cx="${x}" cy="${y}" r="${r}" ${attrs}/>`
  : `<rect x="${x - r * 0.8}" y="${y - r * 0.8}" width="${r * 1.6}" height="${r * 1.6}" transform="rotate(45 ${x} ${y})" ${attrs}/>`);

// Gauge: where each group sits in its 3-year range today (solid marker) and 4 weeks ago (hollow), with the move between.
// The two ends are the crowded zones.
function posGauge(x, { compact = false } = {}) {
  const groups = posPair(x);
  if (!groups.length) return '<span class="faint small">no positioning data</span>';
  const W = 300, L = 12, R = 288, X = (v) => L + ((R - L) * v) / 100, ty = compact ? 20 : 24, H = compact ? 34 : 50;
  const lbl = [];
  const body = groups.map((g) => {
    const c = POS_ROLE[g.role].color, now = X(g.index);
    const was = g.index4w == null ? null : X(g.index4w);
    const trail = was != null && Math.abs(now - was) > 3
      ? `<line x1="${was}" y1="${ty}" x2="${now}" y2="${ty}" stroke="${c}" stroke-width="2.5" stroke-opacity="0.45" stroke-linecap="round"/>${posMarker(g.role, was, ty, 4, `fill="var(--panel)" stroke="${c}" stroke-opacity="0.6" stroke-width="1.5"`)}` : '';
    lbl.push({ x: now, v: g.index, c });
    return trail + posMarker(g.role, now, ty, 6, `fill="${c}" stroke="var(--bg)" stroke-width="1.5"`);
  }).join('');
  // Number labels above the markers; nudge apart when the two sit close together.
  lbl.sort((a, b) => a.x - b.x);
  if (lbl.length === 2 && lbl[1].x - lbl[0].x < 22) { lbl[0].x -= 11; lbl[1].x += 11; }
  const labels = lbl.map((l) => `<text x="${Math.min(R, Math.max(L, l.x))}" y="${ty - 10}" text-anchor="middle" class="g-num" fill="${l.c}">${l.v}</text>`).join('');
  const scale = compact ? '' : `<text x="${L}" y="${H - 3}" class="g-axis">0 short</text><text x="${X(20)}" y="${H - 3}" text-anchor="middle" class="g-axis">20</text>
    <text x="${X(50)}" y="${H - 3}" text-anchor="middle" class="g-axis">3-year range</text><text x="${X(80)}" y="${H - 3}" text-anchor="middle" class="g-axis">80</text><text x="${R}" y="${H - 3}" text-anchor="end" class="g-axis">long 100</text>`;
  const title = groups.map((g) => `${g.name} ${g.index}${g.index4w != null ? ` (4 weeks ago ${g.index4w})` : ''}`).join('; ');
  return `<svg class="pos-gauge" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
    <rect x="${L}" y="${ty - 4}" width="${R - L}" height="8" rx="4" fill="var(--panel-2)" stroke="var(--line)"/>
    <rect x="${L}" y="${ty - 4}" width="${X(20) - L}" height="8" rx="4" fill="var(--warn-bg)"/><rect x="${X(80)}" y="${ty - 4}" width="${R - X(80)}" height="8" rx="4" fill="var(--warn-bg)"/>
    <line x1="${X(50)}" x2="${X(50)}" y1="${ty - 6}" y2="${ty + 6}" stroke="var(--faint)"/>${body}${labels}${scale}</svg>`;
}

// 26-week trend of each group's index, crowded zones shaded.
function posTrend(x) {
  const groups = posPair(x).filter((g) => (g.spark || []).length > 1);
  if (!groups.length) return '';
  const W = 300, H = 74, T = 6, B = 62, Y = (v) => B - ((B - T) * v) / 100;
  const lines = groups.map((g) => {
    const n = g.spark.length, X = (i) => 4 + ((W - 8) * i) / (n - 1);
    const pts = g.spark.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    return `<polyline fill="none" stroke="${POS_ROLE[g.role].color}" stroke-width="2" stroke-linejoin="round" points="${pts}"/>${posMarker(g.role, X(n - 1), Y(g.spark[n - 1]), 4, `fill="${POS_ROLE[g.role].color}"`)}`;
  }).join('');
  return `<svg class="pos-trend" viewBox="0 0 ${W} ${H}" role="img" aria-label="Positioning index over the last 26 weeks"><title>Last 26 weeks</title>
    <rect x="0" y="${Y(100)}" width="${W}" height="${Y(80) - Y(100)}" fill="var(--warn-bg)"/><rect x="0" y="${Y(20)}" width="${W}" height="${Y(0) - Y(20)}" fill="var(--warn-bg)"/>
    <line x1="0" x2="${W}" y1="${Y(50)}" y2="${Y(50)}" stroke="var(--line)" stroke-dasharray="3 3"/>${lines}
    <text x="2" y="${H - 1}" class="g-axis">26 weeks ago</text><text x="${W - 2}" y="${H - 1}" text-anchor="end" class="g-axis">now</text></svg>`;
}
const posLegend = (x) => posPair(x).map((g) => `<span class="pos-key"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">${posMarker(g.role, 6, 6, 4.5, `fill="${POS_ROLE[g.role].color}"`)}</svg>${esc(g.name)} <b class="num">${g.index}</b> ${posTagPill(g.tag, g.net)}</span>`).join('');
const posSqueeze = (x) => (x?.squeeze ? `<div class="small warn-t">Squeeze risk: ${esc(x.squeeze)}</div>` : '');
// Futures only vs futures + options (CFTC combined report, options delta-adjusted), per conviction group.
// Outline bar = futures-only net, solid bar = combined net, both from the zero line. Right: options gap (combined
// minus futures) as a number and its last 12 weeks. Scale is per card, so compare bar lengths within one card only.
function posOptions(x) {
  const o = x?.options, gs = (o?.groups || []).filter((g) => POS_ROLE[g.role]);
  if (!gs.length) return '';
  const bn = x.unit === 'USD bn';
  const fmt = (v) => { const a = Math.abs(v), s = v > 0 ? '+' : v < 0 ? '−' : ''; return bn ? `${s}$${a.toFixed(1)}bn` : `${s}${a >= 1000 ? (a / 1000).toFixed(a >= 1e5 ? 0 : 1) + 'k' : a}`; };
  const W = 300, L = 14, R = 214, M = (L + R) / 2, rh = 22;
  const max = Math.max(...gs.flatMap((g) => [Math.abs(g.fut), Math.abs(g.comb)]), 1e-9);
  const X = (v) => M + (v / max) * (M - L);
  const rows = gs.map((g, i) => {
    const c = POS_ROLE[g.role].color, y = 4 + i * rh;
    const bar = (v, yy, solid) => `<rect x="${Math.min(M, X(v))}" y="${yy}" width="${Math.max(Math.abs(X(v) - M), 1.5)}" height="6" rx="1.5" ${solid ? `fill="${c}"` : `fill="none" stroke="${c}" stroke-width="1.2"`}/>`;
    const sp = g.gapSpark || [], sm = Math.max(...sp.map(Math.abs), 1e-9), sx = (k) => 262 + (36 * k) / Math.max(sp.length - 1, 1), sy = (v) => y + 13 - (v / sm) * 6;
    const spark = sp.length > 1 ? `<line x1="262" x2="298" y1="${y + 13}" y2="${y + 13}" stroke="var(--line)"/><polyline fill="none" stroke="${c}" stroke-width="1.3" points="${sp.map((v, k) => `${sx(k).toFixed(1)},${sy(v).toFixed(1)}`).join(' ')}"/>` : '';
    return `${posMarker(g.role, 6, y + 7, 4, `fill="${c}"`)}${bar(g.fut, y, false)}${bar(g.comb, y + 8, true)}
      <text x="258" y="${y + 11}" text-anchor="end" class="g-num" fill="${c}">${fmt(g.gap)}</text>${spark}`;
  }).join('');
  const H = 4 + gs.length * rh + 10;
  const title = gs.map((g) => `${g.name}: futures ${fmt(g.fut)}, with options ${fmt(g.comb)}, options ${fmt(g.gap)}`).join('; ');
  // Plain-words read of what options do to each group's position.
  const read = gs.map((g) => {
    const w = !g.gap ? 'no options exposure' : Math.sign(g.comb) !== Math.sign(g.fut) && g.fut ? 'options flip the side' : Math.abs(g.comb) > Math.abs(g.fut) ? 'options add to the position' : 'options trim the position';
    return `${g.name}: ${w}`;
  }).join(' · ');
  return `<div class="pos-opt"><div class="small faint">Futures vs futures + options · ${bn ? 'USD bn' : 'contracts'} · ${esc(fmtDate(o.date))}</div>
    <svg class="pos-gauge" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
    <line x1="${M}" x2="${M}" y1="2" y2="${H - 10}" stroke="var(--faint)"/>${rows}
    <text x="${L}" y="${H - 1}" class="g-axis">short</text><text x="${M}" y="${H - 1}" text-anchor="middle" class="g-axis">0</text><text x="${R}" y="${H - 1}" text-anchor="end" class="g-axis">long</text>
    <text x="280" y="${H - 1}" text-anchor="middle" class="g-axis">gap, 12 wk</text></svg>
    <div class="small faint">${esc(read)}</div></div>`;
}

// One card per currency or market: name, gauge, trend, legend.
const posCard = (title, x, sub = '') => `<div class="pos-card"><div class="pos-card-head"><b>${title}</b>${sub ? ` <span class="small faint">${sub}</span>` : ''}</div>
  ${posGauge(x)}${posTrend(x)}<div class="pos-legend">${posLegend(x)}</div>${posSqueeze(x)}</div>`;

// Pair read: base against quote, for one trader group. Positive gap = that group is longer the base than the quote.
const posPairRead = (C, pair, role) => {
  const b = posGrp(C[pair.slice(0, 3)], role), q = posGrp(C[pair.slice(3)], role);
  return b && q ? { b, q, gap: b.index - q.index } : null;
};
// Crowded my way: the group already sits at an extreme in my direction on either leg. Against me: the opposite.
function posPairVerdict(C, pair, dir) {
  const s = dir === 'LONG' ? 1 : -1, out = [];
  for (const role of ['slow', 'fast']) {
    const r = posPairRead(C, pair, role); if (!r) continue;
    const name = role === 'slow' ? 'asset managers' : 'leveraged funds';
    const mine = (s > 0 ? r.b.index >= 80 || r.q.index <= 20 : r.b.index <= 20 || r.q.index >= 80);
    const against = (s > 0 ? r.b.index <= 20 || r.q.index >= 80 : r.b.index >= 80 || r.q.index <= 20);
    if (mine) out.push(`<span class="pill warn">${name} crowded my way</span>`);
    else if (against) out.push(`<span class="pill flat">${name} positioned against me</span>`);
  }
  return out.join(' ') || '<span class="pill flat">no extreme either side</span>';
}
// Same rule as a yes/no per pair: any group crowded my way, any group positioned against me.
function posPairState(C, pair, dir) {
  const s = dir === 'LONG' ? 1 : -1; let mine = false, against = false;
  for (const role of ['slow', 'fast']) {
    const r = posPairRead(C, pair, role); if (!r) continue;
    if (s > 0 ? r.b.index >= 80 || r.q.index <= 20 : r.b.index <= 20 || r.q.index >= 80) mine = true;
    else if (s > 0 ? r.b.index <= 20 || r.q.index >= 80 : r.b.index >= 80 || r.q.index <= 20) against = true;
  }
  return { mine, against };
}
// Pair as a tug of war: base leg's index against the quote leg's, per group. Bar runs from the centre toward the
// leg that group favours.
function posPairBar(C, pair) {
  const rows = ['slow', 'fast'].map((role) => ({ role, r: posPairRead(C, pair, role) })).filter((x) => x.r);
  if (!rows.length) return '';
  const W = 160, M = W / 2, rh = 11;
  const bars = rows.map(({ role, r }, i) => {
    const w = (Math.abs(r.gap) / 100) * (M - 4), y = 2 + i * (rh + 3), c = POS_ROLE[role].color;
    return `<rect x="${r.gap >= 0 ? M : M - w}" y="${y}" width="${Math.max(w, 1.5)}" height="${rh}" rx="2" fill="${c}" fill-opacity="0.85"/>`;
  }).join('');
  const h = rows.length * (rh + 3) + 1;
  const t = rows.map(({ role, r }) => `${role === 'slow' ? 'Asset managers' : 'Leveraged funds'}: ${pair.slice(0, 3)} ${r.b.index} vs ${pair.slice(3)} ${r.q.index}`).join('; ');
  return `<svg class="pos-pairbar" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(t)}"><title>${esc(t)}</title>
    <line x1="${M}" x2="${M}" y1="0" y2="${h}" stroke="var(--faint)"/>${bars}</svg>`;
}
// The markets and currencies an idea touches, as positioning cards. Shared by the Positioning and Ideas pages.
function posIdeaCards(pos, idea) {
  const C = pos.currencies || {}, M = Object.fromEntries((pos.markets || []).map((m) => [m.key, m]));
  const L = posLinks(idea);
  const cards = [
    ...L.markets.map((k) => M[k]).filter(Boolean).map((m) => posCard(esc(m.label), m, esc(m.group))),
    ...L.ccys.filter((c) => C[c]).map((c) => posCard(`<span class="ccy">${c}</span>`, C[c], C[c].derived ? 'derived' : '')),
  ];
  const pairs = L.pairs.filter((p) => posPairRead(C, p, 'slow')).map((p) => `<div class="pos-pairline"><b>${p}</b> ${posPairBar(C, p)} <span class="small faint">right of the line: favours ${p.slice(0, 3)}</span></div>`).join('');
  const none = L.none.map((n) => `<p class="small faint">${esc(n)}</p>`).join('');
  if (!cards.length && !pairs && !none) return '<p class="small faint">No market or currency on the Positioning page matches this idea\'s words. Name the market or currency in the idea to link it.</p>';
  return `${cards.length ? `<div class="pos-grid">${cards.join('')}</div>` : ''}${pairs}${none}`;
}

// Does positioning agree with "crowded my way" for a currency call? +1 = I see it underpriced (bullish), -1 = overpriced.
function posCrowdedMyWay(x, callSign) {
  if (!x || !callSign) return null;
  const hits = posPair(x).filter((g) => (callSign > 0 ? g.index >= 80 : g.index <= 20));
  return { yes: hits.length > 0, why: hits.map((g) => `${g.name} ${g.index}`).join(', ') };
}

render.positioning = async (main) => {
  const [pos, ideas, index] = await Promise.all([loadLive('positioning', true), loadLive('ideas', true), loadLive('scorecard-index', true)]);
  if (!pos) { main.innerHTML = head('Positioning', '') + '<section class="panel"><div class="empty">No positioning file yet. It is written by <code>scripts/desk-positioning.mjs</code> in the daily CI run.</div></section>'; return; }
  const C = pos.currencies || {};
  const grp = posGrp;
  const ageDays = Math.round((Date.now() - Date.parse(pos.cotDate + 'T12:00:00Z')) / 864e5);

  const sqz = posSqueeze;
  const pairRead = (pair, role) => posPairRead(C, pair, role);
  const pairVerdict = (pair, dir) => posPairVerdict(C, pair, dir);
  const gapCell = (r) => (!r ? '<td class="faint">—</td>' : `<td class="nowrap num ${r.gap >= 40 ? 'up' : r.gap <= -40 ? 'down' : 'muted'}">${sign(r.gap)}<div class="small faint">${r.b.index} vs ${r.q.index}</div></td>`);

  // ---- my pairs ----
  const week = (index?.weeks || []).find((w) => (w.pairs || []).length);
  const myPairs = week?.pairs || [];
  const pairsPanel = panel(week ? `My pairs, week of ${fmtDate(week.monday)}` : 'My pairs', myPairs.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Pair</th><th>Base vs quote</th><th>Asset managers</th><th>Leveraged funds</th><th>Against my direction</th></tr></thead>
      <tbody>${myPairs.map((p) => `<tr><td class="nowrap"><b>${esc(p.pair)}</b> <span class="pill ${p.dir === 'LONG' ? 'bull' : 'bear'}">${esc(p.dir)}</span></td><td>${posPairBar(C, p.pair)}</td>
        ${gapCell(pairRead(p.pair, 'slow'))}${gapCell(pairRead(p.pair, 'fast'))}<td>${pairVerdict(p.pair, p.dir)}${sqz(C[p.pair.slice(0, 3)])}${sqz(C[p.pair.slice(3)])}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="empty">No pairs confirmed on a scorecard yet. Once a week has pairs, they show here against positioning. All 28 pairs are below.</div>',
    { href: 'scorecard.html', label: 'Scorecard' });

  // ---- currencies: one card each, longest asset-manager positioning first ----
  const ccyRows = CCYS.filter((c) => C[c]).sort((a, b) => (grp(C[b], 'slow')?.index ?? 0) - (grp(C[a], 'slow')?.index ?? 0));
  const dealerLine = (x) => { const d = grp(x, 'hedging'); return d ? `<div class="small faint">Dealers ${d.index} (hedging, not a view)</div>` : ''; };
  const ccyPanel = panel('Currencies', `<div class="pos-grid">${ccyRows.map((c) => posCard(`<span class="ccy">${c}</span>`, C[c], C[c].derived ? 'derived from the seven' : '').replace(/<\/div>$/, `${dealerLine(C[c])}${posOptions(C[c])}</div>`)).join('')}</div>
    <p class="small faint">● asset managers (slow, real money) · ◆ leveraged funds (fast money). Hollow marker: 4 weeks ago. Shaded ends: crowded. Futures vs futures + options: outline bar is the futures-only net, solid bar adds options (CFTC combined report, delta-adjusted); the number is the gap, i.e. the options book. USD has no futures contract of its own in the COT data: its line is the dollar side of the seven currency futures, converted to dollars at each week's close.</p>`, null, '', pos.cotDate);

  // ---- JPY flows: diverging bars, last 4 weeks, coloured by what they do to the yen ----
  const jf = pos.jpyFlows;
  const jpyBars = () => {
    const max = Math.max(...jf.lines.map((l) => Math.abs(l.sum4w)), 1), W = 300, M = W / 2;
    return jf.lines.map((l) => {
      const effect = Math.sign(l.sum4w) * l.jpy, w = (Math.abs(l.sum4w) / max) * (M - 10);
      const col = effect > 0 ? 'var(--bull)' : effect < 0 ? 'var(--bear)' : 'var(--flat)';
      return `<div class="jpy-row"><div class="small">${esc(l.label)} <span class="faint">· week ${sign(l.week)}</span></div>
        <svg viewBox="0 0 ${W} 18" class="jpy-bar" role="img" aria-label="${esc(l.label)}: ${sign(l.sum4w)} bn over 4 weeks"><line x1="${M}" x2="${M}" y1="0" y2="18" stroke="var(--faint)"/>
        <rect x="${l.sum4w >= 0 ? M : M - w}" y="3" width="${Math.max(w, 1.5)}" height="12" rx="2" fill="${col}"/>
        <text x="${l.sum4w >= 0 ? M - 4 : M + 4}" y="13" text-anchor="${l.sum4w >= 0 ? 'end' : 'start'}" class="g-num" fill="var(--muted)">${sign(l.sum4w)}</text></svg>
        <span class="pill ${effect > 0 ? 'bull' : effect < 0 ? 'bear' : 'flat'}">${effect > 0 ? 'JPY inflow' : effect < 0 ? 'JPY outflow' : 'flat'}</span> <span class="small faint">4-week total sits at ${l.index} of its 3-year range</span></div>`;
    }).join('');
  };
  const jpyPanel = !jf ? '' : panel(`JPY: Japan's real-money flows, 4 weeks to ${fmtDate(jf.weekEnding)}`, `${jpyBars()}
    <p class="small faint">${esc(jf.source)}. ${esc(jf.unit)}. Bars left of the line are net selling, right net buying. Published Thursdays. Japanese buying abroad sells yen unless hedged; foreigners buying Japan buys yen unless hedged.</p>`, null, '', sd(jf.weekEnding, 'mof'));

  // ---- ideas: a card per linked market and currency ----
  const openIdeas = (ideas?.ideas || []).filter((i) => i.status !== 'dropped').sort((a, b) => (a.date < b.date ? 1 : -1));
  const ideaBlock = (i) => `<details class="research pos-idea" open><summary>${esc(i.title || i.text.split('\n')[0].slice(0, 110))} <span class="faint small">${esc(fmtDate(i.date))} · ${esc(i.status)}</span></summary>${posIdeaCards(pos, i)}</details>`;
  const ideasPanel = panel('My ideas', openIdeas.map(ideaBlock).join('') || '<div class="empty">No open ideas.</div>', { href: 'ideas.html', label: 'Ideas' }, '', openIdeas.length ? sd(pos.cotDate, 'cftc') : null);

  // ---- all pairs: tug-of-war bars ----
  const allPairs = ALL_PAIRS.map((p) => ({ p, s: pairRead(p, 'slow'), f: pairRead(p, 'fast') })).filter((r) => r.s).sort((a, b) => Math.abs(b.s.gap) - Math.abs(a.s.gap));
  const allPanel = panel('All 28 pairs', `<details class="research"><summary>Sorted by how far apart asset managers are on the two legs. Bar right of the line: that group favours the base currency.</summary><div class="table-wrap"><table>
      <thead><tr><th>Pair</th><th>Base vs quote</th><th>Asset managers</th><th>Leveraged funds</th><th>Squeeze risk on a leg</th></tr></thead>
      <tbody>${allPairs.map((r) => `<tr><td><b>${r.p}</b></td><td>${posPairBar(C, r.p)}</td>${gapCell(r.s)}${gapCell(r.f)}<td class="small">${[r.p.slice(0, 3), r.p.slice(3)].filter((c) => C[c]?.squeeze).map((c) => `${c}: ${esc(C[c].squeeze)}`).join('<br>') || '<span class="faint">none</span>'}</td></tr>`).join('')}</tbody></table></div></details>`, null, '', pos.cotDate);

  // ---- all markets: cards grouped by kind ----
  const kinds = [...new Set((pos.markets || []).map((m) => m.group))];
  const marketsPanel = panel('Markets', kinds.map((k) => `<div class="small muted pos-kind">${esc(k)}</div><div class="pos-grid">${(pos.markets || []).filter((m) => m.group === k).map((m) => posCard(esc(m.label), m, m.report === 'disagg' ? 'managed money only: commodities have no asset-manager split' : '').replace(/<\/div>$/, `${posOptions(m)}</div>`)).join('')}</div>`).join(''), null, '', (pos.markets || []).map((m) => sd(m.date, 'cftc')));

  main.innerHTML = head('Positioning', `How capital is positioned in my currencies, my pairs and the markets my ideas touch. CFTC report of ${esc(fmtDate(pos.cotDate))} (Tuesday snapshot, released the Friday after). Each number is where that group's net position sits in its own ${pos.lookbackYears}-year range: 0 is the shortest it has been, 100 the longest.`,
      `<span class="pill ${ageDays > 11 ? 'warn' : 'flat'}">COT ${ageDays} days old</span>`) +
    ((pos.warns || []).length ? `<div class="note small">Data warnings: ${pos.warns.map(esc).join(' · ')}</div>` : '') +
    panel('Crowded markets', crowdedStrip(pos), null, '', sd(pos.cotDate, 'cftc')) +
    foldExtra(pairsPanel + ccyPanel + ideasPanel + jpyPanel + allPanel + marketsPanel +
    `<section class="panel"><div class="panel-head"><h2>How to read it</h2></div><ul class="small muted">
      <li><b>Crowded</b>: index 80 or higher (long) or 20 or lower (short). Crowded is not a signal on its own: extremes can last months.</li>
      <li><b>Longs unwinding / shorts covering</b>: was at an extreme in the last 8 weeks and has come back 15+ points. This is when crowding starts to move price.</li>
      <li><b>Building</b>: moved 20+ points in 4 weeks without reaching an extreme: fresh positioning.</li>
      <li><b>Squeeze risk</b>: fast money at one extreme (25 or lower, or 75 or higher) while real money sits at the other.</li>
      <li><b>Hedging groups</b> (dealers, producers, swap dealers) take the other side of flow by obligation. Their extremes mark size, not a crowd, so they carry no tag.</li>
      <li>For commodities the disaggregated report is used; for currencies and financials the TFF report. Legacy "commercials" are never used for currencies: they mix dealer hedging with real money.</li>
      <li><b>Futures vs futures + options</b>: the CFTC combined report adds options, delta-adjusted, to the same groups. The gap is how much of a group's view sits in options. Indexes, tags and squeeze flags stay on futures only.</li>
      <li>Not here: CME daily open interest (CME blocks automated access) and retail sentiment (no open source found).</li>
    </ul></section>`, 7);
};

// ---------- shared charts ----------
// Line chart for [[date, value], ...]. extra: more series drawn on the same scale. hlines: reference lines.
function lineSvg(data, { w = 300, h = 90, color = 'var(--accent)', extra = [], hlines = [], bands = [], min = null, max = null, label = '' } = {}) {
  const all = [data, ...extra.map((e) => e.data)].flat().map((x) => x[1]).filter((v) => v != null && Number.isFinite(v));
  if (all.length < 2) return '<span class="faint small">no data</span>';
  const lo = min ?? Math.min(...all, ...hlines.map((l) => l.v)), hi = max ?? Math.max(...all, ...hlines.map((l) => l.v));
  const axis = h >= 50, pad = (hi - lo) * 0.08 || 1, L = lo - pad, U = hi + pad, T = 4, B = axis ? h - 12 : h - 3;
  const n = Math.max(data.length, ...extra.map((e) => e.offset ? e.offset + e.data.length : e.data.length));
  const Y = (v) => B - ((v - L) / (U - L)) * (B - T), X = (i) => 2 + ((w - 4) * i) / Math.max(1, n - 1);
  const path = (d, off = 0) => d.map((p, i) => (p[1] == null ? null : `${X(i + off).toFixed(1)},${Y(p[1]).toFixed(1)}`)).filter(Boolean).join(' ');
  const bandSvg = bands.map((b) => `<rect x="0" y="${Y(Math.min(U, b.to))}" width="${w}" height="${Math.max(0, Y(Math.max(L, b.from)) - Y(Math.min(U, b.to)))}" fill="${b.fill || 'var(--warn-bg)'}"/>`).join('');
  const hl = hlines.map((l) => `<line x1="0" x2="${w}" y1="${Y(l.v)}" y2="${Y(l.v)}" stroke="${l.color || 'var(--faint)'}" stroke-dasharray="${l.dash || '3 3'}"/>${l.label ? `<text x="${l.anchor === 'start' ? 4 : w - 2}" y="${Y(l.v) - 3}" text-anchor="${l.anchor === 'start' ? 'start' : 'end'}" class="g-axis">${esc(l.label)}</text>` : ''}`).join('');
  const lines = extra.map((e) => `<polyline fill="none" stroke="${e.color}" stroke-width="${e.width || 1.6}" ${e.dash ? `stroke-dasharray="${e.dash}"` : ''} points="${path(e.data, e.offset || 0)}"/>`).join('');
  const lastPt = data.filter((p) => p[1] != null).at(-1);
  return `<svg class="line-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${bandSvg}${hl}<polyline fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" points="${path(data)}"/>${lines}
    ${lastPt ? `<circle cx="${X(data.lastIndexOf(lastPt))}" cy="${Y(lastPt[1])}" r="3" fill="${color}"/>` : ''}
    ${axis ? `<text x="2" y="${h - 1}" class="g-axis">${esc(String(data[0]?.[0] || '').slice(0, 7))}</text><text x="${w - 2}" y="${h - 1}" text-anchor="end" class="g-axis">${esc(String(lastPt?.[0] || '').slice(0, 10))}</text>` : ''}</svg>`;
}
const pctileBar = (p, { goodHigh = null } = {}) => `<span class="idx" title="Where today sits in its 1-year range: ${p} of 100"><span class="idx-track"><span class="idx-mark" style="left:${p}%"></span></span><b class="num small">${p}</b></span>`;
const sgn = (n, d = 2) => (n == null ? '—' : `${n > 0 ? '+' : ''}${Number(n).toFixed(d)}`);

// ---------- release-to-reaction (MMH 00.7) ----------
// How a currency's basket (against the other seven) moved on an event day, read from the desk's own closes.
// Market Context already shows the print against consensus; this adds the half it does not: the price reaction.
const RX_PRINT = { beat: 'Beat', inline: 'In line', miss: 'Miss' }, RX_PRICE = { up: 'Up', flat: 'Flat', down: 'Down' };
function reactionOf(e) {
  const H = prices?.history, dates = H?.dates || [];
  if (!H || !CCYS.includes(e.currency)) return null;
  const i = dates.indexOf(e.date);
  if (i < 21) return { pending: dates.length && e.date > dates[dates.length - 1] ? 'after the last close' : 'outside the price history' };
  const hv = (c, k) => (c === 'USD' ? 1 : H.usd[c][k]);
  const basket = (k) => { const o = CCYS.filter((x) => x !== e.currency); return o.reduce((s, x) => s + ((hv(e.currency, k) / hv(x, k)) / (hv(e.currency, k - 1) / hv(x, k - 1)) - 1) * 100, 0) / o.length; };
  const move = basket(i), typ = Array.from({ length: 20 }, (_, j) => Math.abs(basket(i - 1 - j))).reduce((a, b) => a + b, 0) / 20;
  const price = move > 0.5 * typ ? 'up' : move < -0.5 * typ ? 'down' : 'flat';
  const N = dates.length, s = Math.sign(move) || 1;
  const held = i + 1 < N ? basket(i + 1) * s > -0.5 * Math.abs(move) : null;
  let follow3 = null;
  if (i + 1 < N) { let acc = 0; for (let k = i + 1; k <= Math.min(i + 3, N - 1); k++) acc += basket(k); follow3 = acc * s; }
  const p = e.reaction?.print;
  const tone = !p ? null : price === 'flat' ? (p === 'inline' ? 'textbook' : 'absorbed') : p === 'inline' ? 'else' : (p === 'beat') === (price === 'up') ? 'textbook' : 'signal';
  return { move, sigma: move / typ, price, held, follow3, tone };
}
const RX_TONE = { textbook: ['textbook', 'flat'], absorbed: ['absorbed: already priced', 'warn'], signal: ['contradiction: signal', 'bear'], else: ['moved on an in-line print: something else priced', 'warn'] };
const rxCell = (r) => (r?.tone ? `<span class="pill ${RX_TONE[r.tone][1]}">${RX_TONE[r.tone][0]}</span>` : '');
const rxMove = (r) => (!r ? '' : r.pending ? `<span class="small faint">${esc(r.pending)}</span>` : `<span class="small">${RX_PRICE[r.price]} ${pctHtml(r.move)} <span class="faint">(${sgn(r.sigma, 1)}σ)</span>${r.held == null ? '' : r.held ? ' · held next day' : ' · <span class="warn-t">given back next day</span>'}${r.follow3 == null ? '' : ` · next 3 days ${r.follow3 >= 0 ? 'continued' : 'reversed'} ${Math.abs(r.follow3).toFixed(2)}%`}</span>`);

// ---------- attribution (MMH 01 FX I, 01.4 FX V) ----------
// Each currency (row) against each other (column). Down against everything = its own story; down against one = the other side's.
function attributionHtml(key = 'wtdPct') {
  if (!prices) return '<div class="empty">No prices yet.</div>';
  const mv = (b, q) => { const p = prices.pairs[b + q]; if (p) return p[key]; const r = prices.pairs[q + b]; return r ? (1 / (1 + r[key] / 100) - 1) * 100 : 0; };
  const order = [...CCYS].sort((a, b) => prices.currencies[b][key] - prices.currencies[a][key]);
  const max = Math.max(0.2, ...order.flatMap((b) => order.filter((q) => q !== b).map((q) => Math.abs(mv(b, q)))));
  const cell = (v) => { const a = Math.min(1, Math.abs(v) / max); return `background:${v >= 0 ? `rgba(52,195,122,${(0.12 + a * 0.6).toFixed(2)})` : `rgba(240,96,106,${(0.12 + a * 0.6).toFixed(2)})`}`; };
  const story = (c) => { const o = order.filter((x) => x !== c).map((x) => mv(c, x)), up = o.filter((v) => v > 0).length; return up >= 6 ? `<span class="pill bull">${c} story: up vs ${up} of 7</span>` : up <= 1 ? `<span class="pill bear">${c} story: down vs ${7 - up} of 7</span>` : `<span class="pill flat">mixed ${up} up / ${7 - up} down</span>`; };
  return `<div class="table-wrap"><table class="attr"><thead><tr><th></th>${order.map((c) => `<th>${c}</th>`).join('')}<th>Read</th></tr></thead>
    <tbody>${order.map((b) => `<tr><th class="ccy">${b}</th>${order.map((q) => (b === q ? '<td class="attr-self"></td>' : `<td style="${cell(mv(b, q))}" title="${b}${q}: ${sgn(mv(b, q))}%">${sgn(mv(b, q), 2)}</td>`)).join('')}<td>${story(b)}</td></tr>`).join('')}</tbody></table></div>
    <p class="small faint">Row currency against column currency, in %. A row that is green across the board is that currency's own story; a single red or green column is the other side's story.</p>`;
}

// ---------- regime dial (MMH 04 Growth, 05 Inflation) ----------
// Plots each currency from the Scorecard's own fields. Growth momentum x inflation momentum, and inflation level x direction.
function regimeDialSvg(points, { xLabels, yLabels, quads, title }) {
  const W = 320, H = 260, M = 30, cx = W / 2, cy = H / 2;
  const seen = {};
  const dots = points.map((p) => {
    const key = `${p.x},${p.y}`, k = (seen[key] = (seen[key] || 0) + 1) - 1;
    const ang = k * 1.1, rad = k ? 14 + k * 3 : 0;
    const x = cx + p.x * (W / 2 - M) * 0.52 + Math.cos(ang) * rad, y = cy - p.y * (H / 2 - M) * 0.5 + Math.sin(ang) * rad;
    return `<g class="rd-dot ${p.dim ? 'dim' : ''}"><circle cx="${x}" cy="${y}" r="13" fill="${p.color || 'var(--panel-2)'}" stroke="var(--accent)"/><text x="${x}" y="${y + 4}" text-anchor="middle" class="rd-txt">${p.code}</text></g>`;
  }).join('');
  const q = (x, y, t, a) => `<text x="${x}" y="${y}" text-anchor="${a}" class="rd-q">${esc(t)}</text>`;
  return `<svg class="rd" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
    <rect x="${M}" y="${M - 10}" width="${W - 2 * M}" height="${H - 2 * M + 10}" rx="10" fill="none" stroke="var(--line)"/>
    <line x1="${cx}" x2="${cx}" y1="${M - 10}" y2="${H - M}" stroke="var(--line)"/><line x1="${M}" x2="${W - M}" y1="${cy}" y2="${cy}" stroke="var(--line)"/>
    ${q(M + 6, M + 6, quads[0], 'start')}${q(W - M - 6, M + 6, quads[1], 'end')}${q(M + 6, H - M - 6, quads[2], 'start')}${q(W - M - 6, H - M - 6, quads[3], 'end')}
    <text x="${M}" y="${H - 8}" class="g-axis">◀ ${esc(xLabels[0])}</text><text x="${W - M}" y="${H - 8}" text-anchor="end" class="g-axis">${esc(xLabels[1])} ▶</text>
    <text x="${cx}" y="${M - 14}" text-anchor="middle" class="g-axis">▲ ${esc(yLabels[1])}</text><text x="${cx}" y="${H - 18}" text-anchor="middle" class="g-axis" dy="-2"> </text>
    ${dots}<text x="${cx}" y="${H - 20}" text-anchor="middle" class="g-axis">▼ ${esc(yLabels[0])}</text></svg>`;
}

// ---------- drivers (cross-asset readings Market Context does not carry) ----------
// From data/drivers.json (scripts/desk-drivers.mjs, daily in CI). Each panel follows one course module and reports,
// it never calls a direction.
// ---------- who is driving (correlations.json, scripts/correlations.mjs) ----------
// A link is "in control" while its 20-day correlation, read in its usual direction, is 0.5 or more; it lets go
// below 0.3. The 3-day reading (hourly bars) warns first. Measured, never a call.
const CORR_GROUPS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'Gold', 'Bitcoin'];
const RG_TONE = { 'risk-on': 'rg-on', 'risk-off': 'bear', caution: 'warn', mixed: 'warn' };
const corrSign = (typical) => (typical === 'inverse' ? -1 : 1);
const fmtR = (r) => (r == null ? '—' : (r > 0 ? '+' : '') + r.toFixed(2));

// Track from -1 to +1: normal band shaded, the "in control" zone tinted, today's reading as a dot.
function corrDial(x, typical, label) {
  const W = 150, H = 40, L = 8, R = W - 8, X = (v) => L + ((R - L) * (v + 1)) / 2, y = 22;
  if (!x) return `<div class="cd"><svg viewBox="0 0 ${W} ${H}" class="cd-svg"><rect x="${L}" y="${y - 3}" width="${R - L}" height="6" rx="3" fill="var(--panel-2)" stroke="var(--line)"/><text x="${W / 2}" y="${y - 7}" text-anchor="middle" class="g-axis">no hourly data</text></svg><div class="cd-l">${esc(label)}</div></div>`;
  const s = corrSign(typical), a = x.r == null ? null : x.r * s;
  const col = a == null ? 'var(--faint)' : a >= 0.5 ? 'var(--accent)' : a >= 0.3 ? 'var(--muted)' : 'var(--faint)';
  const zone = s > 0 ? [X(0.5), X(1)] : [X(-1), X(-0.5)];
  const band = x.normal ? `<rect x="${X(x.normal.p10)}" y="${y - 5}" width="${Math.max(2, X(x.normal.p90) - X(x.normal.p10))}" height="10" rx="3" fill="var(--flat-bg)" stroke="var(--faint)" stroke-dasharray="2 2"/>` : '';
  const dot = x.r == null ? `<text x="${W / 2}" y="${y - 7}" text-anchor="middle" class="g-axis">not enough data${x.n != null ? ` (${x.n})` : ''}</text>`
    : `<circle cx="${X(x.r)}" cy="${y}" r="5.5" fill="${col}" stroke="var(--bg)" stroke-width="1.5"/><text x="${Math.min(R - 10, Math.max(L + 10, X(x.r)))}" y="${y - 9}" text-anchor="middle" class="g-num" fill="${col}">${fmtR(x.r)}</text>`;
  const tip = `${label}: ${fmtR(x.r)}${x.normal ? `; normal ${fmtR(x.normal.p10)} to ${fmtR(x.normal.p90)}, middle ${fmtR(x.normal.p50)}` : ''}${x.n != null ? `; ${x.n} hourly moves` : ''}`;
  return `<div class="cd"><svg viewBox="0 0 ${W} ${H}" class="cd-svg" role="img" aria-label="${esc(tip)}"><title>${esc(tip)}</title>
    <rect x="${L}" y="${y - 3}" width="${R - L}" height="6" rx="3" fill="var(--panel-2)" stroke="var(--line)"/>
    <rect x="${zone[0]}" y="${y - 3}" width="${zone[1] - zone[0]}" height="6" rx="3" fill="var(--accent)" fill-opacity="0.18"/>
    ${band}<line x1="${X(0)}" x2="${X(0)}" y1="${y - 7}" y2="${y + 7}" stroke="var(--faint)"/>${dot}
    <text x="${L}" y="${H - 1}" class="g-axis">-1</text><text x="${R}" y="${H - 1}" text-anchor="end" class="g-axis">+1</text></svg>
    <div class="cd-l">${esc(label)}${x.n != null && x.r != null ? ` <span class="faint">· ${x.n} moves</span>` : ''}</div></div>`;
}

function regimeBanner(rg) {
  if (!rg?.gauges) return '';
  const arrow = (v) => (v == null ? '·' : v > 0 ? '▲' : v < 0 ? '▼' : '▶');
  const readTone = { on: 'rg-on', off: 'bear', neutral: 'flat', 'no data': 'flat' };
  const readTxt = { on: 'risk-on', off: 'risk-off', neutral: 'neutral', 'no data': 'no data' };
  const gauges = rg.gauges.map((g) => `<div class="rg-g" title="${esc(g.why)}. Reads risk-on when it ${g.risingIsOn ? 'rises' : 'falls'}.">
      <div class="small"><b>${esc(g.label)}</b></div>
      <div>${lineSvg(g.spark, { h: 30, w: 140, color: g.read === 'off' ? 'var(--bear)' : g.read === 'on' ? 'var(--accent)' : 'var(--muted)', label: g.label })}</div>
      <div class="small"><span class="num">${arrow(g.chg20)} ${g.chg20 == null ? '—' : sgn(g.chg20, g.unit === 'pt' ? 2 : 1) + (g.unit === 'pt' ? 'pt' : '%')}</span> <span class="faint">20d</span> <span class="pill ${readTone[g.read] || 'flat'}">${readTxt[g.read] || g.read}</span></div></div>`).join('');
  const agreeTxt = { yes: 'Yes: both reads agree.', partly: 'Partly: one read is mixed or cautious. Size down.', no: 'No: they disagree. Trust neither, size down.' };
  return panel('Market regime', `<div class="rg-top">
      <div><label class="rg-k">VIX rule</label><span class="pill ${RG_TONE[rg.vix.rule] || 'flat'}">${esc(rg.vix.rule || '—')}</span>
        <div class="small muted">VIX ${rg.vix.value} · S&amp;P ${rg.vix.spx} vs 200-day ${rg.vix.spx200}</div></div>
      <div><label class="rg-k">Barometer</label><span class="pill ${RG_TONE[rg.verdict] || 'flat'}">${esc(rg.verdict)}</span>
        <div class="small muted">${rg.gauges.filter((g) => g.read === 'on').length} risk-on · ${rg.gauges.filter((g) => g.read === 'off').length} risk-off</div></div>
      <div><label class="rg-k">Do they agree?</label><b>${esc(agreeTxt[rg.agree] || '—')}</b></div>
      <div><label class="rg-k">US rates</label><b>${esc(rg.rates.split || '—')}</b><div class="small muted">2Y ${sgn(rg.rates.chg63bp, 0)}bp in 3 months</div></div>
      <div><label class="rg-k">Dollar</label><b>${esc(rg.dollar.split || '—')}</b><div class="small muted">DXY ${sgn(rg.dollar.chg63pct, 1)}% in 3 months</div></div></div>
    <div class="rg-gauges">${gauges}</div>
    <p class="small faint">Your Macro Tracker method: VIX below 18 with the S&amp;P above its 200-day = risk-on, above 30 = risk-off, else caution. The barometer counts five gauges on their 20-day change and needs a lead of two. As of ${esc(fmtDate(rg.asOf))}.</p>`, null, '', rg.asOf);
}

function linkRow(l) {
  const name = `<b>${esc(l.labelD)}</b> <span class="faint">→</span> <b>${esc(l.labelT)}</b>`;
  if (l.level) {
    const v = l.level;
    return `<div class="lk lk-level"><div class="lk-name">${name}<div class="small muted">${esc(l.story)}</div></div>
      <div class="lk-lv">${lineSvg(v.history, { h: 40, w: 300, label: 'GDT price index, last two years' })}</div>
      <div class="lk-st"><span class="num">${v.value}</span> <span class="small">${sgn(v.chg3mPct, 1)}% in 3 months</span><div class="small faint">GDT price index · auction ${esc(fmtDate(v.asOf))} · every two weeks, so no correlation windows</div></div></div>`;
  }
  if (l.status) return `<div class="lk lk-missing"><div class="lk-name">${name}<div class="small muted">${esc(l.story)}</div></div><div class="small faint">No data: ${esc(l.reason || 'source unavailable today')}.</div></div>`;
  const inCtl = l.state === 'in';
  const state = `<span class="pill ${inCtl ? 'rg-on' : 'flat'}">${inCtl ? 'in control' : 'not in control'}</span>${l.breaking ? ' <span class="pill warn" title="Still in control on 20 days, but the last 3 days fell below their normal range">breaking</span>' : ''}${l.wrongWay ? ' <span class="pill flat" title="20-day correlation runs the opposite way to normal">wrong way</span>' : ''}
    <div class="small faint">since ${esc(fmtDate(l.since))}</div>`;
  return `<div class="lk" data-link="${esc(l.id)}" role="button" tabindex="0" aria-expanded="false">
    <div class="lk-name">${name}<div class="small muted">${esc(l.story)}</div></div>
    <div class="lk-dials">${corrDial(l.r3d, l.typical, '3 days')}${corrDial(l.r20, l.typical, '20 days')}${corrDial(l.r60, l.typical, '60 days')}</div>
    <div class="lk-st">${state}</div></div><div class="lk-dive" data-dive="${esc(l.id)}" hidden></div>`;
}

const DIM_ROWS = { vix: ['risk-on', 'caution', 'risk-off'], rates: ['rising', 'flat', 'falling'], dollar: ['strengthening', 'flat', 'weakening'] };
const DIM_LABEL = { vix: 'VIX rule', rates: 'US rates', dollar: 'Dollar' };
function linkDeepDive(l, rg, card) {
  const s = corrSign(l.typical), lines = [0.5, 0.3].map((v) => ({ v: v * s, label: v === 0.5 ? 'in control' : 'lets go', dash: v === 0.5 ? '4 3' : '1 3' }));
  const n = l.r60.normal, band = n ? [{ from: n.p10, to: n.p90, fill: 'var(--flat-bg)' }] : [];
  const perUnit = l.kindD === 'yield' ? '10bp' : '1%';
  const move = (b) => (b == null ? '—' : `${sgn(l.kindD === 'yield' ? b * 10 : b, 2)}%`);
  const nowKey = { vix: rg?.vix?.rule, rates: rg?.rates?.split, dollar: rg?.dollar?.split };
  const tbl = Object.keys(DIM_ROWS).map((dim) => DIM_ROWS[dim].filter((k) => l.byRegime?.[dim]?.[k]).map((k, i) => {
    const c = l.byRegime[dim][k];
    return `<tr class="${nowKey[dim] === k ? 'rg-now' : ''}">${i === 0 ? `<td rowspan="${DIM_ROWS[dim].filter((x) => l.byRegime?.[dim]?.[x]).length}"><b>${DIM_LABEL[dim]}</b></td>` : ''}<td>${esc(k)}${nowKey[dim] === k ? ' <span class="pill rg-on">now</span>' : ''}</td><td class="num">${fmtR(c.r60)}</td><td class="num">${move(c.beta)}</td><td class="num">${Math.round(c.shareIn * 100)}%</td><td class="num faint">${c.n}</td></tr>`;
  }).join('')).join('');
  const changes = (l.history.changes || []).slice(-6).reverse().map(([d, st]) => `<li><span class="grow">${st === 'in' ? 'Took control' : 'Let go'}</span><span class="small muted">${esc(fmtDate(d))} ${d.slice(0, 4)}</span></li>`).join('');
  const ccy = CCYS.includes(l.group) ? l.group : null, row = ccy ? card?.currencies?.[ccy] : null;
  const dir = (k) => { const own = row?.[k]?.dir, auto = row?.auto?.[k]?.dir; return own ? esc(own) : auto ? `${esc(auto)} <span class="faint">(Market Context projection)</span>` : '—'; };
  const econ = ccy ? `<div class="small"><b>${ccy} economy now</b> (Scorecard, week of ${esc(fmtDate(card?.monday || ''))}): growth ${dir('growth')}, inflation ${dir('inflation')}. <a href="countries.html#${ccy}">${ccy} on Countries →</a></div>` : '';
  return `<div class="dive">
    <p class="small">${esc(l.story)} Usually ${l.typical === 'inverse' ? 'opposite' : 'together'}. Right now a ${perUnit} move in ${esc(l.labelD)} goes with a <b>${move(l.beta60)}</b> move in ${esc(l.labelT)} (60 days).</p>
    ${econ}
    <div class="drv-2"><div><div class="pc-h">5 years: 60-day (bold) and 20-day correlation</div>
      ${lineSvg(l.history.weekly.map(([d, r60]) => [d, r60]), { h: 120, min: -1, max: 1, bands: band, hlines: [{ v: 0 }, ...lines], extra: [{ data: l.history.weekly.map(([d, , r20]) => [d, r20]), color: 'var(--faint)', width: 1 }], label: '60-day correlation, 5 years' })}
      <div class="small faint">Shaded: its normal 60-day range (10th to 90th percentile). Dashed: in control at ${fmtR(0.5 * s)}, lets go at ${fmtR(0.3 * s)}.</div></div>
    <div><div class="pc-h">Last 6 months: 20-day correlation</div>
      ${lineSvg(l.history.daily, { h: 120, min: -1, max: 1, hlines: [{ v: 0 }, ...lines], label: '20-day correlation, 6 months' })}
      <ul class="list">${changes || '<li class="small faint">No change of state in 5 years.</li>'}</ul></div></div>
    <div class="pc-h">How it behaves by market (5 years of daily readings)</div>
    <div class="table-wrap"><table><thead><tr><th>Split</th><th>Market</th><th>Typical 60-day r</th><th>Move per ${perUnit}</th><th>Days in control</th><th>Days</th></tr></thead><tbody>${tbl}</tbody></table></div>
    <p class="small faint">${esc(l.labelT)} as of ${esc(l.asOfT)}, ${esc(l.labelD)} as of ${esc(l.asOfD)} · ${l.obs} shared daily moves${l.r3d ? ` · 3-day reading from ${l.r3d.n} hourly moves` : ''}.</p></div>`;
}

function whoIsDriving(c, card) {
  if (!c?.links) return '';
  const groups = CORR_GROUPS.map((g) => {
    const ls = c.links.filter((l) => l.group === g);
    if (!ls.length) return '';
    const on = ls.filter((l) => l.state === 'in').length;
    return `<div class="lk-group"><div class="lk-gh"><span class="ccy">${esc(g)}</span> <span class="small faint">${on} of ${ls.filter((l) => l.state).length} in control</span></div>${ls.map(linkRow).join('')}</div>`;
  }).join('');
  const warn = [...(c.missing || []), ...(c.errors || []).filter((e) => !/ 2Y: /.test(e))];
  return panel('Who is driving', `<div class="pos-legend"><span class="pos-key"><svg width="22" height="10"><rect x="1" y="2" width="20" height="6" rx="3" fill="var(--flat-bg)" stroke="var(--faint)" stroke-dasharray="2 2"/></svg>its normal range</span><span class="pos-key"><svg width="22" height="10"><rect x="1" y="2" width="20" height="6" rx="3" fill="var(--accent)" fill-opacity="0.25"/></svg>in-control zone</span><span class="pos-key">Click a link for its history and how it behaves by market.</span></div>
    ${groups}
    ${warn.length ? `<p class="small faint">Missing: ${warn.map(esc).join(' · ')}.</p>` : ''}
    <p class="small faint">${esc(c.method)} Updated ${esc(fmtDate(c.asOf))}.</p>`, null, '', c.links.map((l) => [l.asOfT, l.asOfD, l.level?.asOf]));
}

render.drivers = async (main) => {
  const [d, pos, corr, index] = await Promise.all([loadLive('drivers'), loadLive('positioning', true).catch(() => null), loadLive('correlations', true).catch(() => null), loadLive('scorecard-index', true).catch(() => null)]);
  const wk = index?.weeks?.[0];
  const card = wk ? await loadLive(`scorecard-${wk.monday}`, true).catch(() => null) : null;
  const tone = (good) => (good == null ? 'flat' : good ? 'bull' : 'bear');
  const chg = (v, unit = '', d = 2) => `<span class="num ${v > 0 ? 'up' : v < 0 ? 'down' : 'muted'}">${sgn(v, d)}${unit}</span>`;

  const liq = d.liquidity;
  const liqPanel = !liq ? '' : panel('Liquidity tide (US)', `<div class="drv-2"><div>
      <div class="kpis"><div><label>Net liquidity</label><span class="num big">$${(liq.netBn / 1000).toFixed(2)}tn</span></div>
        <div><label>4 weeks</label>${chg(liq.chg4wBn, 'bn', 0)}</div><div><label>13 weeks</label>${chg(liq.chg13wBn, 'bn', 0)}</div></div>
      <div class="small muted">Fed assets $${liq.parts.fedBn}bn − Treasury account $${liq.parts.tgaBn}bn − reverse repo $${liq.parts.rrpBn}bn · week of ${esc(fmtDate(liq.asOf))}</div>
      <p class="small">${liq.chg13wBn > 0 ? '<span class="pill bull">tide coming in</span> the far end of the risk curve feels it first' : '<span class="pill bear">tide going out</span> the far end of the risk curve feels it first'}</p></div>
    <div>${lineSvg(liq.history, { label: 'Net liquidity, 2 years', h: 110 })}</div></div>
    <p class="small faint">Module 06: QE and QT are the famous tap, but the Treasury account and reverse repo move the water level too.</p>`, null, '', sd(liq.asOf, 'fred:WALCL', 'fred:WTREGEN', srcOf(d, 'RRPONTSYD')));

  const g = d.gold, mm = pos?.markets?.find((m) => m.key === 'GOLD'), mmg = mm ? posGrp(mm, 'fast') : null;
  const goldRow = (n, name, blk, unit, readFn) => !blk ? '' : `<div class="stack-row"><span class="stack-n">${n}</span><div class="stack-name"><b>${name}</b><div class="small faint">${esc(fmtDate(blk.asOf))}</div></div>
    <div class="num">${blk.value}${unit}<div class="small">${chg(blk.chg1w, unit)} 1w · ${chg(blk.chg3m, unit)} 3m</div></div>
    <div>${lineSvg(blk.history, { h: 46, w: 220, label: name })}</div><div>${pctileBar(blk.pctile1y)}<div class="small faint">1-year range</div></div><div>${readFn(blk)}</div></div>`;
  const goldPanel = !g ? '' : panel('Gold: the driver stack, in the course\'s order', `<div class="stack">
      ${goldRow(1, 'Real yields (US 10y TIPS)', g.realYield10y, '%', (b) => `<span class="pill ${tone(b.chg3m < 0)}">${b.chg3m < 0 ? 'falling: tailwind' : 'rising: headwind'}</span>`)}
      ${goldRow(2, g.dollarBroad?.index === 'DXY' ? 'Dollar (DXY)' : 'Dollar (broad index)', g.dollarBroad, '', (b) => `<span class="pill ${tone(b.chg3m < 0)}">${b.chg3m < 0 ? 'weaker: tailwind' : 'stronger: headwind'}</span>`)}
      ${liq ? `<div class="stack-row"><span class="stack-n">3</span><div class="stack-name"><b>Liquidity</b><div class="small faint">net, US</div></div><div class="num">$${(liq.netBn / 1000).toFixed(2)}tn<div class="small">${chg(liq.chg13wBn, 'bn', 0)} 13w</div></div><div>${lineSvg(liq.history.slice(-52), { h: 46, w: 220 })}</div><div></div><div><span class="pill ${tone(liq.chg13wBn > 0)}">${liq.chg13wBn > 0 ? 'expanding: tailwind' : 'draining: headwind'}</span></div></div>` : ''}
      ${mmg ? `<div class="stack-row"><span class="stack-n">4</span><div class="stack-name"><b>Flows: COT managed money</b><div class="small faint">${esc(fmtDate(mm.date))}</div></div><div class="num">${mmg.index}<div class="small">of 100 in 3 years</div></div><div>${posGauge(mm, { compact: true })}</div><div></div><div>${posTagPill(mmg.tag, mmg.net)}</div></div>` : ''}
      ${goldRow(5, 'Stress: VIX', g.vix, '', (b) => `<span class="pill ${b.value > 20 ? 'warn' : 'flat'}">${b.value > 20 ? 'above 20: risk-off' : 'calm'}</span>`)}
      ${goldRow('5b', 'Stress: high-yield spread', g.hySpread, '%', (b) => `<span class="pill ${b.chg3m > 0 ? 'warn' : 'flat'}">${b.chg3m > 0 ? 'widening' : 'tightening'}</span>`)}
      ${goldRow('', 'Gold futures', g.goldFutures, '', () => '')}
    </div><p class="small faint">Module 23: real rates anchor the trend, flows set the tempo, stress events bend the curve. Central-bank buying can override the real-yield link (2022-24).</p>`, null, '', [sd(g.realYield10y?.asOf, srcOf(d, 'DFII10')), sd(g.dollarBroad?.asOf, g.dollarBroad?.index === 'DXY' ? 'yahoo:DX-Y.NYB' : 'fred:DTWEXBGS'), sd(g.goldFutures?.asOf, 'yahoo:GC=F'), sd(g.vix?.asOf, 'yahoo:^VIX'), sd(g.hySpread?.asOf, srcOf(d, 'BAMLH0A0HYM2')), sd(liq?.asOf, 'fred:WALCL'), sd(mm?.date, 'cftc')]);

  // Usual reaction (Alfie): each market's last move against what its recent sensitivity to the US 10y and oil
  // predicted. Biggest gaps first. Spec: docs/superpowers/specs/2026-12-18-usual-reaction-design.md.
  const cv = d.curve, mats = ['3M', '2Y', '5Y', '10Y', '30Y'];
  const curveShape = () => {
    const W = 300, H = 120, all = mats.flatMap((m) => [cv.yields[m].now, cv.yields[m].m3]), lo = Math.min(...all) - 0.15, hi = Math.max(...all) + 0.15;
    const X = (i) => 20 + (i * (W - 40)) / (mats.length - 1), Y = (v) => H - 18 - ((v - lo) / (hi - lo)) * (H - 30);
    const line = (k, col, dash = '') => `<polyline fill="none" stroke="${col}" stroke-width="2" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${mats.map((m, i) => `${X(i)},${Y(cv.yields[m][k])}`).join(' ')}"/>`;
    return `<svg class="line-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="US yield curve now, 1 month and 3 months ago">${line('m3', 'var(--faint)', '4 3')}${line('m1', 'var(--pos-fast)', '2 2')}${line('now', 'var(--accent)')}
      ${mats.map((m, i) => `<text x="${X(i)}" y="${H - 3}" text-anchor="middle" class="g-axis">${m}</text><text x="${X(i)}" y="${Y(cv.yields[m].now) - 6}" text-anchor="middle" class="g-num" fill="var(--accent)">${cv.yields[m].now}</text>`).join('')}</svg>
      <div class="pos-legend"><span class="pos-key" style="color:var(--accent)">— now</span><span class="pos-key" style="color:var(--pos-fast)">-- 1 month ago</span><span class="pos-key">-- 3 months ago</span></div>`;
  };
  const rgTone = (t) => (/twist/.test(t) ? 'warn' : /bull/.test(t) ? 'bull' : /bear/.test(t) ? 'bear' : 'flat');
  const rgCell = (r) => `<span class="pill ${rgTone(r.tag)}" title="${esc(r.read || '')}">${esc(r.tag)}</span>${r.frontBp != null ? `<div class="small faint" title="short end / long end, bp">${r.frontBp > 0 ? '+' : ''}${r.frontBp} / ${r.backBp > 0 ? '+' : ''}${r.backBp}bp</div>` : ''}`;
  const curvePanel = !cv ? '' : panel('US yield curve: the four moves and the twists', `<div class="drv-2"><div>${curveShape()}</div>
    <div><div class="table-wrap"><table><thead><tr><th>Curve</th><th>Spread</th><th>1 week</th><th>1 month</th><th>Spread, 1 year</th></tr></thead><tbody>${cv.pairs.map((p) => `<tr><td><b>${p.front}-${p.back}</b></td><td class="num">${p.spreadBp}bp</td>
      <td>${rgCell(p.w1)}</td><td>${rgCell(p.m1)}</td><td>${lineSvg(p.history, { h: 36, w: 140, hlines: [{ v: 0 }] })}</td></tr>`).join('')}</tbody></table></div>
      <ul class="list small" style="margin-top:8px">${[...new Set(cv.pairs.map((p) => p.m1.tag))].map((t) => { const r = cv.pairs.find((p) => p.m1.tag === t).m1; return `<li><span class="pill ${rgTone(t)}">${esc(t)}</span><span class="grow">${esc(r.read || '')} <span class="faint">(${cv.pairs.filter((p) => p.m1.tag === t).map((p) => `${p.front}-${p.back}`).join(', ')}, 1 month)</span></span></li>`; }).join('')}</ul></div></div>
    <p class="small faint">Modules 03 and 03.1. Bull = yields fell, bear = yields rose; steepener = the long end rose relative to the short end. Under each tag: short end / long end move in bp. Twist (amber) = the two ends moved in opposite directions, 2bp or more each: the level label would hide it. Reads follow Alfie's MMH terminal. Different parts of the curve in different regimes at the same time is information.</p>`, null, '', sd(cv.asOf, ['DGS3MO', 'DGS2', 'DGS5', 'DGS10', 'DGS30'].map((id) => srcOf(d, id))));

  const cc = d.commodityCurves;
  const ccSvg = (c) => {
    const W = 220, H = 70, vals = c.points.flatMap((p) => [p.now, p.m1]).filter((v) => v != null), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo) * 0.1 || hi * 0.01;
    const X = (i) => 6 + (i * (W - 12)) / (c.points.length - 1), Y = (v) => H - 14 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (H - 22);
    const line = (k, col, dash = '') => `<polyline fill="none" stroke="${col}" stroke-width="2" ${dash ? `stroke-dasharray="${dash}"` : ''} points="${c.points.map((p, i) => (p[k] == null ? null : `${X(i)},${Y(p[k])}`)).filter(Boolean).join(' ')}"/>`;
    return `<svg class="line-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.name)} futures curve now and a month ago">${line('m1', 'var(--faint)', '4 3')}${line('now', c.shape === 'backwardation' ? 'var(--warn)' : 'var(--accent)')}
      <text x="4" y="${H - 2}" class="g-axis">${esc(c.points[0].month)}</text><text x="${W - 4}" y="${H - 2}" text-anchor="end" class="g-axis">${esc(c.points.at(-1).month)}</text></svg>`;
  };
  const gs = cc?.goldSilver;
  const ccPanel = !cc ? '' : panel('Commodity curves: is supply tight now?', `<div class="stack">${cc.curves.map((c) => `<div class="stack-row cc-row"><div class="stack-name"><b>${esc(c.name)}</b><div class="small faint">for <span class="ccy">${esc(c.ccy)}</span></div></div>
      <div><span class="pill ${c.shape === 'backwardation' ? 'warn' : c.shape === 'contango' ? 'flat' : 'flat'}">${esc(c.shape)}</span><div class="small">${esc(c.front)} vs ${esc(c.far)}: <span class="num">${c.spreadPct > 0 ? '+' : ''}${c.spreadPct}%</span></div>
        <div class="small faint">a month ago ${c.spreadPct1m > 0 ? '+' : ''}${c.spreadPct1m ?? '—'}% · ${c.spreadPct1m == null ? '' : c.spreadPct > c.spreadPct1m ? 'tightening' : 'loosening'}</div></div>
      <div>${ccSvg(c)}</div><div class="small muted">${esc(c.why)}</div></div>`).join('')}
      ${gs ? `<div class="stack-row cc-row"><div class="stack-name"><b>Gold / silver ratio</b><div class="small faint">${esc(fmtDate(gs.asOf))}</div></div><div><span class="num big">${gs.value}</span><div class="small">1 month ${gs.chg1m > 0 ? '+' : ''}${gs.chg1m}</div></div>
        <div>${lineSvg(gs.history, { h: 50, w: 220, label: 'Gold/silver ratio' })}</div><div>${pctileBar(gs.pctile1y)}<div class="small muted">A rising ratio = gold beating silver: defensive demand over industrial.</div></div></div>` : ''}</div>
    <p class="small faint">Front futures month against the 7th listed month (solid now, dashed the same contracts a month ago). Backwardation (amber, front dearer) = supply tight now; contango = supply ample. From Alfie's MMH terminal. ${esc(cc.method)}</p>`, null, '', sd(cc.asOf, cc.curves.map((c) => `yahoo:${c.root}=F`), 'yahoo:SI=F'));

  const gr = d.growth, GROUP = { leading: 'Leading: turns first', coincident: 'Coincident: the pulse now', lagging: 'Lagging: confirms after' };
  const disagree = gr && gr.breadth.leading.weaker > gr.breadth.leading.stronger && gr.breadth.coincident.stronger >= gr.breadth.coincident.weaker;
  const growthPanel = !gr ? '' : panel('US growth: what leads, what lags', `${disagree ? '<div class="note"><b>Leaders weakening while the coincident data still looks fine.</b> The course calls that disagreement the trade: it shows what the market will have to reprice if the leaders are right.</div>' : ''}
    <div class="gr-grid">${Object.entries(GROUP).map(([k, title]) => { const b = gr.breadth[k]; return `<div><div class="pc-h">${title}</div>
      <div class="breadth"><span class="bar-up" style="flex:${b.stronger || 0.001}"></span><span class="bar-dn" style="flex:${b.weaker || 0.001}"></span></div><div class="small muted">${b.stronger} stronger · ${b.weaker} weaker of ${b.n}</div>
      <ul class="list">${gr.series.filter((s) => s.group === k).map((s) => `<li class="gr-row"><div><b class="small">${esc(s.label)}</b><div class="small faint">${s.value}${s.unit ? ' ' + s.unit : ''} · ${sgn(s.chg3m, 2)}${s.chg3mUnit} in 3 months · ${esc(fmtDate(s.asOf))}</div></div><div class="gr-right">${lineSvg(s.history, { h: 30, w: 110 })}<div><span class="pill ${s.read === 'stronger' ? 'bull' : s.read === 'weaker' ? 'bear' : 'flat'}">${s.read}</span> <span class="small faint" title="Is the 3-month change better than the 3 months before?">${s.turning}</span></div></div></li>`).join('')}</ul></div>`; }).join('')}</div>
    <p class="small faint">Module 04: trade the turn, not the level. "Accelerating / decelerating" is the second derivative: bad to less bad is where risk assets historically do best.</p>`, null, '', gr.series.map((s) => sd(s.asOf, srcOf(d, s.id))));

  const inf = d.inflation;
  const glide = (blk) => {
    const hist = blk.history, labels = Object.keys(blk.paths), cols = ['var(--bear)', 'var(--warn)', 'var(--accent)', 'var(--bull)'];
    const extra = labels.map((k, i) => ({ data: [[hist.at(-1)[0], hist.at(-1)[1]], ...blk.paths[k].map((v, j) => [`+${j + 1}m`, v])], color: cols[i], dash: '4 3', offset: hist.length - 1 }));
    const padded = [...hist, ...Array.from({ length: 6 }, (_, j) => [`+${j + 1}m`, null])];
    return `${lineSvg(padded, { h: 130, extra, hlines: [{ v: inf.target, label: '2% target' }, { v: inf.breakeven5y.value, label: `5y breakeven ${inf.breakeven5y.value}%`, color: 'var(--pos-fast)', anchor: 'start' }], label: `${blk.label} year on year and six-month paths` })}
      <div class="pos-legend">${labels.map((k, i) => `<span class="pos-key"><svg width="14" height="6"><line x1="0" x2="14" y1="3" y2="3" stroke="${cols[i]}" stroke-width="2" stroke-dasharray="4 3"/></svg>${esc(k)}: ${blk.paths[k][5]}%</span>`).join('')}</div>`;
  };
  const infPanel = !inf ? '' : panel('US inflation: the pace, and where it leads', `<div class="drv-2">${[inf.core, inf.headline].map((b) => `<div><div class="kpis"><div><label>${esc(b.label)} y/y${b.yoyAsOf && b.yoyAsOf !== b.asOf ? `, ${((d) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", year: "numeric" }))(b.yoyAsOf)} (no ${((d) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", year: "numeric" }))(new Date(Date.parse(b.asOf + "T12:00:00Z") - 365 * 864e5).toISOString().slice(0, 7) + "-01")} print to compare ${((d) => new Date(d + "T12:00:00Z").toLocaleDateString(undefined, { month: "short", year: "numeric" }))(b.asOf)} with)` : ""}</label><span class="num big">${b.yoy ?? "n/a"}%</span></div><div><label>3-month pace</label><span class="num big ${b.ann3m > b.yoy ? 'warn-t' : ''}">${b.ann3m}%</span><div class="small faint">annualised</div></div><div><label>6-month pace</label><span class="num">${b.ann6m}%</span></div><div><label>Last month</label><span class="num">${sgn(b.lastMoM)}%</span></div></div>${glide(b)}</div>`).join('')}</div>
    <p class="small faint">Modules 05 and FX II. Year on year is where inflation has been; the 3-month annualised pace is where it is now. The dashed paths hold today's monthly pace, double it, halve it or stop it, and show where year on year lands over six months: pricing that no path reaches is the one to fade. As of ${esc(fmtDate(inf.core.asOf))}.</p>`, null, '', [sd(inf.core.asOf, 'fred:CPILFESL'), sd(inf.headline.asOf, 'fred:CPIAUCSL'), sd(inf.breakeven5y?.asOf, srcOf(d, 'T5YIE'))]);

  const bc = d.bounce;
  const bouncePanel = !bc ? '' : panel('Bounce check: positioning or durable?', `<div class="kpis"><div><label>S&P 5 days</label>${chg(bc.spy5d, '%', 1)}</div><div><label>S&P 20 days</label>${chg(bc.spy20d, '%', 1)}</div><div><label>Durable tells</label><span class="num big">${bc.durable} of ${bc.n}</span></div></div>
    <div class="dots-row">${bc.checks.map((c) => `<span class="page ${c.read === 'durable' ? 'on' : 'bad'}" title="${esc(c.why)}">${esc(c.key)}</span>`).join('')}</div>
    <ul class="list">${bc.checks.map((c) => `<li><span class="grow"><b class="small">${esc(c.label)}</b><div class="small faint">${esc(c.why)}</div></span><span class="num small">${esc(c.value)}</span><span class="pill ${c.read === 'durable' ? 'bull' : 'warn'}">${c.read}</span></li>`).join('')}</ul>
    <p class="small faint">Alfie's test and module 00.4: did a macro constraint change, or only the price of exposure? Skew and leveraged-ETF flows are part of the test but have no free source, so they are not here. As of ${esc(fmtDate(bc.asOf))}.</p>`, null, '', sd(bc.asOf, ['SPY', 'RSP', 'IWM', 'SPHB', 'SPLV', '^VIX'].map((t) => `yahoo:${t}`)));

  const sb = d.stockBond;
  const sbPanel = !sb ? '' : panel('Stock-bond correlation', `<div class="drv-2"><div><div class="kpis"><div><label>60-day correlation, S&P vs long Treasuries</label><span class="num big">${sb.corr60d}</span></div></div><p class="small">${esc(sb.read)}</p></div>
    <div>${lineSvg(sb.history, { h: 100, min: -1, max: 1, hlines: [{ v: 0 }], bands: [{ from: 0.2, to: 1, fill: 'var(--bear-bg)' }, { from: -1, to: -0.2, fill: 'var(--bull-bg)' }], label: 'Rolling stock-bond correlation' })}</div></div>
    <p class="small faint">Module 08: the mix of growth, inflation and liquidity sets the correlation. Positive (red zone) = bonds stop hedging stocks, as in 2022.</p>`, null, '', sd(sb.asOf, 'yahoo:SPY', 'yahoo:TLT'));

  main.innerHTML = head('Drivers', 'What is driving each currency, and when it stops: each currency\'s real-world drivers and correlations against their normal. Under Outside the routine: the cross-asset readings Market Context does not carry (liquidity, gold\'s drivers, the US curve, commodity curves, growth breadth, the inflation pace, equity bounce quality, the stock-bond link). Updated daily.') +
    ((d.warns || []).length ? `<div class="note small">Data warnings: ${d.warns.map(esc).join(' · ')}</div>` : '') +
    `<div class="note small">The market regime (risk-on or risk-off, the policy-regime map, duration × credit) is on <a href="regime.html">Regime →</a></div>` + whoIsDriving(corr, card) +
    foldExtra(liqPanel + goldPanel + curvePanel + ccPanel + growthPanel + infPanel + bouncePanel + sbPanel, 8);

  const toggle = (row) => {
    const id = row.dataset.link, box = main.querySelector(`[data-dive="${CSS.escape(id)}"]`);
    const open = box.hidden;
    main.querySelectorAll('.lk-dive').forEach((b) => { b.hidden = true; b.innerHTML = ''; });
    main.querySelectorAll('.lk[aria-expanded="true"]').forEach((r) => r.setAttribute('aria-expanded', 'false'));
    if (open) { box.innerHTML = linkDeepDive(corr.links.find((l) => l.id === id), corr.regime, card); box.hidden = false; row.setAttribute('aria-expanded', 'true'); }
  };
  main.addEventListener('click', (ev) => { const row = ev.target.closest('.lk[data-link]'); if (row && !ev.target.closest('a')) toggle(row); });
  main.addEventListener('keydown', (ev) => { const row = ev.target.closest('.lk[data-link]'); if (row && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); toggle(row); } });
};

// ---------- regime (which regime are we in: risk read, policy-regime map, duration x credit) ----------
// Places today on the Playbook's two maps from free FRED series (scripts/correlations.mjs, `maps`), with a trail
// of where it was. The boxes and their asset lists are the Playbook's own (data/playbook.json).
// cfg: { xLabels:[left,right], yLabels:[bottom,top], boxes:{tl,tr,bl,br:{name,tone}}, here, x, y, trail, band, aria }
function quadrantMap(cfg) {
  const W = 360, H = 300, M = 34, cx = W / 2, cy = H / 2;
  const vals = [cfg.x, cfg.y, ...cfg.trail.flatMap((t) => [t.x, t.y])].map(Math.abs);
  const lim = Math.max(20, ...vals) * 1.2, X = (v) => cx + (v / lim) * (cx - M), Y = (v) => cy - (v / lim) * (cy - M);
  const box = (pos, x0, y0) => {
    const b = cfg.boxes[pos] || {}, on = cfg.here === pos, left = pos[1] === 'l', top = pos[0] === 't';
    return `<rect x="${x0}" y="${y0}" width="${cx - M}" height="${cy - M}" fill="${on ? 'rgba(106,168,255,0.14)' : 'var(--panel-2)'}" stroke="${on ? 'var(--accent)' : 'var(--line)'}" stroke-width="${on ? 1.5 : 1}"/>
      <text x="${left ? x0 + 8 : x0 + cx - M - 8}" y="${top ? y0 + 16 : y0 + cy - M - 8}" text-anchor="${left ? 'start' : 'end'}" class="rq-name" fill="${on ? 'var(--text)' : 'var(--muted)'}">${esc(b.name || '')}</text>`;
  };
  const band = cfg.band ? `<rect x="${X(-cfg.band)}" y="${M}" width="${X(cfg.band) - X(-cfg.band)}" height="${H - 2 * M}" fill="var(--flat-bg)"/><rect x="${M}" y="${Y(cfg.band)}" width="${W - 2 * M}" height="${Y(-cfg.band) - Y(cfg.band)}" fill="var(--flat-bg)"/>` : '';
  const pts = [...[...cfg.trail].sort((a, b) => b.lag - a.lag), { x: cfg.x, y: cfg.y, now: true }];
  const trail = `<polyline fill="none" stroke="var(--faint)" stroke-dasharray="3 3" points="${pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}"/>` +
    pts.map((p) => (p.now
      ? `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="7" fill="var(--accent)" stroke="var(--bg)" stroke-width="2"/><text x="${X(p.x)}" y="${Y(p.y) - 11}" text-anchor="middle" class="g-num" fill="var(--accent)">now</text>`
      : `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="3.5" fill="var(--faint)"/><text x="${X(p.x) + 6}" y="${Y(p.y) + 3}" class="g-axis">${esc(p.label)}</text>`)).join('');
  return `<svg class="rq-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cfg.aria)}">
    ${box('tl', M, M)}${box('tr', cx, M)}${box('bl', M, cy)}${box('br', cx, cy)}${band}
    <line x1="${cx}" x2="${cx}" y1="${M}" y2="${H - M}" stroke="var(--line)"/><line x1="${M}" x2="${W - M}" y1="${cy}" y2="${cy}" stroke="var(--line)"/>${trail}
    <text x="${M}" y="${H - 12}" class="g-axis">← ${esc(cfg.xLabels[0])}</text><text x="${W - M}" y="${H - 12}" text-anchor="end" class="g-axis">${esc(cfg.xLabels[1])} →</text>
    <text x="${M}" y="${M - 10}" class="g-axis">↑ ${esc(cfg.yLabels[1])}</text>
    <text x="12" y="${cy}" class="g-axis" transform="rotate(-90 12 ${cy})" text-anchor="middle">${esc(cfg.yLabels[0])} ↓</text></svg>`;
}
const LAG_LABEL = { 5: '1w ago', 21: '1m ago', 63: '3m ago', 126: '6m ago' };
const bpTxt = (v) => `${v > 0 ? '+' : ''}${Math.round(v)}bp`;
const quadOf = (xSide, ySide) => (xSide === 'line' || ySide === 'line' ? null : `${ySide === 'up' ? 't' : 'b'}${xSide === 'up' ? 'r' : 'l'}`);
const toneCls = (t) => (t === 'bull' ? 'rg-on' : t === 'bear' ? 'bear' : t === 'warn' ? 'warn' : 'flat');

// ---------- regime, part 2: GIL scenarios (MMH 08), the four rate families (03.1), options and volatility (09, 20) ----------
// Growth x inflation x liquidity: eight scenarios. MMH 08 lays them out and gives the logic (a correlation needs a
// shared input: inflation as the shared input pushes stocks and bonds the same way, growth pushes them apart;
// 2020 and 2022 are the two cases). The expected sign per box is that logic applied, then checked against the
// measured 60-day stock-bond correlation (the module's "test").
function gilPanel(d) {
  const gr = d?.growth, inf = d?.inflation?.core, liq = d?.liquidity, sb = d?.stockBond;
  if (!gr || !inf || !liq) return '';
  const st = (gr.breadth.leading?.stronger || 0) + (gr.breadth.coincident?.stronger || 0), wk = (gr.breadth.leading?.weaker || 0) + (gr.breadth.coincident?.weaker || 0);
  const g = st >= wk ? 'up' : 'down', i = inf.ann3m > inf.yoy ? 'up' : 'down', l = liq.chg13wBn > 0 ? 'up' : 'down';
  const expect = (ii, ll) => (ii === 'up' ? (ll === 'down' ? { s: 1, t: 'Both fall together: bonds stop hedging (2022)' } : { s: 1, t: 'Inflation leads both: bonds a weak hedge' })
    : { s: -1, t: ll === 'up' ? 'Growth leads: bonds hedge stocks' : 'Bonds the hedge (2020)' });
  const cols = [['up', 'up'], ['up', 'down'], ['down', 'up'], ['down', 'down']];
  const cell = (gg, [ii, ll]) => { const on = gg === g && ii === i && ll === l, e = expect(ii, ll);
    return `<div class="gil-c ${on ? 'on' : ''}"><div class="small"><b>${e.s > 0 ? 'Positive' : 'Negative'}</b> stock-bond correlation</div><div class="small muted">${esc(e.t)}</div>${on ? '<span class="pill rg-on">now</span>' : ''}</div>`; };
  const head = cols.map(([ii, ll]) => `<div class="gil-h small">Inflation ${ii === 'up' ? 'rising' : 'falling'}<br>liquidity ${ll === 'up' ? 'expanding' : 'contracting'}</div>`).join('');
  const now = expect(i, l), measured = sb?.corr60d;
  const agreeTxt = measured == null ? '' : (Math.sign(measured) === now.s && Math.abs(measured) >= 0.2)
    ? `<span class="pill rg-on">agrees</span> the measured 60-day correlation is ${sgn(measured)}: the shared input looks like the one this box names.`
    : Math.abs(measured) < 0.2 ? `<span class="pill flat">unclear</span> the measured 60-day correlation is ${sgn(measured)}, too weak to name a shared input.`
    : `<span class="pill warn">disagrees</span> the measured 60-day correlation is ${sgn(measured)}: another input is in charge, or the box is mid-change. Dig into it rather than trust either.`;
  return panel('Growth × inflation × liquidity: the eight scenarios', `<div class="gil-grid"><div></div>${head}
      <div class="gil-r small"><b>Growth expanding</b></div>${cols.map((c) => cell('up', c)).join('')}
      <div class="gil-r small"><b>Growth contracting</b></div>${cols.map((c) => cell('down', c)).join('')}</div>
    <div class="kpis rq-k" style="margin-top:12px"><div><label>Growth</label><b>${g === 'up' ? 'expanding' : 'contracting'}</b><div class="small muted">${st} US series stronger, ${wk} weaker (leading and coincident, 3 months)</div></div>
      <div><label>Inflation</label><b>${i === 'up' ? 'rising' : 'falling'}</b><div class="small muted">core CPI pace ${inf.ann3m}% (3 months, annualised) vs ${inf.yoy}% a year</div></div>
      <div><label>Liquidity</label><b>${l === 'up' ? 'expanding' : 'contracting'}</b><div class="small muted">US net liquidity ${sgn(liq.chg13wBn, 0)}bn in 13 weeks</div></div></div>
    ${measured != null ? `<p class="small">${agreeTxt}</p>` : ''}
    <p class="small faint">MMH 08: growth, inflation and liquidity, each expanding or contracting, give eight scenarios, and the one in force sets the stock-bond correlation. You estimate the configuration, you do not solve it. Inflation counts as rising when its 3-month pace runs above its yearly rate (the impulse, MMH FX IV). The expected sign in each box applies the module's rule (inflation as the shared input moves stocks and bonds together, growth moves them apart); the course does not give a per-box table.</p>`, null, '', [gr.series.map((x) => sd(x.asOf, srcOf(d, x.id))), inf.asOf, sd(liq.asOf, 'fred:WALCL'), sd(sb?.asOf, 'yahoo:SPY', 'yahoo:TLT')]);
}

// The four rate families (MMH 03.1): track nominal, real, breakevens and forwards, outrights and curves. Divergences
// between them are information. Plus the course's own example model (FX V): three bond-regime checks that stack.
// Which FRED ids sit behind each rates figure (the correlations collector says which source it really used).
const RATE_IDS = { nominal: { y2: ['DGS2'], y10: ['DGS10'], y30: ['DGS30'], s2s10: ['DGS10', 'DGS2'] }, real: { y5: ['DFII5'], y10: ['DFII10'], y30: ['DFII30'], s5s10: ['DFII10', 'DFII5'] },
  breakeven: { y5: ['T5YIE'], y10: ['T10YIE'], s5s10: ['T10YIE', 'T5YIE'] }, forward: { be5y5y: ['T5YIFR'] } };
function ratesPanel(r, d, cj) {
  if (!r?.nominal) return '';
  const row = (label, x, unit = '%') => !x ? `<li><span class="grow small">${label}</span><span class="small faint">no data</span></li>`
    : `<li class="rf-row"><span class="small">${label}</span><span class="num">${x.value.toFixed(2)}${unit}</span><span class="small">${x.chg63bp == null ? '' : `${x.chg63bp > 0 ? '+' : ''}${Math.round(x.chg63bp)}bp`}</span><span>${lineSvg(x.spark, { h: 22, w: 90 })}</span></li>`;
  const fam = (title, rows) => `<div><div class="pc-h">${title}</div><ul class="list rf-list">${rows.join('')}</ul></div>`;
  const n = r.nominal, re = r.real, be = r.breakeven, fw = r.forward;
  const split = n.y10 && re.y10 && be.y10 && n.y10.chg63bp != null ? (() => { const realPart = re.y10.chg63bp, bePart = be.y10.chg63bp;
    return `<p class="small">US 10Y ${sgn(n.y10.chg63bp, 0)}bp in 3 months: real yield ${sgn(realPart, 0)}bp, inflation expectations ${sgn(bePart, 0)}bp. <b>${Math.abs(realPart) >= Math.abs(bePart) ? 'Real-rate driven' : 'Inflation-expectations driven'}</b>${Math.sign(realPart) !== Math.sign(bePart) && Math.abs(bePart) >= 5 ? ': the two moved in opposite directions, a divergence worth knowing the reason for' : ''}.</p>`; })() : '';
  const core = d?.inflation?.core;
  const checks = [
    ['Core CPI accelerating (3-month pace above the yearly rate)', core ? core.ann3m > core.yoy : null, core ? `${core.ann3m}% vs ${core.yoy}%` : ''],
    ['Front end pricing more tightening (US 2Y up more than 25bp in 3 months)', n.y2?.chg63bp != null ? n.y2.chg63bp > 25 : null, n.y2 ? `${sgn(n.y2.chg63bp, 0)}bp` : ''],
    ['Breakeven curve sloping up (10Y above 5Y)', be.s5s10 ? be.s5s10.value > 0 : null, be.s5s10 ? `${sgn(be.s5s10.value * 100, 0)}bp` : ''],
  ];
  const yes = checks.filter((c) => c[1] === true).length;
  return panel('Rates: the four families', `<div class="rf-grid">
      ${fam('Nominal', [row('US 2Y', n.y2), row('US 10Y', n.y10), row('US 30Y', n.y30), row('2s10s curve', n.s2s10)])}
      ${fam('Real', [row('5Y real', re.y5), row('10Y real', re.y10), row('30Y real', re.y30), row('5s10s real curve', re.s5s10)])}
      ${fam('Breakevens', [row('5Y breakeven', be.y5), row('10Y breakeven', be.y10), row('10Y minus 5Y', be.s5s10)])}
      ${fam('Forwards', [row('5y5y forward inflation', fw.be5y5y)])}</div>
    ${split}
    <div class="pc-h" style="margin-top:10px">The course's example model: is this a bearish bond regime?</div>
    <ul class="list">${checks.map(([t, ok, v]) => `<li><span class="pill ${ok === true ? 'bear' : ok === false ? 'flat' : 'flat'}">${ok === true ? 'yes' : ok === false ? 'no' : '—'}</span><span class="grow small">${esc(t)}</span><span class="num small">${esc(v)}</span></li>`).join('')}</ul>
    <p class="small"><b>${yes} of 3</b> point to a bearish bond regime.${yes === 3 ? ' All three agree: in the course\'s example this is when an execution rule (a moving-average cross, a 3-standard-deviation stop) would take over.' : ' The checks stack, they do not average: the example acts only when all three agree.'}</p>
    <p class="small faint">MMH 03.1: track four families across outrights and curves; divergences between them are information. MMH FX V: a model is stacked if/then checks leading to an action. "Pricing more tightening" uses the 2Y as a proxy for the forward curve (no free OIS path). Changes are 3 months. US Treasury daily curves (FRED DGS2/10/30, DFII5/10/30, T5YIE, T10YIE, T5YIFR when the Treasury file fails).</p>`, null, '', Object.entries(r).flatMap(([fam, f]) => Object.entries(f || {}).map(([k, x]) => sd(x?.asOf, (RATE_IDS[fam]?.[k] || []).map((id) => srcOf(cj, id))))));
}

// Options and volatility (MMH 09 Options Signals, 20 Volatility Products): positioning where real money is at risk.
// Bank baskets (Ozkar, 29 Nov 2026): rate hikes help banks whose loans reprice faster than their deposits (big
// banks, asset-sensitive) and hurt banks whose deposits reprice first (online banks, liability-sensitive). The
// baskets and ratios show which side the market rewards; KRE against the US 2Y is the SVB (March 2023) check.
function banksPanel(b, cj) {
  if (!b?.baskets?.asset?.read && !b?.etfs?.KRE) return '';
  const pct = (n) => (n == null ? '—' : `<span class="${n > 0 ? 'up' : n < 0 ? 'down' : 'muted'}">${n > 0 ? '+' : ''}${n.toFixed(1)}%</span>`);
  const card = (label, sub, r) => !r ? '' : `<div class="vg"><div class="small"><b>${esc(label)}</b> <span class="faint">${esc(sub)}</span></div>
      <div class="vg-v"><span class="num big">${r.value.toFixed(r.value >= 10 ? 1 : 3)}</span><span class="small">1m ${pct(r.chg21pct)} · 3m ${pct(r.chg63pct)}</span></div>
      ${lineSvg(r.spark, { h: 34, w: 200, label })}
      <div class="small">${pctileBar(r.pctile1y)} <span class="faint">of its last year</span></div></div>`;
  const A = b.baskets.asset, Lb = b.baskets.liability, R = b.ratios, E = b.etfs, st = b.stress;
  const stTxt = !st ? '' : st.state === 'pricing out hikes'
    ? `<span class="pill bear">pricing out hikes</span> KRE ${st.kre21pct}% and the US 2Y ${bpTxt(st.us2y21bp)} in a month: the SVB pattern. Bank stress is one of the fastest ways hike pricing collapses; USD-bullish and Fed-hike views are at risk.`
    : st.state === 'bank stress'
    ? `<span class="pill warn">bank stress</span> KRE ${st.kre21pct}% in a month, but the US 2Y only ${bpTxt(st.us2y21bp)}: stress without hikes being priced out yet. Watch the 2Y.`
    : `<span class="pill rg-on">calm</span> KRE ${st.kre21pct > 0 ? '+' : ''}${st.kre21pct}% and the US 2Y ${bpTxt(st.us2y21bp)} in a month: no sign of bank stress pricing hikes out.`;
  const al = R.assetOverLiability, kx = R.kreOverXlf;
  const alTxt = !al || al.chg21pct == null ? '' : al.chg21pct > 0
    ? `Big banks beating online banks (${pct(al.chg21pct)} in a month): the market rewards cheap, sticky deposits, which reads as rates staying high.`
    : `Online banks beating big banks (${pct(al.chg21pct)} in a month): deposit costs look less of a threat, which reads as the market leaning toward lower rates.`;
  const kxTxt = !kx || kx.chg21pct == null ? '' : kx.chg21pct < -3
    ? `Regional banks lagging the financial sector (KRE ÷ XLF ${pct(kx.chg21pct)} in a month): smaller lenders under more pressure than big ones. If KRE keeps sliding, check the stress line above.`
    : `Regional banks keeping up with the financial sector (KRE ÷ XLF ${pct(kx.chg21pct)} in a month): no stress concentrated in smaller lenders.`;
  // Weekly FRED: deposits leaving banks and banks borrowing at the Fed's discount window both led SVB.
  const bn = (n, sign) => (n == null ? '—' : `${sign && n > 0 ? '+' : n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 1 })}bn`);
  const wcard = (label, sub, r, foot) => !r ? '' : `<div class="vg"><div class="small"><b>${esc(label)}</b> <span class="faint">${esc(sub)}</span></div>
      <div class="vg-v"><span class="num big">${bn(r.value)}</span><span class="small">4w ${bn(r.chg4w, true)} · 1y ${pct(r.chg52wPct)}</span></div>
      ${lineSvg(r.spark, { h: 34, w: 200, label })}
      <div class="small faint">${foot} · week of ${esc(r.asOf)}</div></div>`;
  const D = b.deposits, F = b.fedCredit;
  const dTxt = !D || D.chg4wPct == null ? '' : D.chg4wPct <= -1
    ? `<span class="pill bear">deposits leaving</span> Bank deposits ${bn(D.chg4w, true)} (${pct(D.chg4wPct)}) in 4 weeks. Outflows forced the 2023 bank failures: banks must pay up to keep funding, which squeezes the liability-sensitive side first.`
    : D.chg4wPct < 0
    ? `Bank deposits edging down (${bn(D.chg4w, true)} in 4 weeks, ${pct(D.chg52wPct)} in a year): no run, but watch for it to speed up.`
    : `Bank deposits growing (${bn(D.chg4w, true)} in 4 weeks, ${pct(D.chg52wPct)} in a year): funding is not a problem.`;
  const fTxt = !F || F.chg4w == null ? '' : F.chg4w >= 5
    ? `<span class="pill bear">discount window</span> Banks borrowed ${bn(F.chg4w, true)} more from the Fed in 4 weeks (now ${bn(F.value)}). Banks use it when market funding fails; at SVB it hit ${bn(F.high.value)} (${esc(F.high.asOf)}).`
    : `Fed discount-window loans at ${bn(F.value)} (${bn(F.chg4w, true)} in 4 weeks), against ${bn(F.high.value)} at the ${esc(F.high.asOf.slice(0, 7))} peak: no funding stress.`;
  const miss = [...(A.missing || []), ...(Lb.missing || [])];
  return panel('Banks: who wins from hikes', `<div class="vg-grid">
      ${card('Big banks', `asset-sensitive: ${A.members.join(', ')}`, A.read)}
      ${card('Online banks', `liability-sensitive: ${Lb.members.join(', ')}`, Lb.read)}
      ${card('Big ÷ online', 'rising = hikes favour lenders', al)}
      ${card('KRE ÷ XLF', 'regional vs the financial sector', kx)}
      ${card('KRE ÷ S&P × 1000', 'banks vs the market', R.kreOverSpx1000)}
      ${card('KRE', 'regional banks ETF', E.KRE)}
      ${card('KBE', 'all US banks, equal weight', E.KBE)}
      ${card('XLF', 'financial sector, big-bank heavy', E.XLF)}
      ${wcard('Bank deposits', 'all US commercial banks', D, 'FRED DPSACBW027SBOG, weekly')}
      ${wcard('Fed lending to banks', 'discount window (primary credit)', F, 'FRED WLCFLPCL, weekly')}</div>
    ${miss.length ? `<div class="note small">Missing today, basket runs without them: ${esc(miss.join(', '))}.</div>` : ''}
    <div class="pc-h" style="margin-top:12px">What it says</div>
    <ul class="list small">
      ${stTxt ? `<li><span class="grow">${stTxt}</span></li>` : ''}
      ${alTxt ? `<li><span class="grow">${alTxt}</span></li>` : ''}
      ${kxTxt ? `<li><span class="grow">${kxTxt}</span></li>` : ''}
      ${dTxt ? `<li><span class="grow">${dTxt}</span></li>` : ''}
      ${fTxt ? `<li><span class="grow">${fTxt}</span></li>` : ''}
    </ul>
    <p class="small faint">Net interest income = what a bank earns on loans minus what it pays on deposits. Both reprice with the policy rate, at different speeds. Baskets are equal weight, rebalanced daily, from 100 at the first day every member traded. Deposits and Fed lending are weekly (released Friday and Thursday, about a week late): deposits down 1% or more in 4 weeks, or discount-window loans up $5bn or more, flag funding stress. Stress check: KRE down 10% or more over 21 trading days = bank stress; with the US 2Y down 25bp or more = pricing out hikes (SVB, March 2023: KRE fell 25-30% and the 2Y over 100bp in three days). Sensitivity changes each quarter: check each bank's latest 10-Q ("net interest income sensitivity") before trusting a label. From Ozkar, 29 Nov 2026.</p>`, null, '', [sd(A.read?.asOf, (A.members || []).map((t) => `yahoo:${t}`)), sd(Lb.read?.asOf, (Lb.members || []).map((t) => `yahoo:${t}`)), sd(st?.asOf, 'yahoo:KRE', srcOf(cj, 'DGS2')), sd(D?.asOf, 'fred:DPSACBW027SBOG'), sd(F?.asOf, 'fred:WLCFLPCL')]);
}

function volPanel(v) {
  if (!v?.gauges?.length) return '';
  const g = Object.fromEntries(v.gauges.map((x) => [x.key, x]));
  const card = (x) => `<div class="vg"><div class="small"><b>${esc(x.label)}</b> <span class="faint">${esc(x.market)}</span></div>
      <div class="vg-v"><span class="num big">${x.value.toFixed(x.value > 50 ? 1 : 2)}</span><span class="small">${x.chg21bp == null ? '' : `${x.chg21bp > 0 ? '+' : ''}${x.chg21bp.toFixed(1)} in 1 month`}</span></div>
      ${lineSvg(x.spark, { h: 34, w: 200, label: x.label })}
      <div class="small">${pctileBar(x.pctile1y)} <span class="faint">of its last year</span></div>
      ${x.rv20 != null ? `<div class="small">realised ${x.rv20.toFixed(1)} · <span class="${x.premium >= 0 ? '' : 'warn-t'}">${x.premium >= 0 ? 'premium' : 'discount'} ${Math.abs(x.premium).toFixed(1)}</span></div>` : ''}</div>`;
  const prem = v.gauges.filter((x) => x.premium != null);
  const premTxt = prem.map((x) => `${x.label} ${x.premium >= 0 ? 'above' : 'below'} what ${x.key === 'vix' ? 'the S&P' : x.key === 'ovx' ? 'oil' : 'gold'} has moved`).join(', ');
  const tr = v.term?.vixOverVix3m, t9 = v.term?.vix9dOverVix;
  const termTxt = !tr ? '' : tr.value > 1.02 ? `<span class="pill bear">inverted</span> VIX above 3-month VIX (${tr.value.toFixed(2)}): fear is priced for now, not later. Stress in progress.`
    : tr.value < 0.9 ? `<span class="pill rg-on">steep</span> VIX well below 3-month VIX (${tr.value.toFixed(2)}): calm now, risk priced further out. The normal shape.`
    : `<span class="pill warn">flat</span> VIX close to 3-month VIX (${tr.value.toFixed(2)}): near-term worry about level with the longer view.`;
  const ev = t9 && t9.value > 1.03 ? ` The 9-day VIX sits above the 30-day (${t9.value.toFixed(2)}): something in the next days is being hedged.` : '';
  const lead = ['vix', 'move', 'ovx', 'gvz'].map((k) => g[k]).filter(Boolean).sort((a, b) => b.pctile1y - a.pctile1y)[0];
  return panel('Options and volatility: where the money is at risk', `<div class="vg-grid">${v.gauges.map(card).join('')}</div>
    <div class="pc-h" style="margin-top:12px">What it says</div>
    <ul class="list small">
      ${lead ? `<li><span class="grow">Stress sits highest in <b>${esc(lead.market)}</b> (${esc(lead.label)} at ${lead.pctile1y} of 100 in its year). The gauge that moves first shows which market carries the macro risk.</span></li>` : ''}
      ${termTxt ? `<li><span class="grow">${termTxt}${ev}</span></li>` : ''}
      ${prem.length ? `<li><span class="grow">Implied against realised: ${esc(premTxt)}. A premium means hedgers are paying up for protection; a discount means the market is moving more than options price, so realised stress is running ahead.</span></li>` : ''}
    </ul>
    <p class="small faint">MMH 09: no dollars, no signal: options premiums show real supply and demand for exposure, which is why the course reads positioning here rather than in surveys or COT. MMH 20: read VIX (stocks), MOVE (bonds) and FX vol together; divergence locates the stress. Realised = 20-day, annualised. Not here: FX implied vol and risk reversals, skew and open interest by strike (no free feed); CME CVOL and broker platforms carry them. Yahoo: ^VIX, ^VIX3M, ^VIX9D, ^MOVE, ^OVX, ^GVZ, ^VVIX, ^SKEW.</p>`, null, '', v.gauges.map((x) => sd(x.asOf, `yahoo:^${String(x.key).toUpperCase()}`)));
}

// Regime at a glance: one line per view, so the views can confirm (or contradict) each other before reading on.
function regimeGlance(c, drv, card, polName, creName) {
  const lines = [];
  const gs = c?.regime?.gauges || [], on = gs.filter((g) => g.read === 'on').length, off = gs.filter((g) => g.read === 'off').length;
  if (gs.length) lines.push(['Risk appetite', off > on ? 'risk-off' : on > off ? 'risk-on' : 'mixed', `${off} of ${gs.length} gauges risk-off, ${on} risk-on`, off > on ? 'bear' : on > off ? 'bull' : 'flat']);
  if (card?.currencies) {
    const DIRV = { rising: 1, steady: 0, falling: -1 }, Q = { '-1,1': 'stagflation', '1,1': 'reflation', '-1,-1': 'deflationary slowdown', '1,-1': 'goldilocks' };
    const act = CCYS.filter((x) => (card.active || ['USD', 'EUR', 'JPY', 'GBP']).includes(x));
    const where = act.map((x) => { const r = card.currencies[x]; const k = `${DIRV[r?.growth?.dir] ?? 0},${DIRV[r?.inflation?.dir] ?? 0}`; return `${x} ${Q[k] || 'on the line'}`; });
    lines.push(['My currencies (scorecard)', '', where.join(' · '), 'flat']);
  }
  const gr = drv?.growth, inf = drv?.inflation?.core, liq = drv?.liquidity;
  if (gr && inf && liq) {
    const st = (gr.breadth.leading?.stronger || 0) + (gr.breadth.coincident?.stronger || 0), wk = (gr.breadth.leading?.weaker || 0) + (gr.breadth.coincident?.weaker || 0);
    lines.push(['US growth, inflation, liquidity', '', `growth ${st >= wk ? 'rising' : 'slowing'} · inflation ${inf.ann3m > inf.yoy ? 'rising' : 'falling'} · liquidity ${liq.chg13wBn > 0 ? 'expanding' : 'contracting'}`, 'flat']);
  }
  if (polName) lines.push(['Policy map (real yield × inflation expectations)', '', polName, 'flat']);
  const rows = drv?.regimes?.rows || [];
  if (rows.length) {
    const n = (k) => rows.filter((r) => r.state === k).length, top = ['down-volatile', 'down-calm', 'up-volatile', 'up-calm'].sort((a, b) => n(b) - n(a))[0];
    const L = { 'up-calm': 'rising, calm', 'up-volatile': 'rising, volatile', 'down-calm': 'falling, calm', 'down-volatile': 'falling, volatile' };
    const dxy = rows.find((r) => r.name === 'DXY');
    lines.push(['Markets: trend × volatility', '', `most common: ${L[top]} (${n(top)} of ${rows.length})${dxy ? ` · DXY ${L[dxy.state]}` : ''}`, 'flat']);
  }
  if (creName) lines.push(['Bonds (duration × credit)', '', creName, 'flat']);
  if (!lines.length) return '';
  return panel('Regime at a glance', `<div class="rg-glance">${lines.map(([k, v, t, cls]) => `<div class="rg-gl-row"><span class="small muted">${esc(k)}</span><span>${v ? `<span class="pill ${cls}">${esc(v)}</span> ` : ''}<span class="small">${esc(t)}</span></span></div>`).join('')}</div>
    <p class="small faint">One line per view; each has its own section below. When most point the same way, the regime is confirmed; when they split, it is in transition.</p>`);
}

render.regime = async (main) => {
  const [c, pb, drv, idx] = await Promise.all([loadLive('correlations', true).catch(() => null), load('playbook', true).catch(() => null), loadLive('drivers', true).catch(() => null), loadLive('scorecard-index', true).catch(() => null)]);
  const wk = (idx?.weeks || []).filter((w) => w.monday <= scMonday()).sort((a, b) => (a.monday < b.monday ? 1 : -1))[0];
  const card = wk ? await loadLive(`scorecard-${wk.monday}`, true).catch(() => null) : null;
  let polName = null, creName = null;
  const sec = (id) => pb?.sections?.find((s) => s.id === id);
  const pol = c?.maps?.policy, cre = c?.maps?.credit, ig = c?.maps?.ig;

  let policyPanel = '';
  const qd = sec('quadrant');
  if (pol && qd) {
    const boxes = Object.fromEntries(qd.boxes.map((b) => [b.pos, b])), here = quadOf(pol.xSide, pol.ySide), b = boxes[here];
    const nearest = boxes[`${pol.y >= 0 ? 't' : 'b'}${pol.x >= 0 ? 'r' : 'l'}`];
    const near = here ? '' : `<div class="note small">On the line: ${pol.xSide === 'line' ? 'real yields' : 'inflation expectations'} moved less than ${pol.band}bp in 3 months, so no box is clear yet. Nearest: ${esc(nearest.name)}.</div>`;
    polName = b?.name || (nearest ? `on the line, nearest ${nearest.name}` : null);
    policyPanel = panel('Policy-regime map: where we are', `<div class="rq-wrap"><div>${quadrantMap({ xLabels: qd.xAxis, yLabels: qd.yAxis, boxes, here, x: pol.x, y: pol.y, band: pol.band, trail: pol.trail.map((t) => ({ ...t, label: LAG_LABEL[t.lag] })), aria: 'Policy-regime map with today placed' })}</div>
      <div>${near}${b ? `<div class="rq-here"><span class="pill ${toneCls(b.tone)}">${esc(b.name)}</span> <span class="small muted">${esc(b.why)}</span></div><ul class="list small">${b.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
        <div class="kpis rq-k"><div><label>US 10Y real yield</label><span class="num big">${pol.xNow.toFixed(2)}%</span><div class="small">${bpTxt(pol.x)} in 3 months</div></div>
          <div><label>5-year inflation expectations</label><span class="num big">${pol.yNow.toFixed(2)}%</span><div class="small">${bpTxt(pol.y)} in 3 months</div></div></div>
        <p class="small faint">${esc(qd.intro)} Placed from the 3-month change of each (10Y real yield DFII10 and 5Y breakeven T5YIE); a move under ${pol.band}bp counts as on the line. The trail shows the same reading 1, 3 and 6 months ago. <a href="playbook.html#pb-quadrant">Playbook →</a></p></div></div>`, null, '', sd(pol.asOf, srcOf(c, 'DFII10'), srcOf(c, 'T5YIE')));
  }

  let creditPanel = '';
  const cg = sec('credit-grid');
  if (cre && cg) {
    // Playbook grid: rows = yields rising (top) / falling, columns = spreads calm (left) / widening (right).
    const boxes = { tl: { name: cg.cells[0][0], tone: cg.tones[0][0] }, tr: { name: cg.cells[0][1], tone: cg.tones[0][1] }, bl: { name: cg.cells[1][0], tone: cg.tones[1][0] }, br: { name: cg.cells[1][1], tone: cg.tones[1][1] } };
    const here = quadOf(cre.ySide, cre.xSide), b = boxes[here];
    const nearest = boxes[`${cre.x >= 0 ? 't' : 'b'}${cre.y >= 0 ? 'r' : 'l'}`];
    const near = here ? '' : `<div class="note small">On the line: ${cre.xSide === 'line' ? 'the 10Y yield' : 'credit spreads'} moved less than ${cre.band}bp in a month. Nearest: ${esc(nearest.name)}.</div>`;
    creName = b?.name || (nearest ? `on the line, nearest ${nearest.name}` : null);
    creditPanel = panel('Bonds: duration × credit, where we are', `<div class="rq-wrap"><div>${quadrantMap({ xLabels: cg.cols, yLabels: [cg.rows[1], cg.rows[0]], boxes, here, x: cre.y, y: cre.x, band: cre.band, trail: cre.trail.map((t) => ({ lag: t.lag, x: t.y, y: t.x, label: LAG_LABEL[t.lag] })), aria: 'Duration by credit with today placed' })}</div>
      <div>${near}${b ? `<div class="rq-here"><span class="pill ${toneCls(b.tone)}">${esc(b.name)}</span></div>` : ''}
        <div class="kpis rq-k"><div><label>US 10Y yield</label><span class="num big">${cre.xNow.toFixed(2)}%</span><div class="small">${bpTxt(cre.x)} in 1 month</div></div>
          <div><label>High-yield spread</label><span class="num big">${cre.yNow.toFixed(2)}%</span><div class="small">${bpTxt(cre.y)} in 1 month</div></div>
          ${ig ? `<div><label>Investment-grade spread</label><span class="num big">${ig.yNow.toFixed(2)}%</span><div class="small">${bpTxt(ig.y)} in 1 month</div></div>` : ''}</div>
        <p class="small faint">${esc(cg.intro)} Placed from the 1-month change of the US 10Y yield (DGS10) and the high-yield spread (ICE BofA, FRED BAMLH0A0HYM2); investment grade alongside as a check: when it widens too, the stress is broad. A move under ${cre.band}bp counts as on the line. Trail: 1 week, 1 month and 3 months ago. <a href="playbook.html#pb-credit-grid">Playbook →</a></p></div></div>`, null, '', [sd(cre.asOf, srcOf(c, 'DGS10'), srcOf(c, 'BAMLH0A0HYM2')), sd(ig?.asOf, srcOf(c, 'BAMLC0A0CM'))]);
  }

  main.innerHTML = head('Regime', 'Which regime are we in? In the course\'s order: risk appetite, then growth, inflation and liquidity, then where policy and bonds place us, and options as the timing layer on top. Each box names what the tide tends to favour: a default, not a law.', '<a class="btn" href="drivers.html">Drivers →</a>') +
    (c ? regimeGlance(c, drv, card, polName, creName) + regimeBanner(c.regime) + (card ? regimeDialHtml(card) : '') + gilPanel(drv) + policyPanel + marketRegimesPanel(drv?.regimes)
      + foldExtra(creditPanel + ratesPanel(c.rates, drv, c) + banksPanel(c.banks, c) + volPanel(c.vol), 4) : '<section class="panel"><div class="empty">No regime data yet: it is written nightly by scripts/correlations.mjs.</div></section>');
};

// ---------- bonds & credit (Tier 1: Alfie Kerswell's credit and rates reads) ----------
// Two snapshots merged per series in the browser: data/bonds.json (CI, free sources, close history) and
// data/bonds-tv.json (local Claude task, TradingView latest values twice a day). Newer wins; every value says
// where it came from and when. All math in assets/bonds-logic.js. States what moved, never a call.
const BC_ROWS = [['US10Y', 'US2Y', 'US'], ['DE10Y', 'DE2Y', 'Germany'], ['GB10Y', 'GB2Y', 'UK'], ['JP10Y', 'JP2Y', 'Japan'], ['JP30Y', null, 'Japan 30Y'],
  ['CA10Y', 'CA2Y', 'Canada'], ['AU10Y', 'AU2Y', 'Australia'], ['NZ10Y', null, 'New Zealand'], ['CH10Y', null, 'Switzerland'], ['FR10Y', null, 'France'], ['IT10Y', null, 'Italy']];
const BC_CHECK = { treasuries: ['Treasuries bid', 'US 10Y yield down', 'bp'], curve: ['Curve bull-steepens', '2s10s up while the 2Y falls', 'bp'],
  vix: ['VIX up', 'points', 'pt'], credit: ['Credit wider', 'HYG/IEF down (live credit read)', '%'] };
render.bonds = async (main) => {
  const B = window.BondsLogic;
  const [ci, tv] = await Promise.all([loadLive('bonds', true).catch(() => null), loadLive('bonds-tv', true).catch(() => null)]);
  const intro = 'Credit and bonds the way Alfie Kerswell reads them: is credit confirming the equity move, are his four risk-off checks lit, is the bond rally easing borrowing costs (real yield + credit spread), and what are yields doing outside the US. Free sources nightly, TradingView twice a day; the newer value wins.';
  if (!B || (!ci && !tv)) { main.innerHTML = head('Bonds & Credit', intro) + '<section class="panel"><div class="empty">No bonds data yet: written by scripts/desk-bonds.mjs (nightly) and the "Desk bonds from TradingView" task.</div></section>'; return; }
  const today = ymd(), m = B.mergeSeries(ci, tv, today), U = (k) => B.KEYS[k]?.unit || 'yield', cl = (k) => m[k]?.closes || null;
  const hhmm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const unitTxt = (u) => (u === 'price' ? '%' : u === 'points' ? 'pt' : 'bp');
  // Sign and colour from the rounded figure, so a -0.04 move reads 0.0, not a red -0.0.
  const sg = (v, u, d) => { if (v == null) return '<span class="faint">—</span>';
    const t = Number(v).toFixed(d ?? (u === 'price' ? 2 : 1)), r = Number(t) || 0;
    return `<span class="num ${r > 0 ? 'up' : r < 0 ? 'down' : ''}">${r > 0 ? '+' : ''}${r === 0 ? t.replace('-', '') : t}${u}</span>`; };
  const when = (k) => {
    const e = m[k]; if (!e) return '<span class="faint small">no data</span>';
    const l = e.src ? srcLink(e.src, e.asOf) : null, src = l ? ` · <a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)} ↗</a>` : '';
    const t = e.live ? `live ${hhmm(e.live.time)}` : `${U(k) === 'oas' ? 'ICE via FRED, ' : ''}${esc(fmtDate(e.asOf))}`;
    return `<span class="small ${e.stale ? 'warn-t' : 'faint'}">${t}${e.stale ? ' (stale)' : ''}${src}</span>`;
  };
  // 1d / 5d / 1m for a key: from its history, or TradingView's summary changes for the series with no free history.
  const moves = (k) => {
    const s = cl(k), u = U(k), ch = m[k]?.changes;
    const d1 = B.dayMove(s, u)?.value ?? ch?.d1 ?? null, c5 = B.changeOver(s, 5, u) ?? ch?.c5 ?? null, c21 = B.changeOver(s, 21, u) ?? ch?.c21 ?? null;
    return { d1, c5, c21 };
  };
  const stamps = (...keys) => keys.filter((k) => m[k]).map((k) => sd(m[k].asOf, m[k].src));

  // Risk-off checks
  const rc = B.riskChecks(m), cve = B.creditVsEquity(m);
  const live = m.US10Y?.live ? `today so far (live ${hhmm(m.US10Y.live.time)})` : `last session${m.US10Y ? `, ${esc(fmtDate(m.US10Y.asOf))}` : ''}`;
  const dots = (c) => `<span class="bc-dots" aria-label="${c.score} of ${c.of}">${c.items.map((i) => `<i class="${i.pass === null ? 'nd' : i.pass ? 'on' : ''}"></i>`).join('')}</span>`;
  const vTone = (c) => (c.of < 3 ? 'flat' : c.score >= 4 ? 'bear' : c.score === 3 ? 'warn' : c.score === 2 ? 'flat' : 'rg-on');
  const checkCol = (title, c) => `<div class="bc-col"><div class="bc-col-h"><b>${title}</b> ${dots(c)} <span class="num big">${c.score}/${c.of}</span> <span class="pill ${vTone(c)}">${esc(c.verdict)}</span></div>
    <table class="bc-table"><tbody>${c.items.map((i) => { const [name, what, u] = BC_CHECK[i.key];
      return `<tr><td>${i.pass === null ? '<span class="faint">–</span>' : i.pass ? '<span class="bc-yes">✓</span>' : '<span class="faint">✗</span>'}</td><td>${esc(name)}<div class="faint small">${esc(what)}${i.to && m.US10Y && i.to !== m.US10Y.closes.at(-1)[0] ? ` · <span class="warn-t">to ${esc(fmtDate(i.to))}</span>` : ''}</div></td><td>${sg(i.value, u)}</td><td class="faint small">${i.typical == null ? 'not enough history' : `needs ${Number(i.typical).toFixed(u === '%' ? 2 : 1)}${u}`}</td></tr>`; }).join('')}</tbody></table></div>`;
  const cveTone = cve.word.includes('real break') || cve.word.includes('not confirming') ? 'bear' : cve.word.includes('positioning') ? 'warn' : 'flat';
  const checksPanel = panel('Risk-off checks', `<div class="bc-two">${checkCol(live, rc.day)}${checkCol('Last 5 sessions', rc.week)}</div>
    <div class="bc-cve"><b>Credit vs equity (5 sessions)</b> <span class="pill ${cveTone}">${esc(cve.word)}</span> <span class="small muted">S&amp;P ${sg(cve.es5d, '%')} · HYG/IEF ${sg(cve.credit5d, '%')}</span></div>
    <p class="small faint">Alfie's four checks: treasuries bid, curve bull-steepens, VIX up, credit wider. Three of four = scare, all four = genuine growth risk-off, two = rotation / in between. A check is lit when the move is at least one typical move (standard deviation of daily moves over the 60 sessions before; ×√5 over 5 sessions) in the risk-off direction. Credit vs equity: stocks down with credit holding = positioning, reversible; credit falling with them = real break; credit falling while stocks bounce = bounce not confirmed. The ICE high-yield spread is in Credit below but does not decide: it lags a day.</p>`,
    null, '', stamps('US10Y', 'US2Y', 'VIX', 'HYG', 'IEF', 'ES'));

  // Credit
  const etfRow = (k) => { const mv = moves(k), e = m[k];
    return `<tr><td>${esc(B.KEYS[k].label)}</td><td class="num">${e ? e.closes.at(-1)[1].toFixed(2) : '—'}</td><td>${sg(mv.d1, '%')}</td><td>${sg(mv.c5, '%')}</td><td>${sg(mv.c21, '%')}</td><td>${when(k)}</td></tr>`; };
  const ratio = cl('HYG') && cl('IEF') ? B.ratioSeries(cl('HYG'), cl('IEF')) : [];
  const rMv = { d1: B.dayMove(ratio, 'price')?.value, c5: B.changeOver(ratio, 5, 'price'), c21: B.changeOver(ratio, 21, 'price') };
  const oasRow = (k) => { const s = cl(k), e = m[k], p = B.percentile(s, 260);
    return `<tr><td>${esc(B.KEYS[k].label)}</td><td class="num">${e ? Math.round(e.closes.at(-1)[1] * 100) + 'bp' : '—'}</td><td>${sg(B.changeOver(s, 5, 'oas'), 'bp', 0)}</td><td>${sg(B.changeOver(s, 21, 'oas'), 'bp', 0)}</td><td>${p == null ? '—' : pctileBar(p)}</td><td>${when(k)}</td></tr>`; };
  const fl = B.creditFlags(m);
  const flags = [fl.hy50 ? `<span class="pill warn">High yield +${Math.round(fl.hy21bp)}bp in a month</span>` : '', fl.cccFaster ? `<span class="pill warn">CCC widening faster than high yield (+${Math.round(fl.ccc21bp)}bp vs +${Math.round(fl.hy21bp)}bp)</span>` : ''].filter(Boolean).join(' ');
  const creditPanel = panel('Credit', `${flags ? `<div class="bc-flags">${flags}</div>` : ''}
    <div class="bc-two"><div><table class="bc-table"><thead><tr><th>Fund</th><th>Price</th><th>1d</th><th>5d</th><th>1m</th><th></th></tr></thead><tbody>${['HYG', 'JNK', 'LQD', 'BKLN'].map(etfRow).join('')}</tbody></table></div>
      <div><div class="bc-col-h"><b>HYG / IEF</b> <span class="small muted">high-yield bonds against Treasuries: the live credit read</span></div>
        <div class="small">1d ${sg(rMv.d1, '%')} · 5d ${sg(rMv.c5, '%')} · 1m ${sg(rMv.c21, '%')}</div>${lineSvg(ratio.slice(-60), { w: 300, h: 70, label: 'HYG/IEF, 60 sessions' })}</div></div>
    <table class="bc-table"><thead><tr><th>Spread (ICE OAS)</th><th>Level</th><th>1w</th><th>1m</th><th>1-year range</th><th></th></tr></thead><tbody>${['CCC', 'HY', 'BBB', 'IG'].map(oasRow).join('')}</tbody></table>
    <p class="small faint">Flags: high yield +50bp or more over 21 sessions; CCC's 21-session widening more than twice high yield's. Spreads are ICE BofA option-adjusted spreads via FRED, a day late. Alfie: an equity bounce credit does not confirm usually fails.</p>`,
    null, '', stamps('HYG', 'JNK', 'LQD', 'BKLN', 'IEF', 'CCC', 'HY', 'BBB', 'IG'));

  // Borrowing rate + 10Y split
  const br = B.borrowingRate(m), last = (s) => (s?.length ? s.at(-1)[1] : null);
  const brHy = br.hy.slice(-260), brIg = br.ig.slice(-260);
  const borrowPanel = panel('Borrowing rate: real yield + credit spread', `<div class="bc-two"><div>
      <div class="kpis bc-k"><div><label>Real 10Y + high yield</label><span class="num big">${last(brHy) == null ? '—' : last(brHy).toFixed(2) + '%'}</span><div class="small">1m ${sg(B.changeOver(brHy, 21, 'yield'), 'bp', 0)}</div></div>
        <div><label>Real 10Y + investment grade</label><span class="num big">${last(brIg) == null ? '—' : last(brIg).toFixed(2) + '%'}</span><div class="small">1m ${sg(B.changeOver(brIg, 21, 'yield'), 'bp', 0)}</div></div></div>
      ${lineSvg(brHy, { w: 300, h: 90, label: 'Real 10Y + HY, 1 year', extra: brIg.length ? [{ data: brIg, color: 'var(--faint)', offset: Math.max(0, brHy.length - brIg.length) }] : [] })}
      <div class="small faint">Solid: real 10Y + high yield. Faint: real 10Y + investment grade. One year.</div></div>
    <div><div class="bc-col-h"><b>Where the 10Y move came from</b> <select id="bc-win"><option value="20">20 sessions</option><option value="60">60 sessions</option><option value="date">since a date…</option></select> <input type="date" id="bc-from" hidden></div><div id="bc-split"></div></div></div>
    <p class="small faint">Alfie (15 Dec): for anyone but the government the borrowing rate is real yield plus credit spread, so a bond rally eases conditions only if this sum falls. Split the nominal 10Y change into its real leg (TIPS, DFII10) and its breakeven leg (inflation expectations, T10YIE): a rally out of breakevens is the market pricing damage, not relief.</p>`,
    null, '', stamps('REAL10Y', 'HY', 'IG', 'US10Y', 'BE10Y'));

  // Global 10Y board
  const us = cl('US10Y');
  const boardRow = ([k, k2, name]) => { const e = m[k], mv = moves(k);
    if (!e) return `<tr><td>${esc(name)}</td><td colspan="7" class="faint small">no data</td></tr>`;
    const g = k === 'US10Y' ? null : B.gap(e.closes, us), gs = k === 'US10Y' || !us ? [] : B.diffSeries(e.closes, us);
    const g1m = gs.length > 21 ? B.changeOver(gs, 21, 'yield') : null;
    const c2 = k2 && cl(k2) ? B.gap(e.closes, cl(k2)) : null;
    const gTxt = g ? `<span class="num">${g.bp > 0 ? '+' : ''}${Math.round(g.bp)}bp</span>${g.dateA !== g.dateB ? `<div class="faint small" title="The two legs have different dates">${esc(fmtDate(g.dateA))} vs ${esc(fmtDate(g.dateB))}</div>` : ''}` : '<span class="faint">—</span>';
    return `<tr><td>${esc(name)}</td><td class="num">${e.closes.at(-1)[1].toFixed(2)}%</td><td>${sg(mv.d1, 'bp')}</td><td>${sg(mv.c5, 'bp')}</td><td>${sg(mv.c21, 'bp')}</td><td>${gTxt}${g1m == null ? '' : ` <span class="small">1m ${sg(g1m, 'bp', 0)}</span>`}</td><td>${c2 ? `<span class="num">${Math.round(c2.bp)}bp</span>` : '<span class="faint">—</span>'}</td><td>${when(k)}</td></tr>`; };
  const der = tv?.derived || {};
  // Both legs from one source: TradingView's benchmark bonds (bonds-tv.json derived). The Bundesbank curve 10Y sits
  // ~5-10bp off the benchmark Bund, so Italy (TradingView) minus Germany (Bundesbank) would mix two curves.
  const spreadRow = (name, a, b, s) => { const g = s?.length ? { bp: s.at(-1)[1], dateA: s.at(-1)[0], dateB: s.at(-1)[0] } : m[a] && m[b] ? B.gap(m[a].closes, m[b].closes) : null, c21 = s?.length > 21 ? B.changeOver(s, 21, 'points') : null;
    const old = g && B.businessDays(g.dateA < g.dateB ? g.dateA : g.dateB, today) > B.RULES.staleDays;
    const dt = g ? `<div class="small ${old ? 'warn-t' : 'faint'}">${g.dateA !== g.dateB ? `${esc(fmtDate(g.dateA))} vs ${esc(fmtDate(g.dateB))}` : esc(fmtDate(g.dateA))}${old ? ' (stale)' : ''}</div>` : '';
    return `<tr><td>${esc(name)}</td><td>${g ? `<span class="num">${Math.round(g.bp)}bp</span>${dt}` : '<span class="faint">no data</span>'}</td><td>${c21 == null ? '<span class="faint small">building history</span>' : sg(c21, 'bp', 0)}</td><td style="width:40%">${s?.length > 1 ? lineSvg(s.slice(-60), { w: 300, h: 40, label: name }) : '<span class="faint small">fills in day by day</span>'}</td></tr>`; };
  const boardPanel = panel('10-year yields', `<table class="bc-table"><thead><tr><th>Market</th><th>10Y</th><th>1d</th><th>5d</th><th>1m</th><th>Gap vs US</th><th>2s10s</th><th></th></tr></thead><tbody>${BC_ROWS.map(boardRow).join('')}</tbody></table>
    <table class="bc-table"><thead><tr><th>Euro spreads</th><th>Now</th><th>1m</th><th>60 sessions</th></tr></thead><tbody>${spreadRow('Italy − Germany', 'IT10Y', 'DE10Y', der.ITDE)}${spreadRow('France − Germany', 'FR10Y', 'DE10Y', der.FRDE)}</tbody></table>
    <p class="small faint">Changes in bp. Gap vs US = that 10Y minus the US 10Y. 2s10s = 10Y minus 2Y where a 2Y is carried. Italy and France minus Germany read stress in the euro area. France, Italy, New Zealand and Switzerland come from TradingView only (no free daily source), so they go stale when the TradingView task has not run. Central-bank 10Ys (Bundesbank curve, BoE par yield, Japan MoF) sit a few bp off the benchmark bond TradingView shows: where TradingView has a quote, level, 1d and the gaps are the benchmark's, and the central-bank history behind 5d and 1m is shifted to its level (gap measured on the session before).</p>`,
    null, '', stamps(...BC_ROWS.map((r) => r[0])));

  main.innerHTML = head('Bonds & Credit', intro) + checksPanel + creditPanel + borrowPanel + boardPanel;

  const splitBox = $('#bc-split'), win = $('#bc-win'), from = $('#bc-from');
  const drawSplit = () => {
    const f = win.value === 'date' ? from.value : Number(win.value);
    const s = f ? B.split10y(m, f) : null;
    if (!s) { splitBox.innerHTML = '<p class="faint small">Not enough shared history for this window.</p>'; return; }
    const tot = Math.abs(s.real) + Math.abs(s.breakeven) || 1, w = (v) => `${(Math.abs(v) / tot) * 100}%`;
    splitBox.innerHTML = `<p>Of the 10Y's ${sg(s.nominal, 'bp', 0)}, ${sg(s.real, 'bp', 0)} came from the real yield and ${sg(s.breakeven, 'bp', 0)} from breakevens.</p>
      <div class="bc-split"><span style="width:${w(s.real)}" class="r" title="Real leg">real</span><span style="width:${w(s.breakeven)}" class="b" title="Breakeven leg">breakeven</span></div>
      <div class="small faint">${esc(fmtDate(s.from))} to ${esc(fmtDate(s.to))}${Math.abs(s.residual) > B.RULES.splitResidualBp ? ` · ${sg(s.residual, 'bp', 0)} not explained by the two legs (rounding, different curve points)` : ''}</div>`;
  };
  win.addEventListener('change', () => { from.hidden = win.value !== 'date'; if (win.value !== 'date') drawSplit(); });
  from.addEventListener('change', drawSplit);
  drawSplit();
};

// ---------- countries (layer 1: the slow structural profile behind each currency) ----------
// Read-only reference written from the course's seven-part country profile (data/countries.json). Figures are
// approximate and structural; refreshed once a year, not daily.
const COMMOD_TONE = { long: ['long', 'bull'], short: ['short', 'bear'], flat: ['neutral', 'flat'] };
const MIX = [['C', 'Consumption', 'var(--pos-slow)'], ['I', 'Investment', 'var(--pos-fast)'], ['G', 'Government consumption', 'var(--flat)']];
function mixBar(mix, w = 300) {
  const tot = MIX.reduce((s, [k]) => s + Math.max(0, mix[k] || 0), 0) || 1;
  let x = 0;
  const segs = MIX.map(([k, label, c]) => {
    const sw = (Math.max(0, mix[k] || 0) / tot) * w, seg = `<rect x="${x}" y="0" width="${sw}" height="18" fill="${c}" fill-opacity="0.85"><title>${label} ${mix[k]}% of GDP</title></rect>${sw > 34 ? `<text x="${x + 5}" y="13" class="g-num" fill="var(--bg)">${k} ${mix[k]}%</text>` : ''}`;
    x += sw; return seg;
  }).join('');
  return `<svg class="mix-bar" viewBox="0 0 ${w} 18" role="img" aria-label="GDP mix: consumption ${mix.C}%, investment ${mix.I}%, government ${mix.G}%, net exports ${mix.NX}%">${segs}</svg>`;
}
// Small horizontal bar for one stat across the eight countries; diverging when values can be negative.
function statBars(list, key, { unit = '', diverging = false, digits = 0 } = {}) {
  const vals = list.map((c) => c.stats[key]), max = Math.max(...vals.map(Math.abs), 1), W = 160;
  return list.map((c) => {
    const v = c.stats[key], w = (Math.abs(v) / max) * (diverging ? W / 2 - 2 : W);
    const x = diverging ? (v >= 0 ? W / 2 : W / 2 - w) : 0;
    const col = diverging ? (v >= 0 ? 'var(--bull)' : 'var(--bear)') : 'var(--accent)';
    return `<div class="stat-row"><span class="ccy">${c.code}</span><svg viewBox="0 0 ${W} 12" class="stat-bar" aria-hidden="true">${diverging ? `<line x1="${W / 2}" x2="${W / 2}" y1="0" y2="12" stroke="var(--faint)"/>` : ''}<rect x="${x}" y="1" width="${Math.max(w, 1.5)}" height="10" rx="2" fill="${col}" fill-opacity="0.8"/></svg><b class="num small">${v > 0 && diverging ? '+' : ''}${Number(v).toFixed(digits)}${unit}</b></div>`;
  }).join('');
}

// The data says: each economy's latest inflation, growth and labour print against the previous one and the
// consensus (data/country-reads.json, from the TradingView calendar), Market Context's level labels and bank
// stance (this week's scorecard), and the lean those prints point to. Rules: a theme scores +1 for moving up and
// +1 for beating consensus (-1 for the opposite); unemployment counts the other way (falling = tight = hawkish).
// Sum of the three themes: 2 or more = hawkish, -2 or less = dovish; hot inflation with weak growth and jobs = split.
const READ_THEMES = [['inflation', 'Inflation'], ['growth', 'Growth'], ['labour', 'Labour']];
function readTheme(key, p) {
  if (!p || p.actual == null) return null;
  const inv = key === 'labour' ? -1 : 1, sgn = (a, b) => (b == null ? 0 : a > b ? 1 : a < b ? -1 : 0);
  const dPrev = sgn(p.actual, p.previous), dCons = sgn(p.actual, p.consensus);
  const n = (v) => `${v}%`;
  const prev = p.previous == null ? '' : dPrev > 0 ? `up from ${n(p.previous)}` : dPrev < 0 ? `down from ${n(p.previous)}` : `unchanged from ${n(p.previous)}`;
  const cons = p.consensus == null ? 'no consensus published' : dCons > 0 ? `above the ${n(p.consensus)} consensus` : dCons < 0 ? `below the ${n(p.consensus)} consensus` : `in line with the ${n(p.consensus)} consensus`;
  const words = { inflation: ['rising', 'falling', 'steady', 'hotter than expected', 'cooler than expected'],
    growth: ['rising', 'slowing', 'steady', 'stronger than expected', 'weaker than expected'],
    labour: ['unemployment rising: jobs market loosening', 'unemployment falling: jobs market tightening', 'unemployment steady', 'more unemployed than expected', 'fewer unemployed than expected'] }[key];
  const dir = dPrev > 0 ? words[0] : dPrev < 0 ? words[1] : words[2];
  const surprise = dCons > 0 ? words[3] : dCons < 0 ? words[4] : '';
  return { score: inv * (dPrev + dCons), text: `${n(p.actual)}, ${prev}${prev ? ' and ' : ''}${cons}`, verdict: [dir, surprise].filter(Boolean).join(', ') };
}
function autoReadHtml(code, reads, card, country) {
  const r = reads?.currencies?.[code], a = card?.currencies?.[code]?.auto;
  if (!r) return '';
  const rows = READ_THEMES.map(([k, l]) => ({ k, l, p: r[k], t: readTheme(k, r[k]), mc: a?.[k] }));
  const s = Object.fromEntries(rows.map((x) => [x.k, x.t?.score || 0])), total = s.inflation + s.growth + s.labour;
  const lean = s.inflation > 0 && s.growth + s.labour < 0 ? 'split'
    : total >= 2 ? 'hawkish' : total <= -2 ? 'dovish' : 'balanced';
  const bank = country?.bank ? `the ${country.bank}` : 'the central bank';
  const leanText = {
    hawkish: `Therefore we expect ${bank} to lean hawkish: the data gives it reason to hike or keep hikes on the table.`,
    dovish: `Therefore we expect ${bank} to lean dovish: the data gives it room to hold or cut.`,
    split: `Therefore ${bank} is pulled both ways: inflation pushes it hawkish, while growth and jobs push it dovish. Expect it to stay data dependent; the next growth and jobs prints decide.`,
    balanced: `Therefore we expect ${bank} to stay balanced: the prints do not push clearly either way, so it stays data dependent.`,
  }[lean];
  const tone = { hawkish: 'bull', dovish: 'bear', split: 'warn', balanced: 'flat' }[lean];
  const mcBank = a?.rates ? `Market Context reads ${esc(bank)} as <b>${esc(a.rates.stance)}</b> · policy ${esc(a.rates.policy)}, 2Y ${esc(a.rates.y2)} · ${esc(a.rates.priced)}.` : '';
  const differs = a?.rates?.stance && lean !== 'split' && lean !== 'balanced' && a.rates.stance !== lean;
  return `<section class="panel auto-read">
    <div class="panel-head"><h2>The data says · <span class="ccy">${code}</span></h2><span class="pill ${tone}">leans ${esc(lean)}</span></div>
    <ul class="list">${rows.map(({ l, p, t, mc }) => !t ? `<li><b>${l}</b> <span class="faint small">no print loaded</span></li>`
      : `<li><span class="grow"><b>${l}</b> <span class="small muted">${esc(p.series)}, ${esc(p.period)}</span><div>${esc(t.text)}${t.verdict ? `: <b>${esc(t.verdict)}</b>` : ''}.</div>
        ${p.also ? `<div class="small muted">${esc(p.also)}</div>` : ''}</span>
        <span class="small muted nowrap">${mc ? `level ${esc(mc.level)}` : ''}<br><span class="faint">${esc(fmtDate(p.released))}</span></span></li>`).join('')}</ul>
    <p class="auto-read-lean"><b>${esc(leanText)}</b></p>
    ${mcBank ? `<p class="small ${differs ? 'warn-t' : 'muted'}">${mcBank}${differs ? ' The prints point the other way: worth a look.' : ''}</p>` : ''}
    <p class="small faint">Prints from the TradingView calendar, updated ${esc(fmtDate(reads.updated))}; levels and stance from Market Context. A rule-based read, not my call: my own view goes in the box below.</p>
  ${asOfStamp(reads.updated, ...READ_THEMES.map(([k]) => r[k]?.released))}</section>`;
}
render.countries = async (main) => {
  const monday = scMonday();
  const [data, pos, index, reads] = await Promise.all([load('countries'), loadLive('positioning', true).catch(() => null), loadLive('scorecard-index', true).catch(() => null), loadLive('country-reads', true).catch(() => null)]);
  let views = await loadViews();
  const card = index?.weeks?.some((w) => w.monday === monday) ? await loadLive(`scorecard-${monday}`, true).catch(() => null) : null;
  const list = data.countries, keys = Object.entries(data.commodityKeys);
  let sel = (location.hash || '').slice(1).toUpperCase();
  if (!list.some((c) => c.code === sel)) sel = list[0].code;
  let draft = null, viewMsg = ''; // draft: text typed but not saved, for the selected country

  // My read: written here, dated, shown on the Scorecard. This week's Market Context labels sit beside it.
  const myRead = (code) => {
    const hist = views.views[code] || [], cur = hist[0], a = card?.currencies?.[code]?.auto;
    const mc = a ? [['inflation', 'Inflation'], ['growth', 'Growth'], ['labour', 'Unemployment']].filter(([k]) => a[k]).map(([k, l]) => `<li><span class="grow"><b>${l}</b> <span class="num">${esc(a[k].value ?? '')}</span>${fredNote(a[k])}</span> <span class="muted small">${mcLabel(a[k])}</span></li>`).join('') +
      (a.rates ? `<li><b>Bank</b> <span class="muted small">${esc(a.rates.stance || '')}</span></li>` : '') : '';
    return `<section class="panel my-read">
      <div class="panel-head"><h2>My read · <span class="ccy">${code}</span></h2>${cur ? `<span class="pill ${viewBeforeWeek(cur.date, monday) ? 'warn' : 'flat'}">written ${esc(fmtDate(cur.date))} · ${viewAge(cur.date)}</span>` : '<span class="pill flat">no view yet</span>'}</div>
      ${mc ? `<ul class="list sc-evidence">${mc}</ul><p class="small faint" style="margin:4px 0 10px">${esc(a.source || 'Market Context')}, read ${new Date(a.readAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</p>` : ''}
      <textarea id="view-text" rows="3" style="width:100%" placeholder="${VIEW_PLACEHOLDER}">${esc(draft ?? cur?.text ?? '')}</textarea>
      <div class="form-actions"><button class="btn primary" data-act="save-view">${localMode() ? 'Save (local test)' : ghToken.get() ? 'Save to GitHub' : 'Save (connect GitHub first)'}</button>
        <span class="small muted">Shows on the Scorecard. Saving again today replaces today's entry.</span><span id="view-msg">${viewMsg}</span></div>
      ${hist.length > (cur ? 1 : 0) ? `<div class="pc-h" style="margin-top:12px">Earlier</div><ul class="list">${hist.slice(1).map((v) => `<li><span class="small muted nowrap">${esc(fmtDate(v.date))}</span> <span class="grow">${esc(v.text)}</span></li>`).join('')}</ul>` : ''}
    </section>`;
  };

  const heat = `<div class="table-wrap"><table class="heat"><thead><tr><th></th>${keys.map(([, l]) => `<th>${esc(l)}</th>`).join('')}</tr></thead>
    <tbody>${list.map((c) => `<tr><td><a href="#${c.code}" data-ccy="${c.code}" class="ccy">${c.code}</a></td>${keys.map(([k]) => { const [t, tone] = COMMOD_TONE[c.commodities[k]] || COMMOD_TONE.flat; return `<td class="heat-cell ${tone}">${t}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="small faint">Long = net exporter (a price rise helps the currency's terms of trade), short = net importer. The classic pair: CAD long oil, JPY short oil, so CADJPY tends to track crude.</p>`;
  const compare = `<div class="cmp-grid">
      <div><div class="small muted cmp-h">Median age (years)</div>${statBars(list, 'medianAge')}</div>
      <div><div class="small muted cmp-h">Aged 65 and over (% of people)</div>${statBars(list, 'over65Pct', { unit: '%' })}</div>
      <div><div class="small muted cmp-h">Current account (% of GDP)</div>${statBars(list, 'currentAccountPct', { unit: '%', diverging: true, digits: 1 })}</div>
      <div><div class="small muted cmp-h">Government debt (% of GDP)</div>${statBars(list, 'govDebtPct', { unit: '%' })}</div>
      <div><div class="small muted cmp-h">Exports (% of GDP): how open</div>${statBars(list, 'exportsPct', { unit: '%' })}</div>
      <div><div class="small muted cmp-h">What GDP is spent on</div>${list.map((c) => `<div class="stat-row"><span class="ccy">${c.code}</span>${mixBar(c.stats.mix, 160)}<b class="num small ${c.stats.mix.NX >= 0 ? 'up' : 'down'}">NX ${c.stats.mix.NX > 0 ? '+' : ''}${c.stats.mix.NX}%</b></div>`).join('')}
        <div class="pos-legend">${MIX.map(([k, l, col]) => `<span class="pos-key"><svg width="10" height="10" aria-hidden="true"><rect width="10" height="10" fill="${col}"/></svg>${l}</span>`).join('')}<span class="pos-key">NX = net exports</span></div></div>
    </div>`;

  const SECTIONS = [['history', 'History & profile'], ['demographics', 'Demographics'], ['capacity', 'Output capacity'], ['geography', 'Geography'], ['resources', 'Resources & tech'], ['politics', 'Politics & geopolitics']];
  const detail = (c) => {
    const s = c.stats, p = c.profile, pc = pos?.currencies?.[c.code];
    const tile = (label, v, sub = '') => `<div><label>${label}</label><span class="num big">${v}</span>${sub ? `<div class="small faint">${sub}</div>` : ''}</div>`;
    return `<section class="panel country" id="c-${c.code}">
      <div class="panel-head"><h2><span class="ccy">${c.code}</span> ${esc(c.name)}</h2><span class="small muted">${esc(c.bank)}</span></div>
      <p class="country-char">${esc(c.character)}</p>
      <div class="kpis">${tile('GDP', `$${s.gdpUsdTn}tn`)}${tile('People', `${s.popM}m`, `median age ${s.medianAge}`)}${tile('Aged 65+', `${s.over65Pct}%`)}${tile('Current account', `${s.currentAccountPct > 0 ? '+' : ''}${s.currentAccountPct}%`, 'of GDP')}${tile('Government debt', `${s.govDebtPct}%`, 'of GDP')}</div>
      <div class="small muted" style="margin-bottom:4px">What GDP is spent on · net exports <b class="${s.mix.NX >= 0 ? 'up' : 'down'} num">${s.mix.NX > 0 ? '+' : ''}${s.mix.NX}%</b></div>${mixBar(s.mix, 900)}
      <div class="chips-row">${keys.map(([k, l]) => { const [t, tone] = COMMOD_TONE[c.commodities[k]] || COMMOD_TONE.flat; return `<span class="pill ${tone}">${esc(l)}: ${t}</span>`; }).join('')}</div>
      <div class="small muted">Main buyers: ${c.partners.map(esc).join(' · ')}</div>
      <div class="profile-grid">${SECTIONS.map(([k, l]) => `<div class="profile-card"><div class="pc-h">${l}</div><p>${esc(p[k])}</p></div>`).join('')}</div>
      <div class="small muted pos-kind">The three regimes: how decisions are made, and by whom</div>
      <div class="profile-grid three">${[['currency', 'Currency'], ['monetary', 'Monetary'], ['fiscal', 'Fiscal']].map(([k, l]) => `<div class="profile-card regime-card"><div class="pc-h">${l}</div><p>${esc(p.regimes[k])}</p></div>`).join('')}</div>
      <div class="grid sc-grid" style="margin-top:12px">
        <div><div class="pc-h">How it shows up in price</div><ul class="list">${c.priceLinks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div><div class="pc-h">What to watch</div><ul class="list">${c.watch.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>
      ${pc ? `<div class="pc-h" style="margin-top:12px">Positioning now <a class="small" href="positioning.html">all →</a></div><div class="pos-grid">${posCard(`<span class="ccy">${c.code}</span>`, pc, `COT of ${esc(fmtDate(pos.cotDate))}`)}</div>` : ''}
    ${asOfStamp(data.updated, pc ? sd(pos.cotDate, 'cftc') : null)}</section>`;
  };

  const draw = () => {
    main.innerHTML = head('Countries', 'Layer 1: who each economy is. The slow structure behind the currency: the seven-part country profile from the course, quantified. It changes over years, so read it to understand the character. My read (under Outside the routine) is my current view of the economy; it shows on the Scorecard.') +
      `<div class="filters"><span class="small muted">Country</span>${list.map((c) => `<button class="chip ${c.code === sel ? 'on' : ''}" data-ccy="${c.code}">${c.code} · ${esc(c.name)}</button>`).join('')}</div>` +
      `<p class="small" style="margin:0 0 14px">The economy now (growth, inflation, labour, the bank's lean) is on the <a href="scorecard.html">Scorecard →</a>. This page is the slow profile.</p>` +
      detail(list.find((c) => c.code === sel)) + panel('Long or short each commodity', heat, null, '', data.updated) +
      foldExtra(autoReadHtml(sel, reads, card, list.find((c) => c.code === sel)) + myRead(sel) + panel('Side by side', compare, null, '', data.updated), 3) +
      `<p class="small faint">${esc(data.note)} Updated ${esc(fmtDate(data.updated))}. Sources: ${(data.sources || []).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>`).join(" · ")}</p>`;
  };
  const unsaved = () => draft != null && draft !== (views.views[sel]?.[0]?.text ?? '');
  main.addEventListener('input', (ev) => { if (ev.target.id === 'view-text') draft = ev.target.value; });
  main.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-act="save-view"]')) {
      const text = (draft ?? $('#view-text').value).trim();
      const say = (h) => { viewMsg = h; $('#view-msg').innerHTML = h; };
      if (!text) { say('<span class="error">Write the view first.</span>'); return; }
      if (!canSave()) { say('<span class="error">Connect GitHub first (Kill Switches page), or use local test mode.</span>'); return; }
      say('Saving…');
      try {
        const res = await saveView(sel, text);
        views = { views: {}, ...res.data }; draft = null;
        viewMsg = res.commit === 'local' ? 'Saved in this browser (local test mode).' : `Saved (commit ${esc(res.commit || '')}).`;
      } catch (e) { viewMsg = `<span class="error">${esc(e.message)}</span>`; }
      draw(); return;
    }
    const b = ev.target.closest('[data-ccy]'); if (!b) return;
    ev.preventDefault();
    if (unsaved() && !confirm(`Leave ${sel} without saving my read?`)) return;
    sel = b.dataset.ccy; draft = null; viewMsg = ''; history.replaceState(null, '', `#${sel}`); draw();
    $(b.tagName === 'BUTTON' ? '.my-read' : `#c-${sel}`).scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  window.addEventListener('beforeunload', (ev) => { if (unsaved()) { ev.preventDefault(); ev.returnValue = ''; } });
  draw();
};

// ---------- playbook (the course's framework, protocols and reference points) ----------
const PB_FUNNEL_FILL = ['var(--fn-1)', 'var(--fn-2)', 'var(--accent)', 'var(--fn-4)', 'var(--pos-fast)'];
function pbFunnel(layers, { tones = null, compact = false, links = true } = {}) {
  const W = compact ? 200 : 520, bandH = compact ? 18 : 40, gap = compact ? 3 : 6, H = layers.length * (bandH + gap);
  const top = W * 0.96, bottom = W * 0.3;
  const bands = layers.map((l, i) => {
    const w0 = top - ((top - bottom) * i) / layers.length, w1 = top - ((top - bottom) * (i + 1)) / layers.length + (compact ? 0 : 8);
    const y = i * (bandH + gap), x0 = (W - w0) / 2, x1 = (W - w1) / 2;
    const fill = tones ? ({ bull: 'var(--bull)', bear: 'var(--bear)', warn: 'var(--warn)', flat: 'var(--panel-2)' }[tones[i]] || 'var(--panel-2)') : PB_FUNNEL_FILL[i];
    const txt = compact ? '' : `<text x="${W / 2}" y="${y + bandH / 2 + 5}" text-anchor="middle" class="fn-label">${i + 1} · ${esc(l.name.toUpperCase())}</text>`;
    const poly = `<polygon points="${x0},${y} ${x0 + w0},${y} ${x1 + w1},${y + bandH} ${x1},${y + bandH}" fill="${fill}" ${tones ? 'fill-opacity="0.8" stroke="var(--line)"' : ''}><title>${esc(l.name)}${l.speed ? `: ${esc(l.speed)}` : ''}</title></polygon>`;
    return links && l.desk ? `<a href="${l.desk}">${poly}${txt}</a>` : poly + txt;
  }).join('');
  return `<svg class="${compact ? 'fn-mini' : 'fn-big'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Five-layer funnel">${bands}</svg>`;
}

render.playbook = async (main) => {
  const data = await load('playbook');
  let layer = 'all';
  const T = { bull: 'bull', bear: 'bear', warn: 'warn', flat: 'flat' };
  const sec = {
    funnel: (s) => `<div class="fn-wrap">${pbFunnel(s.layers)}<ol class="fn-list">${s.layers.map((l) => `<li><b>${esc(l.name)}</b> <span class="faint small">${esc(l.speed)}</span><div class="small">${esc(l.question)}</div><a class="small" href="${l.desk}">On my desk: ${esc(l.deskLabel)} →</a></li>`).join('')}</ol></div>`,
    quadrant: (s) => `<div class="quad-map"><div class="qm-y top">▲ ${esc(s.yAxis[1])}</div>
      <div class="qm-grid">${['tl', 'tr', 'bl', 'br'].map((p) => { const b = s.boxes.find((x) => x.pos === p); return `<div class="qm-box ${T[b.tone]}-q"><div class="qm-name">${esc(b.name)}</div><ul>${b.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul><div class="small faint">${esc(b.why)}</div></div>`; }).join('')}</div>
      <div class="qm-x"><span>◀ ${esc(s.xAxis[0])}</span><span>${esc(s.xAxis[1])} ▶</span></div><div class="qm-y">▼ ${esc(s.yAxis[0])}</div></div>`,
    grid: (s) => `<div class="mx" style="grid-template-columns: minmax(4.5em, 9em) repeat(${s.cols.length}, minmax(0, 1fr))"><div></div>${s.cols.map((c) => `<div class="mx-h">${esc(c)}</div>`).join('')}${s.rows.map((r, i) => `<div class="mx-h row">${esc(r)}</div>${s.cells[i].map((c, j) => `<div class="mx-c ${T[s.tones[i][j]]}">${esc(c)}</div>`).join('')}`).join('')}</div>`,
    chain: (s) => `<div class="chain-row">${s.steps.map(([a, b], i) => `${i ? '<span class="chain-arrow" aria-hidden="true">→</span>' : ''}<div class="chain-step ${i >= 3 ? 'dark' : ''}"><b>${esc(a)}</b><div class="small">${esc(b)}</div></div>`).join('')}</div>`,
    protocols: (s) => {
      const layers = ['all', ...new Set(s.items.map((p) => p.layer))];
      return `<div class="filters">${layers.map((l) => `<button class="chip ${layer === l ? 'on' : ''}" data-layer="${esc(l)}">${esc(l)}</button>`).join('')}</div>
        <div class="proto-grid">${s.items.filter((p) => layer === 'all' || p.layer === layer).map((p) => `<div class="proto"><div class="proto-h"><b>${esc(p.name)}</b><span class="pill flat">${esc(p.layer)}</span></div><ol>${p.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>`).join('')}</div>`;
    },
    facts: (s) => `<div class="fact-grid">${s.items.map(([k, v]) => `<div class="fact"><div class="fact-k">${esc(k)}</div><div>${esc(v)}</div></div>`).join('')}</div>`,
  };
  sec.matrix = sec.grid;
  const draw = () => {
    main.innerHTML = head('Playbook', `${esc(data.note)}`, `<a class="btn" href="countries.html">Countries →</a>`) +
      `<div class="filters"><span class="small muted">Jump to</span>${data.sections.map((s) => `<a class="chip" href="#pb-${s.id}">${esc(s.title)}</a>`).join('')}</div>` +
      data.sections.map((s) => `<section class="panel pb" id="pb-${s.id}"><div class="panel-head"><h2>${esc(s.title)}</h2></div>${s.intro ? `<p class="small muted">${esc(s.intro)}</p>` : ''}${(sec[s.type] || (() => ''))(s)}${s.foot ? `<p class="small faint">${esc(s.foot)}</p>` : ''}</section>`).join('');
  };
  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-layer]'); if (!b) return;
    layer = b.dataset.layer; const y = window.scrollY; draw(); window.scrollTo(0, y);
  });
  draw();
};

// ---------- technical setup (how I enter once the macro has picked the pair and direction) ----------
// One bullish leg drawn as a path; the bearish one is the same drawing flipped top to bottom.
function tsPattern(bull) {
  const H = 230, fy = (y) => (bull ? y : H - y);
  const pts = [[20, 200], [45, 160], [58, 172], [85, 115], [98, 128], [130, 60], [160, 108], [180, 90], [212, 140], [340, 18]];
  const line = (y, x0, x1, cls, label) => `<line x1="${x0}" y1="${fy(y)}" x2="${x1}" y2="${fy(y)}" class="${cls}"/><text x="${x1 + 4}" y="${fy(y) + 4}" class="ts-lv ${cls}">${label}</text>`;
  const tag = (x, y, t, up, anchor = 'middle') => `<text x="${x}" y="${fy(y) + ((up === bull) ? -8 : 16)}" text-anchor="${anchor}" class="ts-tag">${t}</text>`;
  const low = bull ? 'low' : 'high';
  return `<svg class="ts-svg" viewBox="0 0 400 ${H}" role="img" aria-label="${bull ? 'Bullish' : 'Bearish'} push, pullback, fake out, liquidation, continuation">
    <rect x="20" y="${Math.min(fy(60), fy(200))}" width="120" height="140" class="ts-imp"/>
    ${line(100, 0, 300, 'ts-old', bull ? 'old high' : 'old low')}
    ${line(130, 0, 330, 'ts-fib', '0.5')}
    ${line(133, 98, 250, 'ts-entry', bull ? 'buy limit' : 'sell limit')}
    ${line(178, 58, 250, 'ts-stop', 'stop A')}
    ${line(207, 20, 250, 'ts-stop', 'stop B')}
    <polyline points="${pts.map(([x, y]) => `${x},${fy(y)}`).join(' ')}" class="ts-path ${bull ? 'bull' : 'bear'}"/>
    ${[[58, 172], [98, 128]].map(([x, y]) => `<circle cx="${x}" cy="${fy(y)}" r="4" class="ts-liq"/>`).join('')}
    <circle cx="20" cy="${fy(200)}" r="4" class="ts-strong"/>
    ${tag(8, 200, `strong ${low}`, false, 'start')}${tag(35, 130, 'Push', true)}${tag(165, 108, 'Pullback', false)}${tag(180, 90, 'Fake out', true)}
    ${tag(212, 140, 'Liquidation', false)}${tag(360, 60, 'Continuation', true)}${tag(98, 128, 'liq 1', false)}${tag(58, 172, 'liq 2', false)}
  </svg>`;
}

render.technical = async (main) => {
  const d = await load('technical');
  const ticked = new Set();
  const conf = (c) => `<div class="ts-conf"><div class="ts-conf-h"><span class="ts-n">${c.n}</span><b>${esc(c.name)}</b></div>
    <div class="small">${esc(c.check)}</div><ul class="steps small muted">${c.detail.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  const checklist = () => `<ul class="checks">${d.checklist.map((c, i) => `<li><input type="checkbox" data-tick="${i}" ${ticked.has(i) ? 'checked' : ''}><span class="grow">${esc(c)}</span></li>`).join('')}</ul>
    <div class="ts-score"><span class="pill ${ticked.size === d.checklist.length ? 'bull' : ticked.size ? 'warn' : 'flat'}">${ticked.size} of ${d.checklist.length}</span>
    <span class="small muted">${ticked.size === d.checklist.length ? 'All pass: the setup is on.' : 'Take it only when every line passes. Ticks are not saved.'}</span></div>`;
  main.innerHTML = head('Technical Setup', esc(d.note), `<a class="btn" href="${esc(d.source.url)}" target="_blank" rel="noopener">Source video →</a>`) +
    panel('The pattern', `<p class="small muted">${esc(d.pattern.intro)}</p>
      <div class="chain-row" style="margin-bottom:12px">${d.pattern.steps.map(([a, b], i) => `${i ? '<span class="chain-arrow" aria-hidden="true">→</span>' : ''}<div class="chain-step ${i === 4 ? '' : 'dark'}" title="${esc(b)}"><b>${esc(a)}</b></div>`).join('')}</div>
      <div class="ts-pair"><figure>${tsPattern(true)}<figcaption class="small faint">Bullish</figcaption></figure><figure>${tsPattern(false)}<figcaption class="small faint">Bearish</figcaption></figure></div>
      <ol class="steps small">${d.pattern.steps.map(([a, b]) => `<li><b>${esc(a)}</b>: ${esc(b)}</li>`).join('')}</ol>
      <p class="small faint">Shaded box = the impulse. Dots = liquidity lows inside it. Example in the video: ${esc(d.source.example)}.</p>`) +
    panel('Four confluences', `<div class="ts-confs">${d.confluences.map(conf).join('')}</div>`, null, 'ts-gap') +
    panel('Entry, stop, target', `<div class="fact-grid">${d.entry.map(([k, v]) => `<div class="fact"><div class="fact-k">${esc(k)}</div><div>${esc(v)}</div></div>`).join('')}</div>
      <p class="small muted" style="margin-top:10px">${esc(d.ltfRead)}</p>`, null, 'ts-gap') +
    `<section class="panel ts-gap"><div class="panel-head"><h2>Pre-trade checklist</h2></div><div id="ts-check">${checklist()}</div></section>` +
    panel('Against my AAA rulebook', `<div class="table-wrap"><table class="ts-table"><thead><tr><th>Topic</th><th>This video</th><th>AAA rulebook</th><th>Read</th></tr></thead><tbody>
      ${d.vsAaa.map((r) => `<tr><td><b>${esc(r.topic)}</b></td><td>${esc(r.video)}</td><td class="muted">${esc(r.aaa)}</td><td><span class="pill ${esc(r.tone)}">${{ bull: 'agree', bear: 'conflict', warn: 'differs', flat: 'new' }[r.tone]}</span> <span class="small">${esc(r.read)}</span></td></tr>`).join('')}
      </tbody></table></div>`, null, 'ts-gap') +
    panel('Not in the video', `<ul class="steps small">${d.missing.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="small faint">Source: ${esc(d.source.by)}, "${esc(d.source.title)}". Summarised in my own words. Updated ${fmtDate(d.updated)}.</p>`, null, 'ts-gap');
  main.addEventListener('change', (ev) => {
    const i = ev.target.dataset?.tick; if (i == null) return;
    ev.target.checked ? ticked.add(+i) : ticked.delete(+i);
    $('#ts-check', main).innerHTML = checklist();
  });
};

// ---------- yields & holdings (pair yield check, who holds Treasuries, gold, reserve shares) ----------
// Data: data/holdings.json, written daily by scripts/desk-holdings.mjs. Simple view first; each row opens for more.
const YC_KEY = 'desk.yieldPairs';
const YC_RULE = 10; // bp over a month: the Macro Tracker's "yields confirm" threshold
// Value of a dated series on a day: the last point on or before it.
const asOf = (s, day) => { let v = null; for (let i = 0; i < s.dates.length && s.dates[i] <= day; i++) v = s.values[i]; return v; };
const dayMinus = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
// Pair yield gap = base 2Y minus quote 2Y, in bp, on the dates of the sparser leg.
function ycGap(y, pair) {
  const a = y[pair.slice(0, 3)], b = y[pair.slice(3)];
  const why = [a, b].find((s) => s?.missing)?.missing;
  if (!a?.dates || !b?.dates) return { pair, missing: why || 'no yield data' };
  const lead = a.dates.length <= b.dates.length ? a : b, monthly = a.freq === 'monthly' || b.freq === 'monthly';
  const pts = lead.dates.map((d) => { const va = asOf(a, d), vb = asOf(b, d); return va == null || vb == null ? null : [d, Math.round((va - vb) * 100)]; }).filter(Boolean);
  const last = pts.at(-1), at = (n) => { const d = dayMinus(last[0], n); const p = pts.filter(([x]) => x <= d).at(-1); return p ? last[1] - p[1] : null; };
  return { pair, a, b, monthly, pts, last, d1w: monthly ? null : at(7), d1m: at(monthly ? 31 : 30), d3m: at(91) };
}
const bp = (n) => (n == null ? '<span class="faint">—</span>' : `<span class="num ${n > 0 ? 'up' : n < 0 ? 'down' : 'muted'}">${n > 0 ? '+' : ''}${n} bp</span>`);
const usd = (n) => (n == null ? '—' : `$${Math.round(n).toLocaleString()}bn`);
const tn = (n) => (n == null ? '—' : `${Math.round(n).toLocaleString()} t`);
const chg = (n, unit) => (n == null ? '<span class="faint">—</span>' : `<span class="num ${n > 0 ? 'up' : n < 0 ? 'down' : 'muted'}">${n > 0 ? '+' : ''}${Math.round(n).toLocaleString()}${unit}</span>`);
const monthName = (ym) => (ym ? new Date(ym + '-15T12:00:00Z').toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '—');
// TIC names to IMF codes, so a country lookup shows Treasuries and gold together.
const TIC_CODE = { Japan: 'JPN', 'United Kingdom': 'GBR', 'China, Mainland': 'CHN', Belgium: 'BEL', 'Cayman Islands': 'CYM', Canada: 'CAN', Luxembourg: 'LUX', Ireland: 'IRL', France: 'FRA', Taiwan: 'TWN', Switzerland: 'CHE', Singapore: 'SGP', 'Hong Kong': 'HKG', India: 'IND', Norway: 'NOR', Brazil: 'BRA', 'Korea, South': 'KOR', 'Saudi Arabia': 'SAU', Bermuda: 'BMU', 'United Arab Emirates': 'ARE', Germany: 'DEU', Mexico: 'MEX', Israel: 'ISR', Thailand: 'THA', Philippines: 'PHL', Australia: 'AUS', Sweden: 'SWE', Netherlands: 'NLD', Kuwait: 'KWT', Colombia: 'COL', Poland: 'POL', Turkey: 'TUR', Spain: 'ESP', Italy: 'ITA', Chile: 'CHL', Peru: 'PER', Vietnam: 'VNM' };

render.holdings = async (main) => {
  const [h, index] = await Promise.all([loadLive('holdings'), loadLive('scorecard-index', true).catch(() => null)]);
  const y = h.yields || {}, tic = h.tic, gold = h.gold, cofer = h.cofer;
  const myCalls = Object.fromEntries((index?.weeks || []).find((w) => (w.pairs || []).length)?.pairs.map((p) => [p.pair, p.dir]) || []);
  let pairs;
  try { pairs = JSON.parse(localStorage.getItem(YC_KEY)); } catch { pairs = null; }
  if (!Array.isArray(pairs) || !pairs.length) pairs = Object.keys(myCalls).length ? Object.keys(myCalls) : ['EURUSD', 'USDJPY'];
  const savePairs = () => { try { localStorage.setItem(YC_KEY, JSON.stringify(pairs)); } catch { /* per-device convenience only */ } };

  const ycCard = (pair) => {
    const g = ycGap(y, pair), call = myCalls[pair];
    const rm = `<button class="link-btn small" data-rm="${pair}" title="Remove">✕</button>`;
    if (g.missing) return `<div class="yc-card"><div class="yc-h"><b>${pair}</b>${rm}</div><div class="small faint">${esc(g.missing)}</div></div>`;
    const sig = g.d1m == null ? 0 : g.d1m >= YC_RULE ? 1 : g.d1m <= -YC_RULE ? -1 : 0;
    const sigPill = sig ? `<span class="pill ${sig > 0 ? 'bull' : 'bear'}">yields back ${sig > 0 ? 'LONG' : 'SHORT'}</span>` : '<span class="pill flat">no yield signal</span>';
    const callTxt = call ? `<div class="small">My call: <b>${esc(call)}</b> · ${!sig ? '<span class="muted">yields neutral</span>' : (sig > 0) === (call === 'LONG') ? '<span class="num up">yields agree</span>' : '<span class="num down">yields against</span>'}</div>` : '';
    const leg = (c, s) => `<dt>${c} 2Y</dt><dd><span class="num">${s.values.at(-1).toFixed(2)}%</span> <span class="faint small">${esc(s.source)}, ${fmtDate(s.dates.at(-1))}${s.freq === 'monthly' ? ' (monthly)' : ''}</span></dd>`;
    return `<div class="yc-card"><div class="yc-h"><b>${pair}</b>${sigPill}${rm}</div>
      <div class="yc-big"><span class="num big">${g.last[1] > 0 ? '+' : ''}${g.last[1]} bp</span><span class="small muted">${pair.slice(0, 3)} 2Y minus ${pair.slice(3)} 2Y</span></div>
      <div class="small">1 month ${bp(g.d1m)}</div>${callTxt}
      ${(() => { const s = g.pts.slice(g.monthly ? -13 : -260), v = s.map((p) => p[1]); return lineSvg(s, { w: 300, h: 60, hlines: Math.min(...v) < 0 && Math.max(...v) > 0 ? [{ v: 0 }] : [], label: `${pair} 2Y gap` }); })()}
      <details><summary>More</summary><dl>${leg(pair.slice(0, 3), g.a)}${leg(pair.slice(3), g.b)}
        <dt>Change</dt><dd>1 week ${bp(g.d1w)} · 1 month ${bp(g.d1m)} · 3 months ${bp(g.d3m)}</dd></dl>
        <p class="small faint">A gap widening ${YC_RULE}bp or more over a month in the base currency's favour backs a LONG; narrowing as much backs a SHORT.${g.monthly ? ' CHF is a monthly average, so this pair moves a month at a time and has no 1-week change.' : ''}</p></details></div>`;
  };
  const ycPanel = () => `<div class="filters"><label class="small muted" for="yc-add">Add a pair</label>
      <select id="yc-add"><option value="">choose…</option>${ALL_PAIRS.filter((p) => !pairs.includes(p)).map((p) => `<option>${p}</option>`).join('')}</select>
      ${Object.keys(myCalls).length ? `<button class="chip" data-mine>This week's pairs</button>` : ''}</div>
    <div class="yc-grid">${pairs.map(ycCard).join('') || '<div class="empty">No pairs chosen.</div>'}</div>${asOfStamp(pairs.flatMap((p) => [p.slice(0, 3), p.slice(3)].map((c) => sd(y[c]?.dates?.at(-1), c === 'USD' ? 'treasury:nominal' : `cb2y:${c}`))))}`;

  // Country lookup: Treasuries (TIC) and gold (IMF) side by side.
  const goldBy = Object.fromEntries((gold?.countries || []).map((c) => [c.code, c]));
  const ticBy = Object.fromEntries((tic?.holders || []).filter((r) => TIC_CODE[r.country]).map((r) => [TIC_CODE[r.country], r]));
  const lookup = [...new Set([...Object.keys(ticBy), ...(gold?.countries || []).slice(0, 60).map((c) => c.code)])]
    .map((code) => ({ code, name: goldBy[code]?.name || ticBy[code]?.country || code })).sort((a, b) => a.name.localeCompare(b.name));
  let country = 'CHN';
  const ticSeries = (r) => tic.months.map((m, i) => [m, r.values[i]]).reverse();
  const countryCard = () => {
    const g = goldBy[country], t = ticBy[country];
    const gN = g?.tonnes.length || 0;
    const tBlock = t ? `<div><div class="fact-k">US Treasuries held</div><div class="num big">${usd(t.values[0])}</div>
        <div class="small">1 month ${chg(t.values[0] - t.values[1], 'bn')} · 12 months ${chg(t.values[0] - t.values[12], 'bn')}</div>${lineSvg(ticSeries(t), { w: 300, h: 56, label: 'Treasuries held' })}<div class="small faint">${monthName(tic.asOf)}</div></div>`
      : '<div><div class="fact-k">US Treasuries held</div><div class="small faint">Not among the Treasury\'s listed major holders.</div></div>';
    const gBlock = g ? `<div><div class="fact-k">Central-bank gold</div><div class="num big">${tn(g.tonnes[gN - 1])}</div>
        <div class="small">1 month ${chg(gN > 1 ? g.tonnes[gN - 1] - g.tonnes[gN - 2] : null, ' t')} · 12 months ${chg(gN > 12 ? g.tonnes[gN - 1] - g.tonnes[gN - 13] : null, ' t')}</div>${lineSvg(g.months.map((m, i) => [m, g.tonnes[i]]), { w: 300, h: 56, color: 'var(--warn)', label: 'Gold held' })}<div class="small faint">${monthName(g.months[gN - 1])}${g.months[gN - 1] < gold.asOf ? ': this country reports late' : ''}</div></div>`
      : '<div><div class="fact-k">Central-bank gold</div><div class="small faint">Not reported to the IMF.</div></div>';
    return `<div class="hd-country">${tBlock}${gBlock}</div>${asOfStamp(t ? sd(tic.asOf, 'tic') : null, g ? sd(g.months[gN - 1], 'imf:gold') : null)}`;
  };

  const bars = (rows, max, cls) => rows.map((r) => `<details class="hd-row"><summary><span class="hd-name">${esc(r.name)}</span><span class="hd-track"><span class="hd-fill ${cls}" style="width:${Math.max(1, (Math.abs(r.v) / max) * 100)}%"></span></span><span class="hd-v">${r.label}</span><span class="hd-c">${r.chg}</span></summary>${r.more}</details>`).join('');
  const ticPanel = () => {
    if (!tic) return '<div class="empty">Treasury data unavailable today.</div>';
    const ctry = tic.holders.filter((r) => TIC_CODE[r.country]).slice(0, 10), total = tic.holders.find((r) => r.country === 'Grand Total'), off = tic.holders.find((r) => r.country === 'Of Which: Foreign Official');
    return `<div class="kpis" style="margin-bottom:10px"><div><label>All foreign holders</label><span class="num big">${usd(total?.values[0])}</span><div class="small">12 months ${chg(total ? total.values[0] - total.values[12] : null, 'bn')}</div></div>
        <div><label>Of which governments and central banks</label><span class="num big">${usd(off?.values[0])}</span><div class="small">12 months ${chg(off ? off.values[0] - off.values[12] : null, 'bn')}</div></div></div>
      <div class="hd-head small faint"><span>Top 10 holders</span><span>held</span><span>12 months</span></div>
      ${bars(ctry.map((r) => ({ name: r.country, v: r.values[0], label: usd(r.values[0]), chg: chg(r.values[0] - r.values[12], 'bn'), more: `<div class="hd-more">${lineSvg(ticSeries(r), { w: 320, h: 70, label: r.country })}<div class="small">1 month ${chg(r.values[0] - r.values[1], 'bn')} · 3 months ${chg(r.values[0] - r.values[3], 'bn')}</div></div>` })), ctry[0].values[0], 'acc')}
      <p class="small faint">US Treasury TIC, holdings at the end of ${monthName(tic.asOf)}, published about six weeks later. Custody centres (UK, Belgium, Luxembourg, Cayman) hold for others: they show where bonds are kept, not who owns them.</p>`;
  };
  const goldPanel = () => {
    if (!gold) return '<div class="empty">Gold data unavailable today.</div>';
    const row = (c) => { const n = c.tonnes.length; return { name: c.name, v: c.tonnes[n - 1], d12: n > 12 ? c.tonnes[n - 1] - c.tonnes[n - 13] : null, c }; };
    const all = gold.countries.map(row), top = all.slice(0, 10), movers = all.filter((r) => r.d12 != null && Math.abs(r.d12) >= 1).sort((a, b) => b.d12 - a.d12);
    const buyers = movers.slice(0, 8), sellers = movers.filter((r) => r.d12 < 0).slice(-5).reverse();
    const more = (r) => `<div class="hd-more">${lineSvg(r.c.months.map((m, i) => [m, r.c.tonnes[i]]), { w: 320, h: 70, color: 'var(--warn)', label: r.name })}<div class="small faint">Last report ${monthName(r.c.months.at(-1))}</div></div>`;
    const maxMove = Math.max(...movers.map((r) => Math.abs(r.d12)), 1);
    return `<div class="hd-head small faint"><span>Biggest holders</span><span>held</span><span>12 months</span></div>
      ${bars(top.map((r) => ({ name: r.name, v: r.v, label: tn(r.v), chg: chg(r.d12, ' t'), more: more(r) })), top[0].v, 'gold')}
      <div class="hd-head small faint" style="margin-top:14px"><span>Biggest buyers, last 12 months</span><span>bought</span><span>now holds</span></div>
      ${bars(buyers.map((r) => ({ name: r.name, v: r.d12, label: chg(r.d12, ' t'), chg: tn(r.v), more: more(r) })), maxMove, 'bull')}
      <div class="hd-head small faint" style="margin-top:14px"><span>Biggest sellers, last 12 months</span><span>sold</span><span>now holds</span></div>
      ${bars(sellers.map((r) => ({ name: r.name, v: r.d12, label: chg(r.d12, ' t'), chg: tn(r.v), more: more(r) })), maxMove, 'bear')}
      <p class="small faint">IMF International Liquidity, gold in fine troy ounces converted to tonnes, to ${monthName(gold.asOf)}. Some countries report months late (shown when you open a row). Not every buyer reports to the IMF, so the World Gold Council's estimates of total central-bank buying run higher.</p>`;
  };
  const coferPanel = () => {
    if (!cofer) return '<div class="empty">Reserve data unavailable today.</div>';
    const NAME = { USD: 'US dollar', EUR: 'Euro', JPY: 'Japanese yen', GBP: 'Pound sterling', CNY: 'Chinese renminbi', CAD: 'Canadian dollar', AUD: 'Australian dollar', CHF: 'Swiss franc', OTHC: 'Other currencies' };
    const qn = cofer.quarters.length, rows = Object.entries(cofer.shares).filter(([c]) => NAME[c]).map(([c, s]) => ({ c, now: s[qn - 1], yr: s[qn - 5], s })).sort((a, b) => b.now - a.now);
    return `<div class="hd-head small faint"><span>Share of the world's FX reserves</span><span>${esc(cofer.asOf)}</span><span>1 year</span></div>
      ${bars(rows.map((r) => ({ name: NAME[r.c], v: r.now, label: `${r.now.toFixed(1)}%`, chg: r.yr == null ? '—' : `<span class="num ${r.now - r.yr > 0 ? 'up' : 'down'}">${r.now - r.yr > 0 ? '+' : ''}${(r.now - r.yr).toFixed(2)} pts</span>`, more: `<div class="hd-more">${lineSvg(cofer.quarters.map((q, i) => [q, r.s[i]]), { w: 320, h: 70, label: NAME[r.c] })}</div>` })), rows[0].now, 'acc')}
      <p class="small faint">IMF COFER, quarterly, world total. Countries do not publish their own currency mix here, so this is the world's, not one country's.</p>`;
  };

  const draw = () => {
    main.innerHTML = head('Yields & Holdings', 'Does the yield gap back my pairs, and who holds what. The holdings change slowly: read them monthly.', '<a class="btn" href="drivers.html">Drivers →</a>') +
      panel('Yield check', `<div id="yc">${ycPanel()}</div>`) +
      `<section class="panel ts-gap"><div class="panel-head"><h2>Who holds what: by country</h2></div>
        <div class="filters"><label class="small muted" for="hd-c">Country</label><select id="hd-c">${lookup.map((c) => `<option value="${c.code}" ${c.code === country ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div id="hd-card">${countryCard()}</div></section>` +
      panel('Foreign holders of US Treasuries', ticPanel(), null, 'ts-gap', tic?.asOf ? sd(tic.asOf, 'tic') : '') +
      panel('Central-bank gold', goldPanel(), null, 'ts-gap', gold?.asOf ? sd(gold.asOf, 'imf:gold') : '') +
      panel('Reserve-currency shares', coferPanel(), null, 'ts-gap', cofer?.quarters?.at(-1) ? sd(cofer.quarters.at(-1), 'imf:cofer') : '') +
      (h.warns?.length ? `<p class="small faint">Not refreshed today: ${esc(h.warns.join('; '))}. Showing the last good copy.</p>` : '') +
      `<p class="small faint">Updated ${fmtDate(h.generatedAt.slice(0, 10))}. ${esc(h.sources)}</p>`;
  };
  const redrawYc = () => { $('#yc', main).innerHTML = ycPanel(); };
  main.addEventListener('change', (ev) => {
    if (ev.target.id === 'yc-add' && ev.target.value) { pairs = [...pairs, ev.target.value]; savePairs(); redrawYc(); }
    if (ev.target.id === 'hd-c') { country = ev.target.value; $('#hd-card', main).innerHTML = countryCard(); }
  });
  main.addEventListener('click', (ev) => {
    const rm = ev.target.closest('[data-rm]');
    if (rm) { pairs = pairs.filter((p) => p !== rm.dataset.rm); savePairs(); redrawYc(); }
    if (ev.target.closest('[data-mine]')) { pairs = Object.keys(myCalls); savePairs(); redrawYc(); }
  });
  draw();
};

// ---------- review (were my calls right? graded from prices, not from memory) ----------
// My trades, from the Trades page: results in R, by month and by the bias (and its direction at the time) behind them.
function tradesReviewPanel(trades, biases) {
  if (!trades.length) return panel('Trades', '<div class="empty">No trades logged yet. <a href="trades.html?new=1">Log a trade →</a></div>', { href: 'trades.html', label: 'Trades' });
  const st = tradeStats(trades), r1 = (v) => (v == null ? null : v);
  const tile = (label, v) => `<div><label>${label}</label><span class="num big">${v}</span></div>`;
  const nameOf = (row) => { const b = biases.find((x) => x.id === row.biasId);
    return row.biasId ? (b ? `<a href="trades.html?bias=${encodeURIComponent(b.id)}">${esc(b.instrument)}</a>` : '<span class="faint">(deleted bias)</span>') : '<span class="faint">no bias</span>'; };
  const open = trades.filter(isOpen).map((t) => ({ t, r: liveR(t, livePx(t.instrument)) }));
  const table = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
  return panel('Trades', `<div class="kpis">${tile('Closed trades', st.closed)}${tile('Win rate', st.winRate == null ? '—' : `${Math.round(st.winRate)}%`)}${tile('Total', rHtml(r1(st.closed ? st.totalR : null)))}${tile('Average', rHtml(st.avgR))}${tile('Best / worst', `${rHtml(st.best)} <span class="faint">/</span> ${rHtml(st.worst)}`)}</div>
    <div class="grid sc-grid" style="margin-top:12px">
      <div><div class="small muted" style="margin-bottom:4px">By month (closed)</div>${table(['Month', 'Trades', 'Total', 'Average'], st.byMonth.map((m) => `<tr><td>${esc(m.month)}</td><td class="num">${m.n}</td><td>${rHtml(m.totalR)}</td><td>${rHtml(m.avgR)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">No closed trades yet</td></tr>')}</div>
      <div><div class="small muted" style="margin-bottom:4px">By bias, as it stood when the trade was logged</div>${table(['Bias', 'View', 'Trades', 'Total', 'Average'], st.byBias.map((b) => `<tr><td>${nameOf(b)}</td><td>${b.direction ? `<span class="pill ${BIAS_DIR[b.direction] || 'flat'}">${esc(b.direction)}</span>` : '—'}</td><td class="num">${b.n}</td><td>${rHtml(b.totalR)}</td><td>${rHtml(b.avgR)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">No closed trades yet</td></tr>')}</div>
    </div>
    ${open.length ? `<div class="small muted" style="margin:12px 0 4px">Open now</div><ul class="list">${open.map(({ t, r }) => `<li><span class="ccy">${esc(t.instrument)}</span> <span class="pill ${t.direction === 'long' ? 'bull' : 'bear'}">${esc(t.direction)}</span><span class="grow small muted">since ${t.opened ? fmtDate(t.opened) : '—'}</span>${rHtml(r)}${r == null ? ' <span class="small faint">no live price</span>' : ''}</li>`).join('')}</ul>` : ''}
    <p class="small faint" style="margin:8px 0 0">R = what a trade made in units of what it risked (entry to stop). A win is a result above 0R. Trades with entry equal to stop have no R and are left out.</p>`, { href: 'trades.html', label: 'Trades' }, '', open.length ? sd(priceDay(), 'coinbase') : null)
    + breakdownPanel(trades, st) + skippedPanel(st.skipped);
}

// Breakdowns of closed trades: which setup, session, bias side and plan habit pays. Dated by the newest closed trade.
function breakdownPanel(trades, st) {
  const newest = trades.filter((t) => statusOf(t) === 'closed' && tradeR(t).resultR != null).map((t) => t.closed || t.opened || '').sort().pop();
  const SESS = Object.fromEntries(TR_SESSIONS.filter(([k]) => k).map(([k, l]) => [k, l]));
  const none = (k, map) => (k === 'none' ? 'None' : map?.[k] || k);
  const block = (title, label, rows, name) => `<div><div class="small muted" style="margin-bottom:4px">${title}</div>${st.closed ? `<div class="table-wrap"><table><thead><tr><th>${label}</th><th>Trades</th><th>Win rate</th><th>Total</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${name(r)}</td><td class="num">${r.n}</td><td class="num">${Math.round(r.winRate)}%</td><td>${rHtml(r.totalR)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No closed trades yet</div>'}</div>`;
  const byN = (a, b) => b.n - a.n;
  return panel('Review by setup, session, bias and plan', `<div class="grid sc-grid">
    ${block('By setup', 'Setup', [...st.bySetup].sort(byN), (r) => esc(none(r.setup)))}
    ${block('By session', 'Session', [...st.bySession].sort(byN), (r) => esc(none(r.session, SESS)))}
    ${block('With or against my bias', 'Side', [...st.byBiasSide].sort(byN), (r) => ({ with: 'With bias', against: 'Against bias', none: 'No bias' })[r.side])}
    ${block('Followed the plan?', 'Plan', [...st.byPlan].sort(byN), (r) => ({ followed: 'Followed plan', not: 'Broke plan', unset: 'Not recorded' })[r.plan])}
    </div><p class="small faint" style="margin:8px 0 0">Closed trades only. A win is a result above 0R.</p>`, { href: 'trades.html', label: 'Trades' }, 'ts-gap', newest ? sd(newest) : null);
}

// Trades I planned and did not take: the reason is what to learn from. Dated by the newest of them.
function skippedPanel(skipped) {
  const dateOf = (t) => t.plannedWeek || t.opened || t.closed || '';
  const when = (t) => (t.plannedWeek ? `Week of ${fmtDate(t.plannedWeek)}` : dateOf(t) ? fmtDate(dateOf(t)) : 'No date');
  const rows = skipped.map((t) => `<li><a class="grow" href="trades.html#${encodeURIComponent(t.id)}"><span class="small nowrap muted">${esc(when(t))}</span> <span class="ccy">${esc(t.instrument)}</span> <span class="pill flat">${esc(t.status)}</span>${t.setup ? ` <span class="small">${esc(t.setup)}</span>` : ''}<div class="small muted">${t.reason ? esc(t.reason) : '<span class="faint">No reason written</span>'}</div></a></li>`).join('');
  const newest = skipped.map(dateOf).filter(Boolean)[0];
  return panel('Skipped and expired', skipped.length ? `<ul class="list">${rows}</ul>` : '<div class="empty">No skipped or expired trades yet</div>', { href: 'trades.html', label: 'Trades' }, 'ts-gap', newest ? sd(newest) : null);
}

render.review = async (main) => {
  const [index, tradesData, biasesData] = await Promise.all([loadLive('scorecard-index', true), loadLive('trades', true), loadLive('biases', true), loadPrices()]);
  const tradesHtml = tradesReviewPanel(tradesData?.trades || [], biasesData?.biases || []);
  // A week with data fields filled but no call made yet has nothing to grade.
  const weeks = (index?.weeks || []).filter((w) => (w.pairs || []).length || Object.keys(w.scores || {}).length);
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const hitPill = (r) => (r == null ? '<span class="pill flat">no data</span>' : `<span class="pill ${r > 0.05 ? 'bull' : r < -0.05 ? 'bear' : 'flat'}">${r > 0.05 ? 'right' : r < -0.05 ? 'wrong' : 'flat'}</span>`);

  // A week runs from the last close before its Monday to its Friday close (or the latest price while it is running).
  const grade = (w) => {
    const dates = prices?.history?.dates || [];
    const friday = addDays(w.monday, 4);
    let ref = -1, end = -1;
    dates.forEach((d, i) => { if (d < w.monday) ref = i; if (d >= w.monday && d <= friday) end = i; });
    if (ref < 0 || end < 0) return { state: ref < 0 ? 'too old for the price history' : 'not started', pairs: [], calls: [] };
    const running = Date.now() <= Date.parse(friday + 'T22:00:00Z');
    // While the week runs, its end is the live quote; afterwards, its Friday close.
    const val = (c, i) => (running && i === end ? prices.liveUsd[c] : histUsd(c, i));
    const px = (b, q, i) => val(b, i) / val(q, i);
    const basket = (c) => { const o = CCYS.filter((x) => x !== c); return o.reduce((s, x) => s + (px(c, x, end) / px(c, x, ref) - 1) * 100, 0) / o.length; };
    return {
      state: running ? 'running' : 'closed', from: dates[ref], to: dates[end],
      pairs: (w.pairs || []).map((p) => { const b = p.pair.slice(0, 3), q = p.pair.slice(3); const move = (px(b, q, end) / px(b, q, ref) - 1) * 100; return { ...p, move, mine: move * (p.dir === 'LONG' ? 1 : -1) }; }),
      calls: Object.entries(w.scores || {}).filter(([, s]) => s !== 0).map(([c, s]) => { const move = basket(c); return { c, s, move, mine: move * Math.sign(s) }; }),
    };
  };
  const graded = weeks.map((w) => ({ w, g: grade(w) }));
  const closed = graded.filter((x) => x.g.state === 'closed');
  const tally = (key) => { const all = closed.flatMap((x) => x.g[key]); const right = all.filter((r) => r.mine > 0.05).length, wrong = all.filter((r) => r.mine < -0.05).length; return { n: all.length, right, wrong }; };
  const tp = tally('pairs'), tc = tally('calls');

  // Release-to-reaction tally (MMH 00.7): every logged event across saved weeks, placed in the 3x3 grid.
  const cards = await Promise.all((index?.weeks || []).map((w) => loadLive(`scorecard-${w.monday}`, true).catch(() => null)));
  const logged = cards.filter(Boolean).flatMap((c) => (c.events || []).filter((e) => e.reaction?.print).map((e) => ({ e, r: reactionOf(e) }))).filter((x) => x.r && !x.r.pending);
  const cellOf = (p, q) => logged.filter((x) => x.e.reaction.print === p && x.r.price === q);
  const rxGrid = `<div class="mx" style="grid-template-columns: minmax(4.5em, 7em) repeat(3, minmax(0, 1fr))"><div></div>${Object.values(RX_PRICE).map((l) => `<div class="mx-h">Price ${l.toLowerCase()}</div>`).join('')}
    ${Object.entries(RX_PRINT).map(([p, pl]) => `<div class="mx-h row">${pl}</div>${Object.keys(RX_PRICE).map((q) => { const xs = cellOf(p, q), f3 = xs.filter((x) => x.r.follow3 != null), avg = f3.length ? f3.reduce((s, x) => s + x.r.follow3, 0) / f3.length : null;
      const tone = q === 'flat' ? (p === 'inline' ? 'flat' : 'warn') : p === 'inline' ? 'warn' : (p === 'beat') === (q === 'up') ? 'flat' : 'bear';
      return `<div class="mx-c ${tone}"><b class="num">${xs.length}</b> event${xs.length === 1 ? '' : 's'}${avg != null ? `<div class="small">next 3 days ${avg >= 0 ? 'continued' : 'reversed'} ${Math.abs(avg).toFixed(2)}% on average</div>` : ''}</div>`; }).join('')}`).join('')}</div>`;
  const rxPanel = `<section class="panel" style="margin-bottom:14px"><div class="panel-head"><h2>Release to reaction</h2><a href="playbook.html#pb-matrix">Matrix →</a></div>
    ${logged.length ? rxGrid + `<ul class="list" style="margin-top:10px">${logged.sort((a, b) => (a.e.date < b.e.date ? 1 : -1)).slice(0, 12).map(({ e, r }) => `<li><span class="small nowrap muted">${fmtDate(e.date)}</span><span class="grow"><b>${esc(e.event)}</b> <span class="ccy">${esc(e.currency)}</span> · ${RX_PRINT[e.reaction.print]} ${rxCell(r)}<div>${rxMove(r)}</div></span></li>`).join('')}</ul>`
      : '<div class="empty">Nothing logged yet. On the Scorecard, once an event has printed, pick beat / in line / miss and the desk reads the price reaction. After about 30 the grid shows which contradictions led to multi-day moves.</div>'}${logged.length ? asOfStamp(sd(priceDay(), 'coinbase')) : ''}</section>`;
  const stat = (label, t) => `<div><label>${label}</label><span class="num big">${t.n ? `${t.right} of ${t.n}` : '—'}</span><div class="small faint">${t.n ? `${t.wrong} wrong, ${t.n - t.right - t.wrong} flat` : 'no closed week yet'}</div></div>`;

  main.innerHTML = head('Review', 'Were my calls right? My logged trades in R, then each saved week graded from prices: pairs by their move in my direction, currency calls by the currency against the other seven.', `<span>${priceAge()}</span>`) +
    tradesHtml + `<div style="height:14px"></div><section class="panel" style="margin-bottom:14px"><div class="kpis">${stat('Pairs right, closed weeks', tp)}${stat('Currency calls right, closed weeks', tc)}
      <div><label>Weeks saved</label><span class="num big">${weeks.length}</span></div></div>${tp.n || tc.n ? asOfStamp(sd(priceDay(), 'coinbase')) : ''}</section>` + rxPanel +
    (graded.map(({ w, g }) => `<section class="panel" style="margin-bottom:14px">
      <div class="panel-head"><h2>Week of ${fmtDate(w.monday)}</h2><span><span class="pill ${g.state === 'running' ? 'warn' : 'flat'}">${esc(g.state)}</span> <a href="scorecard.html?week=${w.monday}">Scorecard →</a></span></div>
      ${g.from ? `<p class="small faint" style="margin:0 0 8px">Measured from the close of ${fmtDate(g.from)} to ${g.state === 'running' ? 'now' : `the close of ${fmtDate(g.to)}`}.</p>` : ''}
      <div class="grid sc-grid">
        <div><div class="small muted" style="margin-bottom:4px">Pairs</div><ul class="list">${g.pairs.map((p) => `<li><b>${esc(p.pair)}</b> <span class="pill ${p.dir === 'LONG' ? 'bull' : 'bear'}">${esc(p.dir)}</span><span class="grow small muted">pair moved ${pctHtml(p.move)}</span>${hitPill(p.mine)}</li>`).join('') || `<li class="small faint">${(w.pairs || []).length ? 'Not measurable yet.' : 'No pairs confirmed that week.'}</li>`}</ul></div>
        <div><div class="small muted" style="margin-bottom:4px">Currency calls</div><ul class="list">${g.calls.map((c) => `<li><span class="ccy">${esc(c.c)}</span> ${scoreChip(c.s)}<span class="grow small muted">vs the other seven ${pctHtml(c.move)}</span>${hitPill(c.mine)}</li>`).join('') || `<li class="small faint">${Object.keys(w.scores || {}).length ? 'Not measurable yet, or all calls were "about right".' : 'No calls that week.'}</li>`}</ul></div>
      </div>${g.from ? asOfStamp(g.state === 'running' ? sd(priceDay(), 'coinbase') : g.to) : ''}</section>`).join('') || '<section class="panel"><div class="empty">No scorecard saved yet. This page fills itself once a week has been saved. <a href="scorecard.html">Do the weekly build →</a></div></section>') +
    `<p class="small faint">A call counts as right when price moved more than 0.05% its way over the week. This grades direction only, not entries or exits. My own verdict per call and the monthly review come next.</p>`;
};

// ---------- rates pricing page (data/pricing.json, pricing-history.json, fed-dots.json) ----------
// What rate futures price for each bank, the Fed's dot plot against the market, next-meeting odds, how pricing moved,
// and one currency's pricing against another's. Every block shows the date of its data. Not a signal.
const PX_MS = (d) => Date.parse(`${d.slice(0, 10)}T12:00:00Z`);
// A small SVG line chart. series: [{ pts: [{ d, v }], cls, dash, hollow }]; x in dates, y in the units given.
function pxChart(series, { w = 260, h = 90, x0, x1, y0, y1, ref = null, fmt = (v) => v.toFixed(2), label = '' } = {}) {
  const pad = { l: 34, r: 6, t: 6, b: 14 };
  const X = (d) => pad.l + ((PX_MS(d) - PX_MS(x0)) / Math.max(1, PX_MS(x1) - PX_MS(x0))) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (v - y0) / Math.max(1e-9, y1 - y0)) * (h - pad.t - pad.b);
  const refLine = ref == null ? '' : `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(ref).toFixed(1)}" y2="${Y(ref).toFixed(1)}" class="px-ref"/>`;
  const lines = series.map((s) => {
    const pts = s.pts.filter((p) => p.v != null && p.d >= x0 && p.d <= x1);
    if (!pts.length) return '';
    const poly = pts.length > 1 ? `<polyline points="${pts.map((p) => `${X(p.d).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ')}" class="px-line ${s.cls || ''}" ${s.dash ? 'stroke-dasharray="4 3"' : ''}/>` : '';
    const dots = s.dots ? pts.map((p) => `<circle cx="${X(p.d).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.4" class="px-dot ${s.cls || ''} ${p.hollow ? 'hollow' : ''}"><title>${esc(p.d)}: ${esc(fmt(p.v))}${p.hollow ? ' (rebuilt)' : ''}</title></circle>`).join('') : '';
    return poly + dots;
  }).join('');
  const yTicks = [y0, y1].map((v) => `<text x="${pad.l - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" class="px-t">${esc(fmt(v))}</text>`).join('');
  const xTicks = [x0, x1].map((d, i) => `<text x="${i ? w - pad.r : pad.l}" y="${h - 2}" text-anchor="${i ? 'end' : 'start'}" class="px-t">${esc(shortDay(d))} ${d.slice(2, 4)}</text>`).join('');
  return `<svg class="px-chart" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}">${refLine}${lines}${yTicks}${xTicks}</svg>`;
}
const pxRange = (vals, padBy = 0.1) => { const v = vals.filter((x) => x != null); const lo = Math.min(...v), hi = Math.max(...v), p = Math.max((hi - lo) * padBy, 0.05); return [lo - p, hi + p]; };

// The Fed dot plot against the futures path: one bubble per rate level per year-end (size = number of officials),
// the median marked, the market path as a line, today's rate dashed. Longer run in its own column.
function dotsChart(sep, usd, today) {
  if (!sep) return '<div class="empty small">No dot plot yet (data/fed-dots.json).</div>';
  const years = sep.years.filter((y) => /^\d{4}$/.test(y)), w = 720, h = 280, pad = { l: 44, r: 110, t: 12, b: 22 };
  const x0 = today, x1 = `${years.at(-1)}-12-31`;
  const all = [...Object.values(sep.dots).flat().map((x) => x.rate), ...(usd?.path || []).map((p) => p.rate), usd?.anchor?.rate];
  const [y0, y1] = pxRange(all, 0.06);
  const X = (d) => pad.l + ((PX_MS(d) - PX_MS(x0)) / (PX_MS(x1) - PX_MS(x0))) * (w - pad.l - pad.r), xLR = w - 40;
  const Y = (v) => pad.t + (1 - (v - y0) / (y1 - y0)) * (h - pad.t - pad.b);
  const bubbles = (y, cx) => (sep.dots[y] || []).map((b) => `<circle cx="${cx.toFixed(1)}" cy="${Y(b.rate).toFixed(1)}" r="${(3 + Math.sqrt(b.n) * 2.2).toFixed(1)}" class="px-bub"><title>${b.n} official${b.n === 1 ? '' : 's'} at ${b.rate.toFixed(3)}% (end ${esc(y)})</title></circle>`).join('')
    + (sep.median[y] != null ? `<line x1="${(cx - 12).toFixed(1)}" x2="${(cx + 12).toFixed(1)}" y1="${Y(sep.median[y]).toFixed(1)}" y2="${Y(sep.median[y]).toFixed(1)}" class="px-med"><title>Median ${sep.median[y]}%</title></line>` : '');
  const cols = years.map((y) => bubbles(y, X(`${y}-12-15`)) + `<text x="${X(`${y}-12-15`).toFixed(1)}" y="${h - 6}" text-anchor="middle" class="px-t">end ${y}</text>`).join('')
    + (sep.dots['Longer run'] ? bubbles('Longer run', xLR) + `<text x="${xLR}" y="${h - 6}" text-anchor="middle" class="px-t">longer run</text>` : '');
  const pts = (usd?.path || []).filter((p) => p.date >= x0 && p.date <= x1);
  const line = pts.length > 1 ? `<polyline points="${[{ date: today, rate: usd.anchor.rate }, ...pts].map((p) => `${X(p.date).toFixed(1)},${Y(p.rate).toFixed(1)}`).join(' ')}" class="px-line mkt"/>` : '';
  const ref = usd?.anchor ? `<line x1="${pad.l}" x2="${w - pad.r}" y1="${Y(usd.anchor.rate).toFixed(1)}" y2="${Y(usd.anchor.rate).toFixed(1)}" class="px-ref"/><text x="${w - pad.r - 2}" y="${(Y(usd.anchor.rate) - 4).toFixed(1)}" text-anchor="end" class="px-t">today ${usd.anchor.rate.toFixed(2)}%</text>` : '';
  const ticks = [y0, (y0 + y1) / 2, y1].map((v) => `<text x="${pad.l - 6}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" class="px-t">${v.toFixed(2)}%</text>`).join('');
  return `<svg class="px-chart px-dots" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Fed dot plot of ${esc(sep.date)} against the futures path">${ref}${cols}${line}${ticks}</svg>
    <div class="px-legend small"><span><i class="px-k bub"></i>Fed officials (size = how many)</span><span><i class="px-k med"></i>median</span><span><i class="px-k mkt"></i>market path (futures)</span><span><i class="px-k ref"></i>rate today</span></div>`;
}

// ---------- backtest (technical backtest log: did each trade reach 1R / 2R / 3R before its original stop?) ----------
// data/backtests.json: { note, trades: [{ id, instrument, direction, date, entry, stop, logic, notes, chart, added, source,
// check: { entryTouched, targets{1,2,3: {result: hit|stop|open|unclear, date}}, stopDate, mfeR, lastBar, asOf, source,
// limits{1,3,6: {until, targets (also timeout, with r), mfeR}} } }] }.
// Trades are added through Claude (screenshot + my words); `check` is written by scripts/backtest-check.mjs from daily bars.
// ?sample=1r shows only trades that reached 1R (Ozkar's filtered-winners exercise). ?limit=1|3|6|none: time limit in months
// (default 6): a target not reached by then is closed at market (timeout). Summary maths: btStats / btTargets in desk-logic.js.
const BT_LIMITS = [['1', '1 month'], ['3', '3 months'], ['6', '6 months'], ['none', 'No limit']];
render.backtest = async (main) => {
  const data = await loadLive('backtests', true);
  const qs = new URLSearchParams(location.search), all = data?.trades || [], only1R = qs.get('sample') === '1r';
  const limKey = BT_LIMITS.some(([k]) => k === qs.get('limit')) ? qs.get('limit') : '6', limit = limKey === 'none' ? null : Number(limKey);
  const limName = BT_LIMITS.find(([k]) => k === limKey)[1];
  const st = btStats(all, { reached1R: only1R, limit });
  const list = only1R ? all.filter((t) => btTargets(t, limit)?.[1]?.result === 'hit') : all;
  const newest = all.map((t) => t.check?.asOf).filter(Boolean).sort().at(-1) || null;
  const pct = (v) => (v == null ? '—' : `${Math.round(v)}%`);
  const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const meter = (v, color) => `<div style="height:8px;border-radius:4px;background:var(--panel-2);overflow:hidden;margin:6px 0 4px"><div style="height:100%;width:${v ?? 0}%;background:${color}"></div></div>`;
  const maxAbs = Math.max(1, ...st.targets.map((x) => Math.abs(x.totalR)));
  const card = (x) => `<div><label>Target ${x.k}R</label><span class="num big">${rHtml(x.resolved ? x.totalR : null)}</span>
    ${meter(x.winRate, 'var(--bull)')}<div class="small">${pct(x.winRate)} reached · ${x.wins} of ${x.resolved}</div>
    <div class="small faint">${rHtml(x.avgR)} a trade${x.open ? ` · ${x.open} open` : ''}${x.timeout ? ` · ${x.timeout} timed out` : ''}${x.unclear ? ` · <span style="color:var(--warn)">${x.unclear} unclear</span>` : ''}</div></div>`;
  const rBar = (x) => { const w = (Math.abs(x.totalR) / maxAbs) * 50;
    return `<div class="bar-row"><span class="ccy">${x.k}R</span><div class="bar-track"><div class="bar-fill" style="left:${x.totalR >= 0 ? 50 : 50 - w}%;width:${Math.max(w, 0.5)}%;background:${x.totalR >= 0 ? 'var(--bull)' : 'var(--bear)'}"></div></div>${rHtml(x.resolved ? x.totalR : null)}</div>`; };
  const best = st.targets.filter((x) => x.resolved).sort((a, b) => b.totalR - a.totalR)[0];
  const summary = panel(`${only1R ? 'Reached +1R: how far does a right trade run?' : 'All setups: 1R vs 2R vs 3R'} · ${limit ? `within ${limName}` : 'no time limit'}`,
    all.length ? `<div class="kpis" style="grid-template-columns:repeat(4,minmax(0,1fr))">${st.targets.map(card).join('')}<div><label>Setups</label><span class="num big">${st.n}</span><div class="small faint">${st.unchecked ? `${st.unchecked} not checked yet` : 'all checked against price'}</div></div></div>
      <div class="bars">${st.targets.map(rBar).join('')}</div>
      ${best ? `<p class="small" style="margin:8px 0 0">Best fixed target so far: <b>${best.k}R</b> (${rHtml(best.totalR)} over ${best.resolved} resolved).</p>` : ''}`
      : '<div class="empty">No backtest trades yet. Paste a TradingView screenshot of a setup to Claude with a line on why it is a setup.</div>',
    null, '', newest);
  const groupTable = (title, groups) => panel(title, `<div class="table-wrap"><table><thead><tr><th></th><th>Setups</th>${[1, 2, 3].map((k) => `<th>${k}R reached</th><th>${k}R total</th>`).join('')}</tr></thead><tbody>${groups.map((g) => `<tr><td><b>${esc(g.key)}</b></td><td class="num">${g.n}</td>${g.targets.map((x) => `<td class="num">${pct(x.winRate)}</td><td>${rHtml(x.resolved ? x.totalR : null)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`, null, '', newest);
  const pips = (t) => Math.round(Math.abs(t.entry - t.stop) * (/JPY$/.test(t.instrument) ? 100 : 10000));
  const cell = (x, k) => { if (!x) return '<td class="faint">—</td>';
    const [txt, color, tip] = { hit: ['✓', 'var(--bull)', `reached ${k}R on ${x.date}`], stop: ['✗', 'var(--bear)', `stopped on ${x.date} before ${k}R`], open: ['…', 'var(--faint)', 'neither target nor stop yet'], unclear: ['?', 'var(--warn)', `target and stop in the same day (${x.date}): check on the chart`],
      timeout: [`⏱<div class="small">${x.r > 0 ? '+' : ''}${x.r.toFixed(2)}R</div>`, 'var(--muted)', `not reached by ${x.date}: closed at market, ${x.r}R`] }[x.result];
    return `<td title="${esc(tip)}" style="color:${color};font-weight:600;text-align:center">${txt}</td>`; };
  const rows = [...list].sort((a, b) => b.date.localeCompare(a.date)).map((t) => { const c = t.check;
    const flag = c?.entryTouched === false ? `<div class="small" style="color:var(--warn)">Entry ${t.entry} is not inside ${day(t.date)}'s range: check the date or entry</div>` : '';
    return `<tr><td class="nowrap">${day(t.date)}</td><td><b>${esc(t.instrument)}</b></td><td><span class="pill ${t.direction === 'long' ? 'bull' : 'bear'}">${esc(t.direction)}</span></td>
      <td class="num">${t.entry}</td><td class="num">${t.stop}</td><td class="num">${pips(t)}p</td>${[1, 2, 3].map((k) => cell(btTargets(t, limit)?.[k], k)).join('')}
      <td>${c ? rHtml(limit ? c.limits?.[limit]?.mfeR : c.mfeR) : '<span class="faint">not checked</span>'}</td>
      <td class="small">${esc(t.logic)}${t.notes ? `<div class="faint" title="${esc(t.notes)}">${esc(t.notes.length > 90 ? t.notes.slice(0, 90) + '…' : t.notes)}</div>` : ''}${flag}${t.chart ? ` ${safeLink(t.chart, 'chart')}` : ''}</td></tr>`; }).join('');
  const tradesPanel = panel(`Setups (${list.length})`, list.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Pair</th><th>Side</th><th>Entry</th><th>Stop</th><th>Risk</th><th>1R</th><th>2R</th><th>3R</th><th title="Furthest price ran its way before the stop, in R">Best</th><th>Logic</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="small faint" style="margin:8px 0 0">✓ target reached before the original stop · ✗ stopped first · ⏱ not reached in the time limit, closed at market (R under it) · … neither yet · ? both in one daily bar, check the chart. Same entry and stop for every target, no breakeven. Checked on daily bars (${esc(all.find((t) => t.check)?.check.source || 'OANDA 1D')}).</p>` : '<div class="empty">Nothing here yet.</div>', null, '', newest);
  const href = (o) => { const p = new URLSearchParams({ ...(only1R ? { sample: '1r' } : {}), ...(limKey !== '6' ? { limit: limKey } : {}), ...o });
    if (p.get('sample') === '') p.delete('sample'); if (p.get('limit') === '6') p.delete('limit'); return `backtest.html${p.size ? `?${p}` : ''}`; };
  const btn = (on, o, label) => `<a class="btn${on ? ' primary' : ''}" href="${href(o)}">${label}</a>`;
  const toggle = `<div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end"><span>${btn(!only1R, { sample: '' }, 'All setups')} ${btn(only1R, { sample: '1r' }, 'Reached +1R only')}</span>
    <span><span class="small faint">Time limit</span> ${BT_LIMITS.map(([k, l]) => btn(k === limKey, { limit: k }, l)).join(' ')}</span></div>`;
  main.innerHTML = head('Backtest', 'Technical backtest: for each setup, did price reach 1R, 2R and 3R before the original stop? Checked against daily prices, not read off the chart. The time limit (6 months by default) closes a trade at market when a target is not reached in time. "Reached +1R only" is Ozkar\'s exercise: of the trades that were right, how far did they run.', toggle)
    + summary + '<div style="height:14px"></div>' + groupTable('By pair', st.byInstrument) + '<div style="height:14px"></div>' + groupTable('By side', st.byDirection)
    + '<div style="height:14px"></div>' + tradesPanel;
};

render.pricing = async (main) => {
  const opt = (n) => loadLive(n, true).catch(() => null);
  const [pricing, hist, dots, drv] = await Promise.all([opt('pricing'), opt('pricing-history'), opt('fed-dots'), opt('drivers')]);
  const today = ymd(), P = pricing?.currencies || {}, sep = dots?.seps?.[0] || null, rows = hist?.rows || [];
  const newest = Object.values(P).map((c) => c.asOf).filter(Boolean).sort().at(-1);
  const bp = (n) => (n == null ? '—' : `${n > 0 ? '+' : ''}${n}bp`);
  const dateStrip = `<div class="px-dates small">Futures closes: <b>${esc(newest ? fmtDate(newest) : 'none yet')}</b> (each card shows its own) · Fed dots: <b>SEP ${esc(sep ? fmtDate(sep.date) : '—')}</b>, fetched ${esc(dots?.retrievedAt ? fmtDate(dots.retrievedAt.slice(0, 10)) : '—')}${dots?.problems?.length ? ` · <span class="warn-t">${esc(dots.problems.join('; '))}</span>` : ''}</div>`;

  // Fed vs market
  const gap = dotsGap(sep, P.USD);
  const gapHtml = Object.keys(gap).length ? `<div class="px-gaps">${Object.entries(gap).map(([y, g]) => `<span class="px-gap ${g < 0 ? 'bear' : g > 0 ? 'bull' : 'flat'}">end ${esc(y)}: market <b class="num">${Math.abs(g)}bp</b> ${g < 0 ? 'below' : g > 0 ? 'above' : 'at'} the Fed's median</span>`).join('')}</div>` : '';
  const projRows = sep ? [['pce', 'PCE inflation'], ['corePce', 'Core PCE'], ['unemployment', 'Unemployment'], ['gdp', 'GDP growth']].map(([k, l]) => `<tr><td>${l}</td>${sep.years.map((y) => `<td class="num">${sep.projections?.[k]?.[y] ?? '—'}</td>`).join('')}</tr>`).join('') : '';
  const projHtml = sep ? `<div class="px-scroll"><table class="px-proj small"><thead><tr><th>Fed median projections</th>${sep.years.map((y) => `<th>${esc(y)}</th>`).join('')}</tr></thead><tbody><tr><td>Fed funds rate</td>${sep.years.map((y) => `<td class="num">${sep.median[y] ?? '—'}</td>`).join('')}</tr>${projRows}</tbody></table></div>` : '';
  const drift = (dots?.seps || []).length > 1 ? `<div class="small muted">Median drift: ${dots.seps.slice().reverse().map((s) => `SEP ${esc(shortDay(s.date))} ${s.date.slice(0, 4)}: ${s.median[String(Number(s.date.slice(0, 4)) + 1)] ?? '—'} next year, ${s.median['Longer run'] ?? '—'} longer run`).join(' → ')}</div>` : '';
  const fedPanel = panel('Fed dot plot vs market', `${dotsChart(sep, P.USD, today)}${gapHtml}${projHtml}${drift}
    <p class="small faint">The dots are each FOMC participant's view of the right rate at each year-end, from the Summary of Economic Projections (four times a year). The line is what 30-day Fed funds and SOFR futures price today. The gap is the one the podcasts talk about: one side has to move.</p>`, null, 'px-fed', sep ? [sep.date, P.USD?.asOf].filter(Boolean) : null);

  // Small multiples: one card per currency, same y-scale per row of four.
  const card = (c, y0, y1) => {
    const cur = P[c];
    if (!cur || !cur.asOf) return `<div class="px-card" id="${c}"><div class="px-card-h"><span class="ccy">${c}</span></div><div class="empty small">${esc(cur?.problem || 'No pricing yet.')}</div></div>`;
    const r = pricingRail(cur, today), x1 = addDays(today, 400);
    const pts = [{ d: today, v: cur.anchor?.rate }, ...(cur.path || []).map((p) => ({ d: p.date, v: p.rate }))];
    const trend = rows.filter((x) => x.ccy === c).slice(-60);
    const trendSvg = trend.length > 1 ? pxChart([{ pts: trend.map((x) => ({ d: x.date, v: x.m12, hollow: x.rebuilt })), cls: 'trend', dots: true }], { w: 260, h: 46, x0: trend[0].date, x1: trend.at(-1).date, y0: Math.min(...trend.map((x) => x.m12)) - 2, y1: Math.max(...trend.map((x) => x.m12)) + 2, fmt: (v) => `${Math.round(v)}bp`, label: `${c} 12-month pricing, last ${trend.length} days` }) : '<div class="small faint">Trend builds daily (needs 2+ days).</div>';
    return `<div class="px-card ${location.hash.slice(1) === c ? 'on' : ''}" id="${c}">
      <div class="px-card-h"><span class="ccy">${c}</span>${r.stale ? '<span class="rail-stale">STALE</span>' : ''}<span class="grow"></span><span class="small muted">${esc(shortDay(cur.asOf))}</span></div>
      ${cur.kind === 'yield' ? `<div class="small">1Y yield <span class="num">${cur.yield?.rate ?? '—'}%</span> vs policy <span class="num">${cur.anchor?.rate}%</span></div>` : pxChart([{ pts, cls: 'mkt', dots: true }], { x0: today, x1, y0, y1, ref: cur.anchor?.rate, label: `${c} implied policy path` })}
      <div class="px-nums"><span>3m <b class="num">${bp(cur.priced?.m3)}</b></span><span>6m <b class="num">${bp(cur.priced?.m6)}</b></span><span>12m <b class="num">${cur.rough ? '~' : ''}${bp(cur.priced?.m12)}</b></span><span>wk <b class="num">${bp(cur.change?.w1)}</b></span></div>
      ${r.odds ? `<div class="small">Next: <b>${esc(r.odds)}</b></div>` : `<div class="small faint">${cur.rough ? 'Rough: no NZ rate futures; 1-year yield minus the OCR.' : 'Quarterly futures: a path, no meeting odds.'}</div>`}
      <div class="px-trend"><div class="small muted">12m pricing, last ${trend.length} day${trend.length === 1 ? '' : 's'}</div>${trendSvg}</div>
      <div class="small faint">${esc(cur.instrument || '')} · from ${esc(cur.anchor?.source || '')} ${cur.anchor?.rate ?? ''}%${cur.anchor?.fallback ? ` · <span class="warn-t">${esc(cur.anchor.fallback)}</span>` : ''}${cur.problem ? ` · <span class="warn-t">${esc(cur.problem)}</span>` : ''}</div>
    </div>`;
  };
  // Each card on its own level but the same height in bp across all eight, so slopes compare.
  const own = (c) => [P[c]?.anchor?.rate, ...(P[c]?.path || []).map((p) => p.rate)].filter((v) => v != null);
  const span = Math.max(0.5, ...CCYS.map((c) => { const v = own(c); return v.length ? Math.max(...v) - Math.min(...v) : 0; })) * 1.2;
  const grid = CCYS.map((c) => { const v = own(c), mid = v.length ? (Math.max(...v) + Math.min(...v)) / 2 : 0; return card(c, mid - span / 2, mid + span / 2); }).join('');
  const pathsPanel = panel('What each bank has priced', `<div class="px-grid">${grid}</div><p class="small faint">Line: implied policy rate from rate futures (100 minus price), starting at today's overnight rate (dashed). Every card spans the same number of bp, so slopes compare. Dots on the trend: hollow = rebuilt from past closes.</p>`, null, '', newest ? [newest] : null);

  // Next-meeting odds
  const oddsRows = CCYS.filter((c) => P[c]?.oddsAvailable).map((c) => {
    const ms = (P[c].meetings || []).filter((m) => m.date >= today).slice(0, 3);
    return `<tr><td><span class="ccy">${c}</span></td>${ms.map((m) => `<td><div>${esc(fmtDate(m.date))}</div><b>${esc(m.label)}</b> <span class="small muted">→ ${m.post.toFixed(2)}%</span></td>`).join('')}<td class="small muted">${esc(shortDay(P[c].asOf))}</td></tr>`;
  }).join('');
  const oddsPanel = panel('Next meetings: what is priced', oddsRows ? `<div class="px-scroll"><table class="px-odds"><thead><tr><th></th><th>Next</th><th>Then</th><th>Then</th><th>Closes</th></tr></thead><tbody>${oddsRows}</tbody></table></div>
    <p class="small faint">Odds of a 25bp move from monthly or meeting-dated futures. CAD and CHF trade only 3-month futures, NZD none: no odds for them.</p>` : '<div class="empty small">No meeting odds yet.</div>', null, '', newest ? [newest] : null);

  // Pair view
  const pairPanel = panel('One bank against another', `<div class="px-pair-pick"><select data-px="a">${CCYS.map((c) => `<option ${c === 'GBP' ? 'selected' : ''}>${c}</option>`).join('')}</select> minus <select data-px="b">${CCYS.map((c) => `<option ${c === 'USD' ? 'selected' : ''}>${c}</option>`).join('')}</select></div><div data-px-out></div>
    <p class="small faint">A pair moves when what is priced for one bank changes against the other. Lines: each bank's priced move from today's rate, in bp.</p>`, null);

  // Real 2y gap: each currency's 2y yield minus expected inflation, and every pair's gap (drivers.json realGap).
  const RG = drv?.realGap;
  const rgapPanel = (() => {
    if (!RG?.currencies?.length) return '';
    const max = Math.max(0.5, ...RG.currencies.map((c) => Math.abs(c.real)));
    const bar = (c) => {
      const w = Math.round((Math.abs(c.real) / max) * 50), side = c.real >= 0 ? `left:50%;background:var(--bull)` : `right:50%;background:var(--bear)`;
      const mv = c.chg1m == null ? '' : `<span class="${c.chg1m > 0 ? 'up' : c.chg1m < 0 ? 'down' : 'muted'}" title="1-month change">${c.chg1m > 0 ? '▲' : c.chg1m < 0 ? '▼' : '•'} ${sgn(c.chg1m)}</span>`;
      return `<div class="rgap-row"><b>${esc(c.ccy)}</b><div class="rgap-trk"><div class="rgap-mid"></div><i style="position:absolute;${side};width:${w}%;top:3px;height:10px;border-radius:2px"></i></div>
        <span class="small num">${c.y2} − ${c.infl}${c.inflSrc === 'latest' ? '*' : ''} = <b>${sgn(c.real)}</b></span><span class="small num">${mv}</span></div>`;
    };
    const MAIN = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'NZDUSD', 'USDCAD', 'USDCHF', 'AUDJPY'];
    const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted');
    const row = (p) => `<tr><td><b>${esc(p.pair)}</b></td><td class="num ${cls(p.nominal)}">${sgn(p.nominal)}</td><td class="num ${cls(p.real)}">${sgn(p.real)}</td>
      <td class="num ${cls(p.chg1m)}">${p.chg1m == null ? '—' : sgn(p.chg1m)}</td><td class="num ${cls(p.pairM1)}">${p.pairM1 == null ? '—' : `${sgn(p.pairM1)}%`}</td>
      <td>${p.follows == null ? '<span class="pill flat">gap flat</span>' : p.follows ? '<span class="pill bull">yes</span>' : '<span class="pill warn">no</span>'}</td></tr>`;
    const thead = '<thead><tr><th>Pair</th><th>Nominal gap</th><th>Real gap</th><th>Real gap, 1 month</th><th>Pair, 1 month</th><th>Pair following it?</th></tr></thead>';
    const mine = RG.pairs.filter((p) => MAIN.includes(p.pair)), rest = RG.pairs.filter((p) => !MAIN.includes(p.pair));
    return panel('Real 2y gap: yields after expected inflation', `
      <div class="small faint" style="margin-bottom:6px">Real 2y = 2y yield − inflation expected over the next year. Arrow: 1-month change.</div>
      ${RG.currencies.map(bar).join('')}
      ${RG.missing?.length ? `<div class="small faint" style="margin-top:4px">Not shown: ${RG.missing.map((m) => `${esc(m.ccy)} (${esc(m.why)})`).join(' · ')}</div>` : ''}
      <div class="table-wrap" style="margin-top:12px"><table class="bc-table">${thead}<tbody>${mine.map(row).join('')}</tbody></table></div>
      <details style="margin-top:8px"><summary class="small">All other pairs (${rest.length})</summary><div class="table-wrap"><table class="bc-table">${thead}<tbody>${rest.map(row).join('')}</tbody></table></div></details>
      <p class="small faint">Gap in percentage points, base minus quote. The real gap can differ from the nominal one in size or sign: higher expected inflation eats more of a country's yield. "No" = the pair moved against its real gap over the month, so something else is driving it. * = latest print, no forecast. ${esc(RG.method)}</p>`, null, '', sd(RG.asOf, 'yahoo', 'fred:DGS2'));
  })();

  main.innerHTML = head('Rates pricing', 'What the market has priced for each central bank, from rate futures, and the Fed\'s own projections (dot plot) against it. Context for my read, not a signal.', '<a class="small" href="https://rateprobability.com" target="_blank" rel="noopener">RateProbability ↗</a>')
    + dateStrip + oddsPanel + pathsPanel + rgapPanel + pairPanel + fedPanel;

  const drawPair = () => {
    const a = $('[data-px="a"]', main).value, b = $('[data-px="b"]', main).value, d = pricingPairDiff(P[a], P[b]);
    const rel = (c) => [{ d: today, v: 0 }, ...(P[c]?.path || []).map((p) => ({ d: p.date, v: Math.round((p.rate - P[c].anchor.rate) * 100) }))];
    const sa = rel(a), sb = rel(b), [y0, y1] = pxRange([...sa, ...sb].map((p) => p.v), 0.15);
    $('[data-px-out]', main).innerHTML = `<div class="px-nums"><span>${a}−${b} 3m <b class="num">${bp(d.m3)}</b></span><span>6m <b class="num">${bp(d.m6)}</b></span><span>12m <b class="num">${bp(d.m12)}</b></span><span class="small muted">${esc(shortDay(P[a]?.asOf))} / ${esc(shortDay(P[b]?.asOf))}</span></div>
      ${pxChart([{ pts: sa, cls: 'mkt' }, { pts: sb, cls: 'alt', dash: true }], { w: 520, h: 140, x0: today, x1: addDays(today, 400), y0, y1, ref: 0, fmt: (v) => `${Math.round(v)}bp`, label: `${a} and ${b} priced moves` })}
      <div class="px-legend small"><span><i class="px-k mkt"></i>${a}</span><span><i class="px-k alt"></i>${b}</span></div>`;
  };
  main.addEventListener('change', (ev) => { if (ev.target.closest('[data-px]')) drawPair(); });
  drawPair();
  const on = location.hash.slice(1); if (CCYS.includes(on)) document.getElementById(on)?.scrollIntoView({ block: 'center' });
};

// ---------- central bank watch + bias rail ----------
// What each bank says, from data/cbwatch.json (scripts/desk-cbwatch.mjs, daily in CI): statements, minutes, pressers,
// speeches, with a tone DRAFT (word count, or Claude on request). Nathan's own tone per entry is saved apart in
// data/cb-tones.json and wins everywhere. Bank lean and pricing are Market Context's labels from the latest scorecard
// (auto.rates), prints from data/country-reads.json. The desk drafts tone; it never writes his bias.
const CB_TONE_CLS = { hawkish: 'bull', neutral: 'flat', dovish: 'bear' };
const CB_KIND = { statement: 'decision', minutes: 'minutes', presser: 'presser', report: 'report', speech: 'speech', interview: 'interview', testimony: 'testimony', meeting: 'meeting' };
const CB_BY = { me: 'mine', claude: 'Claude draft', words: 'word-count draft' };
async function loadCb() {
  const opt = (n) => loadLive(n, true).catch(() => null);
  const [watch, mine, banks, reads, index, pricing] = await Promise.all([opt('cbwatch'), opt('cb-tones'), opt('cb-banks'), opt('country-reads'), opt('scorecard-index'), opt('pricing')]);
  const monday = index?.weeks?.[0]?.monday;
  const card = monday ? await opt(`scorecard-${monday}`) : null;
  return { watch, tones: mine?.tones || {}, banks: banks?.banks || {}, reads, card, pricing };
}
const cbToneWord = (s) => (s == null ? 'no read' : s >= 0.34 ? 'hawkish' : s <= -0.34 ? 'dovish' : 'neutral');
// Tone gauge: a half dial from dovish (left, red) to hawkish (right, green); the needle is the weighted net tone.
function cbGauge(score, { w = 92, label = true } = {}) {
  const h = w * 0.58, cx = w / 2, cy = h - 4, r = w / 2 - 6;
  const pt = (v) => { const a = Math.PI * (1 - (v + 1) / 2); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const arc = (a, b, col) => { const [x1, y1] = pt(a), [x2, y2] = pt(b); return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="${col}" stroke-width="6" fill="none" stroke-linecap="butt"/>`; };
  const needle = score == null ? '' : (() => { const [x, y] = pt(Math.max(-1, Math.min(1, score))); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="var(--text)" stroke-width="2" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="3" fill="var(--text)"/>`; })();
  const word = cbToneWord(score);
  return `<svg class="cb-gauge" viewBox="0 0 ${w} ${h + (label ? 12 : 0)}" width="${w}" role="img" aria-label="Net tone ${word}${score == null ? '' : ` (${score})`}">
    ${arc(-1, -0.34, 'var(--bear)')}${arc(-0.34, 0.34, 'var(--gauge-mid)')}${arc(0.34, 1, 'var(--bull)')}${needle}
    ${label ? `<text x="${cx}" y="${h + 10}" text-anchor="middle" class="cb-gauge-t ${CB_TONE_CLS[word] ? `${CB_TONE_CLS[word]}-t` : ''}">${word}</text>` : ''}</svg>`;
}
// Tone trail: every entry of the last 90 days as a dot, above the line hawkish, below dovish, on it neutral. Filled = sets
// policy, hollow = does not; decisions are squares. Today is the right edge.
function cbTrailSvg(points, { w = 150, h = 30 } = {}) {
  const y = (v) => (v == null ? h / 2 : h / 2 - v * (h / 2 - 5));
  const dots = points.map((p) => {
    const cx = (4 + p.x * (w - 8)).toFixed(1), cy = y(p.y).toFixed(1);
    const col = p.y == null ? 'var(--faint)' : p.y > 0 ? 'var(--bull)' : p.y < 0 ? 'var(--bear)' : 'var(--flat)';
    const fill = p.voter === false ? 'none' : col;
    const tip = `<title>${esc(p.date)} · ${esc(CB_KIND[p.kind] || p.kind)} · ${p.y == null ? 'no tone' : p.y > 0 ? 'hawkish' : p.y < 0 ? 'dovish' : 'neutral'}${p.by ? ` (${esc(CB_BY[p.by] || p.by)})` : ''}</title>`;
    return ['statement', 'minutes', 'presser'].includes(p.kind)
      ? `<rect x="${(+cx - 3.5).toFixed(1)}" y="${(+cy - 3.5).toFixed(1)}" width="7" height="7" fill="${fill}" stroke="${col}" stroke-width="1.3">${tip}</rect>`
      : `<circle cx="${cx}" cy="${cy}" r="3" fill="${fill}" stroke="${col}" stroke-width="1.3">${tip}</circle>`;
  }).join('');
  return `<svg class="cb-trail" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Tone of the last 90 days">
    <line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="var(--line)"/><line x1="${w - 1}" y1="2" x2="${w - 1}" y2="${h - 2}" stroke="var(--line)" stroke-dasharray="2 2"/>${dots}</svg>`;
}
const cbMeet = (bank, today, extra = []) => { const n = nextMeeting([...(bank?.meetings || []), ...extra], today); return n ? `<span class="cb-meet ${n.days <= 2 ? 'soon' : ''}" title="Next ${esc(bank.committee)} decision">${esc(bank.short)} ${fmtDate(n.date).replace(/^\w+,?\s*/, '')} · ${n.days === 0 ? 'today' : `${n.days}d`}</span>` : `<span class="cb-meet faint" title="No later date in data/cb-banks.json">${esc(bank?.short || '')} date not loaded</span>`; };
// The entry's own sentence in quotes; when there is none, Claude's one-line read, marked as a summary.
const cbLine = (e) => (e.quote ? `“${esc(e.quote)}”` : e.toneNote ? `<i>${esc(e.toneNote)}</i> <span class="faint small">(Claude's summary)</span>` : '');
const cbFactsHtml = (f, { long = false } = {}) => !f ? '' : [f.rate && `<b class="num">${esc(f.rate)}</b>`, f.move && esc(f.move), f.vote && `vote ${esc(f.vote)}`, f.guidance && `<span class="muted">“${esc(f.guidance)}”</span>`,
  long && f.priority && `priority: ${esc(f.priority)}`, long && f.changed && `<span class="warn-t">changed: ${esc(f.changed)}</span>`].filter(Boolean).join(' · ');
const cbVoter = (v) => (v === true ? '<span class="cb-vote on" title="Sets policy / votes">●</span>' : v === false ? '<span class="cb-vote" title="Does not vote">○</span>' : '<span class="cb-vote faint" title="Vote not known">·</span>');
const PRINT_SHORT = [['inflation', 'Infl'], ['growth', 'Growth'], ['labour', 'Jobs']];
function cbPrintChips(reads, ccy) {
  const r = reads?.currencies?.[ccy]; if (!r) return '';
  return PRINT_SHORT.map(([k, l]) => {
    const p = r[k], s = printSurprise(p); if (!s) return '';
    const cls = s.supports > 0 ? 'bull' : s.supports < 0 ? 'bear' : 'flat';
    const arrow = s.dir === 'up' ? '▲' : s.dir === 'down' ? '▼' : '■';
    const tip = `${p.series} ${p.period}: ${p.actual} (prev ${p.previous ?? '—'}, cons ${p.consensus ?? '—'}), released ${p.released}`;
    return `<span class="cb-print ${cls}" title="${esc(tip)}">${l} ${arrow}${s.surprise ? ` <b>${s.surprise === 'inline' ? '=' : s.surprise}</b>` : ''}</span>`;
  }).join('');
}

// One rail line of market pricing per currency (data/pricing.json): next-meeting odds where the futures allow it,
// 12-month pricing, week change, and always the date of the closes. STALE when over 2 business days old.
function pricingLine(pricing, ccy, today) {
  if (!pricing) return '<div class="rail-l3 small faint">Pricing not loaded</div>';
  const cur = pricing.currencies?.[ccy], p = pricingRail(cur, today);
  if (!p || (!p.m12 && !p.odds)) return `<div class="rail-l3 small faint">No pricing${cur?.problem ? ` (${esc(cur.problem)})` : ''}</div>`;
  const m12 = p.m12 ? `12m ${p.qualifier === 'rough' ? '~' : ''}<span class="num">${esc(p.m12)}</span>${p.qualifier ? ` (${p.qualifier})` : ''}` : '';
  const parts = [p.odds && esc(p.odds), m12, p.wk && `wk <span class="num">${esc(p.wk)}</span>`].filter(Boolean).join(' · ');
  const tip = `Rate futures: ${cur.instrument || ''}. Closes of ${cur.asOf}${cur.anchor?.fallback ? `. Anchor: ${cur.anchor.fallback}` : ''}${cur.problem ? `. ${cur.problem}` : ''}`;
  return `<a class="rail-l3 small rail-px" href="pricing.html#${ccy}" title="${esc(tip)}">${p.stale ? '<span class="rail-stale">STALE</span> ' : ''}${parts} · <span class="rail-px-d">${esc(shortDay(p.asOf))}</span></a>`;
}

// ----- the rail: a glass column on the right, collapsible, remembered per page -----
const RAIL_OPEN_BY_DEFAULT = ['hub', 'bias'];
const railKey = (page) => `desk.rail.${page}`;
async function rail(page) {
  if (page === 'cbwatch') return;
  const stored = (() => { try { return localStorage.getItem(railKey(page)); } catch { return null; } })();
  const wide = matchMedia('(min-width: 900px)').matches;
  const open = stored ? stored === 'open' : wide && RAIL_OPEN_BY_DEFAULT.includes(page);
  const el = document.createElement('aside');
  el.className = 'rail'; el.setAttribute('aria-label', 'Bias rail: central banks and prints');
  el.innerHTML = '<button type="button" class="rail-tab" data-rail="toggle" title="Bias rail: central banks, pricing and prints">Banks</button><div class="rail-body"><div class="faint small" style="padding:12px">Loading…</div></div>';
  document.body.appendChild(el);
  const set = (o, save) => { document.body.classList.toggle('rail-open', o); el.classList.toggle('open', o); if (save) try { localStorage.setItem(railKey(page), o ? 'open' : 'closed'); } catch { /* storage blocked */ } };
  set(open, false);
  el.addEventListener('click', (ev) => { if (ev.target.closest('[data-rail="toggle"]')) set(!el.classList.contains('open'), true); });
  let d; try { d = await loadCb(); } catch { d = {}; }
  const today = ymd();
  const rates = (c) => d.card?.currencies?.[c]?.auto?.rates;
  const rows = CCYS.map((c) => {
    const bank = d.banks?.[c], es = d.watch?.entries || [];
    const net = cbNetTone(es, c, today, { mine: d.tones }), shift = cbShift(es, c, today, d.tones);
    const last = cbLatest(es, c), lt = last ? cbTone(last, d.tones) : null, r = rates(c), dec = cbDecision(es, c);
    const stance = r?.stance;
    return `<div class="rail-row">
      <div class="rail-l1"><a class="ccy" href="bias.html#${c}" title="Write the ${c} bias">${c}</a>
        ${stance ? `<span class="pill ${CB_TONE_CLS[stance] || 'flat'}" title="Market Context's read of the bank, from the scorecard week">${esc(stance)}</span>` : ''}
        <span class="grow"></span>${bank ? cbMeet(bank, today, d.watch?.meetings?.[c]) : ''}</div>
      <div class="rail-l2">${cbGauge(net.score, { w: 58, label: false })}${cbTrailSvg(cbTrail(es, c, today, { mine: d.tones }), { w: 150, h: 26 })}
        <span class="small ${CB_TONE_CLS[cbToneWord(net.score)]}-t" title="Net tone of the last 30 days, policy-setters, decisions weigh more${shift.label ? `; ${shift.label} against the 60 days before` : ''}">${cbToneWord(net.score)}${shift.label ? ` <span class="warn-t">${shift.label === 'turning hawkish' ? '↑' : '↓'}</span>` : ''}</span></div>
      ${dec ? `<div class="rail-l3 small" title="Last decision (${esc(dec.date)}), Claude's read of the statement">${cbFactsHtml(dec.facts)}</div>` : ''}
      ${r ? `<div class="rail-l3 small" title="Market Context, scorecard week">${dec ? '' : `<span class="num">${esc(r.policy || '—')}</span> · `}${esc(r.priced || '')}${r.spreadBp != null ? ` · 2Y <span class="num">${r.spreadBp > 0 ? '+' : ''}${r.spreadBp}bp</span>` : ''}</div>` : ''}
      ${pricingLine(d.pricing, c, today)}
      <div class="rail-l4">${cbPrintChips(d.reads, c)}</div>
      ${last ? `<a class="rail-q" href="${esc(last.url)}" target="_blank" rel="noopener" title="${esc(last.title)}"><span class="pill ${CB_TONE_CLS[lt.tone] || 'flat'}">${esc(lt.tone || '?')}</span> ${cbLine(last)} <span class="faint">— ${esc(last.speaker || bank?.short || '')}, ${esc(fmtDate(last.date))}</span></a>` : ''}
    </div>`;
  }).join('');
  const dates = [d.watch?.generatedAt, d.reads?.updated, d.card?.updated].filter(Boolean);
  el.querySelector('.rail-body').innerHTML = `<div class="rail-head"><b>Bias rail</b><a href="cbwatch.html">Central Bank Watch →</a><button type="button" class="link-btn" data-rail="toggle" title="Hide the rail">✕</button></div>
    ${d.watch ? '' : '<div class="small warn-t" style="padding:6px 10px">No central-bank feed yet (data/cbwatch.json).</div>'}${rows}
    <div class="rail-foot small faint">Gauge and dots: tone of what each bank said (drafts until I tag them; filled = votes, square = decision). Pill, rate and pricing: Market Context, scorecard week. Futures line: implied by rate futures via TradingView, date per line (Rates pricing). Chips: latest print vs previous (arrow) and consensus.${dates.length ? ` ${asOfStamp(...dates)}` : ''}</div>`;
}

render.cbwatch = async (main) => {
  const d = await loadCb();
  const today = ymd(), es = d.watch?.entries || [];
  const st = { ccy: CCYS.includes(location.hash.slice(1)) ? location.hash.slice(1) : '', voters: false, kind: '' };
  const rates = (c) => d.card?.currencies?.[c]?.auto?.rates;

  const boardHtml = () => CCYS.map((c) => {
    const bank = d.banks[c] || {}, net = cbNetTone(es, c, today, { mine: d.tones }), shift = cbShift(es, c, today, d.tones);
    const last = cbLatest(es, c), lt = last ? cbTone(last, d.tones) : null, r = rates(c), dec = cbDecision(es, c);
    return `<div class="cb-card ${st.ccy === c ? 'on' : ''}" data-ccy="${c}">
      <div class="cb-card-h"><span class="ccy">${c}</span> <b>${esc(bank.short || '')}</b><span class="grow"></span>${bank.meetings ? cbMeet(bank, today, d.watch?.meetings?.[c]) : ''}</div>
      <div class="cb-card-g">${cbGauge(net.score)}<div class="small">
        <div>${net.count} read${net.count === 1 ? '' : 's'} in 30 days</div>
        <div class="faint">${net.hawkish} hawkish · ${net.neutral} neutral · ${net.dovish} dovish</div>
        ${shift.label ? `<div class="warn-t">${esc(shift.label)} vs the 60 days before</div>` : shift.before != null ? '<div class="faint">no shift vs the 60 days before</div>' : ''}
        ${r?.stance ? `<div>Market Context: <span class="pill ${CB_TONE_CLS[r.stance] || 'flat'}">${esc(r.stance)}</span>${r.stance !== cbToneWord(net.score) && net.score != null ? ' <span class="warn-t" title="The words this month and Market Context\'s read disagree: worth a look">≠</span>' : ''}</div>` : ''}
      </div></div>
      ${cbTrailSvg(cbTrail(es, c, today, { mine: d.tones }), { w: 260, h: 40 })}
      <div class="cb-axis small faint"><span>90 days ago</span><span>today</span></div>
      ${dec ? `<div class="cb-dec small"><span class="faint">Last decision ${esc(fmtDate(dec.date))}:</span> ${cbFactsHtml(dec.facts, { long: true })}</div>` : ''}
      ${r ? `<div class="small"><span class="num">${esc(r.policy || '—')}</span> policy · ${esc(r.priced || '')}${r.spreadBp != null ? ` · 2Y vs policy <span class="num">${r.spreadBp > 0 ? '+' : ''}${r.spreadBp}bp</span>` : ''}</div>` : ''}
      <div class="cb-prints">${cbPrintChips(d.reads, c)}</div>
      ${last ? `<blockquote class="cb-quote"><span class="pill ${CB_TONE_CLS[lt.tone] || 'flat'}">${esc(lt.tone || '?')}</span> ${cbLine(last)}<footer>${cbVoter(last.voter)} ${esc(last.speaker || '')}, ${esc(fmtDate(last.date))} · <a href="${esc(last.url)}" target="_blank" rel="noopener">source ↗</a></footer></blockquote>` : '<div class="empty small">Nothing in the feed yet.</div>'}
      <div class="small cb-card-f"><a href="bias.html#${c}">${c} bias →</a>${bank.links?.speeches ? ` · <a href="${esc(bank.links.speeches)}" target="_blank" rel="noopener">${esc(bank.short)} speeches ↗</a>` : ''}</div>
    </div>`;
  }).join('');

  // Coming up: every bank's next decision (cb-banks.json) and Fed speeches from the Board's calendar, 21 days.
  const upcoming = () => {
    const meets = CCYS.flatMap((c) => [...new Set([...(d.banks[c]?.meetings || []), ...(d.watch?.meetings?.[c] || [])])].filter((m) => m >= today && daysTo(m) <= 21).map((m) => ({ ccy: c, date: m, kind: 'meeting', title: `${d.banks[c].committee} decision`, speaker: d.banks[c].short, voter: true, url: d.banks[c].links?.calendar })));
    return [...meets, ...(d.watch?.upcoming || []).filter((u) => u.date >= today && u.kind !== 'meeting')].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'meeting' ? -1 : 1));
  };
  const daysTo = (x) => Math.round((new Date(x + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 864e5);
  const upHtml = () => { const u = upcoming(); return u.length ? `<ul class="list cb-up">${u.map((x) => `<li><span class="cb-day num ${daysTo(x.date) <= 2 ? 'warn-t' : ''}">${daysTo(x.date) === 0 ? 'today' : `${daysTo(x.date)}d`}</span><span class="small nowrap muted">${esc(fmtDate(x.date))}${x.time ? ` ${esc(x.time)} ET` : ''}</span><span class="ccy">${esc(x.ccy)}</span><span class="pill ${x.kind === 'meeting' ? 'warn' : 'flat'}">${esc(CB_KIND[x.kind] || x.kind)}</span><span class="grow">${x.kind === 'meeting' ? `<b>${esc(x.title)}</b>` : `${cbVoter(x.voter)} <b>${esc(x.speaker || '')}</b> ${esc(x.title || '')}`}</span>${x.url ? `<a class="small" href="${esc(x.url)}" target="_blank" rel="noopener">↗</a>` : ''}</li>`).join('')}</ul>` : '<div class="empty">Nothing in the next three weeks.</div>'; };

  const logHtml = () => {
    const rows = es.filter((e) => (!st.ccy || e.ccy === st.ccy) && (!st.voters || e.voter === true) && (!st.kind || (st.kind === 'decision' ? ['statement', 'minutes', 'presser', 'report'].includes(e.kind) : e.kind === st.kind)));
    if (!rows.length) return '<div class="empty">No entries for this filter.</div>';
    return `<ul class="list cb-log">${rows.slice(0, 150).map((e) => {
      const t = cbTone(e, d.tones);
      const btns = canSave() ? `<span class="cb-set" data-id="${e.id}">${['hawkish', 'neutral', 'dovish'].map((x) => `<button type="button" class="chip ${t.by === 'me' && t.tone === x ? 'on' : ''}" data-tone="${x}" title="My tone: ${x}">${x[0].toUpperCase()}</button>`).join('')}</span>` : '';
      return `<li><span class="small nowrap muted cb-date">${esc(fmtDate(e.date))}</span><span class="ccy">${esc(e.ccy)}</span>
        <span class="grow"><span class="pill flat">${esc(CB_KIND[e.kind] || e.kind)}</span> ${cbVoter(e.voter)} <b>${esc(e.speaker || '—')}</b>${e.role && !/^(FOMC|MPC)$/.test(e.speaker || '') ? ` <span class="faint small">${esc(e.role)}</span>` : ''}
          <div><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)} ↗</a></div>
          ${e.facts ? `<div class="small cb-facts">${cbFactsHtml(e.facts, { long: true })}</div>` : ''}${e.toneNote ? `<div class="small"><span class="faint">Claude:</span> ${esc(e.toneNote)}</div>` : ''}
          ${e.quote ? `<div class="cb-q small">“${esc(e.quote)}”</div>` : ''}${e.mp === false ? '<div class="faint small">Not monetary policy: left out of the gauges.</div>' : ''}</span>
        <span class="cb-tone"><span class="pill ${CB_TONE_CLS[t.tone] || 'flat'}">${esc(t.tone || 'no tone')}</span><div class="faint small">${esc(CB_BY[t.by] || '')}</div>${btns}</span></li>`;
    }).join('')}</ul>${rows.length > 150 ? `<div class="small faint">${rows.length - 150} older not shown.</div>` : ''}`;
  };
  const filters = () => `<div class="filters"><button class="chip ${!st.ccy ? 'on' : ''}" data-f-ccy="">All</button>${CCYS.map((c) => `<button class="chip ${st.ccy === c ? 'on' : ''}" data-f-ccy="${c}">${c}</button>`).join('')}<span class="sep"></span>
    <button class="chip ${st.voters ? 'on' : ''}" data-f-voters="1" title="Only people who set policy">Voters only</button><span class="sep"></span>
    ${[['', 'All kinds'], ['decision', 'Decisions & minutes'], ['speech', 'Speeches'], ['interview', 'Interviews'], ['testimony', 'Testimony']].map(([k, l]) => `<button class="chip ${st.kind === k ? 'on' : ''}" data-f-kind="${k}">${l}</button>`).join('')}</div>`;
  const srcBad = Object.entries(d.watch?.sources || {}).filter(([, s]) => !s.ok);

  const draw = () => {
    main.innerHTML = head('Central Bank Watch', 'What the eight banks say, in their own words: decisions, minutes, pressers and speeches, newest first. Each line carries a tone. Until I tag it, the tone is a draft: the script counts hawkish and dovish phrases, or Claude reads it on request. The read and the bias stay mine.', `<span class="small faint">${d.watch?.generatedAt ? `feed ${esc(fmtDate(d.watch.generatedAt.slice(0, 10)))}` : ''}</span>`) +
      (d.watch ? '' : '<div class="note">No feed yet: run <code>npm run cbwatch</code>.</div>') +
      panel('Tone board', `<div class="cb-board">${boardHtml()}</div><p class="small faint" style="margin:10px 0 0">Gauge: net tone of the last 30 days from people who set policy (decisions count 3×, minutes and pressers 2×). Dots: every entry of the last 90 days, hawkish above the line, dovish below; filled = votes, hollow = does not, square = decision, minutes or presser. ≠ marks a bank where this month's words and Market Context's read disagree.</p>`, null, '', [d.watch?.generatedAt, d.card?.updated, d.reads?.updated].filter(Boolean)) +
      '<div style="height:14px"></div>' +
      panel('Coming up · 21 days', upHtml(), null, '', d.watch?.generatedAt ? [d.watch.generatedAt] : null) +
      '<div style="height:14px"></div>' +
      panel('What they said', filters() + logHtml() + (srcBad.length ? `<div class="note small" style="margin-top:10px">Feeds that failed on the last run: ${srcBad.map(([k, s]) => `${esc(k)} (${esc(s.error)})`).join(', ')}. Their earlier entries stay.</div>` : ''), null, '', d.watch?.generatedAt ? [d.watch.generatedAt] : null) +
      '<div style="height:14px"></div>' + (canSave() ? '' : connectPanel()) +
      `<p class="small faint">Sources: Fed, ECB, BoE, BoJ, RBNZ and SNB feeds; BoC, RBA, Reserve Bank presidents and euro-area governors from the BIS central bankers' speeches feed (BoC and RBA block scripts). Who votes: data/cb-banks.json, checked ${esc(fmtDate(d.banks?.USD ? '2026-12-08' : today))}. Tagging a tone saves it to data/cb-tones.json; it then replaces the draft here, on the rail and in the gauges.</p>`;
  };
  draw();
  main.addEventListener('click', async (ev) => {
    const f = ev.target.closest('[data-f-ccy],[data-f-voters],[data-f-kind],.cb-card');
    const tb = ev.target.closest('.cb-set [data-tone]');
    if (tb) {
      const id = tb.closest('.cb-set').dataset.id, tone = tb.dataset.tone, cur = d.tones[id]?.tone;
      const next = cur === tone ? null : tone;   // clicking my own tag again removes it
      tb.closest('.cb-set').querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const saved = await ghUpdate('cb-tones', (x) => { const o = x || { note: 'Nathan\'s own tone per Central Bank Watch entry (id from cbwatch.json). Wins over every draft.', tones: {} }; if (next) o.tones[id] = { tone: next, date: today }; else delete o.tones[id]; return o; }, `Central bank tone: ${id} ${next || 'cleared'} (desk)`);
        d.tones = saved.data.tones;
      } catch (e) { alert(e.message); }
      draw(); return;
    }
    if (!f || ev.target.closest('a')) return;
    if (f.dataset.fCcy !== undefined) st.ccy = f.dataset.fCcy;
    else if (f.dataset.fVoters) st.voters = !st.voters;
    else if (f.dataset.fKind !== undefined) st.kind = f.dataset.fKind;
    else if (f.classList.contains('cb-card')) st.ccy = st.ccy === f.dataset.ccy ? '' : f.dataset.ccy;
    history.replaceState(null, '', st.ccy ? `#${st.ccy}` : location.pathname);
    const y = scrollY; draw(); scrollTo(0, y);
  });
};

// Text boxes grow with their text (CSS field-sizing). Where a browser lacks it (Safari), size each one to its content
// when it appears and as it is typed in.
if (!(window.CSS && CSS.supports('field-sizing', 'content'))) {
  const fit = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
  document.addEventListener('input', (ev) => { if (ev.target.tagName === 'TEXTAREA') fit(ev.target); });
  new MutationObserver(() => document.querySelectorAll('textarea').forEach(fit)).observe(document.body, { childList: true, subtree: true });
}

// ---------- boot ----------
(async () => {
  const page = document.body.dataset.page;
  const main = document.createElement('main');
  document.body.appendChild(main);
  shell(page);
  try {
    if (typeof render[page] !== 'function') throw new Error('Unknown page');
    rail(page).catch(() => {});
    await render[page](main);
  } catch (err) {
    const hint = location.protocol === 'file:' ? ' Open through a web server (e.g. npm run desk), not as a file.' : '';
    main.innerHTML = `<p class="error">Could not load this page: ${esc(err.message)}.${hint}</p>`;
  }
})();
