// Backtesting Lab macro engine. Pure functions: no DOM, no fetch.
// Runs in Node (tests) and is inlined into artifacts/backtest-lab/index.html.
// Spec: docs/superpowers/specs/2026-12-21-macro-backtest-design.md

export const CCYS = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
const DAY = 86400, WEEK = 7 * DAY, CLOSE = 5 * DAY;

// Weekly bar open times, without a last bar whose week has not closed yet.
// FX weeks open Sunday ~22:00 UTC and close Friday ~22:00 UTC, five days later.
export function weekGrid(t, nowSec) {
  return t.length && t.at(-1) + CLOSE > nowSec ? t.slice(0, -1) : t.slice();
}

// Value per grid week: last observation usable by that week's Friday close, forward-filled
// until it is older than maxAgeDays (then NaN, so a gap drops the currency instead of freezing it).
// The cutoff is the Friday close, not the next week's open: some yield bars are stamped a minute
// before the FX week opens and would otherwise leak into the previous week.
export function alignWeekly(series, grid, lagDays = 0, maxAgeDays = Infinity) {
  const out = new Array(grid.length).fill(NaN);
  if (!series || !series.t?.length) return out;
  const lag = lagDays * DAY, maxAge = maxAgeDays * DAY;
  let j = -1, k = -1;
  for (let i = 0; i < grid.length; i++) {
    const close = grid[i] + CLOSE;
    while (j + 1 < series.t.length && series.t[j + 1] + lag <= close) { j++; if (Number.isFinite(series.c[j])) k = j; }
    if (k >= 0 && close - (series.t[k] + lag) <= maxAge) out[i] = series.c[k];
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

// Release delays, counted from the bar date. Monthly bars are dated the 1st of the month (month end
// + 45 days = 75); quarterly bars the 1st of the quarter's last month (quarter end + 75 days = 105).
// Policy-rate bars are dated the 1st of the meeting month, so wait for month end (35 days).
const QUARTERLY = { cpi: ['AUD', 'NZD'], unemp: ['NZD'], gdp: CCYS };
const LAG = { y2: 0, y1: 0, policy: 35, cpi: 75, unemp: 75, gdp: 105 };
// Oldest a value may be (days after it became usable) before it counts as missing.
const MAX_AGE = { y2: 14, y1: 14, policy: Infinity, cpi: 75, unemp: 75, gdp: 140 };

// Align every raw series on the FX grid with its publication lag.
export function prepareData(raw, cot, nowSec) {
  const grid = weekGrid(raw.fx.EURUSD.t, nowSec);
  const legs = Object.fromEntries(Object.entries(raw.fx).map(([k, s]) => [k, alignWeekly(s, grid, 0, 14)]));
  const d = { grid, fx: usdValue(legs), vix: alignWeekly(raw.vix, grid, 0, 14), cot: {} };
  if (cot?.ccy) for (const c of CCYS) d.cot[c] = cotIndex(cot.ccy[c], grid);
  for (const k of Object.keys(LAG)) {
    d[k] = {};
    for (const c of CCYS) {
      const q = QUARTERLY[k]?.includes(c);
      d[k][c] = alignWeekly(raw[k]?.[c], grid, q ? 105 : LAG[k], q ? 140 : MAX_AGE[k]);
    }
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
  return alignWeekly({ t, c }, grid, 3, 21);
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
  const res = { weeks: [], ret: [], equity: [], lev: [], cost: [], trades: [], perPair: {}, flatWeeks: 0, costs: 0 };
  let eq = 1;
  const size = (L, S, w) => (p.sizing === 'vol' ? (1 / H) * tw / (pairVol(d, L, S, w) * Math.sqrt(N)) : 1 / (H * N));
  const close = (pos, w) => res.trades.push({ symbol: pos.sym, side: pos.side, long: pos.L, short: pos.S, open: d.grid[pos.open], close: d.grid[w], ret: pos.acc - 1 });

  for (let w = w0; w < w1; w++) {
    let cost = 0;
    const want = wanted(sc, w, N);
    if (!want) {
      // Cannot rank: go flat in every book (spec: fewer than 4 currencies means no exposure that week).
      res.flatWeeks++;
      for (const book of books) { for (const pos of book) { cost += pos.wt * costBp(pos.sym) / 1e4 * cmult; close(pos, w); } book.length = 0; }
    }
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
    cost *= gross ? scale : 1; // costs follow the exposure actually taken (leverage cap, regime)
    r -= cost;
    res.costs += cost; res.cost.push(cost);
    eq *= 1 + r;
    res.weeks.push(d.grid[w + 1]); res.ret.push(r); res.equity.push(eq); res.lev.push(gross * scale);
  }
  for (const q of books.flat()) close(q, w1);
  return res;
}

// ---------- results
export const BUILD = ['2007-01-01', '2018-12-31'], CHECK = ['2019-01-01', '2100-01-01'];
const sum = (a) => a.reduce((x, y) => x + y, 0);

export function stats(r, fromIso, toIso) {
  const a = isoToSec(fromIso), b = isoToSec(toIso);
  const idx = r.weeks.map((t, i) => (t >= a && t <= b ? i : -1)).filter((i) => i >= 0);
  const rets = idx.map((i) => r.ret[i]);
  const n = rets.length;
  if (!n) return { weeks: 0, cagr: NaN, vol: NaN, sharpe: NaN, maxDD: NaN, winWeeks: NaN, winTrades: NaN, avgHoldWeeks: NaN, turnover: NaN, costDrag: NaN, trades: 0 };
  const m = sum(rets) / n, sd = n > 1 ? Math.sqrt(sum(rets.map((x) => (x - m) ** 2)) / (n - 1)) : 0;
  let e = 1, peak = 1, dd = 0;
  for (const x of rets) { e *= 1 + x; peak = Math.max(peak, e); dd = Math.max(dd, 1 - e / peak); }
  const active = rets.filter((x) => x !== 0);
  const tr = (r.trades || []).filter((t) => t.close >= a && t.close <= b);
  const years = n / 52;
  return {
    weeks: n, cagr: e ** (52 / n) - 1, vol: sd * Math.sqrt(52), sharpe: sd > 0 ? (m / sd) * Math.sqrt(52) : NaN, maxDD: dd,
    winWeeks: active.length ? active.filter((x) => x > 0).length / active.length : NaN,
    winTrades: tr.length ? tr.filter((t) => t.ret > 0).length / tr.length : NaN,
    avgHoldWeeks: tr.length ? sum(tr.map((t) => (t.close - t.open) / (7 * 86400))) / tr.length : NaN,
    turnover: tr.length / years, trades: tr.length,
    costDrag: r.cost ? sum(idx.map((i) => r.cost[i])) / years : NaN,
  };
}

export function periods(r) {
  const first = r.weeks[0] ? new Date(r.weeks[0] * 1000).toISOString().slice(0, 10) : '2007-01-01';
  return { full: stats(r, first, '2100-01-01'), build: stats(r, ...BUILD), check: stats(r, ...CHECK) };
}

export const HOLDS = [1, 2, 4, 8, 13, 26];

export function compareHolds(d, params) {
  const sc = scores(d, params), first = params.start || DEFAULT_PARAMS.start;
  const row = (label, hold) => { const result = runBacktest(d, { ...params, hold }, sc); return { label, result, stats: stats(result, first, '2100-01-01') }; };
  return [...HOLDS.map((h) => row(String(h), { ...params.hold, mode: 'fixed', weeks: h })), row('flip', { ...params.hold, mode: 'flip' })];
}

// Average forward return of the ranked pairs h weeks after each signal week (no costs, no carry).
export function signalDecay(d, params, horizons = HOLDS) {
  const sc = scores(d, params), n = d.grid.length;
  const w0 = Math.max(0, d.grid.findIndex((g) => g + 7 * 86400 > isoToSec(params.start || DEFAULT_PARAMS.start)));
  return horizons.map((h) => {
    const xs = [];
    for (let w = w0; w + h < n; w++) {
      const want = wanted(sc, w, params.pairs ?? 3);
      if (!want) continue;
      for (const [L, S] of want.pairs) { const x = ratio(d, L, S, w + h) / ratio(d, L, S, w) - 1; if (Number.isFinite(x)) xs.push(x); }
    }
    return { h, avgRet: xs.length ? sum(xs) / xs.length : NaN, hitRate: xs.length ? xs.filter((x) => x > 0).length / xs.length : NaN, n: xs.length };
  });
}

export function dropOne(d, params) {
  const first = params.start || DEFAULT_PARAMS.start;
  const base = stats(runBacktest(d, params), first, '2100-01-01');
  return Object.entries(params.indicators).filter(([, v]) => v.on).map(([id]) => {
    const p2 = { ...params, indicators: { ...params.indicators, [id]: { ...params.indicators[id], on: false } } };
    const s = stats(runBacktest(d, p2), first, '2100-01-01');
    return { id, sharpe: s.sharpe, cagr: s.cagr, deltaSharpe: s.sharpe - base.sharpe };
  });
}

// Same holding and sizing, ranked by 1y yield only (policy rate where 1y is missing).
export function carryBenchmark(d, params) {
  const sc = zCross(perC((c) => d.y1[c].map((x, w) => (Number.isFinite(x) ? x : d.policy[c][w]))));
  return runBacktest(d, { ...params, pairs: 3, filters: {} }, sc);
}

export function todayRanking(d, params) {
  const sc = scores(d, params), w = d.grid.length - 1;
  const want = wanted(sc, w, params.pairs ?? 3);
  return { asOf: d.grid[w], ranking: want ? want.rk : [], pairs: want ? want.pairs.map(([L, S]) => ({ long: L, short: S, ...pairSymbol(L, S) })) : [] };
}

// ---------- pricing vs guidance: market pricing (1y yield) against the Fed's own path (dot plot)
// Only the Fed publishes a rate path for every meeting cycle (SEP dot plot, archived by ALFRED since Dec 2015),
// so the gap exists for USD only. Gap = what the market prices over the next 12 months minus what the Fed's median
// dots say, both as a change from today's rate, in basis points. Positive: market more hawkish than the Fed.

// ALFRED observations of FEDTARMD (median dot per year-end, one vintage per SEP) -> [{ date, medians: { year: rate } }].
export function sepsFromAlfred(obs) {
  const dates = [...new Set(obs.filter((o) => o.value !== '.').map((o) => o.realtime_start))].sort();
  return dates.map((date) => {
    const medians = {};
    for (const o of obs) if (o.value !== '.' && o.realtime_start <= date && date <= o.realtime_end) medians[+o.date.slice(0, 4)] = +o.value;
    return { date, medians };
  });
}

// Average policy rate the Fed's path implies over the next 12 months: today's rate, then straight lines to each
// year-end median, flat after the last one.
export function cbAvg12m(medians, rateNow, tSec) {
  const pts = [[tSec, rateNow], ...Object.entries(medians).map(([y, v]) => [Date.UTC(+y, 11, 31) / 1000, v]).filter(([t]) => t > tSec).sort((a, b) => a[0] - b[0])];
  const end = tSec + 365 * DAY;
  const at = (t) => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + ((t - t0) / (t1 - t0)) * (v1 - v0); }
    return pts.at(-1)[1];
  };
  const xs = [tSec, ...pts.slice(1).map((p) => p[0]).filter((t) => t < end), end];
  let area = 0;
  for (let i = 1; i < xs.length; i++) area += ((at(xs[i - 1]) + at(xs[i])) / 2) * (xs[i] - xs[i - 1]);
  return area / (end - tSec);
}

// Weekly series in bp: market (1y yield − today's rate), fed (Fed path average − today's rate), gap (market − fed).
// Today's rate = midpoint of the target range (TradingView's US rate is the upper bound). The newest dot plot
// published by the week's Friday close is used.
export function fedGap(d, seps) {
  const n = d.grid.length, out = { market: new Array(n).fill(NaN), fed: new Array(n).fill(NaN), gap: new Array(n).fill(NaN) };
  const list = (seps || []).map((s) => ({ t: Date.parse(s.date + 'T18:00:00Z') / 1000, medians: s.medians })).sort((a, b) => a.t - b.t);
  let k = -1;
  for (let w = 0; w < n; w++) {
    const close = d.grid[w] + CLOSE;
    while (k + 1 < list.length && list[k + 1].t <= close) k++;
    const y = d.y1.USD[w], up = d.policy.USD[w];
    if (k < 0 || !Number.isFinite(y) || !Number.isFinite(up)) continue;
    const mid = up >= 0.25 ? up - 0.125 : 0.125;
    out.market[w] = (y - mid) * 100;
    out.fed[w] = (cbAvg12m(list[k].medians, mid, close) - mid) * 100;
    out.gap[w] = out.market[w] - out.fed[w];
  }
  return out;
}

export const GAP_DEFAULTS = { thr: 50, sides: 'both', partner: 'rank', minWeeks: 4, sizing: 'vol', targetVol: 0.1, levCap: 3, costs: { on: true, mult: 1 }, start: '2016-01-01', end: null,
  indicators: { econVsPriced: { on: true, weight: 1, lookback: null } } };

// Legs of a USD position against its partner: [{ L, S, wt }] (long L, short S), weights summing to 1.
function gapLegs(dir, partner) {
  const others = partner === 'basket' ? CCYS.filter((c) => c !== 'USD') : [partner];
  return others.map((c) => (dir < 0 ? { L: c, S: 'USD', wt: 1 / others.length } : { L: 'USD', S: c, wt: 1 / others.length }));
}
const legsRet = (d, legs, w, withCarry) => legs.reduce((a, g) => { const r = pairRet(d, g.L, g.S, w); return a + g.wt * ((Number.isFinite(r) ? r : 0) + (withCarry ? carry(d, g.L, g.S, w) : 0)); }, 0);
const legsCost = (legs) => legs.reduce((a, g) => a + g.wt * costBp(pairSymbol(g.L, g.S).symbol), 0) / 1e4;
function legsVol(d, legs, w, win = 26) {
  const rs = [];
  for (let k = Math.max(0, w - win); k < w; k++) rs.push(legsRet(d, legs, k, false));
  if (rs.length < 10) return 0.015;
  const m = rs.reduce((a, b) => a + b, 0) / rs.length;
  return Math.max(Math.sqrt(rs.reduce((a, b) => a + (b - m) ** 2, 0) / (rs.length - 1)), 1e-6);
}
const gapSignal = (g, p) => (!Number.isFinite(g) ? 0 : g >= p.thr && p.sides !== 'long' ? -1 : g <= -p.thr && p.sides !== 'short' ? 1 : 0);

// Partner for a USD position opened at week w: fixed currency, the other seven as a basket, or the ranking
// (short USD: the strongest other currency; long USD: the weakest).
function gapPartner(p, sc, w, dir) {
  if (p.partner !== 'rank') return p.partner;
  const rk = rankRow(Object.fromEntries(CCYS.filter((c) => c !== 'USD').map((c) => [c, sc[c][w]])));
  return rk.length ? (dir < 0 ? rk[0] : rk.at(-1)) : null;
}

// One USD position at a time: open when the gap passes the threshold, hold at least minWeeks, close when the signal
// is gone (or turns, then open the other way). Same weekly accounting as runBacktest (signal at the close of week w,
// return from w to w+1, carry from the 1y yields, costs on open and close).
export function runGapBacktest(d, gap, params, sc) {
  const p = { ...GAP_DEFAULTS, ...params };
  if (p.partner === 'rank' && !sc) sc = scores(d, p);
  const n = d.grid.length, tw = (p.targetVol ?? 0.1) / Math.sqrt(52), cm = p.costs?.on ? (p.costs.mult ?? 1) : 0;
  let w0 = d.grid.findIndex((g) => g + 7 * DAY > isoToSec(p.start || '2016-01-01'));
  if (w0 < 0) w0 = n;
  let w1 = n - 1;
  if (p.end) while (w1 > w0 && d.grid[w1] > isoToSec(p.end)) w1--;
  const res = { weeks: [], ret: [], equity: [], cost: [], trades: [], gapAt: [], inMarket: 0, costs: 0 };
  let eq = 1, pos = null;
  const close = (w) => { res.trades.push({ dir: pos.dir, partner: pos.partner, open: d.grid[pos.open], close: d.grid[w], gapAtOpen: pos.gap, ret: pos.acc - 1 }); const c = pos.wt * legsCost(pos.legs) * cm; pos = null; return c; };
  for (let w = w0; w < w1; w++) {
    let cost = 0;
    const sig = gapSignal(gap[w], p);
    if (pos && w - pos.open >= (p.minWeeks ?? 1) && sig !== pos.dir) cost += close(w);
    if (!pos && sig) {
      const partner = gapPartner(p, sc, w, sig);
      if (partner) {
        const legs = gapLegs(sig, partner), wt = p.sizing === 'vol' ? Math.min(p.levCap ?? 3, tw / legsVol(d, legs, w)) : 1;
        pos = { dir: sig, partner, legs, wt, open: w, acc: 1, gap: gap[w] };
        cost += wt * legsCost(legs) * cm;
      }
    }
    let r = 0;
    if (pos) { const x = legsRet(d, pos.legs, w, true); pos.acc *= 1 + x; r = pos.wt * x; res.inMarket++; }
    r -= cost;
    res.costs += cost; res.cost.push(cost);
    eq *= 1 + r;
    res.weeks.push(d.grid[w + 1]); res.ret.push(r); res.equity.push(eq); res.gapAt.push(gap[w]);
  }
  if (pos) close(w1);
  return res;
}

export const GAP_THRESHOLDS = [25, 50, 75, 100, 125, 150];

// The same rules at each threshold (bp), for "from what gap does it start to pay?".
export function gapSweep(d, gap, params, thrs = GAP_THRESHOLDS, sc) {
  const p = { ...GAP_DEFAULTS, ...params };
  if (p.partner === 'rank' && !sc) sc = scores(d, p);
  return thrs.map((thr) => { const r = runGapBacktest(d, gap, { ...p, thr }, sc); return { thr, inMarket: r.inMarket, result: r, stats: stats(r, p.start || '2016-01-01', '2100-01-01') }; });
}

// Average move of the position h weeks after each week the signal is on (no costs, no carry; weeks overlap).
export function gapForward(d, gap, params, horizons = HOLDS, sc) {
  const p = { ...GAP_DEFAULTS, ...params };
  if (p.partner === 'rank' && !sc) sc = scores(d, p);
  const n = d.grid.length, w0 = Math.max(0, d.grid.findIndex((g) => g + 7 * DAY > isoToSec(p.start || '2016-01-01')));
  return horizons.map((h) => {
    const xs = [];
    for (let w = w0; w + h < n; w++) {
      const sig = gapSignal(gap[w], p), partner = sig && gapPartner(p, sc, w, sig);
      if (!partner) continue;
      const x = gapLegs(sig, partner).reduce((a, g) => a + g.wt * (ratio(d, g.L, g.S, w + h) / ratio(d, g.L, g.S, w) - 1), 0);
      if (Number.isFinite(x)) xs.push(x);
    }
    return { h, avgRet: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN, hitRate: xs.length ? xs.filter((x) => x > 0).length / xs.length : NaN, n: xs.length };
  });
}
