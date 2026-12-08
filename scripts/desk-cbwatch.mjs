#!/usr/bin/env node
// desk-cbwatch.mjs: the Central Bank Watch feed for the Trading Desk. Writes dashboard/desk/data/cbwatch.json.
//
// What it collects, keyless, from the banks' own feeds (sources and parsing in scripts/lib/cb-watch.mjs):
//   statements, minutes, reports, press conferences, speeches, interviews and testimony of the Fed, ECB, BoE, BoJ,
//   BoC, RBA, RBNZ and SNB, plus the BIS central bankers' speeches feed (Reserve Bank presidents, euro-area governors,
//   speech texts). Upcoming: Fed speeches from the Board's calendar and any feed item dated in the future (BoC lists
//   its next press conference). Payments, supervision and stability talks are kept with mp: false (out of the gauges).
// For each new entry it reads the page once and drafts a tone by counting policy phrases, with the sentence that
// leans most as the key quote (`toneBy: "words"`). That is a draft. Claude can redraft on request (`--pending`,
// then `--apply`, `toneBy: "claude"`), and Nathan confirms or changes it on the page (saved apart, in
// data/cb-tones.json, which this script never touches). Nobody's draft forms his bias.
//
// Usage:
//   node scripts/desk-cbwatch.mjs [--out path] [--max-pages 40]   collect (daily in CI)
//   node scripts/desk-cbwatch.mjs --pending [--days 21]           list recent entries without a Claude or Nathan tone
//   node scripts/desk-cbwatch.mjs --apply inbox/cb-tones-claude.json   merge [{id, tone, quote}] as Claude's drafts

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCES, FED_CALENDAR, parseFeed, toEntries, dedupe, toneDraft, pageText, findMember, voterOf, fedUpcoming, isMonetary, entryId, parseBojTable, SCHEDULES, toUpcoming } from './lib/cb-watch.mjs';

const __dir = dirname(fileURLToPath(import.meta.url));
const DATA = join(__dir, '..', 'dashboard', 'desk', 'data');
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? d : process.argv[i + 1]; };
const has = (n) => process.argv.includes(`--${n}`);
const OUT = arg('out', join(DATA, 'cbwatch.json'));
const MAX_PAGES = +arg('max-pages', 40);
const KEEP_DAYS = 200;
const UA = { 'User-Agent': 'Mozilla/5.0 (my-trading-project desk; central bank watch)' };
const TONES = ['hawkish', 'dovish', 'neutral'];

const readJson = (p, d = null) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, tries = 2) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) { err = e; await sleep(1500); }
  }
  throw err;
}

const prev = readJson(OUT, { entries: [] });

// ---------- --pending / --apply: Claude's tone drafts ----------
if (has('pending')) {
  const since = daysAgo(+arg('days', 21));
  const rows = prev.entries.filter((e) => e.date >= since && !['claude', 'me'].includes(e.toneBy));
  for (const e of rows) console.log(JSON.stringify({ id: e.id, ccy: e.ccy, date: e.date, kind: e.kind, speaker: e.speaker, voter: e.voter, title: e.title, url: e.url, draft: e.tone, quote: e.quote }));
  console.error(`${rows.length} entries since ${since} without a Claude or Nathan tone. Write [{id, tone, quote, note?, facts?}] and run --apply <file>.`);
  process.exit(0);
}
if (has('apply')) {
  const file = arg('apply');
  const list = JSON.parse(readFileSync(file, 'utf8'));
  let n = 0;
  // An item: {id, tone, quote, note?, facts?} for an entry already in the file, or a whole new entry {ccy, date, kind,
  // title, speaker, voter, url, tone, quote, note?, facts?} for something no feed carries (e.g. an RBNZ decision read
  // in a browser). facts (decisions mostly): {rate, move, vote, guidance, priority, changed}.
  for (const x of list) {
    if (!TONES.includes(x.tone)) { console.error(`skip ${x.id || x.url}: tone must be one of ${TONES.join('/')}`); continue; }
    let e = prev.entries.find((y) => y.id === (x.id || entryId(x.url)));
    if (!e) {
      if (!x.url || !x.ccy || !/^\d{4}-\d{2}-\d{2}$/.test(x.date || '') || !x.kind || !x.title) { console.error(`skip ${x.id || x.url}: not in the file, and a new entry needs ccy, date, kind, title, url`); continue; }
      e = { id: entryId(x.url), ccy: x.ccy, date: x.date, kind: x.kind, title: x.title, speaker: x.speaker || null, role: x.role || null, voter: x.voter ?? null, url: x.url, src: 'claude', summary: null };
      e.mp = isMonetary(e);
      prev.entries.push(e);
      prev.entries.sort((a, b) => (a.date < b.date ? 1 : -1));
    }
    Object.assign(e, { tone: x.tone, toneBy: 'claude', quote: x.quote || e.quote, toneNote: x.note || null, ...(x.facts ? { facts: x.facts } : {}) }); n++;
  }
  writeFileSync(OUT, JSON.stringify(prev, null, 1) + '\n');
  console.log(`applied ${n} Claude tone drafts to ${OUT}`);
  process.exit(0);
}

