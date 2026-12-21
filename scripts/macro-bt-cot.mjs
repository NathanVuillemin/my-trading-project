// COT history for the Macro Backtest Lab (CFTC public data, Traders in Financial Futures).
// Writes artifacts/macro-backtest/cot-history.json:
//   { generatedAt, source, ccy: { EUR: [[date, levFundsNet, assetMgrNet, openInterest], ...], ..., USD: [...] } }
// USD is derived as the desk does (scripts/desk-positioning.mjs): the dollar side of the seven CME
// currency futures, in USD billions at each week's close. Long EUR futures = short USD.
// Usage: node scripts/macro-bt-cot.mjs [--since 2006-06-01]
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? d : process.argv[i + 1]; };
const SINCE = arg('since', '2006-06-01');
const OUT = join(__dir, '..', 'artifacts', 'macro-backtest', 'cot-history.json');
const TFF = 'https://publicreporting.cftc.gov/resource/gpe5-46if.json';
const UA = { 'User-Agent': 'Mozilla/5.0 (my-trading-project macro backtest)' };
const num = (v) => { const n = +String(v ?? '').replace(/[,\s]/g, ''); return Number.isFinite(n) ? n : 0; };
const getJson = async (u) => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error(`HTTP ${r.status} ${u.slice(0, 80)}`); return r.json(); };

const FX = [
  { key: 'EUR', code: '099741', size: 125000, yahoo: 'EURUSD=X', inv: false },
  { key: 'GBP', code: '096742', size: 62500, yahoo: 'GBPUSD=X', inv: false },
  { key: 'JPY', code: '097741', size: 12500000, yahoo: 'JPY=X', inv: true },
  { key: 'CHF', code: '092741', size: 125000, yahoo: 'CHF=X', inv: true },
  { key: 'CAD', code: '090741', size: 100000, yahoo: 'CAD=X', inv: true },
  { key: 'AUD', code: '232741', size: 100000, yahoo: 'AUDUSD=X', inv: false },
  { key: 'NZD', code: '112741', size: 100000, yahoo: 'NZDUSD=X', inv: false },
];

// CFTC contract codes, stable across the 2022 renames (GBP and NZD names changed then).
async function tff(code) {
  const where = `cftc_contract_market_code='${code}' AND report_date_as_yyyy_mm_dd>='${SINCE}'`;
  const url = `${TFF}?$where=${encodeURIComponent(where)}&$order=${encodeURIComponent('report_date_as_yyyy_mm_dd ASC')}&$limit=5000`;
  const rows = await getJson(url);
  if (!rows.length) throw new Error(`no rows for code ${code}`);
  return rows.map((r) => [String(r.report_date_as_yyyy_mm_dd).slice(0, 10),
    num(r.lev_money_positions_long) - num(r.lev_money_positions_short),
    num(r.asset_mgr_positions_long) - num(r.asset_mgr_positions_short),
    num(r.open_interest_all)]);
}

async function usdPerUnit(f) {
  for (const host of ['query1', 'query2']) {
    try {
      const j = await getJson(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(f.yahoo)}?range=max&interval=1wk`);
      const r = j.chart.result[0], q = r.indicators.quote[0].close, out = [];
      r.timestamp.forEach((t, i) => { if (q[i] != null) out.push([new Date(t * 1000).toISOString().slice(0, 10), f.inv ? 1 / q[i] : q[i]]); });
      return out;
    } catch { /* next host */ }
  }
  throw new Error(`no Yahoo closes for ${f.yahoo}`);
}
const priceOn = (px, date) => { let v = null; for (const [d, p] of px) { if (d > date) break; v = p; } return v ?? px[0]?.[1]; };

const ccy = {};
for (const f of FX) { ccy[f.key] = await tff(f.code); console.log(f.key, ccy[f.key].length, ccy[f.key][0][0], ccy[f.key].at(-1)[0]); }

const px = {};
for (const f of FX) px[f.key] = await usdPerUnit(f);
const byDate = Object.fromEntries(FX.map((f) => [f.key, new Map(ccy[f.key].map((r) => [r[0], r]))]));
ccy.USD = ccy.EUR.map((r) => r[0]).filter((d) => FX.every((f) => byDate[f.key].has(d))).map((d) => {
  const side = (i) => -FX.reduce((s, f) => s + byDate[f.key].get(d)[i] * f.size * priceOn(px[f.key], d), 0) / 1e9;
  return [d, +side(1).toFixed(3), +side(2).toFixed(3), null];
});
console.log('USD', ccy.USD.length);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), source: 'CFTC Traders in Financial Futures (public domain); USD derived', ccy }));
console.log('wrote', OUT);
