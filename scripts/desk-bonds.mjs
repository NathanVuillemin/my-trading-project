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
const YAHOO = { HYG: ['HYG'], JNK: ['JNK'], LQD: ['LQD'], BKLN: ['BKLN'], IEF: ['IEF'], VIX: ['^VIX'], ES: ['^GSPC'] };   // ES key = S&P 500 cash index on both sides: continuous futures roll and jump
const FRED = { US2Y: 'DGS2', US10Y: 'DGS10', REAL10Y: 'DFII10', BE10Y: 'T10YIE', HY: 'BAMLH0A0HYM2', CCC: 'BAMLH0A3HYC', BBB: 'BAMLC0A4CBBB', IG: 'BAMLC0A0CM' };
const CB = { DE10Y: ['EUR', '10Y'], GB10Y: ['GBP', '10Y'], JP10Y: ['JPY', '10Y'], JP30Y: ['JPY', '30Y'], CA10Y: ['CAD', '10Y'], AU10Y: ['AUD', '10Y'],
  DE2Y: ['EUR', '2Y'], GB2Y: ['GBP', '2Y'], JP2Y: ['JPY', '2Y'], CA2Y: ['CAD', '2Y'], AU2Y: ['AUD', '2Y'] };

// Yahoo's daily series includes the session still trading. Drop that bar when the run is before the session's end,
// so a mid-session price never enters history as a close (the Daily desk runs several times a day).
export function dropForming(map, meta, nowMs = Date.now()) {
  const reg = meta?.currentTradingPeriod?.regular;
  if (!reg?.end || nowMs >= reg.end * 1000) return map;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: meta.exchangeTimezoneName || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(reg.end * 1000));
  if (!map.has(day)) return map;
  const out = new Map(map); out.delete(day); return out;
}

