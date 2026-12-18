#!/usr/bin/env node
// desk-drivers.mjs: the cross-asset drivers Market Context does not carry, for the desk's Drivers page and
// the trend x volatility tags on the Scorecard. Writes dashboard/desk/data/drivers.json.
//
// Every block follows a Market Macro Hub module and stays a reading, never a call:
//   liquidity   06 Liquidity: Fed balance sheet - Treasury General Account - reverse repo, weekly.
//   gold        23 Gold: driver stack in the course's order: real yields, dollar, liquidity, (COT on the page), stress.
//   curve       03 / 03.1 Rates: US curve pairs, each tagged bull/bear steepener/flattener over 1 week and 1 month.
//   growth      04 Growth: leading, coincident and lagging US series, each improving or deteriorating over 3 months.
//   inflation   05 Inflation / FX II: US CPI year on year vs recent annualised pace, and where the pace leads in 6 months.
//   bounce      Alfie's test (00.4): was the equity bounce positioning or durable?
//   stockBond   08 Correlations: rolling 60-day correlation of S&P and long Treasuries.
//   regimes     00.9 Regimes: 28 pairs, DXY, indices, gold, oil, BTC as 21-day trend x volatility, with odds the state holds.
//   realGap     Real 2y gap: each currency's 2y yield minus expected inflation, every pair's gap and whether price follows it.
//   reaction    Usual reaction: last move vs what 20-session sensitivity to the US 10y and WTI explains.
//
// Sources, all keyless: FRED's fredgraph.csv download, Yahoo Finance chart API.
// Usage: node scripts/desk-drivers.mjs [--out path]

import { writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freshTail, hasFast, FAST_SRC } from './lib/fast-sources.mjs';
import { alignMoves, reactionRow } from './lib/reaction-math.mjs';
import { regimeStates, regimeSummary } from './lib/regime-math.mjs';
import { parsePct, realGap } from './lib/real-gap-math.mjs';
import { cb2y, fred as fredSeries } from './lib/corr-sources.mjs';

const __dir = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i === -1 ? d : process.argv[i + 1]; };
const OUT = arg('out', join(__dir, '..', 'dashboard', 'desk', 'data', 'drivers.json'));
const UA = { 'User-Agent': 'Mozilla/5.0 (my-trading-project desk)' };
const warns = [];
const r2 = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Number(n.toFixed(d)));
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

// Source actually used for each series this run, written to drivers.json as `src` for the desk's links.
const SRC = {};
async function fred(id, days = 800) {
  const r = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${daysAgo(days)}`, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`FRED ${id}: HTTP ${r.status}`);
  const rows = (await r.text()).trim().split(/\r?\n/).slice(1)
    .map((l) => { const [d, v] = l.split(','); return { d, v: v === '.' || v === '' ? null : +v }; })
    .filter((x) => x.v != null && Number.isFinite(x.v));
  // FRED repeats some series a day late: add the days the original publisher (Treasury, NY Fed) already has.
  SRC[id] = `fred:${id}`;
  if (hasFast(id) && rows.length) {
    const { points, error } = await freshTail(id, rows[rows.length - 1].d);
    if (error) warns.push(error);
    if (points.length) { points.forEach(([d, v]) => rows.push({ d, v })); SRC[id] = FAST_SRC[id]; }
  }
  return rows;
}
async function yahoo(sym, range = '2y') {
  let err;
  for (const host of ['query1', 'query2']) {
    try {
      const r = await fetch(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`, { headers: UA, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const res = (await r.json())?.chart?.result?.[0];
      const c = res?.indicators?.quote?.[0]?.close || [];
      const out = [];
      (res?.timestamp || []).forEach((t, i) => { if (c[i] != null) out.push({ d: new Date(t * 1000).toISOString().slice(0, 10), v: c[i] }); });
      if (!out.length) throw new Error('empty');
      return out;
    } catch (e) { err = e; }
  }
  throw new Error(`Yahoo ${sym}: ${err.message}`);
}
const safe = async (label, fn) => { try { return await fn(); } catch (e) { warns.push(`${label}: ${e.message}`); return null; } };
// Monthly FRED dates (YYYY-MM-01) shifted back k months. Year-on-year and n-month paces compare a month with the
// same calendar month k back, never "k rows back": a month the agency never published (October 2025 CPI, lost to
// the shutdown) would otherwise turn a 12-month change into a 13-month one without saying so.
const monthBack = (d, k) => { const [y, m] = d.split('-').map(Number), t = y * 12 + (m - 1) - k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; };
// Value on or before a date.
const at =(rows, date) => { let v = null; for (const r of rows) { if (r.d > date) break; v = r.v; } return v; };
const last = (rows) => rows[rows.length - 1];
const weekly = (rows, n = 52) => { const out = []; for (let i = rows.length - 1; i >= 0 && out.length < n; i -= 5) out.unshift([rows[i].d, r2(rows[i].v, 3)]); return out; };
const pctile = (arr, v) => Math.round((arr.filter((x) => x <= v).length / arr.length) * 100);

const out = { generatedAt: new Date().toISOString() };

