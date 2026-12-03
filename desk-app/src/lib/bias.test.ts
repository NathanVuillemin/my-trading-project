import fixture from '../../test/fixtures/biases.json';
import {
  BIAS_GAP, ECON_PARTS, PAIR_ORDER, ccyScore, convNum, econOf, econText, entryScore, pairDrift, pairOf,
  pairSuggestions, summaryLine, upsertBias, legOf, shorterTimeframe, confirmEntry,
  type Bias, type BiasEntry, type BiasFile,
} from './bias';

const e = (o: Partial<BiasEntry> = {}): BiasEntry => ({
  date: '2026-12-03', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 't', watch: '', ...o,
});
const ccy = (instrument: string, o: Partial<BiasEntry>): Bias => ({
  id: 'x' + instrument, instrument, group: 'currency', history: [e(o)],
});

describe('scores', () => {
  it('convNum maps words and clamps', () => {
    expect(convNum('low')).toBe(2);
    expect(convNum('medium')).toBe(3);
    expect(convNum('high')).toBe(4);
    expect(convNum('weird')).toBe(3);
    expect(convNum(5)).toBe(5);
    expect(convNum('4')).toBe(4);
    expect(convNum(9)).toBe(3);
  });
  it('entryScore signs by direction', () => {
    expect(entryScore(e({ direction: 'bullish', conviction: 3 }))).toBe(3);
    expect(entryScore(e({ direction: 'bearish', conviction: 'high' }))).toBe(-4);
    expect(entryScore(e({ direction: 'neutral', conviction: 5 }))).toBe(0);
    expect(entryScore(undefined)).toBe(0);
  });
  it('ccyScore reads newest currency entry, 0 when none', () => {
    expect(ccyScore([ccy('USD', { conviction: 3 })], 'USD')).toBe(3);
    expect(ccyScore([], 'USD')).toBe(0);
  });
});

describe('text helpers', () => {
  it('summaryLine takes first sentence', () => {
    expect(summaryLine('Growth still good. JOLTS flat.')).toBe('Growth still good.');
    expect(summaryLine('Is it? Yes.')).toBe('Is it?');
    expect(summaryLine('Line one\nLine two')).toBe('Line one');
  });
  it('summaryLine cuts long text at max with ellipsis', () => {
    const s = summaryLine('a'.repeat(200));
    expect(s).toHaveLength(140);
    expect(s.endsWith('…')).toBe(true);
  });
  it('econOf falls back to sections.economy as other', () => {
    expect(econOf(e({ sections: { economy: 'Slow.' } }))).toEqual({ other: 'Slow.' });
    expect(econOf(e({ econ: { growth: 'g' } }))).toEqual({ growth: 'g' });
    expect(econOf(undefined)).toEqual({});
  });
  it('econText joins labelled parts in order', () => {
    expect(econText({ labour: 'l', growth: 'g' })).toBe('Growth: g\nLabour: l');
    expect(ECON_PARTS.map(([, l]) => l)).toEqual(['Growth', 'Labour', 'Inflation', 'Other']);
  });
});

describe('upsertBias', () => {
  const base = {
    biases: [{ id: 'b-1', instrument: 'USD', group: 'currency', history: [e({ date: '2026-12-03' })], x: 1 }],
    extra: 'keep',
  } as unknown as BiasFile;
  it('replaces a same-day entry', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-03', text: 'new' }));
    expect(out.biases[0].history).toHaveLength(1);
    expect(out.biases[0].history[0].text).toBe('new');
  });
  it('prepends a later day', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    expect(out.biases[0].history.map((h) => h.date)).toEqual(['2026-12-04', '2026-12-03']);
  });
  it('keeps unknown item and file fields', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    expect((out.biases[0] as unknown as { x: number }).x).toBe(1);
    expect((out as unknown as { extra: string }).extra).toBe('keep');
  });
  it('creates a new item with b-<base36> id, from null file', () => {
    const out = upsertBias(null, 'EUR', 'currency', e());
    expect(out.biases).toHaveLength(1);
    expect(out.biases[0].id).toMatch(/^b-[0-9a-z]+$/);
  });
  it('does not mutate input', () => {
    const copy = JSON.stringify(base);
    upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    expect(JSON.stringify(base)).toBe(copy);
  });
});

