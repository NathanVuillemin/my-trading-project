// Tests for the desk's shared pure logic (dashboard/desk/assets/desk-logic.js): bias scores and pairs, link status,
// the scorecard week strip, and the Today parts. Fixtures are copies of real data files.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const L = require('../../dashboard/desk/assets/desk-logic.js');
const {
  CCYS, PAIR_ORDER, ALL_PAIRS, BIAS_SECTIONS, ECON_PARTS, BIAS_GAP, convNum, entryScore, ccyBias, ccyScore, isMajorPair,
  pairSuggestions, pairDrift, summaryLine, econOf, econText, pairOf, upsertBias, legOf, shorterTimeframe, confirmEntry,
  biasEntryText, biasFormStart, biasFormDraft, biasFormSnap, biasFormEntry, linkStatus, newestDate, weekStrip, lastSession, overnight, biasRows, pairsToLook, cotLine, stressRead, pricedRows,
  tradeStatus, weekMonday, inWeek, pastWeek, distToEntry, weekIfThens, usedBy, econLine, viewBeforeWeek,
} = L;
const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/desk/${n}.json`, import.meta.url), 'utf8'));
const correlations = fx('correlations'), drivers = fx('drivers'), positioning = fx('positioning'), scorecard = fx('scorecard-2026-11-30');
const biasesFixture = fx('biases');

const e = (o = {}) => ({ date: '2026-12-03', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 't', watch: '', ...o });
const ccy = (instrument, o) => ({ id: 'x' + instrument, instrument, group: 'currency', history: [e(o)] });

describe('constants', () => {
  test('currencies, pair order, all pairs', () => {
    assert.deepEqual(CCYS, ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD']);
    assert.equal(PAIR_ORDER[0], 'EUR');
    assert.equal(ALL_PAIRS.length, 28);
    assert.ok(ALL_PAIRS.includes('EURUSD') && ALL_PAIRS.includes('AUDJPY'));
    assert.deepEqual(BIAS_SECTIONS, ['economy', 'bank', 'priced', 'drivers', 'positioning']);
    assert.equal(BIAS_GAP, 4);
    assert.ok(isMajorPair('EURUSD') && !isMajorPair('XAUUSD') && !isMajorPair('EUR'));
  });
});

describe('scores', () => {
  test('convNum maps words and clamps', () => {
    assert.equal(convNum('low'), 2); assert.equal(convNum('medium'), 3); assert.equal(convNum('high'), 4);
    assert.equal(convNum('weird'), 3); assert.equal(convNum(5), 5); assert.equal(convNum('4'), 4); assert.equal(convNum(9), 3);
  });
  test('entryScore signs by direction', () => {
    assert.equal(entryScore(e({ direction: 'bullish', conviction: 3 })), 3);
    assert.equal(entryScore(e({ direction: 'bearish', conviction: 'high' })), -4);
    assert.equal(entryScore(e({ direction: 'neutral', conviction: 5 })), 0);
    assert.equal(entryScore(undefined), 0);
  });
  test('ccyScore reads newest currency entry, 0 when none', () => {
    assert.equal(ccyScore([ccy('USD', { conviction: 3 })], 'USD'), 3);
    assert.equal(ccyScore([], 'USD'), 0);
    assert.equal(ccyScore(undefined, 'USD'), 0);
    assert.equal(ccyBias([ccy('USD', {})], 'EUR'), undefined);
  });
});

describe('text helpers', () => {
  test('summaryLine takes first sentence', () => {
    assert.equal(summaryLine('Growth still good. JOLTS flat.'), 'Growth still good.');
    assert.equal(summaryLine('Is it? Yes.'), 'Is it?');
    assert.equal(summaryLine('Line one\nLine two'), 'Line one');
  });
  test('summaryLine cuts long text at max with an ellipsis', () => {
    const s = summaryLine('a'.repeat(200));
    assert.equal(s.length, 140);
    assert.ok(s.endsWith('…'));
  });
  test('econOf falls back to sections.economy as other', () => {
    assert.deepEqual(econOf(e({ sections: { economy: 'Slow.' } })), { other: 'Slow.' });
    assert.deepEqual(econOf(e({ econ: { growth: 'g' } })), { growth: 'g' });
    assert.deepEqual(econOf(undefined), {});
  });
  test('econText joins labelled parts in order', () => {
    assert.equal(econText({ labour: 'l', growth: 'g' }), 'Growth: g\nLabour: l');
    assert.deepEqual(ECON_PARTS.map(([, l]) => l), ['Growth', 'Labour', 'Inflation', 'Other']);
  });
});

describe('biasEntryText', () => {
  const checklist = { steps: [{ key: 'economy', title: 'Economy' }, { key: 'bank', title: 'Central bank' }] };
  test('section titles and content, then notes, joined with blank lines (as v1)', () => {
    const t = biasEntryText({ bank: 'Hawkish.', priced: 'Two cuts.' }, { growth: 'Slow.', labour: 'Tight.' }, 'Also this.', checklist);
    assert.equal(t, 'Economy: Growth: Slow.\nLabour: Tight.\n\nCentral bank: Hawkish.\n\npriced: Two cuts.\n\nAlso this.');
  });
  test('no sections: the notes alone; nothing: empty', () => {
    assert.equal(biasEntryText({}, {}, 'Just notes.', checklist), 'Just notes.');
    assert.equal(biasEntryText({}, {}, '', null), '');
  });
  test('legacy sections.economy is used when econ is empty', () => {
    assert.equal(biasEntryText({ economy: 'Old.' }, {}, '', checklist), 'Economy: Old.');
  });
});

describe('upsertBias', () => {
  const base = { biases: [{ id: 'b-1', instrument: 'USD', group: 'currency', history: [e({ date: '2026-12-03' })], x: 1 }], extra: 'keep' };
  test('replaces a same-day entry', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-03', text: 'new' }));
    assert.equal(out.biases[0].history.length, 1);
    assert.equal(out.biases[0].history[0].text, 'new');
  });
  test('prepends a later day', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    assert.deepEqual(out.biases[0].history.map((h) => h.date), ['2026-12-04', '2026-12-03']);
  });
  test('keeps unknown item and file fields', () => {
    const out = upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    assert.equal(out.biases[0].x, 1);
    assert.equal(out.extra, 'keep');
  });
  test('creates a new item with a b-<base36> id, from a null file', () => {
    const out = upsertBias(null, 'EUR', 'currency', e());
    assert.equal(out.biases.length, 1);
    assert.match(out.biases[0].id, /^b-[0-9a-z]+$/);
  });
  test('does not mutate input', () => {
    const copy = JSON.stringify(base);
    upsertBias(base, 'USD', 'currency', e({ date: '2026-12-04' }));
    assert.equal(JSON.stringify(base), copy);
  });
  test('the real file gives finite scores and accepts an upsert', () => {
    assert.ok(Number.isFinite(ccyScore(biasesFixture.biases, 'USD')));
    assert.equal(upsertBias(biasesFixture, 'ZZZ', 'equity', e()).biases.length, biasesFixture.biases.length + 1);
  });
});

describe('pairs', () => {
  test('pairOf uses market order', () => {
    assert.equal(pairOf('JPY', 'AUD'), 'AUDJPY');
    assert.equal(pairOf('USD', 'EUR'), 'EURUSD');
  });
  test('pairSuggestions finds USDCHF at gap 5', () => {
    const s = pairSuggestions([ccy('USD', { conviction: 3 }), ccy('CHF', { direction: 'bearish', conviction: 2 })]);
    const p = s.find((x) => x.pair === 'USDCHF');
    assert.deepEqual(p, { pair: 'USDCHF', base: 'USD', quote: 'CHF', gap: 5, dir: 'bullish', conviction: 3 });
  });
  test('pairSuggestions ignores currencies with no bias and small gaps', () => {
    assert.deepEqual(pairSuggestions([ccy('USD', { conviction: 3 })]), []);
    assert.deepEqual(pairSuggestions([ccy('USD', { conviction: 3 }), ccy('CHF', { conviction: 2 })]), []);
  });
  test('pairDrift flags a moved leg and a flipped direction', () => {
    const pair = { id: 'p', instrument: 'USDCHF', group: 'pair', history: [e({ direction: 'bullish', legs: {
      base: { ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-11-01' },
      quote: { ccy: 'CHF', direction: 'bearish', conviction: 2, date: '2026-11-01' } } })] };
    const biases = [ccy('USD', { direction: 'bearish', conviction: 3, date: '2026-12-01' }), ccy('CHF', { direction: 'bullish', conviction: 2, date: '2026-12-01' }), pair];
    assert.deepEqual(pairDrift(biases, pair), ['USD and CHF view changed since', 'currencies now say bearish']);
  });
  test('pairDrift is quiet for empty history and for a non-major pair', () => {
    const p = { id: 'p', instrument: 'USDCHF', group: 'pair', history: [] };
    assert.deepEqual(pairDrift([p], p), []);
    const x = { id: 'p', instrument: 'XAUUSD', group: 'pair', history: [e()] };
    assert.deepEqual(pairDrift([x], x), []);
  });
});

describe('confirming a pair', () => {
  const usd = ccy('USD', { conviction: 3, timeframe: 'months', date: '2026-12-01' });
  const chf = ccy('CHF', { direction: 'bearish', conviction: 2, timeframe: 'days', date: '2026-12-02' });
  test('legOf reads the newest entry, or neutral 0 with no view', () => {
    assert.deepEqual(legOf([usd], 'USD'), { ccy: 'USD', direction: 'bullish', conviction: 3, date: '2026-12-01', timeframe: 'months' });
    assert.deepEqual(legOf([usd], 'CHF'), { ccy: 'CHF', direction: 'neutral', conviction: 0, date: null });
  });
  test('shorterTimeframe orders days < weeks < months, defaults to weeks', () => {
    assert.equal(shorterTimeframe(['months', 'days']), 'days');
    assert.equal(shorterTimeframe(['months', 'weeks']), 'weeks');
    assert.equal(shorterTimeframe([undefined, 'months']), 'months');
    assert.equal(shorterTimeframe([]), 'weeks');
  });
  test('confirmEntry is the v1 entry', () => {
    const s = pairSuggestions([usd, chf])[0];
    assert.deepEqual(confirmEntry([usd, chf], s, '2026-12-03'), {
      date: '2026-12-03', direction: 'bullish', conviction: 3, timeframe: 'days',
      text: 'USD bullish 3/5 vs CHF bearish 2/5.', watch: '',
      legs: { base: legOf([usd, chf], 'USD'), quote: legOf([usd, chf], 'CHF') },
    });
  });
});

describe('links', () => {
  const base = { id: 'x', target: 'A', driver: 'B', labelT: 'A', labelD: 'B', typical: 'positive', story: '' };
  const r20 = { r: 0.4, normal: { p10: 0.1, p50: 0.3, p90: 0.6 } };
  test('linkStatus words and tones', () => {
    assert.deepEqual(linkStatus({ ...base, r20, state: 'in' }), { word: 'holding', tone: 'ok' });
    assert.deepEqual(linkStatus({ ...base, r20, state: 'in', breaking: true }), { word: 'breaking now', tone: 'warn' });
    assert.deepEqual(linkStatus({ ...base, r20, state: 'out' }), { word: 'not holding now', tone: 'warn' });
    assert.deepEqual(linkStatus({ ...base, status: 'no data' }), { word: 'no data yet', tone: 'muted' });
    assert.deepEqual(linkStatus({ ...base }), { word: 'no data yet', tone: 'muted' });
  });
  test('newestDate is the latest as-of across both sides of every link', () => {
    const a = { ...base, lastT: { value: 1, chg1d: 0, asOf: '2026-12-01' }, lastD: { value: 1, chg1d: 0, asOf: '2026-12-03' } };
    const b = { ...base, lastT: { value: 1, chg1d: 0, asOf: '2026-12-02' }, lastD: null };
    assert.equal(newestDate([a, b]), '2026-12-03');
    assert.equal(newestDate([{ ...base }]), null);
    assert.equal(newestDate([{ ...base, asOfT: '2026-11-30' }]), '2026-11-30');
  });
});

describe('weekStrip', () => {
  test('null without a scorecard or without that currency', () => {
    assert.equal(weekStrip(null, 'USD'), null);
    assert.equal(weekStrip(scorecard, 'XXX'), null);
  });
  test('line says the lean and each theme level and direction in words', () => {
    const w = weekStrip(scorecard, 'USD');
    assert.equal(w.monday, '2026-11-30');
    assert.equal(w.line, 'Hawkish. Growth normal, falling. Inflation high, falling. Labour low, falling.');
  });
  test('ifThens keep events of this currency dated within the week', () => {
    const sc = { ...scorecard, events: [
      { date: '2026-12-02', currency: 'USD', event: 'JOLTS', ifThen: 'Above 7.5M means hawkish.' },
      { date: '2026-12-02', currency: 'EUR', event: 'CPI', ifThen: 'no' },
      { date: '2026-12-08', currency: 'USD', event: 'Late', ifThen: 'no' },
      { date: '2026-12-03', currency: 'USD', event: 'No plan', ifThen: '' },
    ] };
    assert.deepEqual(weekStrip(sc, 'USD').ifThens, [{ date: '2026-12-02', text: 'JOLTS: Above 7.5M means hawkish.' }]);
  });
});

describe('lastSession', () => {
  test('Monday, Saturday, Sunday give Friday; Thursday gives Wednesday', () => {
    assert.equal(lastSession(new Date(2026, 11, 7, 12)), '2026-12-04');
    assert.equal(lastSession(new Date(2026, 11, 5, 12)), '2026-12-04');
    assert.equal(lastSession(new Date(2026, 11, 6, 12)), '2026-12-04');
    assert.equal(lastSession(new Date(2026, 11, 3, 12)), '2026-12-02');
  });
});

const entry = (o = {}) => ({ date: '2026-12-01', direction: 'bullish', conviction: 3, timeframe: 'weeks', text: 't', watch: '', ...o });
const ccyB = (instrument, o = {}) => ({ id: 'x' + instrument, instrument, group: 'currency', history: [entry(o)] });
const print = (o = {}) => ({ series: 'CPI YoY', period: 'Oct', released: '2026-12-02', actual: 3, previous: 2.9, consensus: 3, ...o });
const reads = (c) => ({ updated: '2026-12-03', currencies: c });
const link = (o = {}) => ({ id: 'l1', target: 'DXY', driver: 'US2Y', labelT: 'Dollar index', labelD: 'US 2Y yield', typical: 'positive', story: '',
  r20: { r: 0.5, normal: { p10: 0, p50: 0.5, p90: 1 } }, state: 'in', ...o });
const checklist = (links) => ({ note: '', sentence: '', steps: [], currencies: {}, links });

describe('overnight', () => {
  const r = reads({
    USD: { inflation: print({ released: '2026-12-02' }), growth: print({ series: 'GDP', released: '2026-11-20' }) },
    EUR: { labour: print({ series: 'Unemployment', released: '2026-12-03' }) },
    GBP: { growth: print({ series: 'GDP GB', released: '2026-12-02' }) },
  });
  const biases = [ccyB('USD'), ccyB('EUR', { direction: 'neutral' })];
  test('takes prints since date, newest first, and flags bias touch', () => {
    const o = overnight(r, biases, '2026-12-02');
    assert.deepEqual(o.rows.map((x) => [x.ccy, x.kind, x.touchesBias]), [['EUR', 'labour', true], ['USD', 'inflation', true], ['GBP', 'growth', false]]);
    assert.equal(o.touching, 2);
  });
  test('null reads gives nothing', () => assert.deepEqual(overnight(null, biases, '2026-12-02'), { rows: [], touching: 0 }));
});

describe('biasRows', () => {
  const today = '2026-12-03', since = '2026-12-02';
  test('8 rows in CCYS order; no bias gives no bias', () => {
    const rows = biasRows([ccyB('USD')], null, [], null, today, since);
    assert.deepEqual(rows.map((x) => x.ccy), CCYS);
    assert.deepEqual(rows[0], { ccy: 'USD', score: 3, age: 2, flag: 'fine', detail: '' });
    assert.deepEqual(rows[1], { ccy: 'EUR', score: null, age: null, flag: 'no bias', detail: '' });
  });
  test('signed score for bearish', () => {
    assert.equal(biasRows([ccyB('USD', { direction: 'bearish', conviction: 4 })], null, [], null, today, since)[0].score, -4);
  });
  test('not holding beats new data and names the link', () => {
    const rows = biasRows([ccyB('USD')], checklist({ USD: ['l1'] }), [link({ state: 'out' })], reads({ USD: { inflation: print() } }), today, since);
    assert.equal(rows[0].flag, 'not holding');
    assert.equal(rows[0].detail, 'Dollar index–US 2Y yield: not holding now');
  });
  test('breaking now also counts', () => {
    const rows = biasRows([ccyB('USD')], checklist({ USD: ['l1'] }), [link({ breaking: true })], null, today, since);
    assert.equal(rows[0].flag, 'not holding');
    assert.equal(rows[0].detail, 'Dollar index–US 2Y yield: breaking now');
  });
  test('a link with no data never raises not holding', () => {
    assert.equal(biasRows([ccyB('USD')], checklist({ USD: ['l1'] }), [link({ status: 'no data' })], null, today, since)[0].flag, 'fine');
  });
  test('new data names the series', () => {
    const rows = biasRows([ccyB('USD')], null, [], reads({ USD: { growth: print({ series: 'GDP QoQ' }) } }), today, since);
    assert.equal(rows[0].flag, 'new data'); assert.equal(rows[0].detail, 'GDP QoQ');
  });
  test('a print not newer than the bias date is not new data', () => {
    const r = biasRows([ccyB('USD', { date: '2026-12-03' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-02' }) } }), today, since);
    assert.equal(r[0].flag, 'fine');
    const same = biasRows([ccyB('USD', { date: '2026-12-03' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-03' }) } }), today, since);
    assert.equal(same[0].flag, 'fine');
  });
  test('a print released after the bias date is new data', () => {
    const r = biasRows([ccyB('USD', { date: '2026-12-02' })], null, [], reads({ USD: { inflation: print({ released: '2026-12-03' }) } }), today, since);
    assert.equal(r[0].flag, 'new data');
  });
  test('with several fresh prints the detail names the newest', () => {
    const rd = reads({ USD: { inflation: print({ series: 'CPI', released: '2026-12-02' }), growth: print({ series: 'GDP', released: '2026-12-03' }) } });
    const r = biasRows([ccyB('USD', { date: '2026-12-01' })], null, [], rd, today, since);
    assert.equal(r[0].flag, 'new data'); assert.equal(r[0].detail, 'GDP');
  });
  test('a neutral latest entry behaves like any bias', () => {
    const rd = reads({ USD: { inflation: print({ released: '2026-12-02' }) } });
    assert.equal(biasRows([ccyB('USD', { direction: 'neutral', date: '2026-12-01' })], null, [], rd, today, since)[0].flag, 'new data');
    assert.equal(biasRows([ccyB('USD', { direction: 'neutral', date: '2026-12-03' })], null, [], rd, today, since)[0].flag, 'fine');
  });
  test('old print is fine', () => {
    assert.equal(biasRows([ccyB('USD')], null, [], reads({ USD: { growth: print({ released: '2026-11-01' }) } }), today, since)[0].flag, 'fine');
  });
});

describe('pairsToLook', () => {
  const biases = [ccyB('EUR', { conviction: 5 }), ccyB('USD', { direction: 'bearish', conviction: 5 }), ccyB('JPY', { direction: 'bearish', conviction: 2 })];
  test('maps suggestions to LONG/SHORT sorted by gap', () => {
    const p = pairsToLook(biases, null);
    assert.deepEqual(p[0], { pair: 'EURUSD', dir: 'LONG', gap: 10, from: ['gap'] });
    assert.ok(p.length <= 3);
  });
  test('merges the scorecard and dedupes by pair', () => {
    const sc = { pairs: [{ pair: 'EURUSD', dir: 'LONG', diff: 9 }, { pair: 'GBPJPY', dir: 'SHORT', diff: 12 }] };
    const p = pairsToLook(biases, sc);
    assert.deepEqual(p.find((x) => x.pair === 'EURUSD').from, ['gap', 'scorecard']);
    assert.deepEqual(p[0], { pair: 'GBPJPY', dir: 'SHORT', gap: 12, from: ['scorecard'] });
    assert.equal(p.filter((x) => x.pair === 'EURUSD').length, 1);
  });
  test('garbage scorecard is ignored', () => {
    assert.deepEqual(pairsToLook([], 'x'), []);
    assert.deepEqual(pairsToLook([], { pairs: 5 }), []);
    assert.ok(Array.isArray(pairsToLook([], scorecard)));
  });
});

describe('cotLine', () => {
  test('fresh under 7 days, else COT due Fri', () => {
    assert.deepEqual(cotLine(positioning, '2026-11-30'), { fresh: true, date: '2026-11-24' });
    assert.deepEqual(cotLine(positioning, '2026-12-03'), { fresh: false, text: 'COT due Fri' });
    assert.deepEqual(cotLine(null, '2026-12-03'), { fresh: false, text: 'COT due Fri' });
    assert.deepEqual(cotLine({}, '2026-12-03'), { fresh: false, text: 'COT due Fri' });
  });
});

describe('stressRead', () => {
  const corr = (v) => ({ vol: { term: { vixOverVix3m: { asOf: '2026-12-02', value: v } } } });
  const drv = (last, back) => ({ gold: { hySpread: { asOf: '2026-12-02', value: last, history: [['a', back], ['b', 0], ['c', 0], ['d', 0], ['e', last]] } } });
  test('reads the real fixtures', () => {
    const s = stressRead(correlations, drivers);
    assert.deepEqual(s.ratio, { value: 0.908, asOf: '2026-12-02' });
    assert.equal(s.hy.value, 3.48);
    assert.equal(s.hy.asOf, '2026-12-02');
  });
  test('words', () => {
    assert.equal(stressRead(corr(1.0), drv(3, 3)).word, 'stress spreading');
    assert.equal(stressRead(corr(0.9), drv(3.5, 3)).word, 'stress spreading');
    assert.equal(stressRead(corr(0.9), drv(2.9, 3)).word, 'stress fading');
    const mixed = stressRead(corr(0.97), drv(3.2, 3));
    assert.equal(mixed.word, 'mixed');
    assert.ok(Math.abs(mixed.hy.chg4w - 0.2) < 1e-9);
    assert.deepEqual(stressRead(null, {}), { ratio: null, hy: null, word: 'no data yet' });
    assert.equal(stressRead(corr(1.1), null).word, 'stress spreading');
  });
});

describe('pricedRows', () => {
  test('takes active currencies', () => {
    assert.deepEqual(pricedRows(scorecard).map((r) => r.ccy), ['USD', 'EUR', 'JPY', 'GBP']);
    assert.deepEqual(pricedRows(scorecard)[0], { ccy: 'USD', priced12m: null, weekChange: null });
  });
  test('reads numbers, ignores non-numbers; garbage gives empty', () => {
    assert.deepEqual(pricedRows({ active: ['USD'], currencies: { USD: { priced12m: -0.5, weekChange: 'x' } } }), [{ ccy: 'USD', priced12m: -0.5, weekChange: null }]);
    assert.deepEqual(pricedRows(null), []);
  });
});

describe('bias form values', () => {
  const checklist = { steps: [{ key: 'economy', title: 'Economy' }, { key: 'bank', title: 'Central bank' }] };
  test('start: neutral / 3 / weeks for a first write; the current entry otherwise', () => {
    assert.deepEqual(biasFormStart(null, true), { direction: 'neutral', conviction: '3', timeframe: 'weeks', econ: {}, sections: {}, notes: '', watch: '' });
    const v = biasFormStart(e({ conviction: 4, sections: { bank: 'Hawkish.' }, econ: { growth: 'Slow.' }, notes: 'N', watch: 'W' }), true);
    assert.equal(v.conviction, '4'); assert.equal(v.sections.bank, 'Hawkish.'); assert.equal(v.econ.growth, 'Slow.'); assert.equal(v.notes, 'N'); assert.equal(v.watch, 'W');
  });
  test('start: an old text-only currency entry goes into the reasoning box; a non-currency keeps its text there', () => {
    assert.equal(biasFormStart(e({ text: 'Old view.' }), true).notes, 'Old view.');
    assert.equal(biasFormStart(e({ text: 'Why.' }), false).notes, 'Why.');
  });
  test('draft: laid over the start values; missing or wrong-typed parts fall back', () => {
    const base = biasFormStart(null, true);
    assert.deepEqual(biasFormDraft(base, null), base);
    const v = biasFormDraft(base, { direction: 'bullish', notes: 5, econ: { growth: 'g' }, sections: [] });
    assert.equal(v.direction, 'bullish'); assert.equal(v.notes, ''); assert.deepEqual(v.econ, { growth: 'g' }); assert.deepEqual(v.sections, {});
  });
  test('snap: equal for equal text, different when a box changes', () => {
    const a = biasFormStart(null, true), b = { ...a, econ: { growth: 'x' } };
    assert.equal(biasFormSnap(a), biasFormSnap({ ...a }));
    assert.notEqual(biasFormSnap(a), biasFormSnap(b));
  });
  test('entry: nothing written gives null', () => {
    assert.equal(biasFormEntry(biasFormStart(null, true), true, checklist, '2026-12-03'), null);
  });
  test('entry (currency): sections, notes and econ only when filled; text joined; conviction a Number', () => {
    const v = { ...biasFormStart(null, true), direction: 'bullish', conviction: '4', sections: { bank: ' Hawkish. ' }, econ: { growth: ' Slow. ' }, notes: ' Also. ', watch: ' CPI ' };
    const x = biasFormEntry(v, true, checklist, '2026-12-03');
    assert.deepEqual(x, { date: '2026-12-03', direction: 'bullish', conviction: 4, timeframe: 'weeks', text: ['Economy: Growth: Slow.', 'Central bank: Hawkish.', 'Also.'].join('\n\n'), watch: 'CPI',
      sections: { economy: 'Growth: Slow.', bank: 'Hawkish.' }, notes: 'Also.', econ: { growth: 'Slow.' } });
  });
  test('entry (currency) with only the reasoning box: no sections, no notes key, no econ', () => {
    const x = biasFormEntry({ ...biasFormStart(null, true), notes: 'Just this.' }, true, checklist, '2026-12-03');
    assert.equal(x.text, 'Just this.'); assert.ok(!('sections' in x) && !('notes' in x) && !('econ' in x));
  });
  test('entry (non-currency): the reasoning box is the text; sections are ignored', () => {
    const x = biasFormEntry({ ...biasFormStart(null, false), sections: { bank: 'ignored' }, notes: 'Why.' }, false, checklist, '2026-12-03');
    assert.equal(x.text, 'Why.'); assert.ok(!('sections' in x));
  });
});

describe('journal and week logic', () => {
  test('tradeStatus: explicit status wins, old trades derive from exit / closed', () => {
    assert.equal(tradeStatus({ status: 'planned' }), 'planned');
    assert.equal(tradeStatus({ status: 'skipped', exit: 1 }), 'skipped');
    assert.equal(tradeStatus({ entry: 1 }), 'open');
    assert.equal(tradeStatus({ exit: 1.1 }), 'closed');
    assert.equal(tradeStatus({ closed: '2026-11-20' }), 'closed');
  });
  test('weekMonday and inWeek: Monday to Sunday', () => {
    assert.equal(weekMonday('2026-12-04'), '2026-11-30'); // Friday
    assert.equal(weekMonday('2026-11-30'), '2026-11-30'); // Monday
    assert.equal(weekMonday('2026-12-06'), '2026-11-30'); // Sunday
    assert.equal(weekMonday('2026-12-07'), '2026-12-07');
    assert.equal(inWeek('2026-11-30', '2026-11-30'), true);
    assert.equal(inWeek('2026-12-06', '2026-11-30'), true);
    assert.equal(inWeek('2026-12-07', '2026-11-30'), false);
    assert.equal(inWeek('2026-11-29', '2026-11-30'), false);
    assert.equal(inWeek('', '2026-11-30'), false);
  });
  test('pastWeek: planned only, before this week', () => {
    assert.equal(pastWeek({ status: 'planned', plannedWeek: '2026-11-23' }, '2026-12-04'), true);
    assert.equal(pastWeek({ status: 'planned', plannedWeek: '2026-11-30' }, '2026-12-06'), false);
    assert.equal(pastWeek({ status: 'open', plannedWeek: '2026-11-23' }, '2026-12-04'), false);
    assert.equal(pastWeek({ status: 'planned' }, '2026-12-04'), false);
    assert.equal(pastWeek({ entry: 1, plannedWeek: '2026-11-23' }, '2026-12-04'), false);
  });
  test('distToEntry: diff and pct from planned entry, null when missing', () => {
    const d = distToEntry({ entry: 1.1 }, 1.133);
    assert.ok(Math.abs(d.diff - 0.033) < 1e-9); assert.ok(Math.abs(d.pct - 3) < 1e-9);
    assert.equal(distToEntry({ entry: 1.1 }, null), null);
    assert.equal(distToEntry({}, 1.1), null);
    assert.equal(distToEntry({ entry: 0 }, 1.1), null);
  });

  const week = { monday: '2026-11-30', pairs: [{ pair: 'EURUSD', dir: 'LONG' }] };
  const levels = [
    { id: 'l1', instrument: 'DXY', level: 104.7, catalystDate: '2026-12-04', biasId: 'b1', ideaId: null },
    { id: 'l2', instrument: 'GBPJPY', level: 200, catalystDate: '2026-12-06' }, // Sunday of the week
    { id: 'l3', instrument: 'XAU', level: 4000, catalystDate: '2026-12-07' }, // next Monday
    { id: 'l4', instrument: 'XAU', level: 3900 },
  ];
  const kss = [
    { id: 'k1', currency: 'USD', status: 'armed', condition: 'Core CPI above 0.4%', biasId: 'b1' }, // quote of EURUSD
    { id: 'k2', currency: 'EUR', status: 'near', condition: 'ECB turns' }, // base
    { id: 'k3', currency: 'USD', status: 'fired', condition: 'old' },
    { id: 'k4', currency: 'JPY', status: 'armed', condition: 'BoJ' },
  ];
  const trades = [
    { id: 't1', instrument: 'EURUSD', direction: 'short', status: 'planned', plannedWeek: '2026-11-30', levelIds: ['l1'], killSwitchId: 'k1', ideaId: 'i1' },
    { id: 't2', instrument: 'GBPUSD', direction: 'long', status: 'open', plannedWeek: '2026-11-30' },
    { id: 't3', instrument: 'AUDUSD', direction: 'long', status: 'closed', plannedWeek: '2026-11-30' },
    { id: 't4', instrument: 'NZDUSD', direction: 'long', status: 'planned', plannedWeek: '2026-11-23' },
    { id: 't5', instrument: 'USDJPY', direction: 'short', biasId: 'b1' }, // old trade
  ];

  test('weekIfThens: levels, armed kill switches on pair currencies, planned/open trades; sorted by date', () => {
    const rows = weekIfThens(week, { levels, killSwitches: kss, trades });
    assert.deepEqual(rows.filter((r) => r.kind === 'level').map((r) => r.id), ['l1', 'l2']);
    assert.deepEqual(rows.filter((r) => r.kind === 'killswitch').map((r) => r.id), ['k1', 'k2']); // not fired, not JPY
    assert.deepEqual(rows.filter((r) => r.kind === 'trade').map((r) => r.id), ['t1', 't2']);
    const dated = rows.filter((r) => r.date).map((r) => r.date);
    assert.deepEqual(dated, [...dated].sort());
    assert.ok(rows.findIndex((r) => r.id === 'l1') < rows.findIndex((r) => r.id === 'l2'));
    assert.ok(rows.every((r) => r.label && r.text));
    assert.match(rows.find((r) => r.id === 'l1').text, /104\.7/);
  });
  test('weekIfThens: empty or missing inputs', () => {
    assert.deepEqual(weekIfThens(week, {}), []);
    assert.deepEqual(weekIfThens(null, { levels }), []);
    assert.deepEqual(weekIfThens({ monday: '2026-11-30' }, { killSwitches: kss }), []);
  });

  const book = { trades, levels, killSwitches: kss, ideas: [{ id: 'i1' }], weeks: [week, { monday: '2026-11-23', pairs: [] }] };
  test('usedBy level: linked by a trade and by a week', () => {
    const u = usedBy('level', 'l1', book);
    assert.deepEqual(u.map((x) => [x.kind, x.id]), [['trade', 't1'], ['week', '2026-11-30']]);
    assert.equal(u[0].label, 'Trade EURUSD short');
    assert.equal(u[1].label, 'Week of 30 Nov');
  });
  test('usedBy killswitch: trade link and week via pair currency', () => {
    const u = usedBy('killswitch', 'k1', book);
    assert.deepEqual(u.map((x) => [x.kind, x.id]), [['trade', 't1'], ['week', '2026-11-30']]);
    assert.deepEqual(usedBy('killswitch', 'k3', book), []); // fired: not on any week
  });
  test('usedBy bias and idea: trades, levels, kill switches', () => {
    const b = usedBy('bias', 'b1', book);
    assert.deepEqual(b.map((x) => x.kind + ':' + x.id).sort(), ['killswitch:k1', 'level:l1', 'trade:t5']);
    assert.equal(b.find((x) => x.id === 'k1').label, 'Kill switch USD');
    assert.equal(b.find((x) => x.id === 'l1').label, 'Level DXY 104.7');
    assert.deepEqual(usedBy('idea', 'i1', book).map((x) => x.id), ['t1']);
    assert.deepEqual(usedBy('bias', 'nope', book), []);
    assert.deepEqual(usedBy('level', 'l1', {}), []);
  });
  test('usedBy trade: only the weeks that list it', () => {
    assert.deepEqual(usedBy('trade', 't1', book).map((x) => x.id), ['2026-11-30']);
    assert.deepEqual(usedBy('trade', 't4', book).map((x) => x.id), ['2026-11-23']); // its own week
    assert.deepEqual(usedBy('trade', 't3', book), []); // closed: not an if/then
  });

  test('econLine: latest currency bias summary lines joined; null without data', () => {
    const biases = [{ id: 'b', instrument: 'USD', group: 'currency', history: [
      { date: '2026-12-03', direction: 'bullish', econ: { growth: 'GDP firm. More text.', labour: 'Jobs cooling.', inflation: 'CPI sticky.' } },
      { date: '2026-11-01', direction: 'bullish', econ: { growth: 'old' } },
    ] }];
    assert.deepEqual(econLine(biases, 'USD'), { text: 'Growth: GDP firm. · Labour: Jobs cooling. · Inflation: CPI sticky.', date: '2026-12-03' });
    assert.equal(econLine(biases, 'EUR'), null);
    assert.equal(econLine([{ instrument: 'EUR', group: 'currency', history: [{ date: '2026-12-03', direction: 'bullish', text: 't' }] }], 'EUR'), null);
  });
  test('econLine asOf: the entry in force at that date; none yet gives null; omitted = newest', () => {
    const biases = [{ id: 'b', instrument: 'USD', group: 'currency', history: [
      { date: '2026-12-03', direction: 'bullish', econ: { growth: 'new' } },
      { date: '2026-11-20', direction: 'bullish', econ: { growth: 'mid' } },
      { date: '2026-11-01', direction: 'bullish', econ: { growth: 'old' } },
    ] }];
    assert.deepEqual(econLine(biases, 'USD', '2026-11-22'), { text: 'Growth: mid', date: '2026-11-20' });
    assert.deepEqual(econLine(biases, 'USD', '2026-11-20'), { text: 'Growth: mid', date: '2026-11-20' });
    assert.deepEqual(econLine(biases, 'USD', '2026-12-06'), { text: 'Growth: new', date: '2026-12-03' });
    assert.equal(econLine(biases, 'USD', '2026-10-31'), null);
    assert.deepEqual(econLine(biases, 'USD'), { text: 'Growth: new', date: '2026-12-03' });
  });
  test('viewBeforeWeek: a view written the weekend before the week counts as fresh', () => {
    assert.equal(viewBeforeWeek('2026-12-05', '2026-12-07'), false); // Saturday build
    assert.equal(viewBeforeWeek('2026-12-06', '2026-12-07'), false); // Sunday build
    assert.equal(viewBeforeWeek('2026-12-07', '2026-12-07'), false);
    assert.equal(viewBeforeWeek('2026-12-04', '2026-12-07'), true);  // Friday of the week before
    assert.equal(viewBeforeWeek('', '2026-12-07'), false);
  });
});

describe('ksCurrency', () => {
  test('currency bias gives itself, pair gives base, else empty', () => {
    assert.equal(L.ksCurrency({ instrument: 'USD' }), 'USD');
    assert.equal(L.ksCurrency({ instrument: 'EURUSD' }), 'EUR');
    assert.equal(L.ksCurrency({ instrument: 'SPX' }), '');
    assert.equal(L.ksCurrency(undefined), '');
  });
});

describe('trade journal logic', () => {
  test('tradeGroup: lifecycle groups, old trades by the legacy rule, skipped and expired together', () => {
    assert.equal(L.tradeGroup({ status: 'planned' }), 'planned');
    assert.equal(L.tradeGroup({ status: 'open' }), 'open');
    assert.equal(L.tradeGroup({ status: 'closed' }), 'closed');
    assert.equal(L.tradeGroup({ status: 'skipped' }), 'skipped');
    assert.equal(L.tradeGroup({ status: 'expired' }), 'skipped');
    assert.equal(L.tradeGroup({ entry: 1, stop: 2 }), 'open');                // legacy, no exit
    assert.equal(L.tradeGroup({ closed: '2026-11-01', exit: 1 }), 'closed');   // legacy, closed
  });
  test('fillPatch: price and time, status open; null without a usable price or time', () => {
    assert.deepEqual(L.fillPatch('1.0850', '2026-12-04T09:30'), { status: 'open', fillPrice: 1.085, fillTime: '2026-12-04T09:30' });
    assert.equal(L.fillPatch('', '2026-12-04T09:30'), null);
    assert.equal(L.fillPatch('abc', '2026-12-04T09:30'), null);
    assert.equal(L.fillPatch('1.1', ''), null);
  });
  test('closePatch: sets status, exit, exitTime and closed (date part) so old readers and stats work', () => {
    const p = L.closePatch({ exit: '1.09', exitTime: '2026-12-05T14:10', followedPlan: 'yes', wentRight: ' held the level ', change: '', tag: 'Early entry', afterChart: '' });
    assert.deepEqual(p, { status: 'closed', exit: 1.09, exitTime: '2026-12-05T14:10', closed: '2026-12-05', followedPlan: true, wentRight: 'held the level', change: '', tag: 'Early entry', afterChart: '' });
    assert.equal(L.closePatch({ exit: '1.09', exitTime: '2026-12-05T14:10', followedPlan: 'no' }).followedPlan, false);
    assert.equal('followedPlan' in L.closePatch({ exit: '1.09', exitTime: '2026-12-05T14:10', followedPlan: '' }), false);
    assert.equal(L.closePatch({ exit: '', exitTime: '2026-12-05T14:10' }), null);
    assert.equal(L.closePatch({ exit: '1.09', exitTime: '' }), null);
  });
  test('closePatch feeds tradeStats byMonth through closed, and R uses the fill', () => {
    const BM = require('../../dashboard/desk/assets/book-math.js');
    const t = { entry: 1.1, stop: 1.09, direction: 'long', fillPrice: 1.105, status: 'open' };
    const closed = { ...t, ...L.closePatch({ exit: '1.115', exitTime: '2026-12-05T14:10' }) };
    assert.equal(BM.tradeStats([closed]).byMonth[0].month, '2026-12');
    assert.ok(Math.abs(BM.tradeR(closed).resultR - 1) < 1e-9);
  });
  test('addNote: appends {date, text}, trims, ignores blank, keeps old notes, does not mutate', () => {
    const t = { manage: [{ date: '2026-12-04T10:00', text: 'a' }] };
    assert.deepEqual(L.addNote(t, '  moved stop  ', '2026-12-04T11:00'), [{ date: '2026-12-04T10:00', text: 'a' }, { date: '2026-12-04T11:00', text: 'moved stop' }]);
    assert.equal(t.manage.length, 1);
    assert.equal(L.addNote({}, 'x', 'd').length, 1);
    assert.equal(L.addNote(t, '   ', 'd'), null);
  });
  test('setupValue: a list choice is saved as is, Other saves the typed text', () => {
    assert.equal(L.setupValue('AAA liquidity', ''), 'AAA liquidity');
    assert.equal(L.setupValue('__other', '  my sweep  '), 'my sweep');
    assert.equal(L.setupValue('__other', ''), '');
    assert.equal(L.setupValue('', 'x'), '');
  });
  test('actionAllowed: each action only from the stage it belongs to', () => {
    const ok = L.actionAllowed;
    assert.equal(ok('fill', 'planned'), true);
    assert.equal(ok('fill', 'closed'), false);
    assert.equal(ok('skipped', 'planned'), true);
    assert.equal(ok('expired', 'open'), false);
    assert.equal(ok('planned', 'skipped'), true);
    assert.equal(ok('planned', 'expired'), true);
    assert.equal(ok('planned', 'closed'), false);
    assert.equal(ok('close', 'open'), true);
    assert.equal(ok('close', 'closed'), false);
    assert.equal(ok('note', 'open'), true);
    assert.equal(ok('note', 'planned'), false);
    assert.equal(ok('bogus', 'open'), false);
  });
  test('defaults exist for setups and tags', () => {
    assert.deepEqual(L.TRADE_SETUPS, ['Liquidity entry A', 'Liquidity entry B', 'AAA liquidity']);
    assert.equal(L.TRADE_TAGS.length, 9);
  });
});

describe('scorecardWeek', () => {
  const weeks = [{ monday: '2026-11-30' }, { monday: '2026-11-23' }, { monday: '2026-11-16' }];
  const pick = (o) => L.scorecardWeek({ hash: '', asked: '', today: '2026-12-04', weeks, ...o });
  test('hash wins over ?week=, and a week not in the index is a new one', () => {
    assert.equal(pick({ hash: '2026-11-16', asked: '2026-11-23' }), '2026-11-16');
    assert.equal(pick({ asked: '2026-11-23' }), '2026-11-23');
    assert.equal(pick({ hash: '2026-12-07' }), '2026-12-07');
  });
  test('no hash, no ?week=: the trading week, indexed or not (blank new-week editor)', () => {
    assert.equal(pick({}), '2026-11-30');
    assert.equal(pick({ today: '2026-12-08' }), '2026-12-07');
    assert.equal(pick({ weeks: weeks.slice(1), today: '2026-12-04' }), '2026-11-30');
    assert.equal(pick({ today: '2026-12-07' }), '2026-12-07'); // Monday before the first save
  });
  test('Saturday and Sunday open the coming Monday, indexed or not', () => {
    const next = [{ monday: '2026-12-07' }, ...weeks];
    assert.equal(pick({ today: '2026-12-05', weeks: next }), '2026-12-07');
    assert.equal(pick({ today: '2026-12-06', weeks: next }), '2026-12-07');
    assert.equal(pick({ today: '2026-12-05' }), '2026-12-07');
    assert.equal(pick({ today: '2026-12-06' }), '2026-12-07');
  });
  test('junk hash or ?week= is ignored; nothing at all gives this week', () => {
    assert.equal(pick({ hash: 'nope', asked: 'x' }), '2026-11-30');
    assert.equal(pick({ weeks: [] }), '2026-11-30');
  });
});

// Today hero (2026-12-18, liquid glass redesign): one headline that states the finding and one short line.
describe('todayHeadline', () => {
  const cur = { NZD: { wtdPct: 0.49 }, JPY: { wtdPct: 0.30 }, USD: { wtdPct: 0.27 }, CAD: { wtdPct: 0.08 },
    CHF: { wtdPct: -0.09 }, AUD: { wtdPct: -0.11 }, EUR: { wtdPct: -0.28 }, GBP: { wtdPct: -0.65 } };
  test('strongest leads, weakest lags, for the week', () => {
    assert.deepEqual(L.todayHeadline(cur, 'wtdPct'), { lead: 'NZD', lag: 'GBP', text: 'NZD leads the week. GBP lags.' });
  });
  test('today and month wording', () => {
    const day = { ...cur, AUD: { wtdPct: -0.11, dayPct: 0.83 }, USD: { wtdPct: 0.27, dayPct: -0.57 } };
    assert.equal(L.todayHeadline(day, 'dayPct').text, 'AUD leads today. USD lags.');
    const m = { USD: { m1Pct: 1.2 }, EUR: { m1Pct: -0.4 } };
    assert.equal(L.todayHeadline(m, 'm1Pct').text, 'USD leads the month. EUR lags.');
  });
  test('quiet market: everything inside 0.10% says so', () => {
    const flat = { USD: { wtdPct: 0.04 }, EUR: { wtdPct: -0.03 }, JPY: { wtdPct: 0.01 } };
    assert.deepEqual(L.todayHeadline(flat, 'wtdPct'), { lead: null, lag: null, text: 'A quiet week for currencies.' });
  });
  test('no prices gives null', () => {
    assert.equal(L.todayHeadline(null, 'wtdPct'), null);
    assert.equal(L.todayHeadline({ USD: { wtdPct: null } }, 'wtdPct'), null);
  });
});

describe('todayLine', () => {
  test('counts pairs, releases and kill switches', () => {
    assert.equal(L.todayLine({ pairs: 3, releases: 1, since: 'Thursday', hot: 0 }),
      'Three pairs on watch, one release since Thursday, no kill switches near.');
    assert.equal(L.todayLine({ pairs: 1, releases: 4, since: 'Friday', hot: 2 }),
      'One pair on watch, four releases since Friday, two kill switches fired or near.');
  });
  test('nothing to watch and unknown releases', () => {
    assert.equal(L.todayLine({ pairs: 0, releases: null, since: 'Monday', hot: 1 }),
      'No pair stands out, releases not loaded, one kill switch fired or near.');
    assert.equal(L.todayLine({ pairs: 12, releases: 0, since: 'Monday', hot: 0 }),
      '12 pairs on watch, nothing released since Monday, no kill switches near.');
  });
});

describe('desk.js and desk-logic.js fit together', () => {
  // desk.js reads the logic as globals, so a helper left out of the DeskLogic export only fails in the browser, and only
  // on the branch that calls it (the scorecard broke on the first trade planned for the shown week).
  test('desk.js calls no helper that desk-logic.js keeps private', () => {
    const src = (n) => readFileSync(new URL(`../../dashboard/desk/assets/${n}`, import.meta.url), 'utf8');
    const logic = src('desk-logic.js'), desk = src('desk.js');
    const names = [...logic.matchAll(/^ {2}(?:const|let|function) (\w+)/gm)].map((m) => m[1]).filter((n) => n !== 'DeskLogic');
    assert.ok(names.length > 50);
    const leaked = names.filter((n) => !(n in L) && new RegExp(`(?<![\\w.$])${n}\\(`).test(desk) && !new RegExp(`(?:const|let|function) ${n}\\b`).test(desk));
    assert.deepEqual(leaked, []);
  });
});