// ---------- liquidity (06) ----------
out.liquidity = await safe('liquidity', async () => {
  const [walcl, tga, rrp] = await Promise.all([fred('WALCL'), fred('WTREGEN'), fred('RRPONTSYD')]);
  // Units: WALCL and WTREGEN in $ millions, RRPONTSYD in $ billions. Net = Fed assets - TGA - RRP, in $bn, per Fed week.
  const series = walcl.map((w) => ({ d: w.d, v: w.v / 1000 - (at(tga, w.d) ?? 0) / 1000 - (at(rrp, w.d) ?? 0) })).filter((x) => x.v);
  const n = series.length, now = series[n - 1];
  return {
    asOf: now.d, netBn: Math.round(now.v), chg4wBn: Math.round(now.v - series[n - 5].v), chg13wBn: Math.round(now.v - series[n - 14].v),
    parts: { fedBn: Math.round(last(walcl).v / 1000), tgaBn: Math.round(last(tga).v / 1000), rrpBn: Math.round(last(rrp).v) },
    history: series.slice(-104).map((x) => [x.d, Math.round(x.v)]),
  };
});

// ---------- gold driver stack (23) ----------
out.gold = await safe('gold', async () => {
  const [real, usd, gold, vix, hy] = await Promise.all([fred('DFII10'), yahoo('DX-Y.NYB'), yahoo('GC=F'), yahoo('^VIX'), fred('BAMLH0A0HYM2')]);
  const block = (rows, lookback = 260) => {
    const n = rows.length, now = rows[n - 1].v, w1 = rows[Math.max(0, n - 6)].v, m3 = rows[Math.max(0, n - 64)].v;
    const win = rows.slice(-lookback).map((x) => x.v);
    return { asOf: rows[n - 1].d, value: r2(now), chg1w: r2(now - w1), chg3m: r2(now - m3), pctile1y: pctile(win, now), history: weekly(rows) };
  };
  // DXY (ICE, intraday on Yahoo) since 2026-12-01: the Fed's broad dollar index (DTWEXBGS) is a weekly release, up to
  // a week old. Narrower (EUR-heavy) but the dollar index traders quote. Key kept so older snapshots still read.
  return { realYield10y: block(real), dollarBroad: { ...block(usd), index: 'DXY' }, goldFutures: block(gold), vix: block(vix), hySpread: block(hy) };
});

// ---------- US curve regimes (03 / 03.1) ----------
out.curve = await safe('curve', async () => {
  const ids = { '3M': 'DGS3MO', '2Y': 'DGS2', '5Y': 'DGS5', '10Y': 'DGS10', '30Y': 'DGS30' };
  const s = Object.fromEntries(await Promise.all(Object.entries(ids).map(async ([k, id]) => [k, await fred(id, 500)])));
  const dates = s['10Y'].map((x) => x.d), dLast = dates[dates.length - 1];
  const ago = (n) => dates[Math.max(0, dates.length - 1 - n)];
  // Bull = yields fell, bear = yields rose; steepener = back end higher relative to front, flattener = the reverse.
  // Twist = the two legs moved in opposite directions by 2bp or more each (Alfie's MMH terminal): the level label
  // would hide that one end rallied while the other sold off. Reads follow the same terminal.
  const READ = {
    'bull steepener': 'short end leads lower: easing priced in · growth up, inflation down',
    'bear steepener': 'long end leads higher: term premium, reflation · growth up, inflation up',
    'bear flattener': 'short end leads higher: hikes priced in · growth down, inflation up',
    'bull flattener': 'long end leads lower: growth scare · growth down, inflation down',
    'steepener twist': 'short end down, long end up: easing with inflation worry',
    'flattener twist': 'short end up, long end down: tightening that markets think will slow growth',
    unchanged: 'no meaningful move',
  };
  const regime = (front, back, from) => {
    const df = at(s[front], dLast) - at(s[front], from), db = at(s[back], dLast) - at(s[back], from);
    const level = (df + db) / 2, slope = db - df;
    const base = { level: r2(level), slope: r2(slope), frontBp: Math.round(df * 100), backBp: Math.round(db * 100) };
    let tag;
    if (Math.abs(slope) < 0.03 && Math.abs(level) < 0.03) tag = 'unchanged';
    else if (df <= -0.02 && db >= 0.02) tag = 'steepener twist';
    else if (df >= 0.02 && db <= -0.02) tag = 'flattener twist';
    else tag = `${level < 0 ? 'bull' : 'bear'} ${slope > 0 ? 'steepener' : 'flattener'}`;
    return { tag, read: READ[tag], ...base };
  };
  const PAIRS = [['3M', '2Y'], ['2Y', '5Y'], ['2Y', '10Y'], ['5Y', '30Y'], ['10Y', '30Y']];
  return {
    asOf: dLast,
    yields: Object.fromEntries(Object.keys(ids).map((k) => [k, { now: r2(at(s[k], dLast)), w1: r2(at(s[k], ago(5))), m1: r2(at(s[k], ago(21))), m3: r2(at(s[k], ago(63))) }])),
    pairs: PAIRS.map(([f, b]) => ({
      name: `${f.toLowerCase()}${b.toLowerCase()}`, front: f, back: b,
      spreadBp: Math.round((at(s[b], dLast) - at(s[f], dLast)) * 100),
      w1: regime(f, b, ago(5)), m1: regime(f, b, ago(21)),
      history: weekly(s[b].map((x) => ({ d: x.d, v: (x.v - (at(s[f], x.d) ?? x.v)) * 100 }))),
    })),
  };
});

