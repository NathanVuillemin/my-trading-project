// Tests for the Central Bank Watch collector's pure parts (scripts/lib/cb-watch.mjs) and the desk's shared
// central-bank logic (cbNetTone, cbShift, cbTrail, cbLatest, nextMeeting, printSurprise in desk-logic.js).
// Feed fixtures are trimmed copies of the banks' real feeds, saved 2026-12-08.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as C from './cb-watch.mjs';

const require = createRequire(import.meta.url);
const L = require('../../dashboard/desk/assets/desk-logic.js');
const feed = (n) => readFileSync(new URL(`./fixtures/cbwatch/${n}.xml`, import.meta.url), 'utf8');
const banks = JSON.parse(readFileSync(new URL('../../dashboard/desk/data/cb-banks.json', import.meta.url), 'utf8')).banks;
const src = (key) => C.SOURCES.find((s) => s.key === key);
const entriesOf = (key, file = key) => C.toEntries(src(key), C.parseFeed(feed(file)), banks);

describe('feeds', () => {
  test('RSS 2.0 with CDATA (Fed): title, link, day', () => {
    const items = C.parseFeed(feed('fed_sp'));
    assert.equal(items.length, 4);
    assert.match(items[0].title, /^Bowman, /);
    assert.equal(items[0].link, 'https://www.federalreserve.gov/newsevents/speech/bowman20261125a.htm');
    assert.equal(items[0].date, '2026-11-25');
  });
  test('RSS 1.0 / RDF (BIS) keeps the speaker and the byline', () => {
    const items = C.parseFeed(feed('bis'));
    const macklem = items.find((i) => /Macklem/.test(i.creator));
    assert.ok(macklem);
    assert.match(macklem.description, /Governor of the Bank of Canada/);
  });
  test('a +1300 date stays on the publisher\'s day (RBNZ)', () => {
    const it = C.parseFeed(feed('rbnz')).find((i) => /Breman/.test(i.description));
    assert.equal(it.date, '2026-11-19');
  });
  test('ECB links lose the double slash', () => {
    assert.ok(C.parseFeed(feed('ecb')).every((i) => !/europa\.eu\/\//.test(i.link)));
  });
});

describe('entries', () => {
  test('Fed speeches: speaker from the title, governors vote', () => {
    const es = entriesOf('fed_speech', 'fed_sp');
    const cook = es.find((e) => /Cook/.test(e.speaker));
    assert.equal(cook.speaker, 'Lisa D. Cook');
    assert.equal(cook.voter, true);
    assert.equal(cook.kind, 'speech');
    assert.ok(!/^Cook,/.test(cook.title));
  });
  test('Fed policy feed keeps the statement and FOMC minutes only', () => {
    const es = entriesOf('fed_policy', 'fed_pm');
    assert.deepEqual(es.map((e) => e.kind).sort(), ['minutes', 'statement']);
    assert.ok(es.every((e) => e.speaker === 'FOMC' && e.voter === true));
  });
  test('ECB: speeches and interviews by Executive Board members', () => {
    const es = entriesOf('ecb');
    assert.ok(es.some((e) => e.kind === 'interview' && e.speaker === 'Philip R. Lane'));
    assert.ok(es.every((e) => e.voter === true));
  });
  test('BoE: speaker after "speech by", MPC members vote, staff do not', () => {
    const es = entriesOf('boe_speech', 'boe_sp');
    assert.equal(es.find((e) => /Bailey/.test(e.speaker)).voter, true);
    const staff = es.find((e) => /Roberts-Sklar/.test(e.speaker));
    assert.equal(staff.voter, false);
    assert.ok(!/speech by/i.test(staff.title));
  });
  test('BoJ: statistics are dropped, policy records kept', () => {
    const es = entriesOf('boj');
    assert.ok(es.length >= 1 && es.length < 10);
    assert.ok(es.every((e) => ['statement', 'minutes', 'report', 'speech'].includes(e.kind)));
    assert.ok(es.some((e) => /Summary of Opinions/.test(e.title)));
  });
  test('SNB: speaker from the link code, date prefix removed', () => {
    const es = entriesOf('snb');
    const s = es.find((e) => /Transmission and conduct/.test(e.title));
    assert.equal(s.speaker, 'Martin Schlegel');
    assert.equal(s.voter, true);
    assert.equal(es.find((e) => e.kind === 'presser').speaker, 'Governing Board');
  });
  test('BIS: institution picks the currency; NY Fed votes, Macklem counts for CAD', () => {
    const es = entriesOf('bis');
    const ny = es.find((e) => /Williams/.test(e.speaker));
    assert.equal(ny.ccy, 'USD');
    assert.equal(ny.voter, true);
    const boc = es.find((e) => e.ccy === 'CAD');
    assert.equal(boc.speaker, 'Tiff Macklem');
    assert.equal(boc.voter, true);
    assert.ok(!es.some((e) => /Malaysia|India|Hong Kong/.test(e.title + e.speaker)));
    assert.equal(es.find((e) => /Panetta/.test(e.speaker)).ccy, 'EUR');
  });
  test('dedupe keeps the bank\'s own copy over BIS', () => {
    const all = [...entriesOf('fed_speech', 'fed_sp'), ...entriesOf('bis')];
    const out = C.dedupe(all);
    assert.equal(out.filter((e) => /Cook/.test(e.speaker)).length, 1);
    assert.equal(out.find((e) => /Cook/.test(e.speaker)).src, 'fed_speech');
    assert.ok(out.some((e) => /Williams/.test(e.speaker)));
  });
  test('voter rules', () => {
    assert.equal(C.voterOf(banks.USD, null, 'President of the Federal Reserve Bank of Boston', '2026'), false);
    assert.equal(C.voterOf(banks.USD, null, 'President of the Federal Reserve Bank of Chicago', '2027'), true);
    assert.equal(C.voterOf(banks.AUD, null, 'Assistant Governor (Economic) of the Reserve Bank of Australia', '2026'), false);
    assert.equal(C.voterOf(banks.AUD, null, 'Deputy Governor of the Reserve Bank of Australia', '2026'), true);
  });
});

describe('tone draft', () => {
  test('hawkish words win, quote leans hawkish', () => {
    const t = 'Inflation remains too high and upside risks to inflation have grown. We are prepared to raise rates further if needed. Growth has been steady over the quarter so far.';
    const d = C.toneDraft(t);
    assert.equal(d.tone, 'hawkish');
    assert.ok(d.hawk >= 2 && d.dove === 0);
    assert.match(d.quote, /too high|raise rates/);
  });
  test('dovish words win', () => {
    const d = C.toneDraft('The labour market is cooling and downside risks to growth have increased. It may be appropriate to lower interest rates at coming meetings.');
    assert.equal(d.tone, 'dovish');
  });
  test('too few phrases reads neutral', () => {
    assert.equal(C.toneDraft('Payments infrastructure needs modernising across the whole region and quickly.').tone, 'neutral');
  });
  test('history before fromYear is skipped', () => {
    const t = 'To counter inflationary pressure we began raising the policy rate in June 2022 and kept raising rates after that. Downside risks to the outlook have increased and we could lower interest rates soon.';
    assert.equal(C.toneDraft(t, 2025).tone, 'dovish');
  });
  test('initials do not split a quote', () => {
    const ss = C.sentences('Voting against the action were Lisa D. Cook and Beth M. Hammack, who preferred to raise the target range.');
    assert.equal(ss.length, 1);
  });
  test('decision verbs count', () => {
    assert.equal(C.toneDraft('The Committee decided to raise the target range for the federal funds rate. Inflation remains elevated across many categories.').tone, 'hawkish');
  });
  test('a rhetorical question is not the key quote', () => {
    const d = C.toneDraft('So what does all of this mean for monetary policy in the months ahead?. Inflation has come down a long way and the labour market is in balance today.');
    assert.match(d.quote, /^Inflation has come down/);
  });
  test('page text drops scripts and navigation', () => {
    const t = C.pageText('<html><nav>Menu Home</nav><main><p>Inflation remains elevated.</p><script>var x=1</script></main></html>');
    assert.equal(t, 'Inflation remains elevated.');
  });
});

describe('Fed calendar', () => {
  test('upcoming speeches and FOMC within the window', () => {
    const json = { events: [
      { title: 'Speech - Governor Lisa D. Cook', description: 'Financial Stability', month: '2026-12', days: '11', time: '2:15 p.m.', type: 'Speech' },
      { title: 'FOMC Press Conference', month: '2026-12', days: '9', type: 'FOMC' },
      { title: 'G.19 - Consumer Credit', month: '2026-12', days: '7', type: 'Stat' },
      { title: 'Speech - Governor Christopher J. Waller', month: '2027-02', days: '3', type: 'Speech' },
    ] };
    const u = C.fedUpcoming(json, '2026-12-08', 21, banks);
    assert.deepEqual(u.map((x) => x.date), ['2026-12-09', '2026-12-11']);
    assert.equal(u[1].speaker, 'Lisa D. Cook');
    assert.equal(u[1].voter, true);
    assert.equal(u[0].kind, 'meeting');
  });
});

describe('desk logic: central banks', () => {
  const E = (id, date, tone, o = {}) => ({ id, ccy: 'USD', date, tone, kind: 'speech', voter: true, quote: `q${id}`, ...o });
  const es = [
    E('a', '2026-12-05', 'hawkish'), E('b', '2026-12-01', 'neutral', { kind: 'statement' }), E('c', '2026-11-20', 'dovish', { voter: false }),
    E('d', '2026-10-01', 'dovish'), E('e', '2026-09-20', 'dovish', { kind: 'minutes' }),
  ];
  test('net tone weights statements and leaves out non-voters', () => {
    const n = L.cbNetTone(es, 'USD', '2026-12-08');
    assert.equal(n.count, 2);
    assert.equal(n.score, 0.25);   // (1*1 + 3*0) / 4
  });
  test('Nathan\'s tag wins', () => {
    assert.equal(L.cbNetTone(es, 'USD', '2026-12-08', { mine: { b: { tone: 'hawkish' } } }).score, 1);
    assert.deepEqual(L.cbTone(es[1], { b: { tone: 'dovish' } }), { tone: 'dovish', by: 'me' });
  });
  test('shift: last 30 days against the 60 before', () => {
    const s = L.cbShift(es, 'USD', '2026-12-08');
    assert.equal(s.before, -1);
    assert.equal(s.label, 'turning hawkish');
  });
  test('trail runs oldest to newest inside the window, non-voters included', () => {
    const t = L.cbTrail(es, 'USD', '2026-12-08', { days: 90 });
    assert.deepEqual(t.map((p) => p.id), ['e', 'd', 'c', 'b', 'a']);
    assert.ok(t.every((p) => p.x >= 0 && p.x <= 1));
    assert.equal(t[2].voter, false);
  });
  test('latest line prefers a voter', () => {
    assert.equal(L.cbLatest([E('x', '2026-12-07', 'neutral', { voter: false }), ...es], 'USD').id, 'a');
  });
  test('next meeting', () => {
    assert.deepEqual(L.nextMeeting(['2026-12-09', '2027-01-27'], '2026-12-08'), { date: '2026-12-09', days: 1 });
    assert.deepEqual(L.nextMeeting(['2026-12-09'], '2026-12-09'), { date: '2026-12-09', days: 0 });
    assert.equal(L.nextMeeting(['2026-12-09'], '2026-12-10'), null);
  });
  test('print surprise, unemployment inverted', () => {
    assert.deepEqual(L.printSurprise({ series: 'CPI YoY', actual: 3.7, previous: 4.0, consensus: 3.9 }), { dir: 'down', surprise: 'miss', gap: -0.2, supports: -1 });
    const u = L.printSurprise({ series: 'Unemployment rate', actual: 4.0, previous: 4.1, consensus: 4.1 });
    assert.equal(u.surprise, 'beat');
    assert.equal(u.supports, 1);
    assert.equal(L.printSurprise({ series: 'GDP', actual: 2.3, previous: 2.1, consensus: null }).supports, 1);
    assert.equal(L.printSurprise(null), null);
  });
});

describe('BoC, RBA, SNB policy feeds', () => {
  test('BoC: rate announcements kept, other press releases dropped', () => {
    const es = entriesOf('boc_policy', 'boc_pr');
    assert.ok(es.length >= 2);
    assert.ok(es.every((e) => e.kind === 'statement' && e.speaker === 'Governing Council' && e.voter === true));
    assert.ok(es.some((e) => /raises the policy rate/.test(e.title)));
  });
  test('BoC speeches feed: speeches and pressers, speaker from the description', () => {
    const es = entriesOf('boc_speech', 'boc_sp');
    const sp = es.find((e) => e.kind === 'speech');
    assert.equal(sp.speaker, 'Tiff Macklem');
    assert.equal(sp.voter, true);
    assert.ok(es.every((e) => ['speech', 'presser'].includes(e.kind)));
  });
  test('RBA: decision statement kept with the Board as speaker', () => {
    const [d] = entriesOf('rba_policy', 'rba_mr');
    assert.equal(d.kind, 'statement');
    assert.equal(d.speaker, 'Monetary Policy Board');
    assert.equal(d.date, '2026-12-08');
  });
  test('RBA speeches: staff on financial stability vote no and are not monetary', () => {
    const [s] = entriesOf('rba_speech', 'rba_sp');
    assert.equal(s.speaker, 'Clare Noone');
    assert.equal(s.voter, false);
    assert.equal(s.mp, false);
  });
  test('SNB policy feed: the assessment only', () => {
    const es = entriesOf('snb_mopo');
    assert.ok(es.length >= 1 && es.every((e) => /assessment/i.test(e.title) && e.kind === 'statement'));
  });
  test('monetary flag', () => {
    assert.equal(C.isMonetary({ kind: 'speech', title: 'Modernising UK financial markets: tokenised markets' }), false);
    assert.equal(C.isMonetary({ kind: 'speech', title: 'Monetary Policy amid Frequent and Complex Shocks' }), true);
    assert.equal(C.isMonetary({ kind: 'statement', title: 'Payments and the policy rate' }), true);
  });
  test('gauges leave out non-monetary talks', () => {
    const es = [{ id: 'p', ccy: 'GBP', date: '2026-12-07', tone: 'dovish', kind: 'speech', voter: true, mp: false, quote: 'q' },
      { id: 'h', ccy: 'GBP', date: '2026-12-01', tone: 'hawkish', kind: 'speech', voter: true, quote: 'q2' }];
    assert.equal(L.cbNetTone(es, 'GBP', '2026-12-08').score, 1);
    assert.equal(L.cbLatest(es, 'GBP').id, 'h');
  });
  test('last decision comes from the bank, not a speech or interview', () => {
    const es = [{ id: 'i', ccy: 'EUR', date: '2026-12-08', kind: 'interview', facts: { rate: 'DFR 2.50%', guidance: 'hike' } },
      { id: 'm', ccy: 'EUR', date: '2026-11-26', kind: 'minutes', facts: { rate: 'DFR 2.50%', move: 'hold' } },
      { id: 's', ccy: 'EUR', date: '2026-10-29', kind: 'statement', facts: { rate: 'DFR 2.50%' } }];
    assert.equal(L.cbDecision(es, 'EUR').id, 'm');
    assert.equal(L.cbDecision(es.slice(0, 1), 'EUR'), null);
  });
});

describe('BoJ speeches page', () => {
  const html = readFileSync(new URL('./fixtures/cbwatch/boj_speech.html', import.meta.url), 'utf8');
  test('table rows become items with speaker and date', () => {
    const items = C.parseBojTable(html);
    assert.ok(items.length >= 8);
    assert.equal(items[0].date, '2026-11-30');
    assert.equal(items[0].creator, 'Kazuo Ueda');
    assert.match(items[0].link, /^https:\/\/www\.boj\.or\.jp\/en\/about\/press\/koen_2026\/ko261130a\.htm$/);
  });
  test('board members vote, executive directors do not, payments talk is not monetary', () => {
    const es = C.toEntries(src('boj_speech'), C.parseBojTable(html), banks);
    const ueda = es.find((e) => e.date === '2026-11-30');
    assert.equal(ueda.speaker, 'Kazuo Ueda');
    assert.equal(ueda.voter, true);
    const ed = es.find((e) => /Kamiyama/.test(e.speaker));
    assert.equal(ed.voter, false);
    assert.equal(ed.mp, false);
    assert.equal(es.find((e) => /Tamura/.test(e.speaker)).voter, true);
  });
});

describe('schedules and regional Fed', () => {
  const sched = (key) => C.toUpcoming(C.SCHEDULES.find((s) => s.key === key), C.parseFeed(feed(key)), banks, '2026-12-08');
  test('BoC events: decision days, the Governor\'s next speech, deliberations', () => {
    const u = sched('boc_events');
    assert.deepEqual(u.filter((x) => x.kind === 'meeting').map((x) => x.date).slice(0, 2), ['2026-12-09', '2027-01-27']);
    const sp = u.find((x) => x.kind === 'speech');
    assert.equal(sp.speaker, 'Tiff Macklem');
    assert.equal(sp.date, '2026-12-15');
    assert.ok(u.some((x) => x.kind === 'minutes'));
    assert.ok(!u.some((x) => /Christmas/.test(x.title)));
  });
  test('SNB calendar: assessments as decision days, date from the title, named speeches', () => {
    const u = sched('snb_events');
    assert.deepEqual(u.filter((x) => x.kind === 'meeting').map((x) => x.date).sort(), ['2026-12-10', '2027-03-18', '2027-06-24']);
    assert.equal(u.find((x) => x.date === '2027-01-28').speaker, 'Antoine Martin');
    assert.ok(!u.some((x) => /balance of payments|Quarterly Bulletin/i.test(x.title)));
  });
  test('BoE events: nothing past, no calls for papers', () => {
    assert.ok(sched('boe_events').every((x) => x.date >= '2026-12-08' && !/call for papers/i.test(x.title)));
  });
  test('Dallas Fed: the president only, a 2026 voter', () => {
    const es = entriesOf('fed_dallas', 'dallas');
    assert.ok(es.length >= 2);
    assert.ok(es.every((e) => e.speaker === 'Lorie K. Logan' && e.voter === true));
  });
});

// Market pricing needs every bank's meeting dates over the futures horizon (meeting odds are computed against them).
describe('cb-banks.json calendar', () => {
  const banks = JSON.parse(readFileSync(new URL('../../dashboard/desk/data/cb-banks.json', import.meta.url), 'utf8')).banks;
  test('every bank has 2027 meetings through October', () => {
    for (const ccy of ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD']) {
      const y27 = (banks[ccy]?.meetings || []).filter((d) => d.startsWith('2027-')).sort();
      const lastMin = ccy === 'CHF' ? '2027-09-01' : '2027-10-01';
      assert.ok(y27.length >= 4, `${ccy}: ${y27.length} meetings in 2027`);
      assert.ok(y27.at(-1) >= lastMin, `${ccy}: last 2027 meeting ${y27.at(-1)}`);
    }
  });
});
