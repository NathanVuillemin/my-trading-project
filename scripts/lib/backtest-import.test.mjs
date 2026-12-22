// Tests for scripts/backtest-import.mjs: turning TradingView Long/Short Position drawings into logged setups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fxDay, importPositions } from '../backtest-import.mjs';

const sec = (iso) => Date.parse(iso) / 1000;

test('fxDay: the trading day rolls over at 17:00 New York', () => {
  assert.equal(fxDay(sec('2003-03-04T15:00:00Z')), '2003-03-04');   // 10:00 New York
  assert.equal(fxDay(sec('2003-03-04T22:30:00Z')), '2003-03-05');   // 17:30 New York (winter)
  assert.equal(fxDay(sec('2003-07-01T21:30:00Z')), '2003-07-02');   // 17:30 New York (summer)
});

const pos = (o) => ({ shapeId: 'a1', symbol: 'IC:EURCHF', resolution: '240', direction: 'short', time: sec('2003-03-04T15:00:00Z'), entry: 1.4650, stop: 1.4700, ...o });

test('importPositions: keeps the session window, names the setup, leaves the logic empty', () => {
  const data = { trades: [] };
  const r = importPositions(data, [pos(), pos({ shapeId: 'old', time: sec('2015-01-15T10:00:00Z') })], { from: '2002-01-01', to: '2010-12-31', session: 'EURCHF 2002-2010', today: '2026-12-22' });
  assert.equal(r.added.length, 1);
  assert.deepEqual(data.trades[0], { id: 'EURCHF-2003-03-04-s', instrument: 'EURCHF', direction: 'short', date: '2003-03-04', time: '2003-03-04T15:00Z', entry: 1.465, stop: 1.47,
    timeframe: '4H', session: 'EURCHF 2002-2010', logic: '', shapeId: 'a1', added: '2026-12-22' });
});

test('importPositions: skips drawings already logged, keeps ids unique, notes another feed', () => {
  const data = { trades: [] };
  importPositions(data, [pos()], {});
  const r = importPositions(data, [pos(), pos({ shapeId: 'b2', entry: 1.4600 }), pos({ shapeId: 'c3', symbol: 'FX:EURCHF', entry: 1.4610, stop: null })], {});
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0].id, 'EURCHF-2003-03-04-s2');
  assert.equal(r.skipped.length, 2);
  const r2 = importPositions(data, [pos({ shapeId: 'd4', symbol: 'FX:EURCHF', entry: 1.462 })], {});
  assert.equal(r2.added[0].symbol, 'FX:EURCHF');
});