// ---------- US growth breadth (04) ----------
out.growth = await safe('growth', async () => {
  // Each series is read as a stronger or weaker economy. invert: a rise means weaker (claims, unemployment,
  // delinquencies). Core inflation and wages rising = a hotter economy, so they read 'stronger', not 'better'. yoy: compare year-on-year rates, not levels.
  const SERIES = [
    { group: 'leading', id: 'ICSA', label: 'Initial jobless claims (4-week avg)', invert: true, smooth: 4 },
    { group: 'leading', id: 'PERMIT', label: 'Building permits' },
    { group: 'leading', id: 'T10Y2Y', label: 'Yield curve 10y-2y', diff: true },
    { group: 'leading', id: 'UMCSENT', label: 'Consumer sentiment (Michigan)' },
    { group: 'leading', id: 'NEWORDER', label: 'Core capital goods orders' },
    { group: 'coincident', id: 'PAYEMS', label: 'Nonfarm payrolls' },
    { group: 'coincident', id: 'INDPRO', label: 'Industrial production' },
    { group: 'coincident', id: 'RRSFS', label: 'Real retail sales' },
    { group: 'coincident', id: 'W875RX1', label: 'Real income ex transfers' },
    { group: 'lagging', id: 'UNRATE', label: 'Unemployment rate', invert: true, diff: true },
    { group: 'lagging', id: 'CPILFESL', label: 'Core CPI (year on year)', yoy: true },
    { group: 'lagging', id: 'CES0500000003', label: 'Average hourly earnings (year on year)', yoy: true },
    { group: 'lagging', id: 'DRCCLACBS', label: 'Credit card delinquency rate', invert: true, diff: true },
  ];
  const rows = [];
  for (const s of SERIES) {
    const data = await safe(`growth ${s.id}`, () => fred(s.id, 1200));
    if (!data || data.length < 6) continue;
    let vals = data.map((x) => x.v);
    if (s.smooth) vals = vals.map((_, i) => (i < s.smooth - 1 ? null : vals.slice(i - s.smooth + 1, i + 1).reduce((a, b) => a + b, 0) / s.smooth));
    const dates = data.map((x) => x.d);
    let series = dates.map((d, i) => ({ d, v: vals[i] })).filter((x) => x.v != null);
    if (s.yoy) { const byD = new Map(series.map((x) => [x.d, x.v])); series = series.map((x) => { const prev = byD.get(monthBack(x.d, 12)); return { d: x.d, v: prev ? (x.v / prev - 1) * 100 : null }; }).filter((x) => x.v != null); }
    const n = series.length, now = series[n - 1];
    const back = at(series, new Date(Date.parse(now.d) - 92 * 864e5).toISOString().slice(0, 10));
    const back2 = at(series, new Date(Date.parse(now.d) - 184 * 864e5).toISOString().slice(0, 10));
    const change = s.diff || s.yoy ? now.v - back : (now.v / back - 1) * 100;
    const prevChange = s.diff || s.yoy ? back - back2 : (back / back2 - 1) * 100;
    const sign = (x) => (Math.abs(x) < 1e-9 ? 0 : x > 0 ? 1 : -1) * (s.invert ? -1 : 1);
    rows.push({
      group: s.group, id: s.id, label: s.label, asOf: now.d, value: r2(now.v), unit: s.yoy ? '% y/y' : s.diff ? '' : '',
      chg3m: r2(change), chg3mUnit: s.diff || s.yoy ? 'pt' : '%',
      read: sign(change) > 0 ? 'stronger' : sign(change) < 0 ? 'weaker' : 'flat',
      // Second derivative: is the 3-month change better than the 3 months before? "Bad to less bad" lives here.
      turning: sign(change - prevChange) > 0 ? 'accelerating' : sign(change - prevChange) < 0 ? 'decelerating' : 'steady',
      history: weekly(series.map((x) => ({ d: x.d, v: x.v })), 40),
    });
  }
  const breadth = Object.fromEntries(['leading', 'coincident', 'lagging'].map((g) => {
    const xs = rows.filter((r) => r.group === g);
    return [g, { stronger: xs.filter((r) => r.read === 'stronger').length, weaker: xs.filter((r) => r.read === 'weaker').length, n: xs.length }];
  }));
  return { series: rows, breadth };
});

