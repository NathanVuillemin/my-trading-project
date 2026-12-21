// Fetches the rate-futures prices for Rates Pricing from TradingView with no login and no model, writes the raw
// quotes file the old Claude task wrote from the TradingView MCP, and builds pricing.json / pricing-history.json.
// Replaces the "Desk pricing pull" Claude task (scripts/pricing-pull.md stays as the manual fallback).
//
//   node scripts/pricing-scan.mjs              # fetch, write data/pricing-raw/<date>.json, build
//   node scripts/pricing-scan.mjs --no-build   # fetch and write the raw file only
//   node scripts/pricing-scan.mjs --publish    # pull, build, commit only the two pricing files, push (scheduled run)
//
// Two keyless TradingView sources:
//   - scanner.tradingview.com: the monthly/quarterly contracts (Fed funds, SOFR, ESTR, SONIA, SARON, CORRA, ASX).
//   - the public quote websocket (the one tradingview.com charts use when logged out, delayed quotes): the
//     meeting-dated ICE contracts (ECB/MPC/BoJ), OSE TONA and TVC:NZ01Y, which the scanner does not carry, plus any
//     scanner miss.
// Dates are session days: a daily bar (session) that opened at 12:00 UTC or later is the next calendar day
// (CME Globex and TVC:NZ01Y open the evening before). A contract whose last trade is older keeps that older date.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_URL = 'https://scanner.tradingview.com/global/scan';
const WS_URL = 'wss://data.tradingview.com/socket.io/websocket?from=chart';
const MIN_QUOTES = 50; // of ~100 symbols; fewer means a source is down, so nothing is written

export const utcDay = (sec) => (sec == null ? null : new Date(sec * 1000).toISOString().slice(0, 10));
export const sessionDay = (sec) => (sec == null ? null : utcDay(sec + (new Date(sec * 1000).getUTCHours() >= 12 ? 86400 : 0)));
const nextDay = (day) => utcDay(Date.parse(`${day}T00:00:00Z`) / 1000 + 86400);

// Session day of the quote; a last trade older than that session keeps its own (session) date.
export function quoteDay(lastTrade, sessionOpen) {
  const s = sessionDay(sessionOpen), t = utcDay(lastTrade);
  if (!t) return s;
  if (!s) return t;
  return s >= t && s <= nextDay(t) ? s : t;
}

// Scanner columns: [close, time (open of the newest daily bar)].
export function fromScanner(scan) {
  const out = {};
  for (const r of scan?.data || []) {
    const [close, time] = r.d || [];
    const date = sessionDay(time);
    if (Number.isFinite(close) && date) out[r.s] = { close, date, via: 'scanner' };
  }
  return out;
}

// Websocket quote fields per symbol: lp (last price), lp_time (last trade), open_time (current or last session open).
export function fromQuotes(got) {
  const out = {};
  for (const [s, v] of Object.entries(got || {})) {
    const date = quoteDay(v.lp_time, v.open_time);
    if (Number.isFinite(v.lp) && date) out[s] = { close: v.lp, date, via: 'quote' };
  }
  return out;
}

// Two quote fetches of the same symbols, merged: per symbol the quote with the later trade (or session) wins.
// The public quote servers now and then answer with the previous session's snapshot.
export function mergeNewer(a = {}, b = {}) {
  const t = (v) => v?.lp_time ?? v?.open_time ?? -Infinity;
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((s) => [s, t(b[s]) > t(a[s]) ? b[s] : a[s]]));
}

