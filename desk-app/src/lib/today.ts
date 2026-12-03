import { ymd } from './dates';
import { CCYS, ccyBias, entryScore, pairSuggestions, type Bias, type Checklist } from './bias';
import { linkStatus, type CountryReads, type Link, type Print } from './links';

/** YYYY-MM-DD of the previous weekday (local date). Monday, Saturday and Sunday all give Friday. */
export function lastSession(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return ymd(d);
}

const KINDS = ['inflation', 'growth', 'labour'] as const;
type Kind = (typeof KINDS)[number];

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === 'string' && x ? x : null);
const dayDiff = (from: string, to: string): number => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 864e5);
const latestOf = (biases: Bias[], ccy: string) => ccyBias(biases, ccy)?.history[0];

/** Prints released on or after `since`, newest first; touchesBias when the currency has a currency bias at all (any direction, neutral included). */
export function overnight(reads: CountryReads | null, biases: Bias[], since: string) {
  const rows: { ccy: string; kind: Kind; print: Print; touchesBias: boolean }[] = [];
  for (const [ccy, prints] of Object.entries(reads?.currencies ?? {})) {
    const touchesBias = !!latestOf(biases, ccy);
    for (const kind of KINDS) {
      const print = prints?.[kind];
      if (print && print.released >= since) rows.push({ ccy, kind, print, touchesBias });
    }
  }
  rows.sort((a, b) => (a.print.released < b.print.released ? 1 : a.print.released > b.print.released ? -1 : 0));
  return { rows, touching: rows.filter((r) => r.touchesBias).length };
}

export type BiasRow = {
  ccy: string;
  score: number | null;
  age: number | null;
  flag: 'not holding' | 'new data' | 'fine' | 'no bias';
  detail: string;
};

/** One row per currency: score, view age, and the reason (if any) to look at it again. */
export function biasRows(
  biases: Bias[],
  checklist: Checklist | null,
  links: Link[],
  reads: CountryReads | null,
  today: string,
  since: string,
): BiasRow[] {
  return CCYS.map((ccy) => {
    const latest = latestOf(biases, ccy);
    if (!latest) return { ccy, score: null, age: null, flag: 'no bias', detail: '' };
    const base = { ccy, score: entryScore(latest), age: dayDiff(latest.date, today) };
    for (const id of checklist?.links?.[ccy] ?? []) {
      const l = links.find((x) => x.id === id);
      if (!l) continue;
      const st = linkStatus(l);
      if (st.tone === 'warn') return { ...base, flag: 'not holding', detail: `${l.labelT}–${l.labelD}: ${st.word}` };
    }
    // New data = a print released after the bias was last written (strictly), and since the last session.
    const fresh = KINDS.map((k) => reads?.currencies?.[ccy]?.[k])
      .filter((p): p is Print => !!p && p.released >= since && p.released > latest.date)
      .sort((a, b) => (a.released < b.released ? 1 : a.released > b.released ? -1 : 0))[0];
    if (fresh) return { ...base, flag: 'new data', detail: fresh.series };
    return { ...base, flag: 'fine', detail: '' };
  });
}

export type PairLook = { pair: string; dir: 'LONG' | 'SHORT'; gap: number; from: ('gap' | 'scorecard')[] };

/** Top 3 currency-gap pairs plus the scorecard's pairs, one row per pair, widest gap first. */
export function pairsToLook(biases: Bias[], scorecard: unknown): PairLook[] {
  const out: PairLook[] = pairSuggestions(biases)
    .slice(0, 3)
    .map((s) => ({ pair: s.pair, dir: s.dir === 'bullish' ? 'LONG' : 'SHORT', gap: s.gap, from: ['gap'] }));
  const sp = isObj(scorecard) && Array.isArray(scorecard.pairs) ? scorecard.pairs : [];
  for (const p of sp) {
    if (!isObj(p)) continue;
    const pair = str(p.pair);
    const gap = num(p.diff);
    const dir = p.dir === 'LONG' || p.dir === 'SHORT' ? p.dir : null;
    if (!pair || gap === null || !dir) continue;
    const have = out.find((x) => x.pair === pair);
    if (have) have.from.push('scorecard');
    else out.push({ pair, dir, gap, from: ['scorecard'] });
  }
  return out.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}

/** COT is weekly (Friday): fresh under 7 days old. */
export function cotLine(
  positioning: { cotDate?: string } | null,
  today: string,
): { fresh: true; date: string } | { fresh: false; text: 'COT due Fri' } {
  const date = positioning?.cotDate;
  return date && dayDiff(date, today) < 7 ? { fresh: true, date } : { fresh: false, text: 'COT due Fri' };
}

export type StressRead = {
  ratio: { value: number; asOf: string } | null;
  hy: { value: number; chg4w: number; asOf: string } | null;
  word: 'stress spreading' | 'stress fading' | 'mixed' | 'no data yet';
};

/** VIX/VIX3M ratio and the high-yield spread's 4-week change, read as stress spreading, fading or mixed. */
export function stressRead(correlations: unknown, drivers: unknown): StressRead {
  const r = isObj(correlations) && isObj(correlations.vol) && isObj(correlations.vol.term) ? correlations.vol.term.vixOverVix3m : null;
  const rv = isObj(r) ? num(r.value) : null;
  const ratio = rv !== null && isObj(r) ? { value: rv, asOf: str(r.asOf) ?? '' } : null;

  const h = isObj(drivers) && isObj(drivers.gold) ? drivers.gold.hySpread : null;
  const hv = isObj(h) ? num(h.value) : null;
  const hist = isObj(h) && Array.isArray(h.history) ? h.history : [];
  const back = Array.isArray(hist[hist.length - 5]) ? num((hist[hist.length - 5] as unknown[])[1]) : null;
  const hy = hv !== null && back !== null && isObj(h) ? { value: hv, chg4w: hv - back, asOf: str(h.asOf) ?? '' } : null;

  if (!ratio && !hy) return { ratio, hy, word: 'no data yet' };
  const spreading = (ratio && ratio.value >= 1) || (hy && hy.chg4w >= 0.5);
  const fading = ratio && hy && ratio.value < 0.95 && hy.chg4w <= 0;
  return { ratio, hy, word: spreading ? 'stress spreading' : fading ? 'stress fading' : 'mixed' };
}

/** Priced-in 12-month move and week change for each active currency in the scorecard. */
export function pricedRows(scorecard: unknown): { ccy: string; priced12m: number | null; weekChange: number | null }[] {
  if (!isObj(scorecard) || !Array.isArray(scorecard.active)) return [];
  const cur = isObj(scorecard.currencies) ? scorecard.currencies : {};
  return scorecard.active
    .filter((c): c is string => typeof c === 'string')
    .map((ccy) => {
      const c = cur[ccy];
      return { ccy, priced12m: isObj(c) ? num(c.priced12m) : null, weekChange: isObj(c) ? num(c.weekChange) : null };
    });
}