// ---------- US inflation glide path (05 / FX II) ----------
out.inflation = await safe('inflation', async () => {
  const build = async (id, label) => {
    const s = await fred(id, 900);
    const n = s.length, byD = new Map(s.map((x) => [x.d, x.v])), lastD = s[n - 1].d, lastV = s[n - 1].v;
    const change = (d, k) => { const b = byD.get(monthBack(d, k)), v = byD.get(d); return b && v ? v / b : null; };
    const momPrev = byD.get(monthBack(lastD, 1));
    // Year on year for the newest month that has its base month; yoyAsOf says which month that is.
    const yoyRow = [...s].reverse().find((x) => change(x.d, 12) != null);
    const yoy = yoyRow ? (change(yoyRow.d, 12) - 1) * 100 : null;
    const ann = (k) => { const c = change(lastD, k); return c == null ? null : (c ** (12 / k) - 1) * 100; };
    const c3 = change(lastD, 3), pace3 = c3 == null ? null : Math.pow(c3, 1 / 3) - 1;   // average monthly pace, last 3 months
    // Where year on year lands each month for the next 6 if the monthly pace is held, halved, doubled or zero.
    const scen = { 'pace doubles': pace3 * 2, 'pace held': pace3, 'pace halves': pace3 / 2, 'prices flat': 0 };
    const paths = pace3 == null ? {} : Object.fromEntries(Object.entries(scen).map(([k, m]) => {
      const p = [];
      for (let h = 1; h <= 6; h++) { const base = byD.get(monthBack(monthBack(lastD, -h), 12)); p.push(base ? r2((lastV * (1 + m) ** h / base - 1) * 100) : null); }
      return [k, p];
    }));
    return { id, label, asOf: lastD, yoy: r2(yoy), yoyAsOf: yoyRow?.d ?? null, ann3m: r2(ann(3)), ann6m: r2(ann(6)), lastMoM: momPrev ? r2((lastV / momPrev - 1) * 100, 2) : null, history: s.slice(-25).map((x) => { const c = change(x.d, 12); return [x.d, c == null ? null : r2((c - 1) * 100)]; }).filter((x) => x[1] != null), paths };
  };
  const [headline, core, be] = await Promise.all([build('CPIAUCSL', 'CPI'), build('CPILFESL', 'Core CPI'), fred('T5YIE', 60)]);
  return { headline, core, breakeven5y: { asOf: last(be).d, value: r2(last(be).v) }, target: 2 };
});

// ---------- bounce check (Alfie / 00.4) and stock-bond correlation (08) ----------
const eq = await safe('equities', async () => Object.fromEntries(await Promise.all(['SPY', 'RSP', 'IWM', 'SPHB', 'SPLV', 'TLT', '^VIX'].map(async (t) => [t, await yahoo(t)]))));
const rets = (rows) => rows.map((x, i) => (i ? Math.log(x.v / rows[i - 1].v) : null));
if (eq) {
  out.bounce = await safe('bounce', async () => {
    const spy = eq.SPY, n = spy.length, d = spy[n - 1].d;
    const ch = (rows, k) => (at(rows, d) / at(rows, spy[n - 1 - k].d) - 1) * 100;
    const rel = (a, b, k) => ch(eq[a], k) - ch(eq[b], k);
    const r = rets(spy).slice(-20);
    const realised = Math.sqrt(r.reduce((s, x) => s + x * x, 0) / r.length) * Math.sqrt(252) * 100;
    const vixNow = at(eq['^VIX'], d);
    const dgs2 = await fred('DGS2', 60);
    const twoYchg = (at(dgs2, d) - at(dgs2, spy[n - 6].d)) * 100;
    // Which bottomed first over the last 3 months: long bonds (TLT) or the S&P? Durable bounces see bonds turn first.
    const lowDate = (rows) => rows.slice(-63).reduce((m, x) => (x.v < m.v ? x : m)).d;
    const bondsLow = lowDate(eq.TLT), spyLow = lowDate(spy);
    const checks = [
      { key: 'vol', label: 'Implied vol vs realised (VIX vs S&P 20-day realised)', value: `${r2(vixNow, 1)} vs ${r2(realised, 1)}`, read: vixNow < realised ? 'positioning' : 'durable', why: vixNow < realised ? 'implied vol below realised: hedges were sold into the bounce' : 'implied vol still above realised: no hedge dump' },
      { key: 'rates', label: 'US 2y yield over the last week', value: `${twoYchg > 0 ? '+' : ''}${Math.round(twoYchg)}bp`, read: ch(spy, 5) > 0 && twoYchg > 5 ? 'positioning' : 'durable', why: ch(spy, 5) > 0 && twoYchg > 5 ? 'stocks up while the 2y rose: rates gave no relief' : 'rates not fighting the move' },
      { key: 'breadth', label: 'Equal-weight S&P vs S&P, 20 days', value: `${rel('RSP', 'SPY', 20) > 0 ? '+' : ''}${r2(rel('RSP', 'SPY', 20), 1)}%`, read: rel('RSP', 'SPY', 20) > 0 ? 'durable' : 'positioning', why: 'breadth confirms when the average stock keeps up' },
      { key: 'smallcaps', label: 'Small caps vs S&P, 20 days', value: `${rel('IWM', 'SPY', 20) > 0 ? '+' : ''}${r2(rel('IWM', 'SPY', 20), 1)}%`, read: rel('IWM', 'SPY', 20) > 0 ? 'durable' : 'positioning', why: 'small caps lead in durable recoveries' },
      { key: 'beta', label: 'High beta vs low volatility, 20 days', value: `${rel('SPHB', 'SPLV', 20) > 0 ? '+' : ''}${r2(rel('SPHB', 'SPLV', 20), 1)}%`, read: rel('SPHB', 'SPLV', 20) > 0 ? 'durable' : 'positioning', why: 'high beta outperforming while yields hold is risk appetite returning' },
      { key: 'order', label: 'Which bottomed first (3 months)', value: `bonds ${bondsLow}, S&P ${spyLow}`, read: bondsLow <= spyLow ? 'durable' : 'positioning', why: bondsLow <= spyLow ? 'bonds turned before equities' : 'equities turned without bonds leading' },
    ];
    return { asOf: d, spy5d: r2(ch(spy, 5), 1), spy20d: r2(ch(spy, 20), 1), checks, durable: checks.filter((c) => c.read === 'durable').length, n: checks.length };
  });
  out.stockBond = await safe('stockBond', async () => {
    const spy = eq.SPY, tlt = eq.TLT, dates = spy.map((x) => x.d).filter((d) => tlt.some((t) => t.d === d));
    const pairs = dates.map((d, i) => (i ? [Math.log(at(spy, d) / at(spy, dates[i - 1])), Math.log(at(tlt, d) / at(tlt, dates[i - 1]))] : null)).slice(1);
    const corr = (xs) => { const n = xs.length, ma = xs.reduce((s, x) => s + x[0], 0) / n, mb = xs.reduce((s, x) => s + x[1], 0) / n; let c = 0, va = 0, vb = 0; for (const [a, b] of xs) { c += (a - ma) * (b - mb); va += (a - ma) ** 2; vb += (b - mb) ** 2; } return c / Math.sqrt(va * vb); };
    const hist = [];
    for (let i = 60; i <= pairs.length; i += 5) hist.push([dates[i], r2(corr(pairs.slice(i - 60, i)))]);
    const now = r2(corr(pairs.slice(-60)));
    return { asOf: dates[dates.length - 1], corr60d: now, read: now > 0.2 ? 'positive: bonds amplify equity moves (inflation-driven regime)' : now < -0.2 ? 'negative: bonds hedge equities (growth-driven regime)' : 'near zero: no reliable hedge', history: hist.slice(-80) };
  });
}

