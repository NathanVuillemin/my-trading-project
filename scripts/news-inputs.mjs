// Gathers everything the daily news brief may say, with an id on every fact, so a free model can draft the brief
// and Claude can check each bullet against its ids. No model, no tokens.
//
//   node scripts/news-inputs.mjs     # writes inbox/news/inputs-<YYYY-MM-DD>.md (git-ignored) and prints its path
//
// Sources (all keyless): scripts/news-facts.mjs (prices, ids F1..), TradingView's public economic-calendar feed
// (yesterday to the end of next week, ids E1..), TradingView's public news flow (last 36 hours, ids H1..).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COUNTRIES = ['US', 'EU', 'GB', 'JP', 'CH', 'CA', 'AU', 'NZ'];
const CCY = { US: 'USD', EU: 'EUR', GB: 'GBP', JP: 'JPY', CH: 'CHF', CA: 'CAD', AU: 'AUD', NZ: 'NZD' };
const HEAD = { 'User-Agent': 'Mozilla/5.0', Origin: 'https://www.tradingview.com' };
const DAY = 86400e3;

const ukTime = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// End of next week (Sunday 23:59 UTC) from a date.
export function endOfNextWeek(now) {
  const d = new Date(now); const dow = (d.getUTCDay() + 6) % 7; // Mon = 0
  d.setUTCDate(d.getUTCDate() - dow + 13); d.setUTCHours(23, 59, 59, 0);
  return d;
}

async function getJson(url) {
  const res = await fetch(url, { headers: HEAD, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.split('?')[0]}`);
  return res.json();
}

async function calendar(now) {
  const start = new Date(now.getTime() - DAY); start.setUTCHours(0, 0, 0, 0);
  const end = endOfNextWeek(now), all = new Map();
  for (let t = start.getTime(); t < end.getTime(); t += 7 * DAY) {
    const to = new Date(Math.min(t + 7 * DAY, end.getTime())).toISOString();
    const j = await getJson(`https://economic-calendar.tradingview.com/events?from=${new Date(t).toISOString()}&to=${to}&countries=${COUNTRIES.join(',')}`);
    for (const e of j.result || []) all.set(e.id, e);
  }
  // Keep high and medium importance; central-bank decisions always.
  return [...all.values()]
    .filter((e) => e.importance >= 0 || /interest rate decision|rate decision|monetary policy/i.test(e.title))
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function headlines(now) {
  const seen = new Set(), out = [];
  for (const market of ['forex', 'economic', 'bond', 'futures', 'index']) {
    let j;
    try { j = await getJson(`https://news-mediator.tradingview.com/news-flow/v2/news?filter=lang%3Aen&filter=market%3A${market}&client=screener&streaming=false`); }
    catch { continue; }
    for (const h of j.items || []) {
      if (seen.has(h.id) || now.getTime() / 1000 - h.published > 36 * 3600) continue;
      const who = h.provider?.name || h.source || h.provider?.id || '';
      if (/^REG\b/.test(h.title) || NOISE.test(who)) continue; // company filings and press-release wires
      seen.add(h.id);
      out.push({ title: h.title, published: h.published, source: h.provider?.name || h.source || h.provider?.id || '', url: h.storyPath ? `https://www.tradingview.com${h.storyPath}` : (h.link || '') });
    }
  }
  return out.sort((a, b) => b.published - a.published).slice(0, 60);
}

// Press-release and filing wires: company news, not market news.
const NOISE = /Modular Finance|Newswire|Business Wire|GlobeNewswire|London Stock Exchange|Cision|ACCESSWIRE|EQS|Zacks|Stocktwits|Benzinga/i;
const num = (v) => (v == null ? '-' : v);

async function main() {
  const now = new Date();
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const lines = [`# News brief inputs ${today}`, '', `Built ${now.toISOString()} by scripts/news-inputs.mjs. Every bullet in the brief must cite ids from this file.`, ''];
  const problems = [];

  lines.push('## Prices (desk script, the only source for levels and moves)', '');
  try {
    const facts = execFileSync('node', [join(ROOT, 'scripts', 'news-facts.mjs')], { cwd: ROOT, encoding: 'utf8' }).split('\n').map((s) => s.trim()).filter(Boolean);
    facts.forEach((f, i) => lines.push(`- F${i + 1}: ${f}`));
  } catch (e) { problems.push(`news-facts failed: ${e.message.split('\n')[0]}`); }

  lines.push('', '## Calendar (TradingView feed; times are UK time; actual "-" = not out yet)', '');
  try {
    (await calendar(now)).forEach((e, i) => lines.push(`- E${i + 1}: ${ukTime(e.date)} UK | ${CCY[e.country] || e.country} | ${e.title} (${e.period || ''}) | actual ${num(e.actual)} | forecast ${num(e.forecast)} | previous ${num(e.previous)}${e.importance === 1 ? ' | high' : ''}`));
  } catch (e) { problems.push(`calendar failed: ${e.message}`); }

  lines.push('', '## Headlines (TradingView news flow, last 36 hours; headline only, the story itself is not here)', '');
  try {
    (await headlines(now)).forEach((h, i) => lines.push(`- H${i + 1}: ${new Date(h.published * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC | ${h.source} | ${h.title} | ${h.url}`));
  } catch (e) { problems.push(`headlines failed: ${e.message}`); }

  if (problems.length) lines.push('', '## Problems', '', ...problems.map((p) => `- ${p}`));
  const dir = join(ROOT, 'inbox', 'news');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `inputs-${today}.md`);
  writeFileSync(file, lines.join('\n') + '\n');
  console.log(file);
  if (problems.length) console.error(problems.join('\n'));
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(`NEWS INPUTS FAILED: ${e.message}`); process.exit(1); });
