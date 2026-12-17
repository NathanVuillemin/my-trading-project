// Fetches the Bonds & Credit TradingView quotes from TradingView's public scanner (keyless, no login) and saves
// them in the same files the old Claude task saved from the TradingView MCP, then builds bonds-tv.json.
// No model, no tokens: replaces the "Desk bonds from TradingView" Claude task.
//
//   node scripts/bonds-tv-scan.mjs              # fetch, save to $TEMP/desk-bonds-tv, run desk-bonds.mjs --tv
//   node scripts/bonds-tv-scan.mjs --dir <dir>  # save somewhere else
//   node scripts/bonds-tv-scan.mjs --no-build   # fetch and save only
//   node scripts/bonds-tv-scan.mjs --publish    # pull, build, commit only bonds-tv.json, push (scheduled run)
//
// 5-day and 1-month changes for the TradingView-only 10Ys come from the scanner's Perf.W and Perf.1M
// (percent change over one week / one month), turned back into an absolute change in yield points:
// change = close - close / (1 + perf/100). The MCP path used the first open of the last 6 / 22 daily bars,
// so the two can differ by a session at the edges; both are "about a week" and "about a month".

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { TV_SYMBOLS, TV_ONLY } from './desk-bonds.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_URL = 'https://scanner.tradingview.com/global/scan';
const COLUMNS = ['close', 'change_abs', 'update_mode', 'Perf.W', 'Perf.1M'];

// Pure: scanner response -> { quotes, changes } in the MCP file shapes desk-bonds.mjs parses.
export function toMcpFiles(scan, now = new Date()) {
  const rows = Object.fromEntries((scan?.data || []).map((r) => [r.s, r.d]));
  const data = {};
  for (const sym of Object.values(TV_SYMBOLS)) {
    const d = rows[sym];
    if (!d || d[0] == null) continue;
    data[sym] = { close: d[0], change_abs: d[1], update_mode: d[2] };
  }
  const lastT = Math.floor(now.getTime() / 1000);
  const back = (close, pct) => (pct == null || close == null ? null : close - close / (1 + pct / 100));
  const changes = {};
  for (const k of TV_ONLY) {
    const d = rows[TV_SYMBOLS[k]];
    if (!d || d[0] == null) continue;
    const w = back(d[0], d[3]), m = back(d[0], d[4]);
    changes[k] = {
      5: w == null ? null : { summary: { net_change: w, last_t: lastT }, source: 'scanner Perf.W' },
      21: m == null ? null : { summary: { net_change: m, last_t: lastT }, source: 'scanner Perf.1M' },
    };
  }
  return { quotes: { count: Object.keys(data).length, data }, changes };
}

async function fetchScan() {
  const res = await fetch(SCAN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ symbols: { tickers: Object.values(TV_SYMBOLS) }, columns: COLUMNS }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`scanner HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--dir');
  const dir = i >= 0 ? argv[i + 1] : join(tmpdir(), 'desk-bonds-tv');
  if (!dir || dir.startsWith('--')) throw new Error('--dir needs a folder');
  const { quotes, changes } = toMcpFiles(await fetchScan());
  if (quotes.count < 20) throw new Error(`only ${quotes.count} of ${Object.keys(TV_SYMBOLS).length} quotes from the scanner; nothing written`);
  rmSync(dir, { recursive: true, force: true }); // only after a good fetch, so a failed run keeps the last files
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'quotes.json'), JSON.stringify(quotes));
  for (const [k, c] of Object.entries(changes)) {
    if (c[5]) writeFileSync(join(dir, `${k}-5.json`), JSON.stringify(c[5]));
    if (c[21]) writeFileSync(join(dir, `${k}-21.json`), JSON.stringify(c[21]));
  }
  console.log(`scanner: ${quotes.count} quotes, changes for ${Object.keys(changes).join(', ') || 'none'} -> ${dir}`);
  if (argv.includes('--no-build')) return;
  if (argv.includes('--publish')) git('pull', '--rebase', '--autostash', 'origin', 'main');
  execFileSync('node', [join(ROOT, 'scripts', 'desk-bonds.mjs'), '--tv', dir], { cwd: ROOT, stdio: 'inherit' });
  if (argv.includes('--publish')) publish();
}

const FILE = 'dashboard/desk/data/bonds-tv.json';
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

// Commit only bonds-tv.json and push to main; on a rejected push, rebase and retry (3 tries).
function publish() {
  if (!git('status', '--porcelain', '--', FILE)) { console.log('RESULT: no change to publish'); return; }
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).slice(0, 16);
  git('commit', '-m', `Bonds from TradingView (${stamp})`, '-m', 'Scanner pull, no model (scripts/bonds-tv-scan.mjs).', '--', FILE);
  for (let i = 1; i <= 3; i++) {
    try { git('push', 'origin', 'main'); console.log(`RESULT: OK, pushed ${git('rev-parse', '--short', 'HEAD')}`); return; }
    catch (e) { if (i === 3) throw new Error(`push failed 3 times, commit left local: ${e.message}`); git('pull', '--rebase', '--autostash', 'origin', 'main'); }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(`BONDS SCAN FAILED: ${e.message}`); process.exit(1); });