// ---------- market regimes (00.9) ----------
// Each market as trend (close vs 21-day EMA) × volatility (20-day vs its 1-year median), with how long such
// states have lasted over the last 1,600 sessions. Replaces the old 50-day pair regimes.
out.regimes = await safe('regimes', async () => {
  const FEED = { EUR: ['EURUSD=X', false], GBP: ['GBPUSD=X', false], AUD: ['AUDUSD=X', false], NZD: ['NZDUSD=X', false], JPY: ['JPY=X', true], CHF: ['CHF=X', true], CAD: ['CAD=X', true] };
  const usd = {};
  for (const [c, [sym, inv]] of Object.entries(FEED)) usd[c] = new Map((await yahoo(sym, '10y')).map((x) => [x.d, inv ? 1 / x.v : x.v]));
  const dates = [...usd.EUR.keys()].filter((d) => Object.values(usd).every((m) => m.has(d)));
  const val = (c, d) => (c === 'USD' ? 1 : usd[c].get(d));
  const ORDER = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
  const series = [];
  for (let i = 0; i < ORDER.length; i++) for (let j = i + 1; j < ORDER.length; j++) {
    const b = ORDER[i], q = ORDER[j];
    series.push([b + q, 'FX', dates.map((d) => ({ d, v: val(b, d) / val(q, d) }))]);
  }
  const OTHER = [['DXY', 'DX-Y.NYB', 'FX'], ['S&P 500', '^GSPC', 'Equity'], ['Nasdaq 100', '^NDX', 'Equity'], ['Russell 2000', '^RUT', 'Equity'], ['DAX', '^GDAXI', 'Equity'],
    ['Gold', 'GC=F', 'Commodity'], ['WTI oil', 'CL=F', 'Commodity'], ['Bitcoin', 'BTC-USD', 'Crypto']];
  for (const [name, sym, group] of OTHER) { const s = await safe(`regimes ${name}`, () => yahoo(sym, '10y')); if (s) series.push([name, group, s.filter((x) => x.v > 0)]); }
  const LABEL = { 'up-calm': 'rising, calm', 'up-volatile': 'rising, volatile', 'down-calm': 'falling, calm', 'down-volatile': 'falling, volatile' };
  const rows = [];
  for (const [name, group, s] of series) {
    const st = regimeStates(s), sum = regimeSummary(st);
    if (!sum) { warns.push(`regimes ${name}: under ${252 + 20} sessions`); continue; }
    const last = st[st.length - 1];
    rows.push({
      name, group, asOf: last.d, state: sum.state, trend: last.trend, vol: last.vol, regime: LABEL[sum.state], days: sum.days,
      pStay: r2(sum.pStay, 3), p21: r2(sum.p21, 3), usualRun: r2(sum.usualRun, 1), distPct: r2(last.distPct), volRatio: r2(last.volRatio), sample: sum.sample,
    });
  }
  if (rows.length < 30) throw new Error(`only ${rows.length} markets`);
  return {
    asOf: dates[dates.length - 1],
    method: 'Trend: close vs its 21-day EMA. Volatility: 20-day stdev of daily moves vs its 1-year median. Odds: over the last 1,600 sessions, share of days in this state still in it the next day / 21 sessions later. Usual run: average length of a finished stretch in this state.',
    rows,
  };
});

