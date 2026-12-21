// Macro Backtest Lab engine. Pure functions: no DOM, no fetch.
// Runs in Node (tests) and is inlined into artifacts/macro-backtest/index.html.
// Spec: docs/superpowers/specs/2026-12-21-macro-backtest-design.md

export const CCYS = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
const DAY = 86400, WEEK = 7 * DAY;

// Weekly bar open times, without a last bar whose week has not closed yet.
export function weekGrid(t, nowSec) {
  return t.length && t.at(-1) + WEEK > nowSec ? t.slice(0, -1) : t.slice();
}

// Value per grid week: last observation usable by that week's close, forward-filled.
export function alignWeekly(series, grid, lagDays = 0) {
  const out = new Array(grid.length).fill(NaN);
  if (!series || !series.t?.length) return out;
  const lag = lagDays * DAY;
  let j = -1;
  for (let i = 0; i < grid.length; i++) {
    const close = grid[i] + WEEK - 1;
    while (j + 1 < series.t.length && series.t[j + 1] + lag <= close) j++;
    if (j >= 0 && Number.isFinite(series.c[j])) out[i] = series.c[j];
    else if (j >= 0) out[i] = i ? out[i - 1] : NaN;
  }
  return out;
}

// USD value of one unit of each currency, from the seven USD legs.
export function usdValue(legs) {
  const n = legs.EURUSD.length;
  const inv = (a) => a.map((x) => 1 / x);
  return {
    EUR: legs.EURUSD.slice(), GBP: legs.GBPUSD.slice(), AUD: legs.AUDUSD.slice(), NZD: legs.NZDUSD.slice(),
    USD: new Array(n).fill(1), CAD: inv(legs.USDCAD), CHF: inv(legs.USDCHF), JPY: inv(legs.USDJPY),
  };
}

// IC Markets cross for long `long` / short `short`: base is the higher-priority currency.
export function pairSymbol(long, short) {
  const base = CCYS.indexOf(long) < CCYS.indexOf(short) ? long : short;
  return base === long ? { symbol: long + short, side: 1 } : { symbol: short + long, side: -1 };
}

const QUARTERLY = { cpi: ['AUD', 'NZD'], unemp: ['NZD'], gdp: CCYS };
const LAG = { y2: 0, y1: 0, policy: 0, cpi: 45, unemp: 45, gdp: 75 };

// Align every raw series on the FX grid with its publication lag.
export function prepareData(raw, cot, nowSec) {
  const grid = weekGrid(raw.fx.EURUSD.t, nowSec);
  const legs = Object.fromEntries(Object.entries(raw.fx).map(([k, s]) => [k, alignWeekly(s, grid)]));
  const d = { grid, fx: usdValue(legs), vix: alignWeekly(raw.vix, grid), cot: {} };
  if (cot?.ccy) for (const c of CCYS) d.cot[c] = cotIndex(cot.ccy[c], grid);
  for (const k of Object.keys(LAG)) {
    d[k] = {};
    for (const c of CCYS) d[k][c] = alignWeekly(raw[k]?.[c], grid, QUARTERLY[k]?.includes(c) ? 75 : LAG[k]);
  }
  return d;
}

// ---------- indicators (lookbacks in weeks)
export const INDICATORS = {
  nom2y: { label: 'Nominal 2y yield', needs: ['y2'], lookback: null },
  real2y: { label: 'Real 2y yield (2y − CPI)', needs: ['y2', 'cpi'], lookback: null },
  chg2y: { label: 'Change in 2y yield', needs: ['y2'], lookback: 4 },
  reprice: { label: 'Repricing (1y − policy, change)', needs: ['y1', 'policy'], lookback: 4 },
  infl: { label: 'Inflation trend and level', needs: ['cpi'], lookback: 13 },
  jobs: { label: 'Jobs (falling unemployment)', needs: ['unemp'], lookback: 13 },
  growth: { label: 'Growth (GDP YoY change)', needs: ['gdp'], lookback: 13 },
  policy: { label: 'Policy rate trend', needs: ['policy'], lookback: 26 },
  econVsPriced: { label: 'Economy vs priced', needs: ['cpi', 'unemp', 'gdp', 'y1', 'policy'], lookback: null },
};

