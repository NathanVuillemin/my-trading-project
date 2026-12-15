import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toViewLine, toViewText, viewTextFor } from './chart-views.mjs';

test('full entry renders the exact line', () => {
  const line = toViewLine({ date: '2026-12-11', level: 1.1, kill: '<1.0722', expiry: '2026-12-22', author: 'Alfie', note: 'euro favoured', watch: 'strong PCE 23 Dec', status: '' });
  assert.equal(line, '2026-12-11 | 1.1 | <1.0722 | 2026-12-22 | Alfie: euro favoured | strong PCE 23 Dec | ');
});

test('missing level, kill and expiry: dashes and date + 14 days', () => {
  const line = toViewLine({ date: '2026-12-20', author: 'Alfie', note: 'USD grind' });
  assert.equal(line, '2026-12-20 | - | - | 2027-01-03 | Alfie: USD grind |  | ');
});

test('pipes inside text are replaced so the line still splits right', () => {
  const line = toViewLine({ date: '2026-12-11', author: 'Alfie', note: 'a | b', watch: 'x|y', expiry: '2026-12-31' });
  assert.equal(line, '2026-12-11 | - | - | 2026-12-31 | Alfie: a / b | x/y | ');
});

test('bad kill is rejected', () => {
  assert.throws(() => toViewLine({ date: '2026-12-11', author: 'Alfie', note: 'n', kill: '1.07' }), /kill/);
});

test('bad date is rejected', () => {
  assert.throws(() => toViewLine({ date: '11 Dec', author: 'Alfie', note: 'n' }), /date/);
});

test('text for a pair joins its entries; unknown pair is empty', () => {
  const data = { pairs: { EURUSD: [
    { date: '2026-12-11', level: 1.1, kill: '<1.0722', expiry: '2026-12-22', author: 'Alfie', note: 'a' },
    { date: '2026-12-03', level: 1.1, kill: '>1.10', expiry: '2026-12-31', author: 'Alfie', note: 'b', status: 'superseded' },
  ] } };
  assert.equal(toViewText(data.pairs.EURUSD).split('\n').length, 2);
  assert.equal(viewTextFor(data, 'eurusd'), toViewText(data.pairs.EURUSD));
  assert.equal(viewTextFor(data, 'GBPJPY'), '');
});
