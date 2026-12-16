// The pricing build: from one day's raw futures closes (data/pricing-raw/<date>.json, local only) to the desk's
// dashboard/desk/data/pricing.json and pricing-history.json. Pure: the CLI (scripts/desk-pricing.mjs) reads the
// files and fetches the overnight anchors. A currency whose contracts are all missing keeps its previous values,
// with its old date and a problem note, so one failed pull never blanks the others. Tested by pricing-build.test.mjs.
import { contractCodes, contractMonth, monthlyPath, quarterlyPath, datedMeetings, pricedAt, repricing } from './pricing-math.mjs';

export const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];

// A policy rate as the scorecard writes it ('4.25%', '4.00-4.25%'): the level, or the middle of a range; null if none.
export function policyRate(text) {
  const n = String(text ?? '').match(/(?<![\d.])-?\d+(?:\.\d+)?/g)?.map(Number) || [];
  return n.length ? (n.length > 1 ? (n[0] + n[1]) / 2 : n[0]) : null;
}
const CODES = 'FGHJKMNQUVXZ';
const round2 = (x) => Math.round(Number(x.toFixed(6)) * 100) / 100;
const KEEP_ROWS = 260;

function legSymbols(ccy, cfg, leg, isMain, banks, today) {
  if (cfg.kind === 'yield') return [leg.root];
  if (cfg.kind === 'dated' && isMain) {
    const months = (banks[ccy]?.meetings || []).filter((d) => d > today).sort().map((d) => d.slice(0, 7));
    return [...new Set(months)].slice(0, leg.count).map((ym) => `${leg.root}${CODES[Number(ym.slice(5)) - 1]}${ym.slice(0, 4)}`);
  }
  return contractCodes(leg.root, isMain && cfg.kind === 'monthly' ? 'monthly' : 'quarterly', today, leg.count);
}

export function symbolsFor(instruments, banks, today) {
  const out = { batch: [], ohlcv: [], byCcy: {} };
  for (const ccy of CCYS) {
    const cfg = instruments.currencies[ccy];
    if (!cfg) continue;
    out.byCcy[ccy] = { main: legSymbols(ccy, cfg, cfg.main, true, banks, today), extend: cfg.extend ? legSymbols(ccy, cfg, cfg.extend, false, banks, today) : [] };
    out[cfg.main.fetch].push(...out.byCcy[ccy].main);
    if (cfg.extend) out[cfg.extend.fetch].push(...out.byCcy[ccy].extend);
  }
  return out;
}

const NOTE = 'What rate futures price for each of the eight central banks, built daily on Nathan\'s PC by scripts/desk-pricing.mjs from TradingView closes (raw closes stay local). path: implied rate per contract (100 - price), dated mid-month (monthly), at the meeting (dated) or mid-quarter (3-month). meetings: post-meeting rate and odds of a move, only where the futures allow it (oddsAvailable). priced: bp priced 3/6/12 months out against the anchor (today\'s overnight rate). change: 12-month pricing against 1 and 5 snapshots back. asOf: date of the closes, per currency; a currency whose pull failed keeps its previous values and date. Not a signal.';

export function buildPricing(raw, instruments, banks, anchors, previous, history, today) {
  const syms = symbolsFor(instruments, banks, today);
  const quotes = raw?.quotes || {};
  const have = (list) => list.filter((s) => Number.isFinite(quotes[s]?.close)).map((s) => ({ symbol: s, close: quotes[s].close, date: quotes[s].date }));
  const priorRows = history?.rows || [];
  const currencies = {}, newRows = [];
  for (const ccy of CCYS) {
    const cfg = instruments.currencies[ccy], prev = previous?.currencies?.[ccy] || null, anchor = anchors?.[ccy];
    const mainSyms = syms.byCcy[ccy]?.main || [], mainQ = have(mainSyms), extQ = have(syms.byCcy[ccy]?.extend || []);
    const missing = mainSyms.filter((s) => !Number.isFinite(quotes[s]?.close));
    if (!cfg || !mainQ.length || !anchor || !Number.isFinite(anchor.rate)) {
      const why = !mainQ.length ? `missing all ${mainSyms.length} contracts (${mainSyms.slice(0, 3).join(', ')}…)` : 'no anchor rate';
      currencies[ccy] = prev ? { ...prev, problem: `${why}; showing the previous snapshot` } : { asOf: null, kind: cfg?.kind, instrument: cfg?.main.label, problem: why };
      continue;
    }
    const step = cfg.stepBp || 25, meetings = banks[ccy]?.meetings || [];
    let path = [], ms = [];
    if (cfg.kind === 'monthly') ({ path, meetings: ms } = monthlyPath(mainQ, anchor.rate, meetings, today, step));
    else if (cfg.kind === 'dated') {
      ms = datedMeetings(mainQ, meetings.filter((d) => d > today), anchor.rate, step);
      path = ms.map((m) => ({ date: m.date, rate: round2(m.post), symbol: mainQ.find((q) => contractMonth(q.symbol) === m.date.slice(0, 7)).symbol, step: true }));
    } else if (cfg.kind === 'quarterly') ({ path } = quarterlyPath(mainQ, today));
    if (extQ.length) {
      const last = path.at(-1)?.date || today;
      path = [...path, ...quarterlyPath(extQ, today).path.filter((p) => p.date > last)];
    }
    const priced = cfg.kind === 'yield'
      ? { m3: null, m6: null, m12: Math.round(Number(((mainQ[0].close - anchor.rate) * 100).toFixed(6))) }
      : { m3: pricedAt(path, anchor.rate, today, 3), m6: pricedAt(path, anchor.rate, today, 6), m12: pricedAt(path, anchor.rate, today, 12) };
    const asOf = [...mainQ, ...extQ].map((q) => q.date).filter(Boolean).sort().at(-1) || today;
    const oddsAvailable = (cfg.kind === 'monthly' || cfg.kind === 'dated') && ms.length > 0;
    const entry = {
      asOf, retrievedAt: raw.retrievedAt, kind: cfg.kind,
      instrument: [cfg.main.label, cfg.extend?.label].filter(Boolean).join(' + '),
      anchor, path, priced,
      change: repricing(priorRows.filter((r) => r.date < asOf), ccy, priced.m12),
      rough: cfg.kind === 'yield', oddsAvailable,
    };
    if (cfg.kind === 'yield') entry.yield = { symbol: mainQ[0].symbol, rate: round2(mainQ[0].close) };
    if (oddsAvailable) entry.meetings = ms.slice(0, 8);
    if (missing.length) entry.missing = missing; // usually far contracts not listed yet; the extend leg covers them
    currencies[ccy] = entry;
    if (priced.m12 != null) newRows.push({ date: asOf, ccy, m12: priced.m12 });
  }
  const key = (r) => `${r.date}|${r.ccy}`, fresh = new Set(newRows.map(key));
  const rows = [...priorRows.filter((r) => !fresh.has(key(r))), ...newRows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ccy < b.ccy ? -1 : 1));
  const kept = CCYS.flatMap((c) => rows.filter((r) => r.ccy === c).slice(-KEEP_ROWS)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ccy < b.ccy ? -1 : 1));
  return {
    pricing: { note: NOTE, updated: raw.retrievedAt, currencies },
    history: { note: history?.note || 'Daily 12-month pricing (bp) per currency from pricing.json, for the repricing trend. rebuilt: true = reconstructed from past closes, not a snapshot taken that day.', rows: kept },
  };
}
