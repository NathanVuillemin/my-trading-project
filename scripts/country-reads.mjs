// Refreshes dashboard/desk/data/country-reads.json ("The data says" on the Countries page) from TradingView's
// public economic-calendar feed (keyless, no login). No model, no tokens: replaces the "Refresh desk country
// reads" Claude task.
//
//   node scripts/country-reads.mjs            # update the file if a tracked series has a newer period
//   node scripts/country-reads.mjs --check    # print feed vs file for every series, write nothing
//   node scripts/country-reads.mjs --publish  # pull, update, commit only that file, push
//
// Rules (same as the old task): a theme is replaced only by a release of the same series with a non-null actual
// and a newer period than the file holds; revisions of the same period are ignored; consensus = the feed's
// forecast (null if none); `also` is dropped when a theme is replaced (it described the old print).

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'dashboard/desk/data/country-reads.json';
const COUNTRY = { USD: 'US', EUR: 'EU', GBP: 'GB', JPY: 'JP', CHF: 'CH', CAD: 'CA', AUD: 'AU', NZD: 'NZ' };

// Feed title (exact, after trimming) per currency and theme. Matches the `series` each theme tracks.
export const SERIES = {
  USD: { inflation: /^PCE Price Index YoY$/, growth: /^GDP Growth Rate QoQ (Adv|2nd Est|3rd Est|Final)$/, labour: /^Unemployment Rate$/ },
  EUR: { inflation: /^Inflation Rate YoY Flash$/, growth: /^GDP Growth Rate QoQ Flash$/, labour: /^Unemployment Rate$/ },
  GBP: { inflation: /^Inflation Rate YoY$/, growth: /^GDP Growth Rate QoQ Prel$/, labour: /^Unemployment Rate$/ },
  JPY: { inflation: /^Inflation Rate YoY$/, growth: /^GDP Growth Rate QoQ Prel$/, labour: /^Unemployment Rate$/ },
  CHF: { inflation: /^Inflation Rate YoY$/, growth: /^GDP Growth Rate QoQ Flash$/, labour: /^Unemployment Rate s\.a$/ },
  CAD: { inflation: /^Inflation Rate YoY$/, growth: /^GDP Growth Rate Annualized$/, labour: /^Unemployment Rate$/ },
  AUD: { inflation: /^Inflation Rate YoY$/, growth: /^GDP Growth Rate QoQ$/, labour: /^Unemployment Rate$/ },
  NZD: { inflation: /^Inflation Rate QoQ$/, growth: /^GDP Growth Rate QoQ$/, labour: /^Unemployment Rate$/ },
};
const US_ESTIMATE = { Adv: 'advance estimate', '2nd Est': 'second estimate', '3rd Est': 'third estimate', Final: 'third estimate' };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// "Oct 2026", "Oct. 2026", "Q3 2026" -> sortable month number; null if not understood.
export function periodKey(p) {
  const s = String(p || '').trim().toLowerCase().replace('.', '');
  let m = s.match(/^q([1-4])\s+(\d{4})$/);
  if (m) return Number(m[2]) * 12 + Number(m[1]) * 3 - 1;
  m = s.match(/^([a-z]{3})[a-z]*\s+(\d{4})$/);
  if (m && MONTHS.includes(m[1])) return Number(m[2]) * 12 + MONTHS.indexOf(m[1]);
  return null;
}
const cleanPeriod = (p) => String(p).trim().replace(/^([A-Za-z]{3})[A-Za-z]*\.?\s+/, '$1 ');

// Latest release with an actual for each tracked series: { CCY: { theme: event } }.
export function latestPrints(events) {
  const out = {};
  for (const [ccy, themes] of Object.entries(SERIES)) {
    out[ccy] = {};
    for (const [theme, re] of Object.entries(themes)) {
      const hits = events
        .filter((e) => e.country === COUNTRY[ccy] && e.actual != null && re.test(String(e.title).trim()) && periodKey(e.period) != null)
        .sort((a, b) => periodKey(a.period) - periodKey(b.period) || a.date.localeCompare(b.date));
      if (hits.length) out[ccy][theme] = hits.at(-1);
    }
  }
  return out;
}