async function fetchFree(key) {
  if (YAHOO[key]) {
    let last;
    for (const sym of YAHOO[key]) {
      try { const m = await yahooDaily(sym, '2y'); return { map: dropForming(m, m.meta), src: `yahoo:${sym}` }; } catch (e) { last = e; }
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

// A source that failed this run keeps its last good series from the previous file, with its old asOf, so the page
// shows those values dated and stale instead of "no data".
export function carryForward(fresh, prev) {
  const series = { ...fresh.series }, kept = [];
  for (const [k, v] of Object.entries(prev?.series || {})) if (!series[k]) { series[k] = v; kept.push(k); }
  const ordered = Object.fromEntries([...Object.keys(KEYS), ...Object.keys(series)].filter((k, i, a) => series[k] && a.indexOf(k) === i).map((k) => [k, series[k]]));
  return { ...fresh, series: ordered, kept };
}

async function main() {
  const tvDir = arg('tv');
  if (tvDir) { await tvMode(tvDir); return; }
  const snap = await freeSnapshot();
  if (has('json')) { console.log(JSON.stringify(snap, null, 2)); return; }
  if (!Object.keys(snap.series).length) throw new Error(`no series fetched, bonds.json left as it was: ${snap.errors.join('; ')}`);
  const out = carryForward(snap, readJson(join(DATA, 'bonds.json')));
  writeFileSync(join(DATA, 'bonds.json'), JSON.stringify(out) + '\n');
  console.log(`bonds.json: ${Object.keys(snap.series).length} series fresh${out.kept.length ? `, kept from last run: ${out.kept.join(', ')}` : ''}${out.errors.length ? `; errors: ${out.errors.join('; ')}` : ''}`);
}

// ---------- TradingView mode ----------
// Symbols the local task asks TradingView for, one mcp-tv-get-symbol-data-batch call (columns close, change_abs,
// update_mode) saved as quotes.json. TV_ONLY also get mcp-tv-get-ohlcv summary calls (count 6 and 22) saved as
// <KEY>-5.json and <KEY>-21.json: their 5-day and 1-month changes, since no free source has their history.
export const TV_SYMBOLS = {
  HYG: 'AMEX:HYG', JNK: 'AMEX:JNK', LQD: 'AMEX:LQD', BKLN: 'AMEX:BKLN', IEF: 'NASDAQ:IEF', VIX: 'CBOE:VIX', ES: 'SP:SPX',
  US2Y: 'TVC:US02Y', US10Y: 'TVC:US10Y',
  DE10Y: 'TVC:DE10Y', GB10Y: 'TVC:GB10Y', JP10Y: 'TVC:JP10Y', JP30Y: 'TVC:JP30Y', CA10Y: 'TVC:CA10Y', AU10Y: 'TVC:AU10Y',
  NZ10Y: 'TVC:NZ10Y', CH10Y: 'TVC:CH10Y', FR10Y: 'TVC:FR10Y', IT10Y: 'TVC:IT10Y',
  DE2Y: 'TVC:DE02Y', GB2Y: 'TVC:GB02Y', JP2Y: 'TVC:JP02Y', CA2Y: 'TVC:CA02Y', AU2Y: 'TVC:AU02Y',
};
export const TV_ONLY = ['FR10Y', 'IT10Y', 'NZ10Y', 'CH10Y'];
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

// Which session a quote belongs to. North American cash markets (US funds, the S&P, Canada bonds) open 09:30 and close
// 16:00 New York: before the open TradingView shows the previous session's close. VIX is computed from 03:15 to 16:15
// (TradingView's VIX bar opens 08:15 UTC). Everything else (Treasuries round the clock, Europe and Asia-Pacific bonds)
// is dated by the run day.
const NA_SESSION = /^(AMEX|NASDAQ|NYSE|SP|CBOE):|^TVC:CA\d/;
const NA_HOURS = (symbol) => (symbol === 'CBOE:VIX' ? [3 * 60 + 15, 16 * 60 + 15] : [9 * 60 + 30, 16 * 60]);
function nyParts(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { ymd: `${p.year}-${p.month}-${p.day}`, mins: Number(p.hour) * 60 + Number(p.minute), weekend: p.weekday === 'Sat' || p.weekday === 'Sun' };
}
function prevWeekday(ymd) {
  const d = new Date(`${ymd}T12:00:00Z`);
  do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}
export function quoteSession(symbol, now) {
  if (!NA_SESSION.test(symbol)) return { date: now.toISOString().slice(0, 10), live: true };
  const ny = nyParts(now), [open, close] = NA_HOURS(symbol);
  if (ny.weekend || ny.mins < open) return { date: prevWeekday(ny.ymd), live: false };
  return { date: ny.ymd, live: ny.mins < close };
}

export function parseTv(dir, prev, now = new Date()) {
  const time = now.toISOString(), date = time.slice(0, 10);
  const data = readJson(join(dir, 'quotes.json'))?.data || {}, quotes = {}, missing = [];
  for (const [k, sym] of Object.entries(TV_SYMBOLS)) {
    const q = data[sym];
    if (!q || q.close == null || !Number.isFinite(q.close)) { missing.push(k); continue; }
    const ses = quoteSession(sym, now);
    quotes[k] = { value: r4(q.close), prevClose: r4(q.close - (q.change_abs || 0)), date: ses.date, live: ses.live, time, symbol: sym, mode: q.update_mode || null };
  }
  const changes = {};
  for (const k of TV_ONLY) {
    const s5 = readJson(join(dir, `${k}-5.json`))?.summary, s21 = readJson(join(dir, `${k}-21.json`))?.summary;
    if (!s5 && !s21) continue;
    const last = (s21 || s5).last_t;
    // net_change = last close minus the first bar's open: about the change over 5 / 21 sessions.
    changes[k] = { c5: s5 ? r2(s5.net_change * 100) : null, c21: s21 ? r2(s21.net_change * 100) : null, asOf: last ? new Date(last * 1000).toISOString().slice(0, 10) : date };
  }
  const roll = (series, a, b) => {
    const kept = (series || []).filter(([d]) => d !== date);
    if (quotes[a] && quotes[b]) kept.push([date, r1((quotes[a].value - quotes[b].value) * 100)]);
    return kept.slice(-260);
  };
  const derived = { ITDE: roll(prev?.derived?.ITDE, 'IT10Y', 'DE10Y'), FRDE: roll(prev?.derived?.FRDE, 'FR10Y', 'DE10Y') };
  return { asOf: time, quotes, changes, derived, missing };
}

async function tvMode(dir) {
  const file = join(DATA, 'bonds-tv.json');
  const out = parseTv(dir, readJson(file));
  if (!Object.keys(out.quotes).length) throw new Error(`no TradingView quotes in ${dir}`);
  writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
  console.log(`bonds-tv.json: ${Object.keys(out.quotes).length} quotes${out.missing.length ? `; missing: ${out.missing.join(', ')}` : ''}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
