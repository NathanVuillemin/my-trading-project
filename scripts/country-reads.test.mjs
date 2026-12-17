// node --test scripts/country-reads.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { periodKey, latestPrints, applyPrints } from './country-reads.mjs';

const file = { note: 'n', updated: '2026-12-01', currencies: {
  USD: { growth: { series: 'GDP QoQ annualised, Q3 second estimate', period: 'Q3 2026', released: '2026-11-25', actual: 4.3, previous: 2.2, consensus: 3.5, also: 'old' } },
  GBP: { inflation: { series: 'CPI YoY', period: 'Nov 2026', released: '2026-12-16', actual: 3.6, previous: 3.6, consensus: 3.7 } },
} };
const ev = (country, title, period, date, actual, previous, forecast) => ({ id: country + title + period + date, country, title, period, date, actual, previous, forecast });

test('periodKey orders months and quarters on one scale', () => {
  assert.ok(periodKey('Oct. 2026') < periodKey('Nov 2026'));
  assert.equal(periodKey('Q3 2026'), periodKey('Sep 2026'));
  assert.ok(periodKey('Q4 2026') > periodKey('Nov 2026'));
  assert.equal(periodKey('w/o Nov. 9, 2026'), null);
});

test('latestPrints takes the newest period of the exact series only', () => {
  const p = latestPrints([
    ev('GB', 'Inflation Rate YoY', 'Oct. 2026', '2026-11-18T07:00:00Z', 3.6, 3.5, 3.6),
    ev('GB', 'Inflation Rate YoY', 'Dec. 2026', '2027-01-20T07:00:00Z', 3.4, 3.6, 3.5),
    ev('GB', 'Core Inflation Rate YoY', 'Jan. 2027', '2027-02-18T07:00:00Z', 2.5, 2.8, null),
    ev('GB', 'Inflation Rate YoY', 'Jan. 2027', '2027-02-18T07:00:00Z', null, 3.4, 3.3),
  ]);
  assert.equal(p.GBP.inflation.period, 'Dec. 2026');
});

test('applyPrints replaces only newer periods, drops also, renames the US estimate', () => {
  const prints = {
    USD: { growth: ev('US', 'GDP Growth Rate QoQ Adv', 'Q4 2026', '2027-01-28T13:30:00Z', 1.9, 4.3, 2.1) },
    GBP: { inflation: ev('GB', 'Inflation Rate YoY', 'Nov. 2026', '2026-12-16T07:00:00Z', 3.7, 3.6, 3.7) },
  };
  const { file: out, changed } = applyPrints(file, prints, '2027-01-29');
  assert.deepEqual(changed, ['USD growth']);
  assert.deepEqual(out.currencies.USD.growth, { series: 'GDP QoQ annualised, Q4 advance estimate', period: 'Q4 2026', released: '2027-01-28', actual: 1.9, previous: 4.3, consensus: 2.1 });
  assert.equal(out.currencies.GBP.inflation.actual, 3.6);
  assert.equal(out.updated, '2027-01-29');
  assert.equal(file.currencies.USD.growth.also, 'old');
});

test('no newer print leaves the date alone', () => {
  const { file: out, changed } = applyPrints(file, {}, '2027-01-29');
  assert.equal(changed.length, 0);
  assert.equal(out.updated, '2026-12-01');
});
