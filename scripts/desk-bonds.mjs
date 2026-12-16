#!/usr/bin/env node
// desk-bonds.mjs: data for the desk's Bonds & Credit page (Alfie Kerswell's credit and rates reads, Tier 1).
//
// Two modes, one output shape per mode:
//   node scripts/desk-bonds.mjs [--json]        free sources (Yahoo, FRED + Treasury fast source, central banks):
//                                               close history per series -> dashboard/desk/data/bonds.json (CI).
//   node scripts/desk-bonds.mjs --tv <dir>      TradingView latest values saved by the local Claude task
//                                               -> dashboard/desk/data/bonds-tv.json.
// The page merges the two per series (newer wins) and computes everything with assets/bonds-logic.js.
// Only TradingView's latest values and the derived IT-DE / FR-DE series are committed, never its OHLCV history.

import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { yahooDaily, fred, cbYield, SRC } from './lib/corr-sources.mjs';

const require = createRequire(import.meta.url);
const { KEYS } = require('../dashboard/desk/assets/bonds-logic.js');
const __dir = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dir, '..', 'dashboard', 'desk', 'data');
const has = (f) => process.argv.includes(`--${f}`);
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? null : process.argv[i + 1]; };
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// ---------- free sources ----------
const LONG = new Set(['US10Y', 'US2Y', 'REAL10Y', 'BE10Y', 'HY', 'CCC', 'BBB', 'IG']);   // 300 closes (1y percentile, borrowing rate)
const YAHOO = { HYG: ['HYG'], JNK: ['JNK'], LQD: ['LQD'], BKLN: ['BKLN'], IEF: ['IEF'], VIX: ['^VIX'], ES: ['ES=F', '^GSPC'] };
const FRED = { US2Y: 'DGS2', US10Y: 'DGS10', REAL10Y: 'DFII10', BE10Y: 'T10YIE', HY: 'BAMLH0A0HYM2', CCC: 'BAMLH0A3HYC', BBB: 'BAMLC0A4CBBB', IG: 'BAMLC0A0CM' };
const CB = { DE10Y: ['EUR', '10Y'], GB10Y: ['GBP', '10Y'], JP10Y: ['JPY', '10Y'], JP30Y: ['JPY', '30Y'], CA10Y: ['CAD', '10Y'], AU10Y: ['AUD', '10Y'],
  DE2Y: ['EUR', '2Y'], GB2Y: ['GBP', '2Y'], JP2Y: ['JPY', '2Y'], CA2Y: ['CAD', '2Y'], AU2Y: ['AUD', '2Y'] };

async function fetchFree(key) {
  if (YAHOO[key]) {
    let last;
    for (const sym of YAHOO[key]) {
      try { return { map: await yahooDaily(sym, '2y'), src: `yahoo:${sym}` }; } catch (e) { last = e; }
    }
    throw last;
  }
  if (FRED[key]) { const map = await fred(FRED[key], 2); return { map, src: SRC[FRED[key]] || `fred:${FRED[key]}` }; }
  if (CB[key]) { const [ccy, tenor] = CB[key]; return { map: await cbYield(ccy, tenor), src: `cb:${ccy}` }; }
  throw new Error(`${key}: no free source`);
}

async function freeSnapshot() {
  const keys = [...Object.keys(YAHOO), ...Object.keys(FRED), ...Object.keys(CB)], series = {}, errors = [];
  await Promise.all(keys.map(async (k) => {
    try {
      const { map, src } = await fetchFree(k);
      const closes = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(LONG.has(k) ? -300 : -90).map(([d, v]) => [d, r4(v)]);
      if (!closes.length) throw new Error('empty');
      series[k] = { src, asOf: closes[closes.length - 1][0], closes };
    } catch (e) { errors.push(`${k}: ${e.message}`); }
  }));
  const ordered = Object.fromEntries(Object.keys(KEYS).filter((k) => series[k]).map((k) => [k, series[k]]));
  return { asOf: new Date().toISOString().slice(0, 10), generatedAt: new Date().toISOString(), series: ordered, errors: errors.sort() };
}

async function main() {
  const tvDir = arg('tv');
  if (tvDir) { await tvMode(tvDir); return; }
  const out = await freeSnapshot();
  if (has('json')) { console.log(JSON.stringify(out, null, 2)); return; }
  writeFileSync(join(DATA, 'bonds.json'), JSON.stringify(out) + '\n');
  console.log(`bonds.json: ${Object.keys(out.series).length} series${out.errors.length ? `; errors: ${out.errors.join('; ')}` : ''}`);
}

// ---------- TradingView mode (Task 4) ----------
async function tvMode() { throw new Error('--tv not implemented yet'); }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
