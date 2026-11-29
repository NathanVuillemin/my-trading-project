// Tests for the desk's My Book maths (dashboard/desk/assets/book-math.js): trade R, trade stats, link counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { tradeR, isOpen, liveR, againstBias, tradeStats, linkCounts } = require('../../dashboard/desk/assets/book-math.js');
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('tradeR: long and short results, planned R, zero risk', () => {
  const long = tradeR({ direction: 'long', entry: 1, stop: 0.9, exit: 1.2, target: 1.3 });
  close(long.risk, 0.1); close(long.resultR, 2); close(long.plannedR, 3);
  const short = tradeR({ direction: 'short', entry: 150, stop: 151, exit: 147 });
  close(short.resultR, 3); assert.equal(short.plannedR, null);
  assert.deepEqual(tradeR({ direction: 'long', entry: 1, stop: 1, exit: 2 }), { risk: null, resultR: null, plannedR: null });
  assert.equal(tradeR({ direction: 'long', entry: 1, stop: 0.9 }).resultR, null);
  assert.equal(tradeR({ direction: 'long', entry: '', stop: 0.9, exit: 1 }).resultR, null);
});

test('isOpen, liveR, againstBias', () => {
  assert.equal(isOpen({ entry: 1 }), true);
  assert.equal(isOpen({ entry: 1, exit: 1.1 }), false);
  assert.equal(isOpen({ entry: 1, closed: '2026-11-20' }), false);
  close(liveR({ direction: 'short', entry: 150, stop: 151 }, 148), 2);
  assert.equal(liveR({ direction: 'short', entry: 150, stop: 151 }, null), null);
  assert.equal(liveR({ direction: 'long', entry: 1, stop: 1 }, 2), null);
  assert.equal(againstBias({ direction: 'long', biasDirection: 'bearish' }), true);
  assert.equal(againstBias({ direction: 'short', biasDirection: 'bullish' }), true);
  assert.equal(againstBias({ direction: 'short', biasDirection: 'bearish' }), false);
  assert.equal(againstBias({ direction: 'long' }), false);
});

test('tradeStats: closed trades only, by month and by bias', () => {
  const trades = [
    { id: 'a', instrument: 'USDJPY', direction: 'short', biasId: 'b1', biasDirection: 'bearish', entry: 150, stop: 151, exit: 148, closed: '2026-11-20' },
    { id: 'b', instrument: 'CHFJPY', direction: 'short', biasId: 'b2', biasDirection: 'bearish', entry: 190, stop: 191, exit: 191, closed: '2026-10-05' },
    { id: 'c', instrument: 'USDJPY', direction: 'short', biasId: 'b1', biasDirection: 'bearish', entry: 150, stop: 151 },
    { id: 'd', instrument: 'EURUSD', direction: 'long', entry: 1, stop: 1, exit: 1.1, closed: '2026-11-21' },
  ];
  const s = tradeStats(trades);
  assert.equal(s.closed, 2); assert.equal(s.wins, 1);
  close(s.winRate, 50); close(s.totalR, 1); close(s.avgR, 0.5); close(s.best, 2); close(s.worst, -1);
  assert.deepEqual(s.byMonth.map((m) => [m.month, m.n]), [['2026-11', 1], ['2026-10', 1]]);
  const b1 = s.byBias.find((r) => r.biasId === 'b1');
  assert.equal(b1.instrument, 'USDJPY'); assert.equal(b1.direction, 'bearish'); assert.equal(b1.n, 1); close(b1.totalR, 2);
  const empty = tradeStats([]);
  assert.equal(empty.closed, 0); assert.equal(empty.winRate, null); assert.equal(empty.avgR, null);
});

test('tradeStats: same bias, different direction snapshots are separate rows', () => {
  const s = tradeStats([
    { instrument: 'USDJPY', direction: 'short', biasId: 'b1', biasDirection: 'bearish', entry: 150, stop: 151, exit: 149, closed: '2026-11-02' },
    { instrument: 'USDJPY', direction: 'long', biasId: 'b1', biasDirection: 'bullish', entry: 150, stop: 149, exit: 151, closed: '2026-11-03' },
  ]);
  assert.equal(s.byBias.length, 2);
});

test('linkCounts', () => {
  const data = { killSwitches: [{ biasId: 'x' }, { biasId: 'y' }], levels: [{ biasId: 'x' }, { ideaId: 'x' }], trades: [{ biasId: 'x' }] };
  assert.deepEqual(linkCounts('biasId', 'x', data), { ks: 1, lv: 1, tr: 1 });
  assert.deepEqual(linkCounts('ideaId', 'x', data), { ks: 0, lv: 1, tr: 0 });
  assert.deepEqual(linkCounts('biasId', 'x', {}), { ks: 0, lv: 0, tr: 0 });
});

test('biasViewAt: the view in force on a date, oldest when the trade predates the bias', () => {
  const { biasViewAt } = require('../../dashboard/desk/assets/book-math.js');
  const b = { history: [{ date: '2026-11-29', direction: 'bullish' }, { date: '2026-11-10', direction: 'bearish' }] };
  assert.equal(biasViewAt(b, '2026-11-12').direction, 'bearish');
  assert.equal(biasViewAt(b, '2026-11-29').direction, 'bullish');
  assert.equal(biasViewAt(b, '2026-12-05').direction, 'bullish');
  assert.equal(biasViewAt(b, '2026-11-01').direction, 'bearish');
  assert.equal(biasViewAt(b, '').direction, 'bullish');
  assert.equal(biasViewAt({ history: [] }, '2026-11-12'), null);
  assert.equal(biasViewAt(null, '2026-11-12'), null);
});
