// Unit tests for the per-market regime table (Drivers page). Run: npm run test:corr
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regimeStates, regimeSummary } from './regime-math.mjs';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
// Closes from a list of daily % moves, starting at 100.
const fromMoves = (moves) => { const out = [100]; for (const m of moves) out.push(out[out.length - 1] * (1 + m / 100)); return out.map((v, i) => ({ d: `d${String(i).padStart(4, '0')}`, v })); };
const alt = (n, size) => Array.from({ length: n }, (_, i) => (i % 2 ? -size : size * 1.05));

test('regimeStates: price above its 21-day average reads rising, below reads falling', () => {
  const up = regimeStates(fromMoves([...alt(300, 0.5), ...Array(30).fill(0.3)]));
  assert.equal(up.at(-1).trend, 'up');
  const down = regimeStates(fromMoves([...alt(300, 0.5), ...Array(30).fill(-0.3)]));
  assert.equal(down.at(-1).trend, 'down');
});

test('regimeStates: last 20 days bigger than the year\'s usual = volatile, smaller = calm', () => {
  assert.equal(regimeStates(fromMoves([...alt(300, 0.5), ...alt(20, 1.5)])).at(-1).vol, 'volatile');
  assert.equal(regimeStates(fromMoves([...alt(300, 0.5), ...alt(20, 0.1)])).at(-1).vol, 'calm');
});

test('regimeStates: no state until a year of volatility history exists', () => {
  const s = regimeStates(fromMoves(alt(100, 0.5)));
  assert.equal(s.length, 0);
});

test('regimeSummary: days in state, odds it holds tomorrow, usual run (completed runs only)', () => {
  const s = ['A', 'A', 'A', 'B', 'B', 'A', 'A'].map((state, i) => ({ d: `d${i}`, state }));
  const r = regimeSummary(s);
  assert.equal(r.state, 'A');
  assert.equal(r.days, 2);
  close(r.pStay, 3 / 4);          // A->A at 0,1,5; A->B at 2
  assert.equal(r.usualRun, 3);     // only the first, finished run of A
  assert.equal(r.p21, null);       // too short to look 21 days ahead
});

test('regimeSummary: odds still in it 21 days later', () => {
  const s = [...Array(30).fill('A'), ...Array(30).fill('B'), ...Array(30).fill('A')].map((state, i) => ({ d: `d${i}`, state }));
  const r = regimeSummary(s);
  // A days with a day 21 ahead (t <= 68): 0..29 and 60..68. Still A 21 later: 0..8 and all of 60..68.
  close(r.p21, (9 + 9) / (30 + 9));
});

test('regimeSummary: only the last `lookback` days count', () => {
  const s = [...Array(50).fill('A'), ...Array(10).fill('B'), 'A', 'A'].map((state, i) => ({ d: `d${i}`, state }));
  const r = regimeSummary(s, 12);
  close(r.pStay, 1 / 1);            // within the window A appears at index 60 only (61 is the last day)
  assert.equal(r.usualRun, null);   // no finished run of A inside the window
});
