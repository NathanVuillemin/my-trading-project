// Tests for desk-bonds.mjs --tv: turning saved TradingView responses (one batch quote file, summary OHLCV files for
// the series with no free daily source) into dashboard/desk/data/bonds-tv.json. Fixtures are real MCP responses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseTv, TV_SYMBOLS, TV_ONLY } from '../desk-bonds.mjs';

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
  assert.equal(o.quotes.HYG.date, '2026-12-16');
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
