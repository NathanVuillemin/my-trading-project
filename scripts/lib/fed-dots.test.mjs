// Tests for the Fed dot plot feed's pure parts (scripts/lib/fed-dots.mjs). The fixture is a trimmed copy of the
// Fed's 9 Dec 2026 Summary of Economic Projections page (Table 1 and Figure 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSep, latestSepLink, mergeSeps } from './fed-dots.mjs';

const html = readFileSync(new URL('./fixtures/fed-dots/sep-20261209.htm', import.meta.url), 'utf8');
const URL1 = 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20261209.htm';
const sep = parseSep(html, '2026-12-09', URL1);

test('parseSep reads Figure 2', () => {
  assert.equal(sep.error, undefined);
  assert.deepEqual(sep.dots['2027'], [{ rate: 4.875, n: 8 }, { rate: 4.625, n: 9 }, { rate: 3.625, n: 1 }]);
  assert.deepEqual(sep.dots['2026'], [{ rate: 4.125, n: 18 }]);
  assert.equal(sep.median['2027'], 4.625);
  assert.ok(sep.years.includes('Longer run'));
  assert.equal(sep.projections.pce['2027'], 2.4);
  assert.equal(sep.projections.corePce['2027'], 2.7);
});

test('parseSep reports a page without Figure 2', () => {
  assert.ok(parseSep('<html>nothing</html>', '2026-12-09', URL1).error);
});

test('latestSepLink finds newest', () => {
  const cal = '<a href="/monetarypolicy/fomcprojtabl20260916.htm">x</a> <a href="/monetarypolicy/fomcprojtabl20261209.htm">y</a>';
  assert.deepEqual(latestSepLink(cal), { date: '2026-12-09', url: URL1 });
  assert.equal(latestSepLink('<p>none</p>'), null);
});

const fred = { median: { 2026: 4.1, 2027: 4.6, 2028: 4.1, 2029: 3.6 }, longRun: 3.4 };
const old = { note: 'n', retrievedAt: '2026-09-17T05:00:00Z', problems: [], seps: [{ ...sep, date: '2026-09-16', url: 'u' }] };

test('mergeSeps appends new date and keeps old', () => {
  const f = mergeSeps(old, sep, fred, '2026-12-16T05:00:00Z');
  assert.deepEqual(f.seps.map((s) => s.date), ['2026-12-09', '2026-09-16']);
  assert.equal(f.retrievedAt, '2026-12-16T05:00:00Z');
  assert.deepEqual(f.problems, []);
  assert.equal(mergeSeps(f, sep, fred, '2026-12-17T05:00:00Z').seps.length, 2);
});

test('bad SEP keeps previous', () => {
  const f = mergeSeps(old, { error: 'no Figure 2' }, fred, '2026-12-16T05:00:00Z');
  assert.equal(f.seps.length, 1);
  assert.ok(f.problems.some((p) => p.includes('no Figure 2')));
});

test('FRED disagreement is recorded not fatal', () => {
  const f = mergeSeps(null, sep, { ...fred, median: { ...fred.median, 2027: 4.9 } }, '2026-12-16T05:00:00Z');
  assert.equal(f.seps.length, 1);
  assert.ok(f.problems.some((p) => p.includes('2027')));
});