describe('pairs', () => {
  it('pairOf uses market order', () => {
    expect(pairOf('JPY', 'AUD')).toBe('AUDJPY');
    expect(pairOf('USD', 'EUR')).toBe('EURUSD');
    expect(PAIR_ORDER[0]).toBe('EUR');
  });
  it('pairSuggestions finds USDCHF at gap 5', () => {
    const s = pairSuggestions([ccy('USD', { conviction: 3 }), ccy('CHF', { direction: 'bearish', conviction: 2 })]);
    const p = s.find((x) => x.pair === 'USDCHF')!;
    expect(p).toMatchObject({ base: 'USD', quote: 'CHF', gap: 5, dir: 'bullish', conviction: 3 });
    expect(BIAS_GAP).toBe(4);
  });
  it('pairSuggestions ignores currencies with no bias and small gaps', () => {
    expect(pairSuggestions([ccy('USD', { conviction: 3 })])).toEqual([]);
    expect(pairSuggestions([ccy('USD', { conviction: 3 }), ccy('CHF', { conviction: 2 })])).toEqual([]);
  });
  it('pairDrift flags a moved leg and a flipped direction', () => {
    const pair: Bias = {
      id: 'p', instrument: 'USDCHF', group: 'pair',
      history: [e({
        direction: 'bullish',
        legs: {
          base: { ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-11-01' },
          quote: { ccy: 'CHF', direction: 'bearish', conviction: 2, date: '2026-11-01' },
        },
      })],
    };
    const biases = [
      ccy('USD', { direction: 'bearish', conviction: 3, date: '2026-12-01' }),
      ccy('CHF', { direction: 'bullish', conviction: 2, date: '2026-12-01' }),
      pair,
    ];
    expect(pairDrift(biases, pair)).toEqual(['USD and CHF view changed since', 'currencies now say bearish']);
  });
  it('pairDrift returns [] for a pair bias with empty history', () => {
    const p: Bias = { id: 'p', instrument: 'USDCHF', group: 'pair', history: [] };
    expect(pairDrift([p], p)).toEqual([]);
  });
  it('pairDrift is quiet for a non-major pair', () => {
    const p: Bias = { id: 'p', instrument: 'XAUUSD', group: 'pair', history: [e()] };
    expect(pairDrift([p], p)).toEqual([]);
  });
});

describe('fixture', () => {
  it('real file gives finite scores and accepts an upsert', () => {
    const file = fixture as unknown as BiasFile;
    expect(Number.isFinite(ccyScore(file.biases, 'USD'))).toBe(true);
    const out = upsertBias(file, 'ZZZ', 'equity', e());
    expect(out.biases.length).toBe(file.biases.length + 1);
  });
});

describe('confirming a pair', () => {
  const usd = ccy('USD', { conviction: 3, timeframe: 'months', date: '2026-12-01' });
  const chf = ccy('CHF', { direction: 'bearish', conviction: 2, timeframe: 'days', date: '2026-12-02' });
  it('legOf reads the newest entry, or neutral 0 with no view', () => {
    expect(legOf([usd], 'USD')).toEqual({ ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-12-01', timeframe: 'months' });
    expect(legOf([usd], 'CHF')).toEqual({ ccy: 'CHF', direction: 'neutral', conviction: 0, date: null });
  });
  it('shorterTimeframe orders days < weeks < months, defaults to weeks', () => {
    expect(shorterTimeframe(['months', 'days'])).toBe('days');
    expect(shorterTimeframe(['months', 'weeks'])).toBe('weeks');
    expect(shorterTimeframe([undefined, 'months'])).toBe('months');
    expect(shorterTimeframe([])).toBe('weeks');
  });
  it('confirmEntry is the v1 entry', () => {
    const s = pairSuggestions([usd, chf])[0];
    expect(confirmEntry([usd, chf], s, '2026-12-03')).toEqual({
      date: '2026-12-03', direction: 'bullish', conviction: 3, timeframe: 'days',
      text: 'USD bullish 3/5 vs CHF bearish 2/5.', watch: '',
      legs: { base: legOf([usd, chf], 'USD'), quote: legOf([usd, chf], 'CHF') },
    });
  });
});
