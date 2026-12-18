// Unit tests for the real 2y gap (Rates Pricing page). Run: npm run test:corr
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePct, realGap } from './real-gap-math.mjs';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('parsePct: reads "3.8%", "2.7", numbers; blank or junk is null', () => {
  assert.equal(parsePct('3.8%'), 3.8);
  assert.equal(parsePct(' 2.7 '), 2.7);
  assert.equal(parsePct(-0.4), -0.4);
  assert.equal(parsePct(''), null);
  assert.equal(parsePct('n/a'), null);
  assert.equal(parsePct(undefined), null);
});

test('realGap: real 2y = 2y yield minus expected inflation, per currency', () => {
  const r = realGap({ y2: { USD: { now: 4.81, m1: 4.6 }, EUR: { now: 2.5, m1: 2.6 } }, infl: { USD: 2.7, EUR: 3.4 }, pairs: {} });
  const usd = r.currencies.find((c) => c.ccy === 'USD'), eur = r.currencies.find((c) => c.ccy === 'EUR');
  close(usd.real, 2.11); close(usd.chg1m, 0.21);
  close(eur.real, -0.9); close(eur.chg1m, -0.1);
  assert.deepEqual(r.currencies.map((c) => c.ccy), ['USD', 'EUR']);   // highest real yield first
});

test('realGap: pair gap is base minus quote; "following" when pair and real gap moved the same way', () => {
  const r = realGap({
    y2: { USD: { now: 4.81, m1: 4.6 }, EUR: { now: 2.5, m1: 2.6 }, JPY: { now: 1.2, m1: 1.0 } },
    infl: { USD: 2.7, EUR: 3.4, JPY: 1.8 },
    pairs: { EURUSD: { m1Pct: -1.8 }, USDJPY: { m1Pct: 1.2 } },
  });
  const eu = r.pairs.find((p) => p.pair === 'EURUSD'), uj = r.pairs.find((p) => p.pair === 'USDJPY');
  close(eu.nominal, 2.5 - 4.81); close(eu.real, -0.9 - 2.11); close(eu.chg1m, -0.1 - 0.21);
  assert.equal(eu.follows, true);                   // gap down, pair down
  close(uj.chg1m, 0.21 - 0.2);
  assert.equal(uj.follows, null);                   // gap moved 0.01: too small to call
});

test('realGap: pair moving against its real gap reads not following', () => {
  const r = realGap({ y2: { AUD: { now: 4, m1: 3.8 }, JPY: { now: 1.2, m1: 1.2 } }, infl: { AUD: 3.6, JPY: 1.8 }, pairs: { AUDJPY: { m1Pct: -0.9 } } });
  assert.equal(r.pairs[0].follows, false);
});

test('realGap: a currency with no 2y or no inflation drops out, and so do its pairs', () => {
  const r = realGap({ y2: { USD: { now: 4.8, m1: 4.6 }, CHF: null }, infl: { USD: 2.7, CHF: 1.1, NZD: null }, pairs: { USDCHF: { m1Pct: 1 } } });
  assert.deepEqual(r.currencies.map((c) => c.ccy), ['USD']);
  assert.deepEqual(r.missing.sort(), ['CHF', 'NZD']);
  assert.equal(r.pairs.length, 0);
});

test('realGap: no month-ago yield leaves the change and the check empty', () => {
  const r = realGap({ y2: { USD: { now: 4.8, m1: null }, EUR: { now: 2.5, m1: 2.6 } }, infl: { USD: 2.7, EUR: 3.4 }, pairs: { EURUSD: { m1Pct: -1 } } });
  assert.equal(r.currencies.find((c) => c.ccy === 'USD').chg1m, null);
  assert.equal(r.pairs[0].chg1m, null);
  assert.equal(r.pairs[0].follows, null);
});
