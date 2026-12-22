// Adds one backtesting session's trades to artifacts/backtest-lab/backtests.json. Input: the JSON that
// scripts/tv-read-positions.js returns from the TradingView chart (one Long/Short Position drawing per trade).
// Keeps the drawings whose entry falls between --from and --to, skips ones already logged (same drawing id, or
// same pair, side, day and entry), then run `npm run backtest:check` to score them against daily prices.
// The logic of each trade is Nathan's to write, in the lab: it is left empty here.
//
//   node scripts/backtest-import.mjs positions.json --from 2002-01-01 --to 2010-12-31 --tf 4H --session "EURCHF 2002-2010"

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'artifacts', 'backtest-lab', 'backtests.json');

// The FX trading day of a moment: a new day starts at 17:00 New York, as the daily bars do.
export function fxDay(sec) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
  const d = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + (+p.hour >= 17 ? 1 : 0)));
  return d.toISOString().slice(0, 10);
}

// 'IC:EURCHF' -> 'EURCHF'; 'OANDA:EUR_CHF' -> 'EURCHF'.
const pairOf = (symbol) => String(symbol).split(':').pop().replace(/[^A-Z]/gi, '').toUpperCase();
const TF = { 1: '1m', 5: '5m', 15: '15m', 30: '30m', 60: '1H', 120: '2H', 240: '4H', D: '1D', '1D': '1D', W: '1W', '1W': '1W' };

export function importPositions(data, positions, { from, to, tf, session, today }) {
  const added = [], skipped = [];
  for (const p of positions) {
    if (!p.time || !p.entry || !p.stop) { skipped.push([p.shapeId, 'no entry, stop or time']); continue; }
    const date = fxDay(p.time), instrument = pairOf(p.symbol);
    if ((from && date < from) || (to && date > to)) continue;
    const same = data.trades.find((t) => (p.shapeId && t.shapeId === p.shapeId) || (t.instrument === instrument && t.direction === p.direction && t.date === date && t.entry === p.entry));
    if (same) { skipped.push([p.shapeId, `already logged as ${same.id}`]); continue; }
    let id = `${instrument}-${date}-${p.direction[0]}`, n = 2;
    while (data.trades.some((t) => t.id === id)) id = `${instrument}-${date}-${p.direction[0]}${n++}`;
    const t = { id, instrument, direction: p.direction, date, time: new Date(p.time * 1000).toISOString().slice(0, 16) + 'Z', entry: p.entry, stop: p.stop,
      ...(p.target ? { target: p.target } : {}), timeframe: tf || TF[p.resolution] || String(p.resolution || ''), session: session || '', logic: '',
      symbol: String(p.symbol).startsWith('IC:') ? undefined : p.symbol, shapeId: p.shapeId, added: today };
    if (!t.symbol) delete t.symbol;
    data.trades.push(t); added.push(t);
  }
  data.trades.sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
  return { added, skipped };
}

function main() {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) { console.error('usage: node scripts/backtest-import.mjs positions.json --from YYYY-MM-DD --to YYYY-MM-DD [--tf 4H] [--session "..."]'); process.exit(1); }
  const arg = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
  let positions = JSON.parse(readFileSync(file, 'utf8'));
  if (typeof positions === 'string') positions = JSON.parse(positions);
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  const { added, skipped } = importPositions(data, positions, { from: arg('--from'), to: arg('--to'), tf: arg('--tf'), session: arg('--session'), today: new Date().toISOString().slice(0, 10) });
  writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
  for (const t of added) console.log(`+ ${t.id} ${t.direction} ${t.entry} stop ${t.stop} (${t.timeframe})`);
  for (const [id, why] of skipped) console.log(`  skipped ${id}: ${why}`);
  console.log(`Added ${added.length}; ${data.trades.length} setups in the log. Next: npm run backtest:check`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
