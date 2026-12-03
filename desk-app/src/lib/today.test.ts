import { describe, expect, it } from 'vitest';
import { biasRows, cotLine, lastSession, overnight, pairsToLook, pricedRows, stressRead } from './today';
import type { Bias, BiasEntry, Checklist } from './bias';
import type { CountryReads, Link, Print } from './links';
import correlations from '../../test/fixtures/correlations.json';
import drivers from '../../test/fixtures/drivers.json';
import positioning from '../../test/fixtures/positioning.json';
import scorecard from '../../test/fixtures/scorecard-2026-11-30.json';

describe('lastSession', () => {
  it('Monday gives Friday', () => expect(lastSession(new Date(2026, 11, 7, 12))).toBe('2026-12-04'));
  it('Saturday gives Friday', () => expect(lastSession(new Date(2026, 11, 5, 12))).toBe('2026-12-04'));
  it('Sunday gives Friday', () => expect(lastSession(new Date(2026, 11, 6, 12))).toBe('2026-12-04'));
  it('Thursday gives Wednesday', () => expect(lastSession(new Date(2026, 11, 3, 12))).toBe('2026-12-02'));
});

const entry = (o: Partial<BiasEntry> = {}): BiasEntry => ({
  date: '2026-12-01', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 't', watch: '', ...o,
});
const ccyB = (instrument: string, o: Partial<BiasEntry> = {}): Bias => ({
  id: 'x' + instrument, instrument, group: 'currency', history: [entry(o)],
});
const print = (o: Partial<Print> = {}): Print => ({
  series: 'CPI YoY', period: 'Oct', released: '2026-12-02', actual: 3, previous: 2.9, consensus: 3, ...o,
});
const reads = (c: CountryReads['currencies']): CountryReads => ({ updated: '2026-12-03', currencies: c });
const link = (o: Partial<Link> = {}): Link => ({
  id: 'l1', target: 'DXY', driver: 'US2Y', labelT: 'Dollar index', labelD: 'US 2Y yield', typical: 'positive', story: '',
  r20: { r: 0.5, normal: { p10: 0, p50: 0.5, p90: 1 } }, state: 'in', ...o,
});
const checklist = (links: Record<string, string[]>): Checklist => ({
  note: '', sentence: '', steps: [], currencies: {}, links,
});

describe('overnight', () => {
  const r = reads({
    USD: { inflation: print({ released: '2026-12-02' }), growth: print({ series: 'GDP', released: '2026-11-20' }) },
    EUR: { labour: print({ series: 'Unemployment', released: '2026-12-03' }) },
    GBP: { growth: print({ series: 'GDP GB', released: '2026-12-02' }) },
  });
  const biases = [ccyB('USD'), ccyB('EUR', { direction: 'neutral' })];
  it('takes prints since date, newest first, and flags bias touch', () => {
    const o = overnight(r, biases, '2026-12-02');
    expect(o.rows.map((x) => [x.ccy, x.kind, x.touchesBias])).toEqual([
      ['EUR', 'labour', true],
      ['USD', 'inflation', true],
      ['GBP', 'growth', false],
    ]);
    expect(o.touching).toBe(2);
  });
  it('null reads gives nothing', () => expect(overnight(null, biases, '2026-12-02')).toEqual({ rows: [], touching: 0 }));
});