// ---------- collect ----------
const banks = readJson(join(DATA, 'cb-banks.json')).banks;
const warns = [], sources = {};
let fresh = [];
for (const src of SOURCES) {
  try {
    const url = src.url.replace('{year}', today.slice(0, 4));
    const items = src.parse === 'bojTable' ? parseBojTable(await get(url)) : parseFeed(await get(url));
    const es = toEntries(src, items, banks);
    sources[src.key] = { url: src.url, ok: true, items: items.length, kept: es.length };
    fresh.push(...es);
  } catch (e) {
    sources[src.key] = { url: src.url, ok: false, error: e.message };
    warns.push(`${src.key}: ${e.message}`);
  }
}

// Merge: keep what we already read (tone, quote, Claude's drafts); new entries get read once.
const byId = new Map(prev.entries.map((e) => [e.id, e]));
fresh = dedupe(fresh).map((e) => {
  const old = byId.get(e.id);
  return old ? { ...e, ...pick(old, ['tone', 'toneBy', 'hawk', 'dove', 'quote', 'toneNote', 'facts', 'speaker', 'role', 'voter', 'read']) } : e;
});
function pick(o, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined && o[k] !== null) r[k] = o[k]; return r; }
// A feed item dated after today is an announcement of something to come (BoC lists its next press conference).
const ahead = fresh.filter((e) => e.date > today);
fresh = fresh.filter((e) => e.date <= today);
const freshIds = new Set(fresh.map((e) => e.id));
const since = daysAgo(KEEP_DAYS);
const entries = [...fresh, ...prev.entries.filter((e) => !freshIds.has(e.id) && e.date <= today)].filter((e) => e.date >= since)
  .map((e) => (e.mp === undefined ? { ...e, mp: isMonetary(e) } : e))
  .sort((a, b) => (a.date === b.date ? (a.ccy < b.ccy ? -1 : 1) : a.date < b.date ? 1 : -1));

// Read new pages, newest first, and draft tone + quote. PDFs and pages that block scripts use the feed's summary.
let pages = 0;
for (const e of entries) {
  if (e.toneBy) continue;
  let text = e.summary || '', read = 'summary';
  const canRead = !/\.pdf($|\?)/i.test(e.url) && !/rbnz\.govt\.nz/.test(e.url);
  if (canRead && pages < MAX_PAGES) {
    pages++;
    try { const t = pageText(await get(e.url, 1)); if (t.length > text.length) { text = t; read = 'page'; } } catch (err) { warns.push(`page ${e.src} ${e.date}: ${err.message}`); }
    await sleep(500);
  } else if (canRead) continue;   // over this run's budget: read next run
  if (!e.speaker || e.voter == null) {
    const bank = banks[e.ccy], m = findMember(bank, text.slice(0, 4000));
    if (m && !e.speaker) { e.speaker = m.name; e.role = m.role; }
    if (m && e.voter == null) e.voter = voterOf(bank, m, e.role || '', e.date.slice(0, 4), e.speaker);
  }
  const d = toneDraft(`${e.title}. ${text}`, +e.date.slice(0, 4) - 1);
  Object.assign(e, { tone: d.tone, hawk: d.hawk, dove: d.dove, quote: d.quote, toneBy: 'words', read });
}

let upcoming = [];
try { upcoming = fedUpcoming(JSON.parse((await get(FED_CALENDAR)).replace(/^\uFEFF/, '')), today, 21, banks); sources.fed_calendar = { url: FED_CALENDAR, ok: true, items: upcoming.length }; }
catch (e) { sources.fed_calendar = { url: FED_CALENDAR, ok: false, error: e.message }; warns.push(`fed_calendar: ${e.message}`); upcoming = (prev.upcoming || []).filter((u) => u.date >= today && u.ccy === 'USD'); }
// The banks' own event calendars: speeches, hearings, minutes and decision days still ahead.
for (const sc of SCHEDULES) {
  try { const u = toUpcoming(sc, parseFeed(await get(sc.url)), banks, today); upcoming.push(...u); sources[sc.key] = { url: sc.url, ok: true, items: u.length }; }
  catch (e) { sources[sc.key] = { url: sc.url, ok: false, error: e.message }; warns.push(`${sc.key}: ${e.message}`); upcoming.push(...(prev.upcoming || []).filter((u) => u.src === sc.key && u.date >= today)); }
}
upcoming.push(...ahead.map((e) => ({ ccy: e.ccy, date: e.date, time: null, kind: e.kind, title: e.title, speaker: e.speaker, voter: e.voter, url: e.url })));
upcoming.sort((a, b) => (a.date < b.date ? -1 : 1));
// Decision days the calendars carry, per currency (the page adds the hand list in cb-banks.json).
const meetings = {};
for (const u of upcoming.filter((x) => x.kind === 'meeting' && x.ccy !== 'USD')) (meetings[u.ccy] ||= []).includes(u.date) || meetings[u.ccy].push(u.date);
const upcomingShown = upcoming.filter((u) => u.date <= new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10));

const out = {
  note: 'Central-bank communication for the eight majors, newest first. Written by scripts/desk-cbwatch.mjs (daily in CI). tone/quote are drafts: toneBy "words" = phrase count by the script, "claude" = Claude on request. Nathan\'s own tone is kept in cb-tones.json and wins on the page.',
  generatedAt: new Date().toISOString(), sources, entries, upcoming: upcomingShown, meetings, warns,
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const per = Object.fromEntries(Object.keys(banks).map((c) => [c, entries.filter((e) => e.ccy === c).length]));
console.log(`cbwatch: ${entries.length} entries ${JSON.stringify(per)}, ${pages} pages read, ${upcoming.length} upcoming, ${warns.length} warnings`);
for (const w of warns.slice(0, 12)) console.log('  warn', w);
