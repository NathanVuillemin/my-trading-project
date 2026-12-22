// Checks the Backtesting Lab's technical setups against price: for each trade in artifacts/backtest-lab/backtests.json, did price
// reach 1R / 2R / 3R before the original stop? Daily bars from TradingView's public chart websocket (no login,
// the same keyless source as scripts/pricing-scan.mjs), IC Markets feed (the one on Nathan's charts, history back to
// 1989) unless a trade names its own `symbol`.
// Writes each trade's `check`, with no time limit and with each limit in LIMITS (months) (scoring rules in scripts/lib/backtest-math.mjs). Does not commit.
//
//   node scripts/backtest-check.mjs          # check new trades and those with a target still open
//   node scripts/backtest-check.mjs --all    # re-check every trade

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreBacktest, monthsLater } from './lib/backtest-math.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE = join(ROOT, 'artifacts', 'backtest-lab', 'backtests.json');
const LIMITS = [1, 3, 6];   // months: the Backtest page's time-limit picker (6 is its default)
const WS_URL = 'wss://data.tradingview.com/socket.io/websocket?from=chart';

// A daily FX session opens the evening before (17:00 New York); a bar opening at 12:00 UTC or later is the next day.
const sessionDay = (sec) => new Date((sec + (new Date(sec * 1000).getUTCHours() >= 12 ? 86400 : 0)) * 1000).toISOString().slice(0, 10);
export const symbolOf = (t) => t.symbol || `IC:${t.instrument}`;

// Daily bars for one symbol, oldest first, as [{ t, o, h, l, c }]: the latest `count`, then older pages of 5000
// until the first bar is on or before `from` (YYYY-MM-DD) or the feed has no older bars.
export function fetchDailyBars(symbol, count = 5000, ms = 30000, from = null) {
  return new Promise((done, fail) => {
    const ws = new WebSocket(WS_URL, { headers: { Origin: 'https://www.tradingview.com' } });
    const frame = (m) => `~m~${m.length}~m~${m}`;
    const send = (m, p) => ws.send(frame(JSON.stringify({ m, p })));
    const cs = `cs_${Math.random().toString(36).slice(2, 12)}`;
    let bars = [], before = -1;
    const end = (err) => { clearTimeout(timer); try { ws.close(); } catch { /* closed */ } err ? fail(err) : done(bars); };
    const timer = setTimeout(() => end(bars.length ? null : new Error(`${symbol}: no bars in ${ms / 1000}s`)), ms);
    ws.onerror = () => end(new Error(`${symbol}: websocket error`));
    ws.onmessage = (ev) => {
      for (const part of String(ev.data).split(/~m~\d+~m~/).filter(Boolean)) {
        if (part.startsWith('~h~')) { ws.send(frame(part)); continue; }
        let j; try { j = JSON.parse(part); } catch { continue; }
        if (j.session_id) {
          send('set_auth_token', ['unauthorized_user_token']);
          send('chart_create_session', [cs, '']);
          send('resolve_symbol', [cs, 'sym_1', `=${JSON.stringify({ symbol, adjustment: 'splits' })}`]);
          send('create_series', [cs, 's1', 's1', 'sym_1', '1D', count, '']);
        } else if (j.m === 'timescale_update') {
          const s = j.p?.[1]?.s1?.s || [];
          const page = s.map(({ v: [time, o, h, l, c] }) => ({ t: sessionDay(time), o, h, l, c }));
          bars = bars.length && page.length && page.at(-1).t < bars[0].t ? [...page, ...bars] : page.length ? page : bars;
        } else if (j.m === 'series_completed') {
          if (from && bars.length && bars[0].t > from && bars.length > before) { before = bars.length; send('request_more_data', [cs, 's1', 5000]); }
          else end();
        }
        else if (j.m === 'symbol_error' || j.m === 'series_error' || j.m === 'critical_error') end(new Error(`${symbol}: ${j.m} ${JSON.stringify(j.p?.slice(1))}`));
      }
    };
  });
}

const needsCheck = (t) => !t.check || !t.check.limits || Object.values(t.check.targets || {}).some((x) => x.result === 'open');

async function main() {
  const all = process.argv.includes('--all');
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  const todo = data.trades.filter((t) => all || needsCheck(t));
  const today = new Date().toISOString().slice(0, 10);
  for (const symbol of [...new Set(todo.map(symbolOf))]) {
    const first = todo.filter((x) => symbolOf(x) === symbol).map((x) => x.date).sort()[0];
    const bars = await fetchDailyBars(symbol, 5000, 60000, first);
    console.log(`${symbol}: ${bars.length} daily bars, ${bars[0]?.t} to ${bars.at(-1)?.t}`);
    for (const t of todo.filter((x) => symbolOf(x) === symbol)) {
      if (bars[0] && t.date < bars[0].t) { console.log(`  ${t.id} ${t.date}: before the first bar, not checked`); continue; }
      const s = scoreBacktest(t, bars);
      if (!s) { console.log(`  ${t.id} ${t.date}: no bars from that date or no R, not checked`); continue; }
      const limits = Object.fromEntries(LIMITS.map((n) => { const until = monthsLater(t.date, n), x = scoreBacktest(t, bars, undefined, { until });
        return [n, { until, targets: x.targets, mfeR: x.mfeR }]; }));
      t.check = { ...s, limits, asOf: today, source: `${symbol} 1D` };
      const six = limits[6].targets, r = [1, 2, 3].map((k) => `${k}R ${s.targets[k].result}${six[k].result !== s.targets[k].result ? ` (6m: ${six[k].result}${six[k].r != null ? ` ${six[k].r}R` : ''})` : ''}`).join(', ');
      console.log(`  ${t.id} ${t.date} ${t.direction} ${t.entry}/${t.stop}: ${r}; best ${s.mfeR}R${s.entryTouched === false ? '; ENTRY NOT IN THAT DAY\'S RANGE' : ''}`);
    }
  }
  writeFileSync(FILE, JSON.stringify(data, null, 2) + '\n');
  console.log(`Checked ${todo.length} of ${data.trades.length} trades.`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e.message); process.exit(1); });