describe('biasRows', () => {
  const today = '2026-12-03';
  const since = '2026-12-02';
  it('gives 8 rows in CCYS order; no bias gives no bias', () => {
    const rows = biasRows([ccyB('USD')], null, [], null, today, since);
    expect(rows.map((x) => x.ccy)).toEqual(['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD']);
    expect(rows[0]).toMatchObject({ ccy: 'USD', score: 3, age: 2, flag: 'fine' });
    expect(rows[1]).toMatchObject({ ccy: 'EUR', score: null, age: null, flag: 'no bias' });
  });
  it('signed score for bearish', () => {
    expect(biasRows([ccyB('USD', { direction: 'bearish', conviction: 4 })], null, [], null, today, since)[0].score).toBe(-4);
  });
  it('not holding beats new data and names the link', () => {
    const cl = checklist({ USD: ['l1'] });
    const rows = biasRows([ccyB('USD')], cl, [link({ state: 'out' })], reads({ USD: { inflation: print() } }), today, since);
    expect(rows[0].flag).toBe('not holding');
    expect(rows[0].detail).toContain('–');
    expect(rows[0].detail).toBe('Dollar index–US 2Y yield: not holding now');
  });
  it('breaking now also counts', () => {
    const rows = biasRows([ccyB('USD')], checklist({ USD: ['l1'] }), [link({ breaking: true })], null, today, since);
    expect(rows[0]).toMatchObject({ flag: 'not holding', detail: 'Dollar index–US 2Y yield: breaking now' });
  });
  it('a link with no data never raises not holding', () => {
    const rows = biasRows([ccyB('USD')], checklist({ USD: ['l1'] }), [link({ status: 'no data' })], null, today, since);
    expect(rows[0].flag).toBe('fine');
  });
  it('new data names the series', () => {
    const rows = biasRows([ccyB('USD')], null, [], reads({ USD: { growth: print({ series: 'GDP QoQ' }) } }), today, since);
    expect(rows[0]).toMatchObject({ flag: 'new data', detail: 'GDP QoQ' });
  });
  it('a print not newer than the bias date is not new data', () => {
    const r = biasRows([ccyB('USD', { date: '2026-12-03' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-02' }) } }), today, since);
    expect(r[0].flag).toBe('fine');
    const same = biasRows([ccyB('USD', { date: '2026-12-03' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-03' }) } }), today, since);
    expect(same[0].flag).toBe('fine');
  });
  it('a print released after the bias date is new data', () => {
    const r = biasRows([ccyB('USD', { date: '2026-12-02' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-03' }) } }), today, since);
    expect(r[0].flag).toBe('new data');
  });
  it('with several fresh prints the detail names the newest', () => {
    const rd = reads({ USD: { inflation: print({ series: 'CPI', released: '2026-12-02' }), growth: print({ series: 'GDP', released: '2026-12-03' }) } });
    const r = biasRows([ccyB('USD', { date: '2026-12-01' })], null, [], rd, today, since);
    expect(r[0]).toMatchObject({ flag: 'new data', detail: 'GDP' });
  });
  it('a neutral latest entry behaves like any bias', () => {
    const rd = reads({ USD: { inflation: print({ released: '2026-12-02' }) } });
    expect(biasRows([ccyB('USD', { direction: 'neutral', date: '2026-12-01' })], null, [], rd, today, since)[0].flag).toBe('new data');
    expect(biasRows([ccyB('USD', { direction: 'neutral', date: '2026-12-03' })], null, [], rd, today, since)[0].flag).toBe('fine');
  });
  it('old print is fine', () => {
    const rows = biasRows([ccyB('USD')], null, [], reads({ USD: { growth: print({ released: '2026-11-01' }) } }), today, since);
    expect(rows[0].flag).toBe('fine');
  });
});

describe('pairsToLook', () => {
  const biases = [ccyB('EUR', { conviction: 5 }), ccyB('USD', { direction: 'bearish', conviction: 5 }), ccyB('JPY', { direction: 'bearish', conviction: 2 })];
  it('maps suggestions to LONG/SHORT sorted by gap', () => {
    const p = pairsToLook(biases, null);
    expect(p[0]).toEqual({ pair: 'EURUSD', dir: 'LONG', gap: 10, from: ['gap'] });
    expect(p.length).toBeLessThanOrEqual(3);
  });
  it('merges the scorecard and dedupes by pair', () => {
    const sc = { pairs: [{ pair: 'EURUSD', dir: 'LONG', diff: 9 }, { pair: 'GBPJPY', dir: 'SHORT', diff: 12 }] };
    const p = pairsToLook(biases, sc);
    expect(p.find((x) => x.pair === 'EURUSD')?.from).toEqual(['gap', 'scorecard']);
    expect(p[0]).toMatchObject({ pair: 'GBPJPY', dir: 'SHORT', gap: 12, from: ['scorecard'] });
    expect(p.filter((x) => x.pair === 'EURUSD')).toHaveLength(1);
  });
  it('garbage scorecard is ignored', () => {
    expect(pairsToLook([], 'x')).toEqual([]);
    expect(pairsToLook([], { pairs: 5 })).toEqual([]);
  });
  it('reads the real scorecard fixture without throwing', () => {
    expect(Array.isArray(pairsToLook([], scorecard))).toBe(true);
  });
});

describe('cotLine', () => {
  it('fresh when under 7 days', () => expect(cotLine(positioning, '2026-11-30')).toEqual({ fresh: true, date: '2026-11-24' }));
  it('stale gives COT due Fri', () => expect(cotLine(positioning, '2026-12-03')).toEqual({ fresh: false, text: 'COT due Fri' }));
  it('null or missing date is stale', () => {
    expect(cotLine(null, '2026-12-03')).toEqual({ fresh: false, text: 'COT due Fri' });
    expect(cotLine({}, '2026-12-03')).toEqual({ fresh: false, text: 'COT due Fri' });
  });
});

describe('stressRead', () => {
  const corr = (v: number) => ({ vol: { term: { vixOverVix3m: { asOf: '2026-12-02', value: v } } } });
  const drv = (last: number, back: number) => ({
    gold: { hySpread: { asOf: '2026-12-02', value: last, history: [['a', back], ['b', 0], ['c', 0], ['d', 0], ['e', last]] } },
  });
  it('reads the real fixtures', () => {
    const s = stressRead(correlations, drivers);
    expect(s.ratio).toEqual({ value: 0.908, asOf: '2026-12-02' });
    expect(s.hy?.value).toBe(3.48);
    expect(s.hy?.asOf).toBe('2026-12-02');
  });
  it('ratio 1.0 chg 0 is spreading', () => expect(stressRead(corr(1.0), drv(3, 3)).word).toBe('stress spreading'));
  it('chg4w +0.5 is spreading', () => expect(stressRead(corr(0.9), drv(3.5, 3)).word).toBe('stress spreading'));
  it('0.9 / -0.1 is fading', () => expect(stressRead(corr(0.9), drv(2.9, 3)).word).toBe('stress fading'));
  it('0.97 / 0.2 is mixed', () => {
    const s = stressRead(corr(0.97), drv(3.2, 3));
    expect(s.word).toBe('mixed');
    expect(s.hy?.chg4w).toBeCloseTo(0.2);
  });
  it('no data', () => expect(stressRead(null, {})).toEqual({ ratio: null, hy: null, word: 'no data yet' }));
  it('ratio only still reads', () => expect(stressRead(corr(1.1), null).word).toBe('stress spreading'));
});

describe('pricedRows', () => {
  it('takes active currencies', () => {
    expect(pricedRows(scorecard).map((r) => r.ccy)).toEqual(['USD', 'EUR', 'JPY', 'GBP']);
    expect(pricedRows(scorecard)[0]).toEqual({ ccy: 'USD', priced12m: null, weekChange: null });
  });
  it('reads numbers, ignores non-numbers', () => {
    expect(pricedRows({ active: ['USD'], currencies: { USD: { priced12m: -0.5, weekChange: 'x' } } })).toEqual([
      { ccy: 'USD', priced12m: -0.5, weekChange: null },
    ]);
  });
  it('garbage gives empty', () => expect(pricedRows(null)).toEqual([]));
});