// ---------- real 2y gap (Rates Pricing page) ----------
// Each currency's 2y yield minus the inflation Market Context expects (the scorecard's auto-filled projection),
// and every pair's real gap, with its 1-month change against the pair's 1-month move.
out.realGap = await safe('realGap', async () => {
  const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
  const dataDir = dirname(OUT);
  const card = readdirSync(dataDir).filter((f) => /^scorecard-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse()
    .map((f) => JSON.parse(readFileSync(join(dataDir, f), 'utf8'))).find((c) => c?.currencies?.USD?.auto?.inflation);
  if (!card) throw new Error('no scorecard with Market Context inflation');
  const infl = {}, inflSrc = {};
  for (const c of CCYS) {
    const a = card.currencies[c]?.auto?.inflation || {}, p = parsePct(a.projection), v = parsePct(a.value);
    infl[c] = p ?? v; inflSrc[c] = p != null ? 'forecast' : v != null ? 'latest' : null;
  }
  const y2 = {}, notes = {};
  const series = async (c) => (c === 'USD' ? fredSeries('DGS2', 1) : cb2y(c));
  for (const c of CCYS) {
    try {
      const m = [...(await series(c))].sort((a, b) => (a[0] < b[0] ? -1 : 1)), n = m.length;
      y2[c] = n ? { now: m[n - 1][1], m1: n > 21 ? m[n - 22][1] : null, asOf: m[n - 1][0] } : null;
    } catch (e) { y2[c] = null; notes[c] = /no free daily/.test(e.message) ? 'no free daily 2Y yield' : '2Y yield unavailable today'; }
  }
  const FEED = { EUR: ['EURUSD=X', false], GBP: ['GBPUSD=X', false], AUD: ['AUDUSD=X', false], NZD: ['NZDUSD=X', false], JPY: ['JPY=X', true], CHF: ['CHF=X', true], CAD: ['CAD=X', true] };
  const usd = { USD: null };
  for (const [c, [sym, inv]] of Object.entries(FEED)) usd[c] = new Map((await yahoo(sym, '3mo')).map((x) => [x.d, inv ? 1 / x.v : x.v]));
  const dates = [...usd.EUR.keys()].filter((d) => Object.entries(usd).every(([c, m]) => c === 'USD' || m.has(d)));
  const val = (c, d) => (c === 'USD' ? 1 : usd[c].get(d)), dNow = dates[dates.length - 1], dAgo = dates[dates.length - 22];
  const pairs = {};
  for (const b of CCYS) for (const q of CCYS) if (b !== q) pairs[b + q] = { m1Pct: ((val(b, dNow) / val(q, dNow)) / (val(b, dAgo) / val(q, dAgo)) - 1) * 100 };
  const r = realGap({ y2, infl, pairs });
  return {
    asOf: dNow, scorecardWeek: card.monday || null,
    currencies: r.currencies.map((c) => ({ ccy: c.ccy, y2: r2(c.y2), infl: r2(c.infl, 1), inflSrc: inflSrc[c.ccy], real: r2(c.real), chg1m: r2(c.chg1m), y2AsOf: y2[c.ccy]?.asOf })),
    pairs: r.pairs.map((p) => ({ pair: p.pair, nominal: r2(p.nominal), real: r2(p.real), chg1m: r2(p.chg1m), pairM1: r2(p.pairM1), follows: p.follows })),
    missing: r.missing.map((c) => ({ ccy: c, why: notes[c] || (infl[c] == null ? 'no inflation forecast' : '2Y yield unavailable today') })),
    method: 'Real 2y = 2y government yield minus the inflation Market Context expects over the next year (its forecast; latest print if none). Pair gap = base minus quote, in percentage points. 1-month change holds today\'s inflation forecast fixed, so it is the change in the 2y yields. Following = the pair moved the same way as its real gap over the last 21 sessions (gaps that moved under 5bp are not called). 2Y yields: FRED (US), Bundesbank, Bank of England, Japan Ministry of Finance, Bank of Canada, RBA.',
  };
});

// ---------- unusual moves (Alfie's vol-adjusted z ranking) ----------
// Each market's last-day and 5-day move divided by its own typical move: the standard deviation of daily moves over
// the 60 sessions before. |z| of 2 or more is a move it makes about one day in twenty. Yields move in bp, not %.
out.moves = await safe('moves', async () => {
  const LIST = [
    ['DXY', 'DX-Y.NYB', 'FX'], ['EURUSD', 'EURUSD=X', 'FX'], ['GBPUSD', 'GBPUSD=X', 'FX'], ['USDJPY', 'JPY=X', 'FX'], ['AUDUSD', 'AUDUSD=X', 'FX'],
    ['NZDUSD', 'NZDUSD=X', 'FX'], ['USDCAD', 'CAD=X', 'FX'], ['USDCHF', 'CHF=X', 'FX'], ['AUDJPY', 'AUDJPY=X', 'FX'],
    ['Gold', 'GC=F', 'Commodity'], ['Silver', 'SI=F', 'Commodity'], ['WTI oil', 'CL=F', 'Commodity'], ['Brent oil', 'BZ=F', 'Commodity'], ['Copper', 'HG=F', 'Commodity'], ['Natural gas', 'NG=F', 'Commodity'],
    ['S&P 500', '^GSPC', 'Equity'], ['Nasdaq 100', '^NDX', 'Equity'], ['Euro Stoxx 50', '^STOXX50E', 'Equity'], ['Nikkei 225', '^N225', 'Equity'],
    ['VIX', '^VIX', 'Risk'], ['US 10Y yield', '^TNX', 'Rates', 'bp'], ['US 3M yield', '^IRX', 'Rates', 'bp'], ['Bitcoin', 'BTC-USD', 'Crypto'],
  ];
  const rows = [];
  for (const [name, sym, group, unit = '%'] of LIST) {
    const s = await safe(`moves ${name}`, () => yahoo(sym, '6mo'));
    if (!s || s.length < 70) continue;
    const ch = (a, b) => (unit === 'bp' ? (a - b) * 100 : (a / b - 1) * 100);
    const d = s.map((x, i) => (i ? ch(x.v, s[i - 1].v) : null)).slice(1), n = d.length;
    const win = d.slice(n - 66, n - 6), mean = win.reduce((a, b) => a + b, 0) / win.length;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / (win.length - 1));
    const m1 = d[n - 1], m5 = ch(s[s.length - 1].v, s[s.length - 6].v);
    rows.push({ name, group, unit, asOf: s[s.length - 1].d, move1d: r2(m1), move5d: r2(m5), z1d: r2(m1 / sd, 1), z5d: r2(m5 / (sd * Math.sqrt(5)), 1), typical: r2(sd), spark: s.slice(-30).map((x) => r2(x.v, 4)) });
  }
  if (rows.length < 10) throw new Error(`only ${rows.length} markets`);
  // The date most markets share (Bitcoin trades at weekends and would otherwise date the whole list).
  const counts = rows.reduce((m, r) => ({ ...m, [r.asOf]: (m[r.asOf] || 0) + 1 }), {});
  return { asOf: Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0], method: 'Move divided by the standard deviation of daily moves over the 60 sessions before the last 5; the 5-day z uses that times √5.', rows };
});

