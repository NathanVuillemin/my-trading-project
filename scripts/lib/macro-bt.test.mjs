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
  // CPI dated at grid[0] with 45-day lag: NaN in week 0, value by week 7
  assert.ok(Number.isNaN(d.cpi.GBP[0]));
  assert.equal(d.cpi.GBP[7], 3);
  // AUD CPI is quarterly: 75-day lag, still NaN in week 7
  assert.ok(Number.isNaN(d.cpi.AUD[7]));
});
