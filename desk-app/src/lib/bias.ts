export type Direction = 'bullish' | 'bearish' | 'neutral';
export type Timeframe = 'days' | 'weeks' | 'months';
export type Group = 'currency' | 'pair' | 'equity' | 'commodity';
export type Econ = Partial<Record<'growth' | 'labour' | 'inflation' | 'other', string>>;
export type Sections = Partial<Record<'economy' | 'bank' | 'priced' | 'drivers' | 'positioning', string>>;
export type Leg = { ccy: string; direction?: Direction; conviction?: number; timeframe?: Timeframe; date?: string | null };
export type BiasEntry = {
  date: string;
  direction: Direction;
  conviction: number | string;
  timeframe: Timeframe;
  text: string;
  watch: string;
  sections?: Sections;
  econ?: Econ;
  notes?: string;
  legs?: { base: Leg; quote: Leg };
};
export type Bias = { id: string; instrument: string; group: Group; history: BiasEntry[] };
export type BiasFile = { biases: Bias[] };

export type Checklist = {
  note: string;
  sentence: string;
  steps: { key: string; title: string; question: string; ask: string; where: string[]; link: string | null }[];
  currencies: Record<string, Record<string, string[]>>;
  links?: Record<string, string[]>;
};

export const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
export const PAIR_ORDER = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
export const BIAS_SECTIONS = ['economy', 'bank', 'priced', 'drivers', 'positioning'] as const;
export const ECON_PARTS = [
  ['growth', 'Growth'],
  ['labour', 'Labour'],
  ['inflation', 'Inflation'],
  ['other', 'Other'],
] as const;
/** A pair is suggested when its two currency scores differ by this much. */
export const BIAS_GAP = 4;

export const ALL_PAIRS = PAIR_ORDER.flatMap((b, i) => PAIR_ORDER.slice(i + 1).map((q) => b + q));
export const isMajorPair = (p: string) => p.length === 6 && CCYS.includes(p.slice(0, 3)) && CCYS.includes(p.slice(3));

/** Conviction 1-5. Old entries used low / medium / high: read as 2 / 3 / 4. */
export const convNum = (c: unknown): number => {
  const n = Number(c);
  if (n >= 1 && n <= 5) return Math.round(n);
  return ({ low: 2, medium: 3, high: 4 } as Record<string, number>)[c as string] || 3;
};

export const entryScore = (h?: BiasEntry): number =>
  !h || (h.direction !== 'bullish' && h.direction !== 'bearish') ? 0 : (h.direction === 'bullish' ? 1 : -1) * convNum(h.conviction);

export const ccyBias = (biases: Bias[] | undefined, ccy: string): Bias | undefined =>
  (biases || []).find((b) => b.group === 'currency' && b.instrument === ccy && b.history?.length);

export const ccyScore = (biases: Bias[] | undefined, ccy: string): number => entryScore(ccyBias(biases, ccy)?.history[0]);

export const econOf = (e?: BiasEntry): Econ => e?.econ || (e?.sections?.economy ? { other: e.sections.economy } : {});

export const econText = (p?: Econ): string =>
  ECON_PARTS.filter(([k]) => p?.[k]).map(([k, l]) => `${l}: ${p![k]}`).join('\n');

export const summaryLine = (text: string, max = 140): string => {
  const t = text.trim();
  const m = /[.!?](\s|$)|\n/.exec(t);
  const first = (m ? t.slice(0, m.index + (m[0] === '\n' ? 0 : 1)) : t).trim();
  return first.length > max ? first.slice(0, max - 1) + '…' : first;
};

/** Pair code in market-convention order, e.g. ('JPY','AUD') -> 'AUDJPY'. */
export const pairOf = (a: string, b: string): string => (PAIR_ORDER.indexOf(a) <= PAIR_ORDER.indexOf(b) ? a + b : b + a);

export type PairSuggestion = { pair: string; base: string; quote: string; gap: number; dir: Direction; conviction: number };

