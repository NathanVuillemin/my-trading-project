// Tests for the "pricing vs guidance" macro test: market pricing (1y yield) against the Fed's own path (dot plot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sepsFromAlfred, cbAvg12m, fedGap, runGapBacktest, gapSweep, gapForward, CCYS } from './macro-bt.mjs';

const D = 86400;
const ts = (iso) => Date.parse(iso + 'T00:00:00Z') / 1000;
const mondays = (n, from = '2020-01-06') => Array.from({ length: n }, (_, i) => ts(from) + i * 7 * D);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('sepsFromAlfred rebuilds each dot-plot release from ALFRED vintages', () => {
  const obs = [
    { realtime_start: '2015-12-16', realtime_end: '2016-03-15', date: '2015-01-01', value: '0.4' },
    { realtime_start: '2016-03-16', realtime_end: '9999-12-31', date: '2015-01-01', value: '.' },
    { realtime_start: '2015-12-16', realtime_end: '2016-03-15', date: '2016-01-01', value: '1.4' },
    { realtime_start: '2016-03-16', realtime_end: '9999-12-31', date: '2016-01-01', value: '0.9' },
    { realtime_start: '2016-03-16', realtime_end: '9999-12-31', date: '2017-01-01', value: '1.9' },
  ];
  assert.deepEqual(sepsFromAlfred(obs), [
    { date: '2015-12-16', medians: { 2015: 0.4, 2016: 1.4 } },
    { date: '2016-03-16', medians: { 2016: 0.9, 2017: 1.9 } },
  ]);
});

test('cbAvg12m averages the Fed path over the next 12 months', () => {
  near(cbAvg12m({ 2026: 4, 2027: 3 }, 4, ts('2026-01-01')), 4, 0.01);
  near(cbAvg12m({ 2026: 4, 2027: 3 }, 4, ts('2026-07-01')), 3.876, 0.005);   // flat half a year, then falling
  near(cbAvg12m({ 2026: 4 }, 5, ts('2026-01-01')), 4.5, 0.01);                // today 5, year-end 4
  near(cbAvg12m({ 2026: 4 }, 4, ts('2026-07-01')), 4, 1e-9);                  // flat after the last year-end
});

function data(n, { y1 = 4.5, policy = 4.25, move = {} } = {}) {
  const grid = mondays(n), fx = {};
  for (const c of CCYS) fx[c] = grid.map((_, w) => (c === 'USD' ? 1 : (1 + (move[c] ?? 0)) ** w));
  const flat = (v) => Object.fromEntries(CCYS.map((c) => [c, grid.map(() => v)]));
  return { grid, fx, y1: flat(y1), policy: flat(policy), vix: grid.map(() => 15) };
}

test('fedGap: market minus Fed path, in bp of change from today\'s rate (midpoint of the range)', () => {
  const d = data(6);
  const seps = [{ date: '2020-01-20', medians: { 2020: 4.125, 2021: 4.125, 2022: 4.125 } }];
  const g = fedGap(d, seps);
  assert.ok(Number.isNaN(g.gap[0]) && Number.isNaN(g.gap[1]));   // before the first dot plot
  near(g.gap[2], 37.5, 1e-9);                                     // 1y 4.5 vs Fed 4.125
  near(g.market[2], 37.5, 1e-9);
  near(g.fed[2], 0, 1e-9);
});

const P = { thr: 50, sides: 'both', partner: 'EUR', minWeeks: 1, sizing: 'equal', costs: { on: false }, start: '2019-01-01' };

test('runGapBacktest shorts USD while the market prices more than the Fed says, then exits', () => {
  const d = data(10, { move: { EUR: 0.01 } });
  const gap = [0, 0, 80, 80, 80, 80, 0, 0, 0, 0];
  const r = runGapBacktest(d, gap, P);
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  assert.equal(t.dir, -1);
  assert.equal(t.partner, 'EUR');
  assert.equal(t.open, d.grid[2]);
  assert.equal(t.close, d.grid[6]);
  near(t.ret, 1.01 ** 4 - 1, 1e-9);
  assert.equal(r.inMarket, 4);
});

test('runGapBacktest: long USD when the Fed is more hawkish than priced; sides filter', () => {
  const d = data(8, { move: { EUR: 0.01 } });
  const gap = [0, -80, -80, -80, 0, 0, 0, 0];
  const r = runGapBacktest(d, gap, P);
  assert.equal(r.trades[0].dir, 1);
  assert.ok(r.trades[0].ret < 0);                                 // EUR rose, long USD lost
  assert.equal(runGapBacktest(d, gap, { ...P, sides: 'short' }).trades.length, 0);
});

test('runGapBacktest holds at least minWeeks', () => {
  const d = data(10);
  const r = runGapBacktest(d, [0, 80, 0, 0, 0, 0, 0, 0, 0, 0], { ...P, minWeeks: 4 });
  assert.equal(r.trades[0].close, d.grid[5]);
});

test('runGapBacktest partners: basket of the other seven, or the ranking', () => {
  const d = data(8, { move: { EUR: 0.01, GBP: 0.01, AUD: 0.01, NZD: 0.01, CAD: 0.01, CHF: 0.01, JPY: 0.01 } });
  const gap = [0, 80, 80, 0, 0, 0, 0, 0];
  const b = runGapBacktest(d, gap, { ...P, partner: 'basket' });
  near(b.trades[0].ret, 1.01 ** 2 - 1, 1e-9);
  assert.equal(b.trades[0].partner, 'basket');
  const sc = Object.fromEntries(CCYS.map((c) => [c, d.grid.map(() => ({ AUD: 2, CHF: -2 }[c] ?? 0))]));
  assert.equal(runGapBacktest(d, gap, { ...P, partner: 'rank' }, sc).trades[0].partner, 'AUD');
  assert.equal(runGapBacktest(d, [0, -80, -80, 0, 0, 0, 0, 0], { ...P, partner: 'rank' }, sc).trades[0].partner, 'CHF');
});

test('gapSweep: one row per threshold; a threshold above every gap trades nothing', () => {
  const d = data(10, { move: { EUR: 0.01 } });
  const rows = gapSweep(d, [0, 30, 60, 90, 90, 0, 0, 0, 0, 0], P, [25, 50, 200]);
  assert.deepEqual(rows.map((x) => x.thr), [25, 50, 200]);
  assert.equal(rows[2].stats.trades, 0);
  assert.ok(rows[0].inMarket >= rows[1].inMarket);
});

test('gapForward: average move of the position h weeks after each signal week', () => {
  const d = data(10, { move: { EUR: 0.01 } });
  const f = gapForward(d, [0, 80, 0, 0, 0, 0, 0, 0, 0, 0], P, [1, 4]);
  near(f[0].avgRet, 0.01, 1e-9);
  near(f[1].avgRet, 1.01 ** 4 - 1, 1e-9);
  assert.equal(f[0].n, 1);
});
