// Tests for btStats (dashboard/desk/assets/desk-logic.js): the Backtest page's summary per target.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { btStats } = createRequire(import.meta.url)('../../dashboard/desk/assets/desk-logic.js');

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
    assert.deepEqual(r1, { k: 1, resolved: 4, wins: 3, open: 0, unclear: 0, timeout: 0, winRate: 75, totalR: 2, avgR: 0.5 });
    assert.deepEqual(r2, { k: 2, resolved: 2, wins: 1, open: 1, unclear: 1, timeout: 0, winRate: 50, totalR: 1, avgR: 0.5 });
    assert.deepEqual(r3, { k: 3, resolved: 2, wins: 0, open: 1, unclear: 1, timeout: 0, winRate: 0, totalR: -2, avgR: -1 });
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
    assert.deepEqual(s.targets[1], { k: 2, resolved: 2, wins: 1, open: 0, unclear: 0, timeout: 1, winRate: 50, totalR: 3.5, avgR: 1.75 });
    assert.equal(s.targets[2].totalR, 0.5);
    assert.equal(btStats([lim({})], { limit: null }).targets[2].totalR, 3);   // no limit: the plain check
  });

  test('nothing resolved gives null rates', () => {
    const s = btStats([t('EURUSD', 'long', 'open', 'open', 'open')]);
    assert.equal(s.targets[0].winRate, null);
    assert.equal(s.targets[0].avgR, null);
  });
});