const perC = (f) => Object.fromEntries(CCYS.map((c) => [c, f(c)]));
const map2 = (a, b, f) => a.map((x, i) => f(x, b[i]));
const change = (a, L) => a.map((x, i) => (i >= L ? x - a[i - L] : NaN));

export function indicatorRaw(id, d, lookback = INDICATORS[id]?.lookback) {
  const L = lookback ?? INDICATORS[id]?.lookback;
  switch (id) {
    case 'nom2y': return perC((c) => d.y2[c].slice());
    case 'real2y': return perC((c) => map2(d.y2[c], d.cpi[c], (y, p) => y - p));
    case 'chg2y': return perC((c) => change(d.y2[c], L));
    case 'reprice': return perC((c) => change(map2(d.y1[c], d.policy[c], (y, p) => y - p), L));
    case 'infl': return perC((c) => d.cpi[c].map((x, i) => (i >= L ? x - d.cpi[c][i - L] + 0.5 * (x - 2) : NaN)));
    case 'jobs': return perC((c) => change(d.unemp[c], L).map((x) => -x));
    case 'growth': return perC((c) => change(d.gdp[c], L));
    case 'policy': return perC((c) => change(d.policy[c], L));
    case 'econVsPriced': {
      const parts = ['infl', 'jobs', 'growth'].map((k) => indicatorRaw(k, d));
      const econ = zCross(perC((c) => parts[0][c].map((x, i) => x + parts[1][c][i] + parts[2][c][i])));
      const priced = zCross(perC((c) => map2(d.y1[c], d.policy[c], (y, p) => y - p)));
      return perC((c) => map2(econ[c], priced[c], (e, p) => e - p));
    }
    default: throw new Error('unknown indicator ' + id);
  }
}

// Cross-sectional z-score per week; needs at least 4 finite currencies.
export function zCross(raw) {
  const keys = Object.keys(raw), n = raw[keys[0]].length;
  const out = Object.fromEntries(keys.map((k) => [k, new Array(n).fill(NaN)]));
  for (let w = 0; w < n; w++) {
    const xs = keys.filter((k) => Number.isFinite(raw[k][w]));
    if (xs.length < 4) continue;
    const m = xs.reduce((a, k) => a + raw[k][w], 0) / xs.length;
    const sd = Math.sqrt(xs.reduce((a, k) => a + (raw[k][w] - m) ** 2, 0) / xs.length);
    for (const k of xs) out[k][w] = sd > 0 ? (raw[k][w] - m) / sd : 0;
  }
  return out;
}

// Weighted sum of enabled indicators' z-scores; NaN where any enabled one is missing.
export function combine(params, d) {
  const on = Object.entries(params.indicators || {}).filter(([, v]) => v.on);
  const n = d.grid.length;
  const out = perC(() => new Array(n).fill(on.length ? 0 : NaN));
  for (const [id, v] of on) {
    const z = zCross(indicatorRaw(id, d, v.lookback ?? INDICATORS[id].lookback));
    for (const c of CCYS) for (let w = 0; w < n; w++) out[c][w] += (v.weight ?? 1) * z[c][w];
  }
  return out;
}

// Currencies with a finite score, strongest first; ties keep CCYS order.
export function rankRow(row) {
  return CCYS.filter((c) => Number.isFinite(row[c])).sort((a, b) => row[b] - row[a] || CCYS.indexOf(a) - CCYS.indexOf(b));
}

// ---------- COT and filters
// 0-100 position of leveraged-funds net within its trailing window, usable 3 days after the report date.
export function cotIndex(rows, grid, lookbackWeeks = 156) {
  if (!rows?.length) return new Array(grid.length).fill(NaN);
  const t = [], c = [];
  rows.forEach((r, i) => {
    t.push(Date.parse(r[0] + 'T00:00:00Z') / 1000);
    if (i < 25) return c.push(NaN);
    const win = rows.slice(Math.max(0, i - lookbackWeeks + 1), i + 1).map((x) => x[1]);
    const lo = Math.min(...win), hi = Math.max(...win);
    c.push(hi > lo ? ((r[1] - lo) / (hi - lo)) * 100 : 50);
  });
  return alignWeekly({ t, c }, grid, 3);
}

