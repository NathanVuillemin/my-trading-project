import test from 'node:test';
import assert from 'node:assert/strict';
import { weekGrid, alignWeekly, usdValue, pairSymbol, prepareData, CCYS } from './macro-bt.mjs';

const D = 86400;
const ts = (iso) => Date.parse(iso + 'T00:00:00Z') / 1000;

// weekly grid: one bar per Monday from 2020-01-06
const mondays = (n, from = '2020-01-06') => Array.from({ length: n }, (_, i) => ts(from) + i * 7 * D);

test('alignWeekly applies a publication lag before a value is usable', () => {
  const grid = mondays(10);
  const cpi = { t: [ts('2020-01-01')], c: [2.5] };
  const out = alignWeekly(cpi, grid, 45); // usable from 2020-02-15
  grid.forEach((g, i) => {
    const close = g + 7 * D - 1;
    if (close < ts('2020-02-15')) assert.ok(Number.isNaN(out[i]), `week ${i} should be NaN`);
    else assert.equal(out[i], 2.5);
  });
});

test('alignWeekly forward-fills the last known value', () => {
  const grid = mondays(4);
  const s = { t: [grid[0]], c: [1] };
  assert.deepEqual(alignWeekly(s, grid), [1, 1, 1, 1]);
});

test('weekGrid drops a last bar whose week has not closed', () => {
  const now = ts('2020-03-01');
  const open = [now - 21 * D, now - 14 * D, now - 3 * D];
  assert.deepEqual(weekGrid(open, now), open.slice(0, 2));
  const closed = [now - 22 * D, now - 15 * D, now - 8 * D];
  assert.deepEqual(weekGrid(closed, now), closed);
});

test('usdValue gives the USD value of one unit of each currency', () => {
  const legs = { EURUSD: [1.1], GBPUSD: [1.3], AUDUSD: [0.7], NZDUSD: [0.6], USDCAD: [1.25], USDCHF: [0.9], USDJPY: [100] };
  const v = usdValue(legs);
  assert.equal(v.EUR[0], 1.1);
  assert.equal(v.JPY[0], 0.01);
  assert.equal(v.USD[0], 1);
  assert.equal(v.CAD[0], 0.8);
  assert.deepEqual(Object.keys(v).sort(), [...CCYS].sort());
});

test('pairSymbol maps a long/short currency pair to the IC Markets cross', () => {
  assert.deepEqual(pairSymbol('JPY', 'GBP'), { symbol: 'GBPJPY', side: -1 });
  assert.deepEqual(pairSymbol('EUR', 'USD'), { symbol: 'EURUSD', side: 1 });
  assert.deepEqual(pairSymbol('CAD', 'AUD'), { symbol: 'AUDCAD', side: -1 });
});

test('prepareData aligns every series on the FX grid with lags', () => {
  const grid = mondays(12);
  const flat = (v) => ({ t: [grid[0]], c: [v] });
  const fx = { EURUSD: flat(1.1), GBPUSD: flat(1.3), AUDUSD: flat(0.7), NZDUSD: flat(0.6), USDCAD: flat(1.25), USDCHF: flat(0.9), USDJPY: flat(100) };
  fx.EURUSD = { t: grid, c: grid.map(() => 1.1) };
  const per = (v) => Object.fromEntries(CCYS.map((c) => [c, flat(v)]));
  const raw = { fx, y2: per(2), y1: per(1), policy: per(1), cpi: per(3), unemp: per(4), gdp: per(1), vix: flat(15) };
  const d = prepareData(raw, null, grid.at(-1) + 30 * D);
  assert.equal(d.grid.length, 12);
  assert.equal(d.fx.EUR[5], 1.1);
  assert.equal(d.y2.JPY[0], 2);
  // CPI bar dated grid[0] (month start): 75-day delay from the bar date, NaN in week 0, value by week 10
  assert.ok(Number.isNaN(d.cpi.GBP[0]));
  assert.equal(d.cpi.GBP[10], 3);
  // AUD CPI is quarterly: 105-day delay, still NaN in week 10
  assert.ok(Number.isNaN(d.cpi.AUD[10]));
});

