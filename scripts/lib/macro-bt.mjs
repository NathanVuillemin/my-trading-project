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