// Crowded long side (top half, index >= thr) loses 0.5; crowded short side (bottom half, index <= 100-thr) gains 0.5.
export function applyCrowding(score, cot, thr = 90) {
  const out = Object.fromEntries(Object.entries(score).map(([k, a]) => [k, a.slice()]));
  const n = score[CCYS[0]]?.length ?? 0;
  for (let w = 0; w < n; w++) {
    const rk = rankRow(Object.fromEntries(CCYS.map((c) => [c, score[c]?.[w]])));
    const half = rk.length / 2;
    rk.forEach((c, i) => {
      const x = cot[c]?.[w];
      if (!Number.isFinite(x)) return;
      if (i < half && x >= thr) out[c][w] -= 0.5;
      else if (i >= half && x <= 100 - thr) out[c][w] += 0.5;
    });
  }
  return out;
}

export const alreadyGone = (ret4w, volW, k = 2) => ret4w > k * volW * 2;

export function riskOff(vix, w) {
  if (w < 52 || !Number.isFinite(vix[w])) return false;
  const past = vix.slice(w - 52, w).filter(Number.isFinite).sort((a, b) => a - b);
  if (past.length < 26) return false;
  return vix[w] > past[Math.floor(0.8 * (past.length - 1))];
}

// ---------- portfolio
export const DEFAULT_PARAMS = {
  start: '2007-01-01', end: null,
  indicators: Object.fromEntries(Object.keys(INDICATORS).map((id) => [id, { on: id === 'real2y' || id === 'reprice', weight: 1, lookback: INDICATORS[id].lookback }])),
  filters: { crowded: { on: false, thr: 90 }, alreadyGone: { on: false, k: 2 }, regime: { on: false, mode: 'half' } },
  pairs: 3, hold: { mode: 'fixed', weeks: 4, minWeeks: 4 },
  sizing: 'vol', targetVol: 0.10, levCap: 3, costs: { on: true, mult: 1 },
};

// One-way cost in basis points of price (typical IC Markets Raw spread + commission).
export const COST_BP = { EURUSD: 0.8, USDJPY: 0.9, GBPUSD: 1.0, AUDUSD: 1.0, USDCAD: 1.2, USDCHF: 1.2, NZDUSD: 1.5, EURGBP: 1.5, EURJPY: 1.5, GBPJPY: 2.0, AUDJPY: 1.8 };
const costBp = (sym) => COST_BP[sym] ?? 2.5;

const isoToSec = (s) => Date.parse(s + 'T00:00:00Z') / 1000;
const ratio = (d, L, S, w) => d.fx[L][w] / d.fx[S][w];
const pairRet = (d, L, S, w) => ratio(d, L, S, w + 1) / ratio(d, L, S, w) - 1;
const rate = (d, c, w) => (Number.isFinite(d.y1[c][w]) ? d.y1[c][w] : d.policy[c][w]);
const carry = (d, L, S, w) => { const x = (rate(d, L, w) - rate(d, S, w)) / 100 / 52; return Number.isFinite(x) ? x : 0; };

function pairVol(d, L, S, w, win = 26) {
  const rs = [];
  for (let k = Math.max(0, w - win); k < w; k++) { const r = pairRet(d, L, S, k); if (Number.isFinite(r)) rs.push(r); }
  if (rs.length < 10) return 0.015;
  const m = rs.reduce((a, b) => a + b, 0) / rs.length;
  return Math.max(Math.sqrt(rs.reduce((a, b) => a + (b - m) ** 2, 0) / (rs.length - 1)), 1e-6);
}

export function scores(d, params) {
  let s = combine(params, d);
  if (params.filters?.crowded?.on) s = applyCrowding(s, d.cot, params.filters.crowded.thr ?? 90);
  return s;
}

// Wanted pairs at week w: best vs worst, 2nd vs 2nd-worst, ...; null when fewer than 4 ranked.
function wanted(s, w, n) {
  const rk = rankRow(Object.fromEntries(CCYS.map((c) => [c, s[c][w]])));
  if (rk.length < 4) return null;
  const out = [];
  for (let i = 0; i < Math.min(n, Math.floor(rk.length / 2)); i++) out.push([rk[i], rk[rk.length - 1 - i]]);
  return { rk, pairs: out };
}