// ---------- Task 3: indicators and ranking
import { indicatorRaw, zCross, combine, rankRow, INDICATORS } from './macro-bt.mjs';

const fill = (n, v) => new Array(n).fill(v);
const perCcy = (n, f) => Object.fromEntries(CCYS.map((c, i) => [c, fill(n, f(c, i))]));
function synth(n = 30) {
  return {
    grid: mondays(n), fx: perCcy(n, () => 1), vix: fill(n, 15), cot: {},
    y2: perCcy(n, (c, i) => i), y1: perCcy(n, (c, i) => i), policy: perCcy(n, () => 1),
    cpi: perCcy(n, () => 2), unemp: perCcy(n, () => 4), gdp: perCcy(n, () => 1),
  };
}

test('real2y is the 2y yield minus inflation', () => {
  const d = synth(5);
  d.y2.USD = fill(5, 4.8); d.cpi.USD = fill(5, 2.7);
  assert.ok(Math.abs(indicatorRaw('real2y', d).USD[3] - 2.1) < 1e-9);
});

test('zCross gives mean zero and needs four currencies', () => {
  const z = zCross({ EUR: [1], GBP: [2], AUD: [3], NZD: [4] });
  const vals = ['EUR', 'GBP', 'AUD', 'NZD'].map((c) => z[c][0]);
  assert.ok(Math.abs(vals.reduce((a, b) => a + b, 0)) < 1e-9);
  assert.equal(Math.max(...vals), z.NZD[0]);
  const z3 = zCross({ EUR: [1], GBP: [2], AUD: [3], NZD: [NaN] });
  assert.ok(['EUR', 'GBP', 'AUD', 'NZD'].every((c) => Number.isNaN(z3[c][0])));
});

test('a gap in one currency drops it from that week only', () => {
  const d = synth(10);
  d.y2.GBP[5] = NaN;
  const params = { indicators: { nom2y: { on: true, weight: 1 } } };
  const s = combine(params, d);
  assert.ok(Number.isNaN(s.GBP[5]));
  assert.ok(Number.isFinite(s.GBP[4]) && Number.isFinite(s.GBP[6]));
  assert.ok(Number.isFinite(s.EUR[5]));
});

test('rankRow sorts by score with a fixed tie order', () => {
  assert.deepEqual(rankRow({ EUR: 1, GBP: 1, JPY: -1, USD: 0, CHF: NaN }), ['EUR', 'GBP', 'USD', 'JPY']);
});

test('every indicator produces a value per currency', () => {
  const d = synth(40);
  for (const id of Object.keys(INDICATORS)) {
    const r = indicatorRaw(id, d, INDICATORS[id].lookback);
    assert.equal(r.EUR.length, 40, id);
    assert.ok(Number.isFinite(r.EUR[39]), id);
  }
});

// ---------- Task 4: COT index and filters
import { cotIndex, applyCrowding, alreadyGone, riskOff } from './macro-bt.mjs';

const isoDay = (t) => new Date(t * 1000).toISOString().slice(0, 10);

test('cotIndex of a steadily rising net position ends at 100', () => {
  const grid = mondays(60);
  const rows = grid.map((g, i) => [isoDay(g - 6 * D), i * 10, 0, 1000]); // Tuesday before
  const idx = cotIndex(rows, grid, 52);
  assert.equal(idx.at(-1), 100);
});

test('crowding cuts conviction on both sides, leaves others alone', () => {
  const score = { EUR: [2], GBP: [1], AUD: [0.5], NZD: [0], USD: [-0.5], CAD: [-1], CHF: [-1.5], JPY: [-2] };
  const cot = { EUR: [95], GBP: [80], JPY: [5], CHF: [50] };
  const s = applyCrowding(score, cot, 90);
  assert.equal(s.EUR[0], 1.5);
  assert.equal(s.GBP[0], 1);
  assert.equal(s.JPY[0], -1.5);
  assert.equal(s.CHF[0], -1.5);
  assert.equal(score.EUR[0], 2, 'input not mutated');
});