// Pure: apply newer prints to the file object. Returns { file, changed: ['USD growth', ...] }.
export function applyPrints(file, prints, today) {
  const next = structuredClone(file), changed = [];
  for (const [ccy, themes] of Object.entries(prints)) {
    for (const [theme, e] of Object.entries(themes)) {
      const cur = next.currencies?.[ccy]?.[theme];
      if (!cur) continue;
      if (periodKey(e.period) <= (periodKey(cur.period) ?? -1)) continue;
      const entry = { series: cur.series, period: cleanPeriod(e.period), released: e.date.slice(0, 10), actual: e.actual, previous: e.previous ?? null, consensus: e.forecast ?? null };
      if (ccy === 'USD' && theme === 'growth') {
        const est = String(e.title).trim().match(/QoQ (.+)$/)?.[1];
        entry.series = `GDP QoQ annualised, ${entry.period.split(' ')[0]} ${US_ESTIMATE[est] || 'estimate'}`;
      }
      next.currencies[ccy][theme] = entry;
      changed.push(`${ccy} ${theme}`);
    }
  }
  if (changed.length) next.updated = today;
  return { file: next, changed };
}

// The feed caps how many events one call returns, so ask in 20-day slices.
async function fetchEvents(fromIso) {
  const all = new Map();
  for (let t = new Date(fromIso).getTime(), end = Date.now(); t < end; t += 20 * 86400e3) {
    const to = new Date(Math.min(t + 20 * 86400e3, end)).toISOString();
    const url = `https://economic-calendar.tradingview.com/events?from=${new Date(t).toISOString()}&to=${to}&countries=${Object.values(COUNTRY).join(',')}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Origin: 'https://www.tradingview.com' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`calendar HTTP ${res.status}`);
    const j = await res.json();
    if (j.status !== 'ok') throw new Error(`calendar status ${j.status}`);
    for (const e of j.result || []) all.set(e.id, e); // a slice with no events comes back without a result list
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!all.size) throw new Error('calendar returned no events at all');
  return [...all.values()];
}

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

async function main() {
  const argv = process.argv.slice(2);
  const publish = argv.includes('--publish'), check = argv.includes('--check');
  if (publish) git('pull', '--rebase', '--autostash', 'origin', 'main');
  const path = join(ROOT, FILE);
  const file = JSON.parse(readFileSync(path, 'utf8'));
  // Quarterly series print once a quarter: look back 120 days so a quiet stretch never loses one.
  const from = new Date(Date.now() - 120 * 86400e3).toISOString();
  const prints = latestPrints(await fetchEvents(from));
  if (check) {
    for (const [ccy, themes] of Object.entries(file.currencies)) for (const [theme, cur] of Object.entries(themes)) {
      const e = prints[ccy]?.[theme];
      const feed = e ? `${cleanPeriod(e.period)} ${e.actual} (prev ${e.previous}, cons ${e.forecast})` : 'NOT FOUND';
      const same = e && cleanPeriod(e.period) === cur.period && e.actual === cur.actual;
      console.log(`${same ? 'same ' : 'DIFF '} ${ccy} ${theme.padEnd(9)} file ${cur.period} ${cur.actual} | feed ${feed}`);
    }
    return;
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const { file: next, changed } = applyPrints(file, prints, today);
  if (!changed.length) { console.log('RESULT: no new prints'); return; }
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
  const lines = changed.map((k) => { const [c, t] = k.split(' '); const e = next.currencies[c][t]; return `${k} ${e.period}: ${e.actual} vs prev ${e.previous}, cons ${e.consensus ?? 'n/a'}`; });
  console.log(lines.join('\n'));
  if (!publish) return;
  git('commit', '-m', `Country reads: ${changed.join(', ')} (${today})`, '-m', 'Calendar feed pull, no model (scripts/country-reads.mjs).', '--', FILE);
  for (let i = 1; i <= 3; i++) {
    try { git('push', 'origin', 'main'); console.log(`RESULT: OK, pushed ${git('rev-parse', '--short', 'HEAD')}`); return; }
    catch (e) { if (i === 3) throw new Error(`push failed 3 times, commit left local: ${e.message}`); git('pull', '--rebase', '--autostash', 'origin', 'main'); }
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(`COUNTRY READS FAILED: ${e.message}`); process.exit(1); });