export function runBacktest(d, params, sc = scores(d, params)) {
  const p = { ...DEFAULT_PARAMS, ...params };
  const n = d.grid.length, f = p.filters || {};
  let w0 = d.grid.findIndex((g) => g + 7 * 86400 > isoToSec(p.start));
  if (w0 < 0) w0 = n;
  let w1 = n - 1;
  if (p.end) while (w1 > w0 && d.grid[w1] > isoToSec(p.end)) w1--;
  const flip = p.hold?.mode === 'flip';
  const H = flip ? 1 : Math.max(1, p.hold?.weeks ?? 1);
  const N = p.pairs ?? 3, tw = (p.targetVol ?? 0.1) / Math.sqrt(52);
  const cmult = p.costs?.on ? (p.costs.mult ?? 1) : 0;
  const books = Array.from({ length: H }, () => []); // positions: {L,S,sym,side,wt,open,acc}
  const res = { weeks: [], ret: [], equity: [], lev: [], trades: [], perPair: {}, flatWeeks: 0, costs: 0 };
  let eq = 1;
  const size = (L, S, w) => (p.sizing === 'vol' ? (1 / H) * tw / (pairVol(d, L, S, w) * Math.sqrt(N)) : 1 / (H * N));
  const close = (pos, w) => res.trades.push({ symbol: pos.sym, side: pos.side, long: pos.L, short: pos.S, open: d.grid[pos.open], close: d.grid[w], ret: pos.acc - 1 });

  for (let w = w0; w < w1; w++) {
    let cost = 0;
    const want = wanted(sc, w, N);
    if (!want) res.flatWeeks++;
    const tryOpen = (book, L, S) => {
      if (f.alreadyGone?.on && w >= 4) {
        const r4 = ratio(d, L, S, w) / ratio(d, L, S, w - 4) - 1;
        if (alreadyGone(r4, pairVol(d, L, S, w), f.alreadyGone.k ?? 2)) return;
      }
      const { symbol, side } = pairSymbol(L, S);
      const wt = size(L, S, w);
      book.push({ L, S, sym: symbol, side, wt, open: w, acc: 1 });
      cost += wt * costBp(symbol) / 1e4 * cmult;
    };
    if (flip) {
      const book = books[0];
      for (let i = book.length - 1; i >= 0; i--) {
        const pos = book[i];
        if (!want || w - pos.open < (p.hold.minWeeks ?? 4)) continue;
        const half = want.rk.length / 2, li = want.rk.indexOf(pos.L), si = want.rk.indexOf(pos.S);
        if (li < 0 || si < 0 || li >= half || si < half) { cost += pos.wt * costBp(pos.sym) / 1e4 * cmult; close(pos, w); book.splice(i, 1); }
      }
      if (want) for (const [L, S] of want.pairs) {
        if (book.length >= N) break;
        if (!book.some((q) => q.L === L && q.S === S)) tryOpen(book, L, S);
      }
    } else {
      const k = (w - w0) % H, book = books[k];
      const keep = want ? want.pairs.map(([L, S]) => `${L}${S}`) : [];
      for (let i = book.length - 1; i >= 0; i--) {
        const pos = book[i];
        if (!keep.includes(pos.L + pos.S)) { cost += pos.wt * costBp(pos.sym) / 1e4 * cmult; close(pos, w); book.splice(i, 1); }
        else pos.wt = size(pos.L, pos.S, w);
      }
      if (want) for (const [L, S] of want.pairs) if (!book.some((q) => q.L === L && q.S === S)) tryOpen(book, L, S);
    }
    const all = books.flat();
    let gross = all.reduce((a, q) => a + q.wt, 0), scale = 1;
    if (gross > (p.levCap ?? 3)) scale = (p.levCap ?? 3) / gross;
    if (f.regime?.on && riskOff(d.vix, w)) scale *= f.regime.mode === 'flat' ? 0 : 0.5;
    let r = 0;
    for (const q of all) {
      const pr = pairRet(d, q.L, q.S, w), cr = carry(d, q.L, q.S, w);
      const x = Number.isFinite(pr) ? pr + cr : 0;
      q.acc *= 1 + x;
      const contrib = q.wt * scale * x;
      r += contrib;
      res.perPair[q.sym] = (res.perPair[q.sym] ?? 0) + contrib;
    }
    r -= cost;
    res.costs += cost;
    eq *= 1 + r;
    res.weeks.push(d.grid[w + 1]); res.ret.push(r); res.equity.push(eq); res.lev.push(gross * scale);
  }
  for (const q of books.flat()) close(q, w1);
  return res;
}