test('alreadyGone flags a pair that ran more than K times its 4-week volatility', () => {
  assert.equal(alreadyGone(0.05, 0.01), true);
  assert.equal(alreadyGone(0.03, 0.01), false);
});

test('riskOff flags a VIX spike above 52 weeks of calm', () => {
  const vix = [...fill(60, 15), 40];
  assert.equal(riskOff(vix, 60), true);
  assert.equal(riskOff(vix, 59), false);
  assert.equal(riskOff(vix, 10), false, 'not enough history');
});

// ---------- Task 5: portfolio, holding periods, carry, costs
import { runBacktest, DEFAULT_PARAMS, COST_BP } from './macro-bt.mjs';

// EUR strongest, USD weakest by nominal 2y; everything else in between.
function book(n = 30) {
  const d = synth(n);
  const order = { EUR: 8, GBP: 6, AUD: 5, NZD: 4, CAD: 3, CHF: 2, JPY: 1, USD: 0 };
  for (const c of CCYS) { d.y2[c] = fill(n, order[c]); d.y1[c] = fill(n, 0); d.policy[c] = fill(n, 0); }
  return d;
}
const P = (over = {}) => ({
  ...DEFAULT_PARAMS, start: '2020-01-01',
  indicators: { nom2y: { on: true, weight: 1 } },
  filters: { crowded: { on: false }, alreadyGone: { on: false }, regime: { on: false } },
  pairs: 1, sizing: 'equal', costs: { on: false, mult: 1 }, hold: { mode: 'fixed', weeks: 1, minWeeks: 4 }, ...over,
});
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('long EUR / short USD earns the EURUSD move each week', () => {
  const d = book(); d.fx.EUR = d.fx.EUR.map((_, i) => 1.01 ** i);
  const r = runBacktest(d, P());
  near(r.ret[0], 0.01, 'week 0'); near(r.ret[10], 0.01, 'week 10');
  assert.equal(r.trades.length >= 1, true);
});

test('carry accrues the 1y yield difference each week', () => {
  const d = book(); d.y1.EUR = fill(30, 5); d.y1.USD = fill(30, 1);
  const r = runBacktest(d, P());
  near(r.ret[3], 0.04 / 52, 'carry');
});

test('costs are paid only when a position opens or closes', () => {
  const d = book();
  const r = runBacktest(d, P({ costs: { on: true, mult: 1 } }));
  near(r.ret[0], -COST_BP.EURUSD / 1e4, 'open cost');
  near(r.ret[1], 0, 'no cost while held');
});

test('a 4-week hold invests one quarter of capital per week at the start', () => {
  const d = book(); d.fx.EUR = d.fx.EUR.map((_, i) => 1.01 ** i);
  const r = runBacktest(d, P({ hold: { mode: 'fixed', weeks: 4, minWeeks: 4 } }));
  near(r.ret[0], 0.0025, 'week 0'); near(r.ret[1], 0.005, 'week 1'); near(r.ret[3], 0.01, 'week 3');
});

test('flip mode keeps a pair for the minimum hold even if the ranking flips', () => {
  const d = book();
  for (let w = 2; w < 30; w++) { d.y2.EUR[w] = 0; d.y2.USD[w] = 8; }
  const r = runBacktest(d, P({ hold: { mode: 'flip', weeks: 1, minWeeks: 4 } }));
  const first = r.trades[0];
  assert.equal(first.symbol, 'EURUSD');
  assert.ok((first.close - first.open) / (7 * D) >= 4, 'held at least 4 weeks');
});

test('fewer than four ranked currencies means a flat week', () => {
  const d = book();
  for (const c of ['GBP', 'AUD', 'NZD', 'CAD', 'CHF']) for (let w = 0; w < 10; w++) d.y2[c][w] = NaN;
  d.fx.EUR = d.fx.EUR.map((_, i) => 1.01 ** i);
  const r = runBacktest(d, P());
  for (let w = 0; w < 10; w++) assert.equal(r.ret[w], 0, `week ${w}`);
  assert.equal(r.flatWeeks, 10);
  near(r.ret[12], 0.01, 'trades again later');
});

