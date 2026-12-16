// Tests for desk-bonds.mjs --tv: turning saved TradingView responses (one batch quote file, summary OHLCV files for
// the series with no free daily source) into dashboard/desk/data/bonds-tv.json. Fixtures are real MCP responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseTv, TV_SYMBOLS, TV_ONLY, dropForming, carryForward } from '../desk-bonds.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'bonds', 'tv');
const NOW = new Date('2026-12-16T13:40:00Z');

test('TV_SYMBOLS cover the spec list; TV_ONLY are the four with no free daily source', () => {
  assert.equal(TV_SYMBOLS.HYG, 'AMEX:HYG');
  assert.equal(TV_SYMBOLS.IT10Y, 'TVC:IT10Y');
  assert.equal(TV_SYMBOLS.ES, 'SP:SPX');
  assert.equal(Object.keys(TV_SYMBOLS).length, 24);
  assert.deepEqual(TV_ONLY, ['FR10Y', 'IT10Y', 'NZ10Y', 'CH10Y']);
});

test('quotes: value, previous close, date, time, symbol', () => {
  const o = parseTv(DIR, null, NOW);
  assert.equal(o.quotes.HYG.value, 76.07);
  assert.equal(o.quotes.HYG.prevClose, 76.1);
  assert.equal(o.quotes.HYG.date, '2026-12-15');   // 08:40 New York: before the open, so this is the 15 Dec close
  assert.equal(o.quotes.HYG.time, '2026-12-16T13:40:00.000Z');
  assert.equal(o.quotes.HYG.symbol, 'AMEX:HYG');
  assert.equal(o.asOf, '2026-12-16T13:40:00.000Z');
});

test('changes for TV-only series from the summary files, in bp', () => {
  const o = parseTv(DIR, null, NOW);
  assert.deepEqual(o.changes.IT10Y, { c5: -7.66, c21: -31.87, asOf: '2026-12-16' });
  assert.equal(o.changes.FR10Y, undefined);   // no summary file in the fixture: skipped, not invented
});

test('derived IT-DE and FR-DE: today added, earlier days kept, same day replaced', () => {
  const prev = { derived: { ITDE: [['2026-12-11', 103], ['2026-12-14', 102.5], ['2026-12-16', 99]], FRDE: [] } };
  const o = parseTv(DIR, prev, NOW);
  assert.deepEqual(o.derived.ITDE, [['2026-12-11', 103], ['2026-12-14', 102.5], ['2026-12-16', 101.9]]);
  assert.deepEqual(o.derived.FRDE, [['2026-12-16', 132.7]]);
});

test('a symbol missing from the batch lands in missing', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'bonds-tv-'));
  const q = JSON.parse(readFileSync(join(DIR, 'quotes.json'), 'utf8'));
  delete q.data['TVC:NZ10Y'];
  writeFileSync(join(tmp, 'quotes.json'), JSON.stringify(q));
  const o = parseTv(tmp, null, NOW);
  assert.deepEqual(o.missing, ['NZ10Y']);
  assert.equal(o.quotes.NZ10Y, undefined);
});

// Yahoo serves the session still trading as a daily bar. The Daily desk runs several times a day, so without this a
// mid-session price lands in history as a close (seen 16 Dec 2026: ^VIX bar "2026-12-16" at 06:45 New York).
test('dropForming drops the bar of a session that has not closed yet', () => {
  const meta = { exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: { start: Date.parse('2026-12-16T14:30:00Z') / 1000, end: Date.parse('2026-12-16T21:15:00Z') / 1000 } } };
  const map = new Map([['2026-12-14', 24.61], ['2026-12-16', 24.58]]);
  assert.deepEqual([...dropForming(map, meta, Date.parse('2026-12-16T11:45:00Z')).keys()], ['2026-12-14']);
  assert.deepEqual([...dropForming(map, meta, Date.parse('2026-12-16T21:30:00Z')).keys()], ['2026-12-14', '2026-12-16']);
});
test('dropForming keeps everything when the last bar is an earlier, finished session', () => {
  const meta = { exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: { start: Date.parse('2026-12-16T14:30:00Z') / 1000, end: Date.parse('2026-12-16T21:00:00Z') / 1000 } } };
  const map = new Map([['2026-12-14', 76.1], ['2026-12-15', 76.0]]);
  assert.equal(dropForming(map, meta, Date.parse('2026-12-16T03:00:00Z')).size, 2);
  assert.equal(dropForming(map, undefined, Date.parse('2026-12-16T03:00:00Z')).size, 2);
});

// A quote is dated by its own market's session, not the run date. Both runs (08:40, 14:40 CET) come before the
// New York open, so US funds, the S&P, VIX and Canada yields still show the previous session's close.
test('quote date: North American symbols before the New York open carry the previous session', () => {
  const at = (iso) => parseTv(DIR, null, new Date(iso)).quotes;
  let q = at('2026-12-16T07:40:00Z');
  assert.equal(q.HYG.date, '2026-12-15'); assert.equal(q.HYG.live, false);
  assert.equal(q.ES.date, '2026-12-15'); assert.equal(q.VIX.date, '2026-12-15'); assert.equal(q.CA10Y.date, '2026-12-15');
  assert.equal(q.US10Y.date, '2026-12-16'); assert.equal(q.US10Y.live, true);   // Treasuries trade round the clock
  assert.equal(q.JP10Y.date, '2026-12-16'); assert.equal(q.DE10Y.date, '2026-12-16');
  q = at('2026-12-16T15:00:00Z');
  assert.equal(q.HYG.date, '2026-12-16'); assert.equal(q.HYG.live, true);
  q = at('2026-12-16T11:45:00Z');   // 06:45 New York: VIX trades from 03:15, cash markets not yet
  assert.equal(q.VIX.date, '2026-12-16'); assert.equal(q.VIX.live, true); assert.equal(q.HYG.date, '2026-12-15');
  q = at('2026-12-14T07:40:00Z');   // Monday morning: Friday's close
  assert.equal(q.HYG.date, '2026-12-11');
  q = at('2026-12-16T22:00:00Z');   // after the close: today's close, no longer live
  assert.equal(q.HYG.date, '2026-12-16'); assert.equal(q.HYG.live, false);
});

// A dead source must not wipe its series: the page then shows the last good values, dated and marked stale.
test('carryForward keeps the previous series for a key that failed this run, with its old date', () => {
  const prev = { series: { HYG: { src: 'yahoo:HYG', asOf: '2026-12-14', closes: [['2026-12-14', 76.1]] }, DE10Y: { src: 'cb:EUR', asOf: '2026-12-10', closes: [['2026-12-10', 3.2]] } } };
  const fresh = { series: { HYG: { src: 'yahoo:HYG', asOf: '2026-12-15', closes: [['2026-12-15', 76.0]] } }, errors: ['DE10Y: HTTP 500'] };
  const out = carryForward(fresh, prev);
  assert.equal(out.series.HYG.asOf, '2026-12-15');
  assert.deepEqual(out.series.DE10Y, prev.series.DE10Y);
  assert.deepEqual(out.kept, ['DE10Y']);
  assert.equal(carryForward(fresh, null).series.DE10Y, undefined);
});
