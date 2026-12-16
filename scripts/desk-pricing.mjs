// Market pricing feed for the Trading Desk. The futures closes come from the TradingView MCP, which only a Claude
// session can reach, so the daily run is a Claude desktop scheduled task following scripts/pricing-pull.md:
//   1. node scripts/desk-pricing.mjs --symbols            -> which contracts to fetch today (JSON: batch, ohlcv)
//   2. Claude fetches them into data/pricing-raw/<date>.json (git-ignored: raw closes stay local)
//   3. node scripts/desk-pricing.mjs --build <raw file>   -> dashboard/desk/data/pricing.json + pricing-history.json
// One-off history rebuild: --backfill-symbols [--days 60] lists every contract live over the window;
// --backfill <raw file with quotes[symbol].history: [{date, close}]> writes history rows marked rebuilt.
// Anchors (today's overnight rate the path starts from): FRED, the ECB and BoE databases, else the scorecard's
// policy rate (see config/pricing-instruments.json).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { symbolsFor, buildPricing, CCYS, policyRate } from './lib/pricing-build.mjs';

const root = new URL('../', import.meta.url);
const path = (p) => new URL(p, root);
const readJson = (p, fallback = null) => (existsSync(path(p)) ? JSON.parse(readFileSync(path(p), 'utf8')) : fallback);
const writeJson = (p, o) => writeFileSync(path(p), `${JSON.stringify(o, null, 1)}\n`);
const instruments = readJson('config/pricing-instruments.json');
const banks = readJson('dashboard/desk/data/cb-banks.json').banks;
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const today = arg('--date') || new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(45000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
// Each source as [{date, rate}] oldest first.
const SOURCES = {
  fred: async (id) => (await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${addDays(today, -120)}`)).trim().split('\n').slice(1)
    .map((l) => l.split(',')).filter(([, v]) => v && v !== '.').map(([date, v]) => ({ date, rate: Number(v) })),
  ecb: async (key) => (await get(`https://data-api.ecb.europa.eu/service/data/${key}?lastNObservations=90&format=csvdata`)).trim().split('\n')
    .reduce((acc, l, i, all) => { const h = all[0].split(','); if (i) { const c = l.split(','); acc.push({ date: c[h.indexOf('TIME_PERIOD')], rate: Number(c[h.indexOf('OBS_VALUE')]) }); } return acc; }, []),
  boe: async (code) => {
    const from = addDays(today, -120), [y, m, d] = from.split('-');
    const mon = Object.keys(MON)[Number(m) - 1];
    const csv = await get(`https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=${d}/${mon}/${y}&Dateto=now&SeriesCodes=${code}&CSVF=TN&UsingCodes=Y`);
    return csv.trim().split('\n').slice(1).map((l) => l.split(',')).filter((c) => c.length > 1)
      .map(([dt, v]) => { const [dd, mm, yy] = dt.trim().split(' '); return { date: `${yy}-${MON[mm]}-${dd.padStart(2, '0')}`, rate: Number(v) }; });
  },
};

function scorecardPolicy() {
  const idx = readJson('dashboard/desk/data/scorecard-index.json');
  const card = idx?.weeks?.[0]?.monday ? readJson(`dashboard/desk/data/scorecard-${idx.weeks[0].monday}.json`) : null;
  return Object.fromEntries(CCYS.map((c) => {
    const p = policyRate(card?.currencies?.[c]?.auto?.rates?.policy);
    return [c, p != null ? { rate: p, source: 'scorecard policy rate', date: card.updated?.slice(0, 10) || idx.weeks[0].monday } : null];
  }));
}

// Anchor series per currency: [{date, rate}] (one point for scorecard currencies).
async function anchorSeries() {
  const policy = scorecardPolicy(), out = {};
  for (const ccy of CCYS) {
    const a = instruments.currencies[ccy].anchor, [kind, id] = Object.entries(a)[0];
    try {
      if (kind === 'scorecard') throw new Error('scorecard');
      const s = (await SOURCES[kind](id)).filter((x) => Number.isFinite(x.rate));
      if (!s.length) throw new Error('empty');
      out[ccy] = s.map((x) => ({ ...x, source: `${kind.toUpperCase()} ${id}` }));
    } catch (e) {
      if (kind === 'scorecard') { out[ccy] = policy[ccy] ? [policy[ccy]] : []; continue; }
      // A market overnight rate that failed: keep the last one published (it moves little between meetings), marked
      // as a fallback; never swap in the policy rate, which sits off the overnight rate (top of the Fed's range).
      const last = readJson('dashboard/desk/data/pricing.json')?.currencies?.[ccy]?.anchor;
      out[ccy] = last && Number.isFinite(last.rate) && !last.source?.startsWith('scorecard') ? [{ ...last, fallback: `${kind} ${id} failed on ${today}: last published rate kept` }] : [];
      console.error(`anchor ${ccy}: ${kind} ${id} failed (${e.message}); ${out[ccy].length ? 'keeping the last published rate' : 'no anchor: currency keeps its previous snapshot'}`);
    }
  }
  return out;
}
const anchorsAt = (series, d) => Object.fromEntries(CCYS.map((c) => {
  const s = series[c] || [], hit = s.filter((x) => x.date <= d).at(-1) || s[0];
  return [c, hit ? { rate: hit.rate, source: hit.source, date: hit.date, ...(hit.fallback ? { fallback: hit.fallback } : {}) } : null];
}));

if (process.argv.includes('--symbols')) {
  const { batch, ohlcv } = symbolsFor(instruments, banks, today);
  console.log(JSON.stringify({ date: today, batch, ohlcv }));
} else if (process.argv.includes('--backfill-symbols')) {
  const days = Number(arg('--days') || 60), all = { batch: new Set(), ohlcv: new Set() };
  for (let i = days; i >= 0; i -= 7) { const s = symbolsFor(instruments, banks, addDays(today, -i)); s.batch.forEach((x) => all.batch.add(x)); s.ohlcv.forEach((x) => all.ohlcv.add(x)); }
  console.log(JSON.stringify({ from: addDays(today, -days), to: today, batch: [...all.batch], ohlcv: [...all.ohlcv] }));
} else if (arg('--build')) {
  const raw = JSON.parse(readFileSync(arg('--build'), 'utf8'));
  const day = arg('--date') || raw.retrievedAt?.slice(0, 10) || today;
  const series = await anchorSeries();
  const { pricing, history } = buildPricing(raw, instruments, banks, anchorsAt(series, day), readJson('dashboard/desk/data/pricing.json'), readJson('dashboard/desk/data/pricing-history.json'), day);
  writeJson('dashboard/desk/data/pricing.json', pricing);
  writeJson('dashboard/desk/data/pricing-history.json', history);
  for (const [c, v] of Object.entries(pricing.currencies)) console.log(`${c} ${v.asOf ?? '-'} 12m ${v.priced?.m12 ?? '-'}bp${v.meetings?.[0] ? ` · ${v.meetings[0].date} ${v.meetings[0].label}` : ''}${v.problem ? ` · PROBLEM: ${v.problem}` : ''}`);
} else if (arg('--backfill')) {
  const raw = JSON.parse(readFileSync(arg('--backfill'), 'utf8'));
  const series = await anchorSeries();
  const dates = [...new Set(Object.values(raw.quotes).flatMap((q) => (q.history || []).map((b) => b.date)))].sort().filter((d) => d < today);
  let hist = readJson('dashboard/desk/data/pricing-history.json', { rows: [] });
  const real = new Set(hist.rows.filter((r) => !r.rebuilt).map((r) => `${r.date}|${r.ccy}`));
  const rebuilt = [];
  for (const d of dates) {
    const quotes = Object.fromEntries(Object.entries(raw.quotes).flatMap(([s, q]) => { const b = (q.history || []).filter((x) => x.date <= d).at(-1); return b && b.date >= addDays(d, -3) ? [[s, { close: b.close, date: b.date }]] : []; }));
    const { pricing } = buildPricing({ retrievedAt: `${d}T18:00:00Z`, quotes }, instruments, banks, anchorsAt(series, d), null, null, d);
    for (const [ccy, v] of Object.entries(pricing.currencies)) if (v.priced?.m12 != null && v.asOf === d && !real.has(`${d}|${ccy}`)) rebuilt.push({ date: d, ccy, m12: v.priced.m12, rebuilt: true });
  }
  const keep = hist.rows.filter((r) => !r.rebuilt);
  hist = { ...hist, note: `${(hist.note || '').replace(/ Rebuilt rows:.*$/, '')} Rebuilt rows: ${rebuilt.length} from past closes on ${today} (anchor: FRED/ECB/BoE history where available, else today's scorecard policy rate).`.trim(), rows: [...keep, ...rebuilt].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ccy < b.ccy ? -1 : 1)) };
  writeJson('dashboard/desk/data/pricing-history.json', hist);
  console.log(`backfill: ${rebuilt.length} rebuilt rows over ${dates.length} days`);
} else {
  console.error('Usage: node scripts/desk-pricing.mjs --symbols | --build <raw.json> | --backfill-symbols [--days 60] | --backfill <raw.json>');
  process.exit(1);
}
