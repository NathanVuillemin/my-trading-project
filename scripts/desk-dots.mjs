// Fed dot plot for the Trading Desk: finds the newest Summary of Economic Projections on the Fed's FOMC calendar
// page, reads its dot plot and projection medians, checks the medians against FRED, and merges the result into
// dashboard/desk/data/fed-dots.json (earlier SEPs are kept, newest first). Runs nightly in CI (whale-flow.yml).
// A failed fetch never fails the run: it is written to `problems` and the previous SEPs stay.
//
// Usage: node scripts/desk-dots.mjs   |   npm run dots
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseSep, latestSepLink, mergeSeps } from './lib/fed-dots.mjs';
import { fredCsv } from './lib/fred.mjs';

const OUT = new URL('../dashboard/desk/data/fed-dots.json', import.meta.url);
const CAL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Accept: 'text/html' };

async function get(url, ms = 30000) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

// Last value of a FRED series per observation year (scripts/lib/fred.mjs: API with FRED_API_KEY, else fredgraph.csv).
async function fredByYear(id) {
  const csv = await fredCsv(id);
  const out = {};
  for (const line of csv.trim().split('\n').slice(1)) {
    const [d, v] = line.split(',');
    if (d && v && v !== '.') out[d.slice(0, 4)] = Number(v);
  }
  return out;
}

const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const problems = [];
let sep = null, fred = null;
try {
  const link = latestSepLink(await get(CAL));
  if (!link) throw new Error('no SEP link on the FOMC calendar page');
  sep = parseSep(await get(link.url), link.date, link.url);
} catch (e) { problems.push(`SEP fetch: ${e.message}`); }
try {
  const [md, lr] = await Promise.all([fredByYear('FEDTARMD'), fredByYear('FEDTARMDLR')]);
  fred = { median: md, longRun: Object.values(lr).at(-1) ?? null };
} catch (e) { problems.push(`FRED fetch: ${e.message}`); }

const file = mergeSeps(previous, sep, fred, new Date().toISOString());
file.problems.unshift(...problems);
writeFileSync(OUT, `${JSON.stringify(file, null, 1)}\n`);
const s = file.seps[0];
console.log(`fed-dots: ${file.seps.length} SEP(s), newest ${s?.date ?? 'none'}${s ? `, 2027 median ${s.median['2027']}` : ''}${file.problems.length ? `; problems: ${file.problems.join(' | ')}` : ''}`);
