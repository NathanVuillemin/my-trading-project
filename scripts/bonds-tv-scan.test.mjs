// node --test scripts/bonds-tv-scan.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMcpFiles } from './bonds-tv-scan.mjs';
import { parseTv } from './desk-bonds.mjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const scan = {
  data: [
    { s: 'AMEX:HYG', d: [76.08, 0.01, 'delayed_streaming_900', -0.2, -1.0] },
    { s: 'TVC:FR10Y', d: [4.5, 0.01, 'streaming', 1.0, -10.0] },
    { s: 'TVC:DE10Y', d: [3.0, 0.0, 'streaming', 0, 0] },
    { s: 'TVC:IT10Y', d: [null, null, null, null, null] },
  ],
};

test('quotes keep close, change_abs and update_mode in the MCP batch shape', () => {
  const { quotes } = toMcpFiles(scan);
  assert.equal(quotes.count, 3);
  assert.deepEqual(quotes.data['AMEX:HYG'], { close: 76.08, change_abs: 0.01, update_mode: 'delayed_streaming_900' });
  assert.equal(quotes.data['TVC:IT10Y'], undefined);
});

test('Perf.W / Perf.1M turn back into absolute yield changes', () => {
  const { changes } = toMcpFiles(scan);
  // +1% over the week at 4.5: 4.5 - 4.5/1.01
  assert.ok(Math.abs(changes.FR10Y[5].summary.net_change - (4.5 - 4.5 / 1.01)) < 1e-12);
  assert.ok(Math.abs(changes.FR10Y[21].summary.net_change - (4.5 - 4.5 / 0.9)) < 1e-12);
  assert.equal(changes.IT10Y, undefined);
});

test('desk-bonds parseTv reads the saved files unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bonds-scan-'));
  const { quotes, changes } = toMcpFiles(scan, new Date('2026-12-17T10:00:00Z'));
  writeFileSync(join(dir, 'quotes.json'), JSON.stringify(quotes));
  writeFileSync(join(dir, 'FR10Y-5.json'), JSON.stringify(changes.FR10Y[5]));
  writeFileSync(join(dir, 'FR10Y-21.json'), JSON.stringify(changes.FR10Y[21]));
  const out = parseTv(dir, null, new Date('2026-12-17T10:00:00Z'));
  assert.equal(out.quotes.FR10Y.value, 4.5);
  assert.equal(out.changes.FR10Y.c5, Math.round((4.5 - 4.5 / 1.01) * 100 * 100) / 100);
  assert.equal(out.changes.FR10Y.asOf, '2026-12-17');
  assert.deepEqual(out.derived.FRDE, [['2026-12-17', 150]]);
});
