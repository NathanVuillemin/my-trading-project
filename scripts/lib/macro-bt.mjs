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
  for (const k of Object.keys(LAG)) {
    d[k] = {};
    for (const c of CCYS) d[k][c] = alignWeekly(raw[k]?.[c], grid, QUARTERLY[k]?.includes(c) ? 75 : LAG[k]);
  }
  return d;
}
