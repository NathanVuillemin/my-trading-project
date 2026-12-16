// Tests for the Bonds & Credit page's pure logic (dashboard/desk/assets/bonds-logic.js): moves, typical moves,
// Alfie's four risk-off checks, the credit vs equity test, credit flags, borrowing rate, 10Y split, gaps, merge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../../dashboard/desk/assets/bonds-logic.js');
const { RULES, KEYS, move, dayMove, changeOver, typicalMove, ratioSeries, diffSeries, sumSeries, percentile,
  riskChecks, creditVsEquity, creditFlags, borrowingRate, split10y, gap, mergeSeries } = B;

// Business dates from 2026-06-01 onward.
const dates = (n) => {
  const out = [], d = new Date(Date.UTC(2026, 5, 1));
  while (out.length < n) { const w = d.getUTCDay(); if (w && w < 6) out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
};
// n noisy points around base (daily steps alternate +step/-step), then the tail of absolute steps appended.
const mk = (base, step, n, tail = []) => {
  const ds = dates(n + tail.length), out = [];
  let v = base;
  for (let i = 0; i < n; i++) { v = base + (i % 2 ? step / 2 : -step / 2); out.push([ds[i], v]); }
  for (let j = 0; j < tail.length; j++) { v += tail[j]; out.push([ds[n + j], v]); }
  return out;
};
const ent = (closes) => ({ closes, live: null, src: 'test', asOf: closes.at(-1)[0], stale: false });

describe('moves', () => {
  test('move: yield in bp, price in %, points as is', () => {
    assert.equal(move(4.80, 4.85, 'yield'), 5);
    assert.equal(move(100, 101, 'price'), 1);
    assert.equal(move(20, 23, 'points'), 3);
    assert.equal(move(3.30, 3.80, 'oas'), 50);
  });
  test('dayMove: last two distinct dates (Monday vs Friday)', () => {
    assert.deepEqual(dayMove([['2026-12-10', 4.8], ['2026-12-11', 4.9], ['2026-12-14', 4.85]], 'yield'), { value: -5, from: '2026-12-11', to: '2026-12-14' });
    assert.equal(dayMove([['2026-12-14', 4.85]], 'yield'), null);
  });
  test('changeOver: last vs n sessions back', () => {
    const s = mk(4, 0, 30, [0.01, 0.01, 0.01, 0.01, 0.01]);
    assert.equal(changeOver(s, 5, 'yield'), 5);
    assert.equal(changeOver(s.slice(0, 3), 5, 'yield'), null);
  });
  test('typicalMove: sd of daily moves before the last 5; null when history is short', () => {
    const t = typicalMove(mk(4, 0.01, 66), 'yield');
    assert.ok(Math.abs(t - 1) < 0.05, `got ${t}`);
    assert.equal(typicalMove(mk(4, 0.01, 60), 'yield'), null);
  });
  test('series helpers combine on shared dates only', () => {
    const a = [['2026-12-01', 4], ['2026-12-02', 5], ['2026-12-03', 6]], b = [['2026-12-02', 2], ['2026-12-03', 3]];
    assert.deepEqual(ratioSeries(a, b), [['2026-12-02', 2.5], ['2026-12-03', 2]]);
    assert.deepEqual(diffSeries(a, b), [['2026-12-02', 3], ['2026-12-03', 3]]);
    assert.deepEqual(sumSeries(a, b), [['2026-12-02', 7], ['2026-12-03', 9]]);
  });
  test('percentile: rank of the last value in the window', () => {
    const s = Array.from({ length: 10 }, (_, i) => [dates(10)[i], i + 1]);
    assert.equal(percentile(s, 10), 100);
    assert.equal(percentile([...s.slice(0, 9), [dates(10)[9], 0]], 10), 10);
  });
});

describe('risk-off checks', () => {
  // 10Y -10bp, 2Y -12bp on the day (2s10s +2bp, typical 1bp), VIX +3 (typical 1), HYG/IEF about -1% (typical ~0.3%).
  const base = () => ({
    US10Y: ent(mk(4.8, 0.01, 70, [-0.10])), US2Y: ent(mk(4.7, 0.01, 70, [-0.12])),
    VIX: ent(mk(20, 1, 70, [3])), HYG: ent(mk(76, 0.2, 70, [-0.8])), IEF: ent(mk(92, 0, 70, [0])),
  });
  test('all four pass: genuine risk-off', () => {
    const r = riskChecks(base());
    assert.equal(r.day.score, 4);
    assert.equal(r.day.of, 4);
    assert.equal(r.day.verdict, 'genuine risk-off');
    assert.deepEqual(r.day.items.map((i) => i.key), ['treasuries', 'curve', 'vix', 'credit']);
  });
  test('fewer than three checks with data: no verdict, says not enough data', () => {
    assert.equal(riskChecks({}).day.verdict, 'not enough data');
    assert.equal(riskChecks({}).day.of, 0);
  });
  test('each check carries the date of its last point, so mixed dates can be shown', () => {
    const m = base(); m.HYG = ent(m.HYG.closes.slice(0, -1)); m.IEF = ent(m.IEF.closes.slice(0, -1));
    const r = riskChecks(m), y10 = r.day.items.find((i) => i.key === 'treasuries'), cr = r.day.items.find((i) => i.key === 'credit');
    assert.equal(y10.to, m.US10Y.closes.at(-1)[0]);
    assert.equal(cr.to, m.HYG.closes.at(-1)[0]);
    assert.notEqual(cr.to, y10.to);
  });
  test('a series with too little history counts as no data, not a fail', () => {
    const m = base(); m.VIX = ent(mk(20, 1, 10, [3]));
    const r = riskChecks(m);
    assert.equal(r.day.of, 3);
    assert.equal(r.day.items.find((i) => i.key === 'vix').pass, null);
    assert.equal(r.day.verdict, 'scare');
  });
  test('quiet day: calm', () => {
    const m = { US10Y: ent(mk(4.8, 0.01, 70, [0])), US2Y: ent(mk(4.7, 0.01, 70, [0])), VIX: ent(mk(20, 1, 70, [0])), HYG: ent(mk(76, 0.2, 70, [0])), IEF: ent(mk(92, 0, 70, [0])) };
    assert.equal(riskChecks(m).day.verdict, 'calm');
  });
});

describe('credit', () => {
  test('creditVsEquity: stocks down 5d, credit holding = positioning', () => {
    const m = { ES: ent(mk(7000, 70, 70, [-42, -42, -42, -42, -42])), HYG: ent(mk(76, 0.2, 70, [-0.015, -0.015, -0.015, -0.015, -0.016])), IEF: ent(mk(92, 0, 70, [0, 0, 0, 0, 0])) };
    assert.equal(creditVsEquity(m).word, 'stocks down, credit holding: positioning');
  });
  test('creditVsEquity: both falling = real break', () => {
    const m = { ES: ent(mk(7000, 70, 70, [-42, -42, -42, -42, -42])), HYG: ent(mk(76, 0.2, 70, [-0.3, -0.3, -0.3, -0.3, -0.3])), IEF: ent(mk(92, 0, 70, [0, 0, 0, 0, 0])) };
    assert.equal(creditVsEquity(m).word, 'credit falling with stocks: real break');
  });
  test('creditFlags: HY +50bp in 21 sessions, CCC widening faster', () => {
    const hy = mk(3.3, 0, 40, Array(21).fill(0.5 / 21)), ccc = mk(10, 0, 40, Array(21).fill(1.2 / 21));
    const f = creditFlags({ HY: ent(hy), CCC: ent(ccc) });
    assert.equal(f.hy50, true);
    assert.equal(f.cccFaster, true);
    assert.equal(Math.round(f.hy21bp), 50);
  });
  test('borrowingRate: real yield plus spread on shared dates', () => {
    const real = [['2026-12-14', 2.0], ['2026-12-15', 2.1]], hy = [['2026-12-15', 3.76]], ig = [['2026-12-14', 0.9], ['2026-12-15', 0.95]];
    const b = borrowingRate({ REAL10Y: ent(real), HY: ent(hy), IG: ent(ig) });
    assert.deepEqual(b.hy, [['2026-12-15', 5.86]]);
    assert.equal(b.ig.length, 2);
  });
});

describe('10Y split, gaps', () => {
  test('split10y over 20 sessions: nominal = real + breakeven', () => {
    const m = { US10Y: ent(mk(5.14, 0, 30, Array(20).fill(-0.29 / 20))), REAL10Y: ent(mk(2.2, 0, 30, Array(20).fill(-0.11 / 20))), BE10Y: ent(mk(2.94, 0, 30, Array(20).fill(-0.18 / 20))) };
    assert.deepEqual(split10y(m, 20), { nominal: -29, real: -11, breakeven: -18, residual: 0, from: m.US10Y.closes.at(-21)[0], to: m.US10Y.closes.at(-1)[0] });
  });
  test('gap keeps both dates', () => {
    assert.deepEqual(gap([['2026-12-16', 4.11]], [['2026-12-15', 3.09]]), { bp: 102, dateA: '2026-12-16', dateB: '2026-12-15' });
    assert.equal(gap([], [['2026-12-15', 3.09]]), null);
  });
});

describe('mergeSeries', () => {
  const ci = { series: { US10Y: { src: 'treasury:nominal', asOf: '2026-12-15', closes: [['2026-12-14', 4.85], ['2026-12-15', 4.84]] }, DE10Y: { src: 'cb:EUR', asOf: '2026-12-16', closes: [['2026-12-15', 3.1], ['2026-12-16', 3.09]] } } };
  const tv = { asOf: '2026-12-16T14:40:00Z', quotes: {
    US10Y: { value: 4.81, prevClose: 4.84, date: '2026-12-16', time: '14:40', symbol: 'TVC:US10Y' },
    DE10Y: { value: 3.2, prevClose: 3.1, date: '2026-12-15', time: '14:40', symbol: 'TVC:DE10Y' },
    FR10Y: { value: 4.4, prevClose: 4.41, date: '2026-12-11', time: '14:40', symbol: 'TVC:FR10Y' },
  }, changes: { FR10Y: { c5: -3, c21: -10, asOf: '2026-12-11' } } };
  test('TradingView newer than CI: appended as live point', () => {
    const m = mergeSeries(ci, tv, '2026-12-16');
    assert.deepEqual(m.US10Y.closes.at(-1), ['2026-12-16', 4.81]);
    assert.deepEqual(m.US10Y.live, { value: 4.81, time: '14:40' });
    assert.equal(m.US10Y.src, 'tv:TVC:US10Y');
  });
  test('CI a session behind: TradingView previous close fills the gap, so 1d is today only', () => {
    const ci2 = { series: { HYG: { src: 'yahoo:HYG', asOf: '2026-12-14', closes: [['2026-12-11', 76.12], ['2026-12-14', 76.1]] } } };
    const tv2 = { quotes: { HYG: { value: 76.07, prevClose: 76.1, date: '2026-12-16', time: '11:45', symbol: 'AMEX:HYG' } } };
    const m = mergeSeries(ci2, tv2, '2026-12-16');
    assert.deepEqual(m.HYG.closes.slice(-2), [['2026-12-15', 76.1], ['2026-12-16', 76.07]]);
    assert.equal(dayMove(m.HYG.closes, 'price').from, '2026-12-15');
  });
  test('a closed-session quote extends history but is not live', () => {
    const ci2 = { series: { HYG: { src: 'yahoo:HYG', asOf: '2026-12-14', closes: [['2026-12-11', 76.12], ['2026-12-14', 76.1]] } } };
    const tv2 = { quotes: { HYG: { value: 76.07, prevClose: 76.1, date: '2026-12-15', live: false, time: '2026-12-16T07:40:00Z', symbol: 'AMEX:HYG' } } };
    const m = mergeSeries(ci2, tv2, '2026-12-16');
    assert.deepEqual(m.HYG.closes.at(-1), ['2026-12-15', 76.07]);
    assert.equal(m.HYG.live, null);
    assert.equal(m.HYG.asOf, '2026-12-15');
  });
  test('central-bank curve: history rebased onto the TradingView benchmark level, 1d is the benchmark move', () => {
    const ci2 = { series: { DE10Y: { src: 'cb:EUR', asOf: '2026-12-16', closes: [['2026-12-14', 3.18], ['2026-12-15', 3.17], ['2026-12-16', 3.17]] } } };
    const tv2 = { quotes: { DE10Y: { value: 3.0839, prevClose: 3.1055, date: '2026-12-16', time: '2026-12-16T11:45:00Z', symbol: 'TVC:DE10Y' } } };
    const m = mergeSeries(ci2, tv2, '2026-12-16');
    assert.deepEqual(m.DE10Y.closes, [['2026-12-14', 3.1155], ['2026-12-15', 3.1055], ['2026-12-16', 3.0839]]);
    assert.equal(Math.round(dayMove(m.DE10Y.closes, 'yield').value * 100) / 100, -2.16);
    assert.equal(m.DE10Y.src, 'tv:TVC:DE10Y');
    assert.equal(m.DE10Y.rebased.from, 'cb:EUR');
  });
  test('central-bank curve with no point on the day before: TradingView alone, no splice', () => {
    const ci2 = { series: { AU10Y: { src: 'cb:AUD', asOf: '2026-12-09', closes: [['2026-12-08', 4.8], ['2026-12-09', 4.76]] } } };
    const tv2 = { quotes: { AU10Y: { value: 4.667, prevClose: 4.656, date: '2026-12-16', time: '2026-12-16T11:45:00Z', symbol: 'TVC:AU10Y' } } };
    assert.deepEqual(mergeSeries(ci2, tv2, '2026-12-16').AU10Y.closes, [['2026-12-15', 4.656], ['2026-12-16', 4.667]]);
  });
  test('previous-close fill steps back over the weekend', () => {
    const ci2 = { series: { HYG: { src: 'yahoo:HYG', asOf: '2026-12-10', closes: [['2026-12-09', 76], ['2026-12-10', 76.2]] } } };
    const tv2 = { quotes: { HYG: { value: 76.3, prevClose: 76.25, date: '2026-12-14', time: '15:00', symbol: 'AMEX:HYG' } } };
    assert.deepEqual(mergeSeries(ci2, tv2, '2026-12-14').HYG.closes.slice(-2), [['2026-12-11', 76.25], ['2026-12-14', 76.3]]);
  });
  test('CI newer than TradingView: TradingView ignored', () => {
    const m = mergeSeries(ci, tv, '2026-12-16');
    assert.deepEqual(m.DE10Y.closes.at(-1), ['2026-12-16', 3.09]);
    assert.equal(m.DE10Y.live, null);
    assert.equal(m.DE10Y.src, 'cb:EUR');
  });
  test('TradingView-only key: changes carried, stale after 1 business day', () => {
    const m = mergeSeries(ci, tv, '2026-12-16');
    assert.deepEqual(m.FR10Y.changes, { c5: -3, c21: -10, asOf: '2026-12-11', d1: -1 });
    assert.equal(m.FR10Y.stale, true);
    assert.equal(m.US10Y.stale, false);
  });
  test('key missing from both snapshots is absent; null snapshots are fine', () => {
    assert.equal(mergeSeries(ci, tv, '2026-12-16').IT10Y, undefined);
    assert.deepEqual(Object.keys(mergeSeries(null, null, '2026-12-16')), []);
  });
});

test('KEYS and RULES carry the spec values', () => {
  assert.equal(RULES.hyFlagBp, 50);
  assert.equal(RULES.typicalWindow, 60);
  assert.equal(Object.keys(KEYS).length, 30);
  assert.equal(KEYS.HY.unit, 'oas');
  assert.equal(KEYS.VIX.unit, 'points');
});
