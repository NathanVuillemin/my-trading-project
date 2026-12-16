// Tests for the pricing build (scripts/lib/pricing-build.mjs): from one day's raw futures closes to
// dashboard/desk/data/pricing.json and pricing-history.json. The fixture holds real TradingView closes of
// 16 Dec 2026 for all eight currencies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { symbolsFor, buildPricing, policyRate } from './pricing-build.mjs';

const json = (u) => JSON.parse(readFileSync(new URL(u, import.meta.url), 'utf8'));
const instruments = json('../../config/pricing-instruments.json');
const banks = json('../../dashboard/desk/data/cb-banks.json').banks;
const raw = json('./fixtures/pricing/raw-2026-12-16.json');
const TODAY = '2026-12-16';
const anchors = {
  USD: { rate: 4.14, source: 'FRED EFFR', date: '2026-12-14' }, EUR: { rate: 2.443, source: 'ECB €STR', date: '2026-12-15' },
  GBP: { rate: 3.9862, source: 'BoE SONIA', date: '2026-12-14' }, JPY: { rate: 1.25, source: 'scorecard policy', date: '2026-12-14' },
  CHF: { rate: 0, source: 'scorecard policy', date: '2026-12-14' }, CAD: { rate: 2.75, source: 'scorecard policy', date: '2026-12-14' },
  AUD: { rate: 4.85, source: 'scorecard policy', date: '2026-12-14' }, NZD: { rate: 3.0, source: 'scorecard policy', date: '2026-12-14' },
};
const build = (r = raw, prev = null, hist = null, b = banks) => buildPricing(r, instruments, b, anchors, prev, hist, TODAY);

test('symbolsFor lists every contract once, dated ones by meeting month', () => {
  const s = symbolsFor(instruments, banks, TODAY);
  assert.ok(s.batch.includes('CBOT:ZQF2027') && s.batch.includes('ASX24:IBF2028'));
  assert.ok(s.ohlcv.includes('ICEEUR:MPCG2027') && s.ohlcv.includes('TVC:NZ01Y'));
  assert.ok(!s.ohlcv.includes('ICEEUR:MPCF2027'), 'no BoE meeting in January');
  assert.equal(new Set([...s.batch, ...s.ohlcv]).size, s.batch.length + s.ohlcv.length);
});

test('build all eight from fixture', () => {
  const { pricing } = build();
  assert.deepEqual(Object.keys(pricing.currencies).sort(), ['AUD', 'CAD', 'CHF', 'EUR', 'GBP', 'JPY', 'NZD', 'USD']);
  const usd = pricing.currencies.USD;
  assert.equal(usd.priced.m12, 35); // ZQZ2027 closed 95.51 in the fixture pull (95.50 earlier that morning)
  assert.equal(usd.asOf, TODAY);
  assert.equal(usd.oddsAvailable, true);
  assert.equal(usd.meetings[0].label, 'hike 80%'); // fixture rounded to 1bp (live 16 Dec closes gave 82%)
  assert.equal(pricing.currencies.NZD.rough, true);
  assert.equal(pricing.currencies.NZD.oddsAvailable, false);
  assert.equal(pricing.currencies.CAD.oddsAvailable, false);
  assert.equal(pricing.currencies.CAD.meetings, undefined);
  for (const c of ['EUR', 'GBP', 'JPY', 'AUD']) assert.equal(pricing.currencies[c].oddsAvailable, true, c);
  assert.ok(!JSON.stringify(pricing).includes('"close"'), 'no raw closes in the public file');
});

test('build keeps previous currency when its raw symbols are missing', () => {
  const { pricing: prev } = build();
  const old = { ...prev, currencies: { ...prev.currencies, CAD: { ...prev.currencies.CAD, asOf: '2026-12-15' } } };
  const r = { ...raw, quotes: Object.fromEntries(Object.entries(raw.quotes).filter(([s]) => !s.startsWith('TMX:'))) };
  const { pricing } = build(r, old);
  assert.equal(pricing.currencies.CAD.asOf, '2026-12-15');
  assert.match(pricing.currencies.CAD.problem, /missing/);
  assert.equal(pricing.currencies.USD.asOf, TODAY);
});

test('contracts not listed yet are noted, not a problem', () => {
  const eur = build().pricing.currencies.EUR;
  assert.equal(eur.problem, undefined);
  assert.ok(eur.missing.includes('ICEEUR:EMPV2027'));
});

test('bank without future meetings shows no odds', () => {
  const b = { ...banks, AUD: { ...banks.AUD, meetings: ['2026-12-08'] } };
  const aud = build(raw, null, null, b).pricing.currencies.AUD;
  assert.equal(aud.oddsAvailable, false);
  assert.equal(aud.meetings, undefined);
  assert.notEqual(aud.priced.m12, null);
});

test('history appends one row per currency and dedupes same date', () => {
  const { history } = build();
  assert.equal(history.rows.length, 8); // NZD's yield bar is dated 15 Dec, the others 16 Dec
  assert.deepEqual([...new Set(history.rows.map((r) => r.ccy))].sort(), ['AUD', 'CAD', 'CHF', 'EUR', 'GBP', 'JPY', 'NZD', 'USD']);
  const again = build(raw, null, history).history;
  assert.equal(again.rows.length, history.rows.length);
});

test('repricing ignores a row of the same day', () => {
  const rows = ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', TODAY].map((date, i) => ({ date, ccy: 'USD', m12: 30 + i }));
  const usd = build(raw, null, { rows }).pricing.currencies.USD;
  assert.deepEqual(usd.change, { d1: 35 - 34, w1: 35 - 30 });
});

test('policyRate reads a level or the middle of a range', () => {
  assert.equal(policyRate('4.25%'), 4.25);
  assert.equal(policyRate('4.00-4.25%'), 4.125);
  assert.equal(policyRate('4.00% – 4.25%'), 4.125);
  assert.equal(policyRate('n/a'), null);
  assert.equal(policyRate(null), null);
});
