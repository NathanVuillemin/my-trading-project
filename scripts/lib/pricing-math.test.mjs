// Tests for the market-pricing math (scripts/lib/pricing-math.mjs). Prices are real TradingView closes of
// 16 Dec 2026: 30-day Fed funds futures (CBOT:ZQ) and 3M SOFR (CME:SR3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contractCodes, contractMonth, monthlyPath, quarterlyPath, datedMeetings, pricedAt, repricing } from './pricing-math.mjs';

const TODAY = '2026-12-16';
const ZQ = [['ZQZ2026', 95.9325], ['ZQF2027', 95.835], ['ZQG2027', 95.655], ['ZQH2027', 95.58], ['ZQJ2027', 95.49], ['ZQK2027', 95.425],
  ['ZQM2027', 95.38], ['ZQN2027', 95.36], ['ZQU2027', 95.38], ['ZQV2027', 95.40], ['ZQX2027', 95.445], ['ZQZ2027', 95.50]]
  .map(([s, close]) => ({ symbol: `CBOT:${s}`, close }));
const FED = ['2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17'];

test('contractCodes monthly', () => {
  assert.deepEqual(contractCodes('CBOT:ZQ', 'monthly', TODAY, 3), ['CBOT:ZQZ2026', 'CBOT:ZQF2027', 'CBOT:ZQG2027']);
});
test('contractCodes quarterly', () => {
  assert.deepEqual(contractCodes('ICEEUR:SO3', 'quarterly', TODAY, 2), ['ICEEUR:SO3Z2026', 'ICEEUR:SO3H2027']);
  assert.deepEqual(contractCodes('TMX:CRA', 'quarterly', '2027-01-05', 1), ['TMX:CRAH2027']);
});
test('contractMonth', () => {
  assert.equal(contractMonth('CBOT:ZQF2027'), '2027-01');
  assert.equal(contractMonth('OSE:TOA3MH2027'), '2027-03');
});

test('late-month meeting uses next month', () => {
  const { meetings } = monthlyPath(ZQ.slice(0, 4), 4.14, FED.slice(0, 2), TODAY);
  const jan = meetings.find((m) => m.date === '2027-01-27');
  assert.equal(jan.pre, 4.14);
  assert.equal(jan.post, 4.345);
  assert.equal(jan.moveBp, 21);
  assert.equal(jan.label, 'hike 82%');
});
test('mid-month meeting uses the formula', () => {
  const { meetings } = monthlyPath(ZQ.slice(0, 4), 4.14, FED.slice(0, 2), TODAY);
  const mar = meetings.find((m) => m.date === '2027-03-17');
  assert.ok(Math.abs(mar.post - 4.511) < 0.005, `post ${mar.post}`);
  assert.equal(mar.pre, 4.345);
});
test('a move above one step is labelled one move plus odds of the next', () => {
  const q = [{ symbol: 'CBOT:ZQF2027', close: 95.80 }, { symbol: 'CBOT:ZQG2027', close: 95.50 }];
  const [m] = monthlyPath(q, 4.0, ['2027-01-27'], TODAY).meetings;
  assert.equal(m.label, '1 hike + 100%');
  const [c] = monthlyPath([{ symbol: 'CBOT:ZQF2027', close: 96 }, { symbol: 'CBOT:ZQG2027', close: 96.1 }], 4.0, ['2027-01-27'], TODAY).meetings;
  assert.equal(c.label, 'cut 40%');
  const [h] = monthlyPath([{ symbol: 'CBOT:ZQF2027', close: 96 }, { symbol: 'CBOT:ZQG2027', close: 96.02 }], 4.0, ['2027-01-27'], TODAY).meetings;
  assert.equal(h.label, 'hold 92%');
});
test('monthly path points sit mid-month', () => {
  const { path } = monthlyPath(ZQ.slice(0, 2), 4.14, [], TODAY);
  assert.deepEqual(path, [{ date: '2026-12-15', rate: 4.07, symbol: 'CBOT:ZQZ2026' }, { date: '2027-01-15', rate: 4.17, symbol: 'CBOT:ZQF2027' }]);
});

const SR3Z27 = { symbol: 'CME:SR3Z2027', close: 95.475 };
test('pricedAt 12m USD', () => {
  const path = [...monthlyPath(ZQ, 4.14, FED, TODAY).path, ...quarterlyPath([SR3Z27], TODAY).path];
  assert.equal(pricedAt(path, 4.14, TODAY, 12), 36);
  assert.equal(pricedAt(path, 4.14, TODAY, 3), 28);
});
test('pricedAt beyond path is null', () => {
  assert.equal(pricedAt(monthlyPath(ZQ.slice(0, 4), 4.14, [], TODAY).path, 4.14, TODAY, 12), null);
});

test('quarterly never has meetings', () => {
  const r = quarterlyPath([SR3Z27], TODAY);
  assert.equal('meetings' in r, false);
  assert.deepEqual(r.path, [{ date: '2028-01-29', rate: 4.53, symbol: 'CME:SR3Z2027' }]);
});

test('dated contracts give the post-meeting rate of their meeting', () => {
  const ms = datedMeetings([{ symbol: 'ICEEUR:BOJF2027', close: 98.70 }, { symbol: 'ICEEUR:BOJH2027', close: 98.50 }], ['2027-01-22', '2027-03-18'], 1.0);
  assert.deepEqual(ms.map((m) => [m.date, m.pre, m.post, m.moveBp]), [['2027-01-22', 1.0, 1.3, 30], ['2027-03-18', 1.3, 1.5, 20]]);
});

test('repricing uses trading rows not calendar days', () => {
  const rows = [30, 31, 32, 33, 34, 35].map((m12, i) => ({ date: `2026-12-0${i + 1}`, ccy: 'USD', m12 }));
  rows.push({ date: '2026-12-07', ccy: 'EUR', m12: 99 });
  assert.deepEqual(repricing(rows, 'USD', 38), { d1: 3, w1: 7 });
  assert.deepEqual(repricing(rows.slice(0, 3), 'USD', 38), { d1: 6, w1: null });
  assert.deepEqual(repricing([], 'USD', 38), { d1: null, w1: null });
});

test('pricedAt on dated paths holds the rate until the next meeting', () => {
  // ECB-style: meetings 17 Dec (post 2.70) and 18 Mar (post 2.95); horizon 16 Mar sits two days before March.
  const path = [{ date: '2026-12-17', rate: 2.7, step: true }, { date: '2027-03-18', rate: 2.95, step: true }];
  assert.equal(pricedAt(path, 2.44, '2026-12-16', 3), 26);
  assert.equal(pricedAt(path.map(({ step, ...p }) => p), 2.44, '2026-12-16', 3), 50); // averages: linear, unchanged
});
