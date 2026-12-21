// Tests for pricing-scan.mjs: turning TradingView scanner rows and websocket quotes into the raw quotes file
// desk-pricing.mjs --build reads. Values are real responses from 2026-12-21.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { utcDay, sessionDay, quoteDay, fromScanner, fromQuotes, mergeNewer } from '../pricing-scan.mjs';

test('utcDay: unix seconds to the UTC calendar date', () => {
  assert.equal(utcDay(1797824256), '2026-12-21');
  assert.equal(utcDay(null), null);
});

test('sessionDay: a session (daily bar) opened at 12:00 UTC or later belongs to the next calendar day', () => {
  assert.equal(sessionDay(1797807600), '2026-12-21'); // CME bar opened Sun 23:00 UTC = Monday's session
  assert.equal(sessionDay(1797580800), '2026-12-18'); // ICE session opened Fri 08:00 UTC
  assert.equal(sessionDay(null), null);
});

test('quoteDay: the session day, unless the last trade is older than that session (stale contract keeps its old date)', () => {
  assert.equal(quoteDay(1797810129, 1797811200), '2026-12-21'); // NZ01Y traded Sun 23:42 UTC in Monday's session
  assert.equal(quoteDay(1797607800, 1797811200), '2026-12-18'); // last trade Fri, session open Mon: keeps Fri
  assert.equal(quoteDay(undefined, 1797580800), '2026-12-18'); // no trade time: the session day
  assert.equal(quoteDay(1797607800, null), '2026-12-18');
  assert.equal(quoteDay(null, null), null);
});

test('fromScanner: close and date per symbol; rows without a close are misses', () => {
  const scan = { data: [
    { s: 'CBOT:ZQF2027', d: [95.83, 1797807600] },
    { s: 'CME:ESRZ2026', d: [97.305, 1797548400] },
    { s: 'CME:SR3Z2028', d: [null, null] },
  ] };
  assert.deepEqual(fromScanner(scan), {
    'CBOT:ZQF2027': { close: 95.83, date: '2026-12-21', via: 'scanner' },
    'CME:ESRZ2026': { close: 97.305, date: '2026-12-18', via: 'scanner' },
  });
});

test('fromQuotes: websocket quote fields; no price or no date = miss', () => {
  const got = {
    'ICEEUR:BOJH2027': { lp: 98.3625, open_time: 1797580800, regular_close_time: 1797494400 },
    'TVC:NZ01Y': { lp: 3.755, lp_time: 1797810129, open_time: 1797811200 },
    'ICEEUR:EMPZ2027': {},
    'OSE:TOA3MH2027': { lp: 98.33 },
  };
  assert.deepEqual(fromQuotes(got), {
    'ICEEUR:BOJH2027': { close: 98.3625, date: '2026-12-18', via: 'quote' },
    'TVC:NZ01Y': { close: 3.755, date: '2026-12-21', via: 'quote' },
  });
});

test('mergeNewer: the later trade wins, so a stale snapshot from one quote server never replaces a fresh one', () => {
  const fresh = { lp: 3.755, lp_time: 1797810129, open_time: 1797811200 }, stale = { lp: 3.75, lp_time: 1797563770, open_time: 1797552000 };
  assert.deepEqual(mergeNewer({ 'TVC:NZ01Y': stale }, { 'TVC:NZ01Y': fresh }), { 'TVC:NZ01Y': fresh });
  assert.deepEqual(mergeNewer({ 'TVC:NZ01Y': fresh }, { 'TVC:NZ01Y': stale }), { 'TVC:NZ01Y': fresh });
  assert.deepEqual(mergeNewer({ A: { lp: 1, open_time: 5 } }, {}), { A: { lp: 1, open_time: 5 } });
});
