// Unit tests for the usual-reaction table (Drivers page). Run: npm run test:corr
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fit2, alignMoves, reactionRow } from './reaction-math.mjs';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
// Deterministic noise so the fits are not exact (a perfect fit has zero residual spread).
const noise = (seed) => { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; }; };
const series = (n, f) => Array.from({ length: n }, (_, i) => f(i));

test('fit2: recovers intercept and both slopes from noiseless data', () => {
  const x1 = [1, -2, 3, 0.5, -1, 2, -0.3, 1.7], x2 = [0.2, 1, -1, 2, 0.4, -0.8, 1.1, -0.5];
  const y = x1.map((v, i) => 0.5 + 2 * v - 3 * x2[i]);
  const f = fit2(y, x1, x2);
  close(f.a, 0.5); close(f.b1, 2); close(f.b2, -3); close(f.r2, 1);
});

test('fit2: null when a driver never moves', () => {
  assert.equal(fit2([1, 2, 3, 4], [0, 0, 0, 0], [1, 2, 1, 2]), null);
});

test('alignMoves: shared dates only; market and oil in %, yield in bp', () => {
  const m = [{ d: 'a', v: 100 }, { d: 'b', v: 101 }, { d: 'c', v: 99.99 }, { d: 'd', v: 50 }];
  const r = [{ d: 'a', v: 4.0 }, { d: 'b', v: 4.1 }, { d: 'c', v: 4.05 }];
  const o = [{ d: 'a', v: 80 }, { d: 'b', v: 88 }, { d: 'c', v: 88 }];
  const a = alignMoves(m, r, o);
  assert.deepEqual(a.dates, ['b', 'c']);
  close(a.y[0], 1); close(a.y[1], -1);
  close(a.x1[0], 10); close(a.x1[1], -5);
  close(a.x2[0], 10); close(a.x2[1], 0);
});

test('reactionRow: expected follows the fitted sensitivities, a shock shows as a positive gap', () => {
  const rnd = noise(7), n = 70;
  const x1 = series(n, () => rnd() * 10), x2 = series(n, () => rnd() * 2);
  const y = x1.map((v, i) => -0.1 * v + 0.2 * x2[i] + rnd() * 0.05);
  y[n - 1] += 1;   // the last day beats its usual reaction by about 1%
  const r = reactionRow({ dates: series(n, (i) => `d${i}`), y, x1, x2 });
  assert.equal(r.asOf, `d${n - 1}`);
  close(r.expected, -0.1 * x1[n - 1] + 0.2 * x2[n - 1], 0.05);
  close(r.gap, 1, 0.05);
  assert.ok(r.gapZ > 5, `gapZ ${r.gapZ}`);
  assert.equal(r.read, 'above expected');
  close(r.gap5d, r.gap, 0.15);   // the other four days are noise only
});

test('reactionRow: intercept (drift) is left out of the expected move', () => {
  const rnd = noise(3), n = 30;
  const x1 = series(n, () => rnd() * 10), x2 = series(n, () => rnd() * 2);
  const y = x1.map((v) => 0.3 + 2 * v + rnd() * 0.01);
  x1[n - 1] = 0; x2[n - 1] = 0; y[n - 1] = 0.3;
  const r = reactionRow({ dates: series(n, String), y, x1, x2 });
  close(r.expected, 0, 1e-9);
  close(r.gap, 0.3, 1e-9);
});

test('reactionRow: weak fit reads as drivers not in charge', () => {
  const rnd = noise(11), n = 30;
  const x1 = series(n, () => rnd()), x2 = series(n, () => rnd()), y = series(n, () => rnd());
  const r = reactionRow({ dates: series(n, String), y, x1, x2 });
  assert.ok(r.r2 < 0.1, `r2 ${r.r2}`);
  assert.equal(r.read, 'drivers not in charge');
});

test('reactionRow: correlation strengthening when the last 20 days track the driver and the 60 did not', () => {
  const rnd = noise(5), n = 70;
  const x1 = series(n, () => rnd()), x2 = series(n, () => rnd());
  const y = x1.map((v, i) => (i >= n - 20 ? v : rnd()));
  const r = reactionRow({ dates: series(n, String), y, x1, x2 });
  assert.ok(r.corr.rate.d20 > 0.9);
  assert.equal(r.corr.rate.trend, 'strengthening');
  assert.equal(r.corr.rate.d60 < r.corr.rate.d20, true);
});

test('reactionRow: null with fewer than 21 moves', () => {
  const s = series(20, (i) => i % 3);
  assert.equal(reactionRow({ dates: s.map(String), y: s, x1: s, x2: s }), null);
});
