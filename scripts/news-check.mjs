// Checks a news-brief draft from the free model against its inputs file before anything is published.
// No model. Claude reads only the bullets this flags.
//
//   node scripts/news-check.mjs <inputs.md> <draft.json>            # report; exit 1 if any bullet fails
//   node scripts/news-check.mjs <inputs.md> <draft.json> --apply    # also write brief/week into news.json
//                                                                   # (only when nothing fails; ids stripped)
//
// Per bullet: has [ids]; every id exists in the inputs; every number in the bullet appears in a cited line
// (after removing the ids); no bias words. Sources: urls must be H-line urls. Shape and dates checked too.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BIAS = /\b(bullish|bearish|should|likely|unlikely|expect(?:s|ed)? to (?:rise|fall|move)|(?:go|went|stay|get) (?:long|short)|(?:buy|sell) (?:the|on)|we think|in our view|could rally|could fall)\b/i;

export function parseInputs(text) {
  const ids = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^- ([FEH]\d+): (.*)$/);
    if (m) ids[m[1]] = m[2];
  }
  return ids;
}

// Numbers as written ("6,974.08" -> "6974.08", "+1.17%" -> "1.17"); drops 1-digit day numbers and years
// that appear as dates, which the checker cannot tie to one line.
export function numbersIn(s) {
  return (s.replace(/(^|[^\d])\.(\d)/g, '$10.$2').match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''));
}

export function checkBullet(bullet, ids) {
  const problems = [];
  const m = bullet.match(/\[([A-Z]\d+(?:\s*,\s*[A-Z]\d+)*)\]\s*$/);
  if (!m) return { text: bullet, problems: ['no [ids] at the end'] };
  const cited = m[1].split(/\s*,\s*/);
  const unknown = cited.filter((id) => !ids[id]);
  if (unknown.length) problems.push(`unknown ids ${unknown.join(', ')}`);
  const text = bullet.slice(0, m.index).trim();
  const pool = cited.filter((id) => ids[id]).map((id) => ids[id]).join(' ');
  const poolNums = new Set(numbersIn(pool));
  const missing = numbersIn(text).filter((n) => !poolNums.has(n) && !/^(19|20)\d\d$/.test(n) && !(Number(n) <= 31 && !n.includes('.')));
  if (missing.length) problems.push(`numbers not in cited lines: ${[...new Set(missing)].join(', ')}`);
  const bias = text.match(BIAS);
  if (bias) problems.push(`bias word "${bias[0]}"`);
  return { text, problems };
}

export function checkDraft(draft, ids, today) {
  const out = { bullets: [], problems: [] };
  const urls = new Set(Object.entries(ids).filter(([k]) => k[0] === 'H').map(([, v]) => v.split('|').pop().trim()));
  if (!draft?.brief || !draft?.week) { out.problems.push('draft needs brief and week'); return out; }
  if (draft.brief.date !== today) out.problems.push(`brief.date ${draft.brief.date} is not ${today}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.week.weekOf || '')) out.problems.push('week.weekOf missing');
  for (const [part, key] of [['brief', 'summary'], ['brief', 'watch'], ['week', 'happened'], ['week', 'ahead']]) {
    const list = draft[part][key];
    if (!Array.isArray(list) || list.length < 1 || list.length > 5) { out.problems.push(`${part}.${key} has ${list?.length} bullets, needs 1 to 5`); continue; }
    for (const b of list) out.bullets.push({ where: `${part}.${key}`, ...checkBullet(String(b), ids) });
  }
  for (const part of ['brief', 'week']) for (const s of draft[part].sources || []) if (!urls.has(s.url)) out.problems.push(`${part} source url not in inputs: ${s.url}`);
  return out;
}

const stripIds = (b) => String(b).replace(/\s*\[[A-Z]\d+(?:\s*,\s*[A-Z]\d+)*\]\s*$/, '');

function main() {
  const [inputsPath, draftPath] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const ids = parseInputs(readFileSync(inputsPath, 'utf8'));
  const draft = JSON.parse(readFileSync(draftPath, 'utf8'));
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const r = checkDraft(draft, ids, today);
  const bad = r.bullets.filter((b) => b.problems.length);
  for (const b of bad) console.log(`FAIL ${b.where}: ${b.problems.join('; ')}\n     ${b.text}`);
  for (const p of r.problems) console.log(`FAIL draft: ${p}`);
  const ok = !bad.length && !r.problems.length;
  console.log(`RESULT: ${ok ? 'OK' : 'FAILED'} - ${r.bullets.length - bad.length}/${r.bullets.length} bullets pass${r.problems.length ? `, ${r.problems.length} draft problem(s)` : ''}`);
  if (ok && process.argv.includes('--apply')) {
    const file = join(ROOT, 'dashboard', 'desk', 'data', 'news.json');
    const news = JSON.parse(readFileSync(file, 'utf8'));
    const clean = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) && k !== 'sources' ? v.map(stripIds) : v]));
    news.brief = clean(draft.brief);
    news.week = clean(draft.week);
    writeFileSync(file, JSON.stringify(news, null, 1) + '\n');
    console.log('applied to dashboard/desk/data/news.json');
  }
  process.exit(ok ? 0 : 1);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