// ---------- usual reaction (Alfie's "X better than rates and oil explain") ----------
// Each market's last move against what its 20-session sensitivity to the US 10y and oil predicted.
// Spec: docs/superpowers/specs/2026-12-18-usual-reaction-design.md.
out.reaction = await safe('reaction', async () => {
  const LIST = [
    ['DXY', 'DX-Y.NYB', 'FX'], ['EURUSD', 'EURUSD=X', 'FX'], ['GBPUSD', 'GBPUSD=X', 'FX'], ['USDJPY', 'JPY=X', 'FX'], ['AUDUSD', 'AUDUSD=X', 'FX'],
    ['NZDUSD', 'NZDUSD=X', 'FX'], ['USDCAD', 'CAD=X', 'FX'], ['USDCHF', 'CHF=X', 'FX'], ['AUDJPY', 'AUDJPY=X', 'FX'],
    ['S&P 500', '^GSPC', 'Equity'], ['Nasdaq 100', '^NDX', 'Equity'], ['Russell 2000', '^RUT', 'Equity'], ['DAX', '^GDAXI', 'Equity'], ['Gold', 'GC=F', 'Commodity'],
  ];
  const [rate, oil] = await Promise.all([yahoo('^TNX', '6mo'), yahoo('CL=F', '6mo')]);
  const rows = [];
  for (const [name, sym, group] of LIST) {
    const s = await safe(`reaction ${name}`, () => yahoo(sym, '6mo'));
    if (!s) continue;
    const r = reactionRow(alignMoves(s, rate, oil));
    if (!r) { warns.push(`reaction ${name}: not enough shared days`); continue; }
    const prev = at(s, r.asOf) / (1 + r.move / 100);   // prior close, to show index gaps in points
    const c = (x) => ({ d5: r2(x.d5), d20: r2(x.d20), d60: r2(x.d60), trend: x.trend });
    rows.push({
      name, group, sym, asOf: r.asOf, move: r2(r.move), expected: r2(r.expected), gap: r2(r.gap), gapZ: r2(r.gapZ, 1), gap5d: r2(r.gap5d),
      gapPts: group === 'FX' ? null : r2((r.gap / 100) * prev, 1), r2: r2(r.r2), bRate: r2(r.bRate, 4), bOil: r2(r.bOil, 3), read: r.read,
      corr: { rate: c(r.corr.rate), oil: c(r.corr.oil) },
    });
  }
  if (rows.length < 8) throw new Error(`only ${rows.length} markets`);
  const counts = rows.reduce((m, x) => ({ ...m, [x.asOf]: (m[x.asOf] || 0) + 1 }), {});
  const asOf = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const dr = alignMoves(rate, rate, oil);   // the drivers' own last moves, on the shared date
  const i = dr.dates.lastIndexOf(asOf);
  return {
    asOf, drivers: i < 0 ? null : { rateBp: r2(dr.x1[i], 1), oilPct: r2(dr.x2[i]) },
    method: 'Fit: market % move = a + b1 × US 10y bp move + b2 × WTI % move, over the 20 sessions before the last. Expected = b1 × 10y + b2 × oil on the last day (drift left out). Gap = actual − expected; gap × = gap ÷ the fit\'s usual miss. Correlations of daily moves over 5, 20 and 60 sessions.',
    rows,
  };
});

