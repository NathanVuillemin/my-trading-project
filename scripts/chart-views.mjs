// Turns analyst chart views (git-ignored inbox/substack/chart-views.json) into the text the
// "Analyst Views" TradingView indicator reads: one line per view,
//   date | level | kill | expiry | Author: note | watch | status
// Usage: node scripts/chart-views.mjs EURUSD   -> prints that pair's text
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clean = (s) => String(s ?? '').replace(/ \| /g, ' / ').replace(/\|/g, '/').trim();

function plusDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function toViewLine(e) {
  if (!DATE.test(e.date ?? '')) throw new Error(`bad date: ${e.date}`);
  const kill = e.kill ? String(e.kill).trim() : '-';
  if (kill !== '-' && !/^[<>]\s*\d+(\.\d+)?$/.test(kill)) throw new Error(`bad kill: ${e.kill}`);
  if (e.expiry && !DATE.test(e.expiry)) throw new Error(`bad expiry: ${e.expiry}`);
  const level = e.level === undefined || e.level === null || e.level === '' ? '-' : String(e.level);
  const expiry = e.expiry || plusDays(e.date, 14);
  const note = `${clean(e.author)}: ${clean(e.note)}`;
  return [e.date, level, kill, expiry, note, clean(e.watch), clean(e.status)].join(' | ');
}

export const toViewText = (entries = []) => entries.map(toViewLine).join('\n');

export const viewTextFor = (data, pair) => toViewText(data?.pairs?.[String(pair).toUpperCase()] ?? []);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = new URL('../inbox/substack/chart-views.json', import.meta.url);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  process.stdout.write(viewTextFor(data, process.argv[2] ?? ''));
}