/** Pairs whose two currencies both have a bias and differ by BIAS_GAP or more, widest first. */
export const pairSuggestions = (biases: Bias[]): PairSuggestion[] =>
  ALL_PAIRS.filter((p) => ccyBias(biases, p.slice(0, 3)) && ccyBias(biases, p.slice(3)))
    .map((pair) => {
      const base = pair.slice(0, 3);
      const quote = pair.slice(3);
      const gap = ccyScore(biases, base) - ccyScore(biases, quote);
      return { pair, base, quote, gap, dir: (gap > 0 ? 'bullish' : 'bearish') as Direction, conviction: Math.min(5, Math.round(Math.abs(gap) / 2)) };
    })
    .filter((s) => Math.abs(s.gap) >= BIAS_GAP)
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));

/** Has a currency view moved since the pair was confirmed, and do today's scores still point the pair's way? */
export const pairDrift = (biases: Bias[], pairBias: Bias): string[] => {
  const h = pairBias.history[0];
  const pair = pairBias.instrument;
  if (!h || !isMajorPair(pair)) return [];
  const out: string[] = [];
  const now = ccyScore(biases, pair.slice(0, 3)) - ccyScore(biases, pair.slice(3));
  const moved = Object.values(h.legs || {}).filter((leg) => {
    const cur = ccyBias(biases, leg.ccy)?.history[0];
    return cur ? cur.date !== leg.date || cur.direction !== leg.direction || convNum(cur.conviction) !== leg.conviction : !!leg.date;
  });
  if (moved.length) out.push(`${moved.map((l) => l.ccy).join(' and ')} view changed since`);
  const nowDir: Direction = now > 0 ? 'bullish' : now < 0 ? 'bearish' : 'neutral';
  if (h.direction !== 'neutral' && (h.legs || nowDir !== 'neutral') && nowDir !== h.direction) out.push(`currencies now say ${nowDir}`);
  return out;
};

/** Upsert by instrument: same-day entry replaces, later day goes on top. Unknown fields are kept. */
export const upsertBias = (file: BiasFile | null, instrument: string, group: Group, entry: BiasEntry): BiasFile => {
  const list = file?.biases || [];
  const old = list.find((x) => x.instrument === instrument);
  const item: Bias = old
    ? { ...old, group, history: [entry, ...(old.history || []).filter((e) => e.date !== entry.date)] }
    : { id: `b-${Date.now().toString(36)}`, instrument, group, history: [entry] };
  return { ...(file || {}), biases: [...list.filter((x) => x.instrument !== instrument), item] };
};

/** A currency's newest view as a pair leg; no bias reads as neutral 0 (as v1). */
export const legOf = (biases: Bias[] | undefined, ccy: string): Leg => {
  const h = ccyBias(biases, ccy)?.history[0];
  return h ? { ccy, direction: h.direction, conviction: convNum(h.conviction), date: h.date, timeframe: h.timeframe } : { ccy, direction: 'neutral', conviction: 0, date: null };
};

const TIMEFRAMES: Timeframe[] = ['days', 'weeks', 'months'];

/** A pair lasts only while both views hold: the shorter timeframe (days < weeks < months), weeks when none is known. */
export const shorterTimeframe = (tfs: (Timeframe | undefined)[]): Timeframe => {
  const idx = tfs.map((t) => TIMEFRAMES.indexOf(t as Timeframe)).filter((i) => i >= 0);
  return idx.length ? TIMEFRAMES[Math.min(...idx)] : 'weeks';
};

/** The entry saved when a suggested pair is confirmed: exactly v1's. */
export const confirmEntry = (biases: Bias[], s: PairSuggestion, date: string): BiasEntry => {
  const legs = { base: legOf(biases, s.base), quote: legOf(biases, s.quote) };
  return {
    date,
    direction: s.dir,
    conviction: s.conviction,
    timeframe: shorterTimeframe([legs.base.timeframe, legs.quote.timeframe]),
    text: `${s.base} ${legs.base.direction} ${legs.base.conviction}/5 vs ${s.quote} ${legs.quote.direction} ${legs.quote.conviction}/5.`,
    watch: '',
    legs,
  };
};
