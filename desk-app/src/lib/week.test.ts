import { weekStrip } from './week';
import scorecard from '../../test/fixtures/scorecard-2026-11-30.json';

test('null without a scorecard or without that currency', () => {
  expect(weekStrip(null, 'USD')).toBeNull();
  expect(weekStrip(scorecard, 'XXX')).toBeNull();
});

test('line says the lean and each theme level and direction in words', () => {
  const w = weekStrip(scorecard, 'USD')!;
  expect(w.monday).toBe('2026-11-30');
  expect(w.line).toBe('Hawkish. Growth normal, falling. Inflation high, falling. Labour low, falling.');
});

test('ifThens keep events of this currency dated within the week', () => {
  const sc = {
    ...scorecard,
    events: [
      { date: '2026-12-02', currency: 'USD', event: 'JOLTS', ifThen: 'Above 7.5M means hawkish.' },
      { date: '2026-12-02', currency: 'EUR', event: 'CPI', ifThen: 'no' },
      { date: '2026-12-08', currency: 'USD', event: 'Late', ifThen: 'no' },
      { date: '2026-12-03', currency: 'USD', event: 'No plan', ifThen: '' },
    ],
  };
  expect(weekStrip(sc, 'USD')!.ifThens).toEqual([{ date: '2026-12-02', text: 'JOLTS: Above 7.5M means hawkish.' }]);
});
