// Tests for the desk's market-pricing display logic in dashboard/desk/assets/desk-logic.js: the stale check, the
// rail line parts, the pair difference, the Fed-vs-market gap and the scorecard prefill rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const L = require('../../dashboard/desk/assets/desk-logic.js');
const TODAY = '2026-12-16';

const usd = {
  asOf: TODAY, kind: 'monthly', oddsAvailable: true, rough: false, anchor: { rate: 4.14 },
  meetings: [{ date: '2027-01-27', label: 'hike 82%' }, { date: '2027-03-17', label: 'hike 66%' }],
  priced: { m3: 28, m6: 48, m12: 36 }, change: { d1: 2, w1: 5 },
  path: [{ date: '2026-12-15', rate: 4.07 }, { date: '2027-12-15', rate: 4.5 }],
};
const cad = { asOf: TODAY, kind: 'quarterly', oddsAvailable: false, rough: false, priced: { m3: 10, m6: 20, m12: 30 }, change: { d1: null, w1: -4 } };
const nzd = { asOf: '2026-12-15', kind: 'yield', oddsAvailable: false, rough: true, priced: { m3: null, m6: null, m12: 74 }, change: { d1: null, w1: null } };

test('business days skip the weekend', () => {
  assert.equal(L.businessDaysBetween('2026-12-10', '2026-12-14'), 2);
  assert.equal(L.businessDaysBetween('2026-12-14', '2026-12-14'), 0);
});
test('stale after 2 business days', () => {
  assert.equal(L.pricingStale('2026-12-10', '2026-12-14'), false);
  assert.equal(L.pricingStale('2026-12-10', '2026-12-15'), true);
  assert.equal(L.pricingStale(null, TODAY), true);
});

test('rail shows odds only when available', () => {
  assert.deepEqual(L.pricingRail(usd, TODAY), { odds: 'Jan hike 82%', m12: '+36bp', qualifier: null, wk: '+5bp', asOf: TODAY, stale: false });
  assert.equal(L.pricingRail({ ...usd, oddsAvailable: false }, TODAY).odds, null);
  assert.equal(L.pricingRail(usd, '2027-02-01').odds, 'Mar hike 66%');
});
test('rail marks quarterly and rough', () => {
  assert.deepEqual(L.pricingRail(cad, TODAY), { odds: null, m12: '+30bp', qualifier: 'qtrly', wk: '-4bp', asOf: TODAY, stale: false });
  const n = L.pricingRail(nzd, TODAY);
  assert.equal(n.qualifier, 'rough');
  assert.equal(n.wk, null);
  assert.equal(L.pricingRail(null, TODAY), null);
});

test('pair diff GBP minus USD', () => {
  const gbp = { priced: { m3: 43, m6: 58, m12: 56 } };
  assert.deepEqual(L.pricingPairDiff(gbp, usd), { m3: 15, m6: 10, m12: 20 });
  assert.deepEqual(L.pricingPairDiff(gbp, nzd), { m3: null, m6: null, m12: -18 });
});

test('dotsGap 2027', () => {
  const sep = { years: ['2026', '2027', '2028', 'Longer run'], median: { 2026: 4.125, 2027: 4.625, 2028: 4.125, 'Longer run': 3.4375 } };
  assert.deepEqual(L.dotsGap(sep, usd), { 2026: -6, 2027: -13 }); // no post-meeting rates: path only
  assert.deepEqual(L.dotsGap(null, usd), {});
});

const card = (c) => ({ active: ['USD', 'EUR'], currencies: { USD: c, EUR: { priced12m: null, weekChange: null } } });
const pricing = { currencies: { USD: usd, EUR: { asOf: TODAY, priced: { m12: 44 }, change: { w1: null } } } };
test('pricedRows keeps typed zero over auto', () => {
  const [r] = L.pricedRows(card({ priced12m: 0, weekChange: null }), pricing);
  assert.equal(r.priced12m, 0);
  assert.equal(r.source, 'mine');
  assert.equal(r.weekChange, 5);
  assert.equal(r.weekSource, 'auto');
});
test('pricedRows prefills empty with auto and date', () => {
  const [u, e] = L.pricedRows(card({ priced12m: null, weekChange: null }), pricing);
  assert.deepEqual(u, { ccy: 'USD', priced12m: 36, weekChange: 5, source: 'auto', weekSource: 'auto', asOf: TODAY });
  assert.deepEqual(e, { ccy: 'EUR', priced12m: 44, weekChange: null, source: 'auto', weekSource: null, asOf: TODAY });
});
test('pricedRows without pricing keeps its old shape', () => {
  assert.deepEqual(L.pricedRows(card({ priced12m: 12, weekChange: 3 })), [{ ccy: 'USD', priced12m: 12, weekChange: 3 }, { ccy: 'EUR', priced12m: null, weekChange: null }]);
});

test('dotsGap reads the rate after each year\'s last meeting, not a month average', () => {
  const sep = { years: ['2026', '2027', '2028'], median: { 2026: 4.125, 2027: 4.625, 2028: 4.125 } };
  const cur = {
    anchor: { rate: 4.14 },
    meetings: [{ date: '2027-01-27', post: 4.345 }, { date: '2027-11-17', post: 4.6 }, { date: '2028-01-26', post: 4.62 }],
    path: [{ date: '2026-12-15', rate: 4.07 }, { date: '2027-12-15', rate: 4.5 }, { date: '2028-12-15', rate: 4.3 }],
  };
  // 2026: no meeting left this year -> today's rate 4.14 vs 4.125; 2027: post of 17 Nov; 2028: meetings stop
  // short of the year's end -> path at 15 Dec.
  assert.deepEqual(L.dotsGap(sep, cur), { 2026: 2, 2027: -3, 2028: 18 });
});