// ---------- commodity curve shape ----------
// Front futures month against the months after it (Yahoo carries each contract). Front above later months =
// backwardation: supply tight now. Front below = contango: supply ample, storage paid for. Compared with the same
// contracts a month ago, so the change is the curve itself, not a roll.
out.commodityCurves = await safe('commodityCurves', async () => {
  const CODES = 'FGHJKMNQUVXZ';
  const months = (k) => { const d = new Date(); return Array.from({ length: k }, (_, i) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1)); return { code: CODES[t.getUTCMonth()] + String(t.getUTCFullYear()).slice(2), label: t.toLocaleString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' }) }; }); };
  const LIST = [
    { key: 'WTI', name: 'WTI crude oil', root: 'CL', ex: 'NYM', ccy: 'CAD', why: 'Canada exports oil; Japan imports it.' },
    { key: 'BRENT', name: 'Brent crude oil', root: 'BZ', ex: 'NYM', ccy: 'CAD', why: 'The world oil price; Europe and Japan import it.' },
    { key: 'NG', name: 'US natural gas', root: 'NG', ex: 'NYM', ccy: 'EUR', why: 'Gas costs weigh on Europe\'s industry and trade balance. Seasonal: winter months always trade higher, so compare with a month ago, not with zero.' },
    { key: 'HG', name: 'Copper', root: 'HG', ex: 'CMX', ccy: 'AUD', why: 'China\'s building and grid demand; Australia and Chile export it.' },
    { key: 'GC', name: 'Gold', root: 'GC', ex: 'CMX', ccy: 'CHF', why: 'Gold is normally in contango (carry); backwardation means physical is scarce.' },
  ];
  const res = [];
  for (const c of LIST) {
    const pts = [];
    for (const m of months(14)) {
      const s = await yahoo(`${c.root}${m.code}.${c.ex}`, '3mo').catch(() => null); // expired months answer 404: expected, not a warning
      if (!s || s.length < 5 || s[s.length - 1].d < daysAgo(6)) continue; // expired or untraded contract
      pts.push({ month: m.label, now: r2(s[s.length - 1].v, 3), m1: r2(at(s, daysAgo(30)), 3) });
      if (pts.length >= 7) break;
    }
    if (pts.length < 4) { warns.push(`commodityCurves ${c.key}: only ${pts.length} months`); continue; }
    const far = pts[Math.min(6, pts.length - 1)];
    const spread = (k) => (pts[0][k] && far[k] ? r2((pts[0][k] / far[k] - 1) * 100) : null);
    const now = spread('now'), ago = spread('m1');
    res.push({ ...c, front: pts[0].month, far: far.month, spreadPct: now, spreadPct1m: ago, shape: now > 0.5 ? 'backwardation' : now < -0.5 ? 'contango' : 'flat', points: pts });
  }
  const [gc, si] = await Promise.all([yahoo('GC=F', '2y'), yahoo('SI=F', '2y')]);
  const ratio = gc.filter((x) => at(si, x.d)).map((x) => ({ d: x.d, v: x.v / at(si, x.d) }));
  const win = ratio.slice(-252).map((x) => x.v), nowR = last(ratio).v;
  return {
    asOf: daysAgo(0), method: 'Spread = front month vs the 7th listed month (or the furthest found), in %. Above +0.5% backwardation, below -0.5% contango.',
    curves: res,
    goldSilver: { asOf: last(ratio).d, value: r2(nowR, 1), chg1m: r2(nowR - ratio[Math.max(0, ratio.length - 22)].v, 1), pctile1y: pctile(win, nowR), history: weekly(ratio) },
  };
});

out.src = SRC;   // FRED id -> source actually used this run (fred:ID, treasury:..., nyfed:rrp)
out.warns = warns;
writeFileSync(OUT, JSON.stringify(out) + '\n');
console.log(`liquidity ${out.liquidity?.netBn}bn (4w ${out.liquidity?.chg4wBn}) · real 10y ${out.gold?.realYield10y?.value} · curve ${out.curve?.pairs?.map((p) => `${p.name} ${p.m1.tag}`).join(', ')}`);
console.log(`growth breadth ${JSON.stringify(out.growth?.breadth)} · core CPI y/y ${out.inflation?.core?.yoy} 3m ann ${out.inflation?.core?.ann3m}`);
console.log(`bounce durable ${out.bounce?.durable}/${out.bounce?.n} · stock-bond corr ${out.stockBond?.corr60d} · regimes ${out.regimes?.rows?.length}`);
if (warns.length) console.log('Warnings:\n  ' + warns.join('\n  '));
console.log(`Wrote ${OUT}`);
