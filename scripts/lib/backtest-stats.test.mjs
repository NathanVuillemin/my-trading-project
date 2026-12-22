// Tests for btStats (scripts/lib/backtest-math.mjs): the Backtesting Lab's Technical tab summary per target.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { btStats } from './backtest-math.mjs';

const t = (instrument, direction, r1, r2, r3) => ({ instrument, direction,
  check: { targets: { 1: { result: r1 }, 2: { result: r2 }, 3: { result: r3 } } } });
const trades = [
  t('EURUSD', 'short', 'hit', 'hit', 'stop'),
  t('EURUSD', 'short', 'hit', 'open', 'open'),
  t('USDJPY', 'long', 'stop', 'stop', 'stop'),
  t('USDJPY', 'long', 'hit', 'unclear', 'unclear'),
  { instrument: 'EURUSD', direction: 'long' },   // not checked yet
];

describe('btStats', () => {
  test('per target: resolved, wins, win rate, total and average R', () => {
    const s = btStats(trades);
    assert.equal(s.n, 5);
    assert.equal(s.unchecked, 1);
    const [r1, r2, r3] = s.targets;
    assert.deepEqual(r1, { k: 1, resolved: 4, wins: 3, open: 0, unclear: 0, timeout: 0, winRate: 75, totalR: 2, avgR: 0.5, avgDays: null });
    assert.deepEqual(r2, { k: 2, resolved: 2, wins: 1, open: 1, unclear: 1, timeout: 0, winRate: 50, totalR: 1, avgR: 0.5, avgDays: null });
    assert.deepEqual(r3, { k: 3, resolved: 2, wins: 0, open: 1, unclear: 1, timeout: 0, winRate: 0, totalR: -2, avgR: -1, avgDays: null });
  });

  test('reached1R keeps only trades that hit 1R (the filtered-winners sample)', () => {
    const s = btStats(trades, { reached1R: true });
    assert.equal(s.n, 3);
    assert.equal(s.targets[0].winRate, 100);
    assert.equal(s.targets[1].totalR, 2);
  });

  test('groups by instrument and by direction', () => {
    const s = btStats(trades);
    assert.deepEqual(s.byInstrument.map((g) => [g.key, g.n]), [['EURUSD', 3], ['USDJPY', 2]]);
    assert.deepEqual(s.byDirection.map((g) => [g.key, g.n]), [['long', 3], ['short', 2]]);
    assert.equal(s.byInstrument[1].targets[0].totalR, 0);
  });

  test('limit reads the check for that window; a timeout counts as resolved at its market R', () => {
    const lim = (targets) => ({ instrument: 'EURUSD', direction: 'long', check: { targets: { 1: { result: 'hit' }, 2: { result: 'hit' }, 3: { result: 'hit' } }, limits: { 6: { targets } } } });
    const s = btStats([
      lim({ 1: { result: 'hit' }, 2: { result: 'timeout', r: 1.5 }, 3: { result: 'timeout', r: 1.5 } }),
      lim({ 1: { result: 'hit' }, 2: { result: 'hit' }, 3: { result: 'stop' } }),
    ], { limit: 6 });
    assert.deepEqual(s.targets[1], { k: 2, resolved: 2, wins: 1, open: 0, unclear: 0, timeout: 1, winRate: 50, totalR: 3.5, avgR: 1.75, avgDays: null });
    assert.equal(s.targets[2].totalR, 0.5);
    assert.equal(btStats([lim({})], { limit: null }).targets[2].totalR, 3);   // no limit: the plain check
  });

  test('nothing resolved gives null rates', () => {
    const s = btStats([t('EURUSD', 'long', 'open', 'open', 'open')]);
    assert.equal(s.targets[0].winRate, null);
    assert.equal(s.targets[0].avgR, null);
  });

  test('avgDays: average calendar days from entry to the result, over resolved trades', () => {
    const d = (r, date) => ({ result: r, date });
    const list = [
      { instrument: 'EURCHF', direction: 'long', date: '2003-01-01', check: { targets: { 1: d('hit', '2003-01-11'), 2: d('stop', '2003-01-21'), 3: d('stop', '2003-01-21') } } },
      { instrument: 'EURCHF', direction: 'long', date: '2003-02-01', check: { targets: { 1: d('hit', '2003-02-21'), 2: d('open', null), 3: { result: 'timeout', date: '2003-08-01', r: 1.5 } } } },
    ];
    const s = btStats(list);
    assert.equal(s.targets[0].avgDays, 15);    // 10 and 20 days
    assert.equal(s.targets[1].avgDays, 20);    // only the resolved stop
    assert.equal(s.targets[2].avgDays, 101);   // 20 and 181: 100.5, rounded
    assert.equal(s.byInstrument[0].targets[0].avgDays, 15);
  });
});
