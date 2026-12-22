// Writes artifacts/backtest-lab/fed-dots-history.json: every Fed dot plot (SEP) since Dec 2015 with its median
// rate per year-end, rebuilt from ALFRED vintages of FEDTARMD. Used by the Backtesting Lab's "pricing vs guidance"
// test. Needs FRED_API_KEY (free key, fredaccount.stlouisfed.org). Run after each new dot plot (four a year).
//   node scripts/macro-bt-dots.mjs
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sepsFromAlfred } from './lib/macro-bt.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'artifacts', 'backtest-lab', 'fed-dots-history.json');
const key = process.env.FRED_API_KEY;
if (!key) { console.error('FRED_API_KEY is not set'); process.exit(1); }

const url = `https://api.stlouisfed.org/fred/series/observations?series_id=FEDTARMD&api_key=${key}&file_type=json&realtime_start=2012-01-01&realtime_end=9999-12-31`;
const j = await (await fetch(url, { signal: AbortSignal.timeout(30000) })).json();
if (!j.observations) { console.error('ALFRED: ' + (j.error_message || 'no observations')); process.exit(1); }
const seps = sepsFromAlfred(j.observations);
if (seps.length < 30) { console.error(`only ${seps.length} dot plots; refusing to write`); process.exit(1); }
writeFileSync(OUT, JSON.stringify({ source: 'ALFRED FEDTARMD (FOMC median dot per year-end, one vintage per SEP)', built: new Date().toISOString().slice(0, 10), seps }, null, 1) + '\n');
console.log(`wrote ${seps.length} dot plots, ${seps[0].date} to ${seps.at(-1).date}`);