test('gross leverage never exceeds the cap', () => {
  const d = book(60);
  d.fx.EUR = d.fx.EUR.map((_, i) => 1 + (i % 2) * 1e-5);
  const r = runBacktest(d, P({ sizing: 'vol', targetVol: 0.1, levCap: 3 }));
  assert.ok(Math.max(...r.lev) <= 3 + 1e-9, 'max lev ' + Math.max(...r.lev));
  assert.ok(r.lev.some((x) => x > 2.9), 'cap reached');
});

test('per-pair contribution of a profitable JPY-long position is positive', () => {
  const d = book();
  d.y2.JPY = fill(30, 9); // JPY now strongest, USD weakest: long JPY short USD = short USDJPY
  d.fx.JPY = d.fx.JPY.map((_, i) => 1.01 ** i);
  const r = runBacktest(d, P());
  assert.ok(r.perPair.USDJPY > 0, 'USDJPY contribution ' + r.perPair.USDJPY);
});

// ---------- Task 6: stats, hold comparison, signal decay, drop-one
import { stats, periods, compareHolds, signalDecay, dropOne, carryBenchmark, todayRanking } from './macro-bt.mjs';

const fakeResult = (rets) => {
  let e = 1;
  const weeks = rets.map((_, i) => ts('2020-01-13') + i * 7 * D);
  return { weeks, ret: rets, equity: rets.map((r) => (e *= 1 + r)), cost: rets.map(() => 0), trades: [], lev: rets.map(() => 1) };
};

test('stats of a steady gain: every week wins, no drawdown', () => {
  const s = stats(fakeResult(fill(52, 0.01)), '2000-01-01', '2100-01-01');
  assert.equal(s.winWeeks, 1);
  assert.equal(s.maxDD, 0);
  near(s.cagr, 1.01 ** 52 - 1, 'cagr');
});

test('stats measures the worst drawdown', () => {
  const s = stats(fakeResult([-0.1, 0.05]), '2000-01-01', '2100-01-01');
  near(s.maxDD, 0.1, 'maxDD');
});

test('periods splits build and check at 2019', () => {
  const r = fakeResult(fill(10, 0.01));
  const p = periods(r);
  assert.ok(p.full && p.build && p.check);
});

test('compareHolds runs seven holding periods', () => {
  const d = book(80); d.fx.EUR = d.fx.EUR.map((_, i) => 1.005 ** i);
  const rows = compareHolds(d, P());
  assert.deepEqual(rows.map((x) => x.label), ['1', '2', '4', '8', '13', '26', 'flip']);
  assert.ok(rows.every((x) => x.stats && Number.isFinite(x.stats.cagr)));
});

test('signalDecay is positive at every horizon on a steady trend', () => {
  const d = book(80); d.fx.EUR = d.fx.EUR.map((_, i) => 1.005 ** i);
  const rows = signalDecay(d, P());
  assert.deepEqual(rows.map((x) => x.h), [1, 2, 4, 8, 13, 26]);
  assert.ok(rows.every((x) => x.avgRet > 0 && x.n > 0));
});

test('dropOne returns one row per enabled indicator', () => {
  const d = book(60);
  const rows = dropOne(d, P({ indicators: { nom2y: { on: true, weight: 1 }, chg2y: { on: true, weight: 1, lookback: 4 } } }));
  assert.deepEqual(rows.map((x) => x.id), ['nom2y', 'chg2y']);
});

test('carry benchmark goes long the highest 1y yield', () => {
  const d = book(40); d.y1.EUR = fill(40, 5); d.y1.USD = fill(40, -1);
  const r = carryBenchmark(d, P());
  assert.equal(r.trades[0].long, 'EUR');
});