async function fetchScanner(symbols) {
  const res = await fetch(SCAN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
    body: JSON.stringify({ symbols: { tickers: symbols }, columns: ['close', 'time'] }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`scanner HTTP ${res.status}`);
  return res.json();
}

// One quote session, all symbols at once; resolves when every symbol has answered or after `ms`.
function fetchQuotes(symbols, ms = 15000) {
  return new Promise((done) => {
    const got = {}, answered = new Set();
    const ws = new WebSocket(WS_URL, { headers: { Origin: 'https://www.tradingview.com' } });
    const frame = (m) => `~m~${m.length}~m~${m}`;
    const send = (m, p) => ws.send(frame(JSON.stringify({ m, p })));
    const qs = `qs_${Math.random().toString(36).slice(2, 12)}`;
    const finish = () => { clearTimeout(timer); try { ws.close(); } catch { /* already closed */ } done(got); };
    const timer = setTimeout(finish, ms);
    ws.onerror = finish;
    ws.onmessage = (ev) => {
      for (const part of String(ev.data).split(/~m~\d+~m~/).filter(Boolean)) {
        if (part.startsWith('~h~')) { ws.send(frame(part)); continue; } // heartbeat echo
        let j; try { j = JSON.parse(part); } catch { continue; }
        if (j.session_id) {
          send('set_auth_token', ['unauthorized_user_token']);
          send('quote_create_session', [qs]);
          send('quote_set_fields', [qs, 'lp', 'lp_time', 'open_time']);
          send('quote_add_symbols', [qs, ...symbols]);
        } else if (j.m === 'qsd') {
          const { n, s, v } = j.p[1];
          if (s === 'ok') got[n] = { ...got[n], ...v };
          if (s === 'error' || (got[n]?.lp != null && 'open_time' in got[n])) answered.add(n);
          if (answered.size >= symbols.length) finish();
        }
      }
    };
  });
}

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const FILES = ['dashboard/desk/data/pricing.json', 'dashboard/desk/data/pricing-history.json'];

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--publish')) git('pull', '--rebase', '--autostash', 'origin', 'main');
  const { date, batch, ohlcv } = JSON.parse(execFileSync('node', [join(ROOT, 'scripts', 'desk-pricing.mjs'), '--symbols'], { cwd: ROOT, encoding: 'utf8' }));
  const quotes = fromScanner(await fetchScanner(batch));
  const rest = [...batch, ...ohlcv].filter((s) => !quotes[s]);
  const [q1, q2] = await Promise.all([fetchQuotes(rest), fetchQuotes(rest)]);
  Object.assign(quotes, fromQuotes(mergeNewer(q1, q2)));
  const all = [...batch, ...ohlcv], misses = all.filter((s) => !quotes[s]);
  console.log(`quotes: ${Object.keys(quotes).length} of ${all.length} (scanner ${Object.values(quotes).filter((q) => q.via === 'scanner').length}); misses: ${misses.join(' ') || 'none'}`);
  if (Object.keys(quotes).length < MIN_QUOTES) throw new Error(`only ${Object.keys(quotes).length} quotes; nothing written`);

  const raw = join(ROOT, 'data', 'pricing-raw', `${date}.json`);
  mkdirSync(dirname(raw), { recursive: true });
  writeFileSync(raw, JSON.stringify({ retrievedAt: new Date().toISOString(), quotes }, null, 1));
  if (argv.includes('--no-build')) return;
  const out = execFileSync('node', [join(ROOT, 'scripts', 'desk-pricing.mjs'), '--build', raw], { cwd: ROOT, encoding: 'utf8' });
  process.stdout.write(out);
  const problems = (out.match(/PROBLEM/g) || []).length;
  if (problems > 2) throw new Error(`${problems} currencies printed PROBLEM; built files left uncommitted`);
  if (argv.includes('--publish')) publish(date);
}

// Commit only the two pricing files and push to main; on a rejected push, rebase and retry (3 tries).
function publish(date) {
  if (!git('status', '--porcelain', '--', ...FILES)) { console.log('RESULT: no change to publish'); return; }
  git('commit', '-m', `Pricing snapshot ${date}`, '-m', 'Keyless TradingView pull, no model (scripts/pricing-scan.mjs).', '--', ...FILES);
  for (let i = 1; i <= 3; i++) {
    try { git('push', 'origin', 'main'); console.log(`RESULT: OK, pushed ${git('rev-parse', '--short', 'HEAD')}`); return; }
    catch (e) { if (i === 3) throw new Error(`push failed 3 times, commit left local: ${e.message}`); git('pull', '--rebase', '--autostash', 'origin', 'main'); }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(`PRICING SCAN FAILED: ${e.message}`); process.exit(1); });