test('todayRanking lists the pairs the rules hold now', () => {
  const t = todayRanking(book(20), P({ pairs: 2 }));
  assert.equal(t.ranking[0], 'EUR');
  assert.deepEqual(t.pairs.map((x) => x.symbol), ['EURUSD', 'GBPJPY']);
});

// ---------- final review fixes
test('FIX1: a bar stamped a minute before the next FX week is not used this week', () => {
  const sun = ts('2026-12-13') - 2 * 3600 + 60; // Sunday 22:01 UTC
  const grid = [sun, sun + 7 * D];
  const y = { t: [sun - 60, sun + 7 * D - 60], c: [1.861, 1.877] };
  assert.deepEqual(alignWeekly(y, grid), [1.861, 1.877]);
});

test('FIX2: a policy decision dated the 1st of its month is not usable that month', () => {
  const grid = mondays(10, '2026-02-23');
  const raw = { fx: { EURUSD: { t: grid, c: grid.map(() => 1) } }, policy: { USD: { t: [ts('2026-03-01')], c: [4.25] } } };
  for (const p of ['GBPUSD', 'AUDUSD', 'NZDUSD', 'USDCAD', 'USDCHF', 'USDJPY']) raw.fx[p] = raw.fx.EURUSD;
  const d = prepareData(raw, null, grid.at(-1) + 30 * D);
  // weeks starting Feb 23, Mar 2, 9, 16, 23: decision not known yet
  for (let w = 0; w < 5; w++) assert.ok(Number.isNaN(d.policy.USD[w]), 'week ' + w);
});

test('FIX3: monthly prints count the release delay from month end', () => {
  const grid = mondays(14);
  const flat = (v) => ({ t: [grid[0]], c: [v] });
  const raw = { fx: { EURUSD: { t: grid, c: grid.map(() => 1) } }, cpi: { GBP: { t: [ts('2020-01-01')], c: [3] } } };
  for (const p of ['GBPUSD', 'AUDUSD', 'NZDUSD', 'USDCAD', 'USDCHF', 'USDJPY']) raw.fx[p] = flat(1);
  const d = prepareData(raw, null, grid.at(-1) + 30 * D);
  // January print: month ends Jan 31, +45 days = Mar 16
  grid.forEach((g, i) => { if (g + 5 * D < ts('2020-03-16')) assert.ok(Number.isNaN(d.cpi.GBP[i]), 'week ' + i); });
});

test('FIX4: an unrankable week is flat for multi-week and flip holds too', () => {
  for (const hold of [{ mode: 'fixed', weeks: 4, minWeeks: 4 }, { mode: 'flip', weeks: 1, minWeeks: 4 }]) {
    const d = book(30);
    d.fx.EUR = d.fx.EUR.map((_, i) => 1.01 ** i);
    for (const c of ['GBP', 'AUD', 'NZD', 'CAD', 'CHF']) for (let w = 10; w < 18; w++) d.y2[c][w] = NaN;
    const r = runBacktest(d, P({ hold }));
    for (let w = 10; w < 18; w++) assert.equal(r.ret[w], 0, `${hold.mode} week ${w}`);
  }
});

test('FIX5: a market series with a long gap goes missing instead of frozen', () => {
  const grid = mondays(10);
  const s = { t: [grid[0], grid[1]], c: [4, 4] };
  const out = alignWeekly(s, grid, 0, 14);
  assert.equal(out[1], 4);
  assert.ok(Number.isNaN(out[5]));
});

test('FIX6: regime flat mode pays no costs while flat', () => {
  const d = book(80);
  d.vix = [...fill(70, 15), ...fill(10, 60)];
  for (let w = 70; w < 80; w++) if (w % 2) { d.y2.EUR[w] = 0; d.y2.USD[w] = 8; } // ranking flips each week: trades
  const r = runBacktest(d, P({ costs: { on: true, mult: 1 }, filters: { regime: { on: true, mode: 'flat' } }, hold: { mode: 'fixed', weeks: 1, minWeeks: 4 } }));
  for (let w = 70; w < 79; w++) assert.equal(r.ret[w], 0, 'week ' + w);
});
