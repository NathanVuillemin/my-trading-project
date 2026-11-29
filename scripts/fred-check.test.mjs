// Run: node --test scripts/fred-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, seriesFor, observe, compare, checkUsd } from './fred-check.mjs';

const monthly = (start, values) => values.map((v, i) => {
  const d = new Date(Date.UTC(start[0], start[1] - 1 + i, 1));
  return { date: d.toISOString().slice(0, 10), value: v };
});

test('parseCsv skips missing values and the header', () => {
  const rows = parseCsv('observation_date,X\n2026-04-01,2.2\n2026-07-01,.\n2026-10-01,4.3\n');
  assert.deepEqual(rows, [{ date: '2026-04-01', value: 2.2 }, { date: '2026-10-01', value: 4.3 }]);
});

test('seriesFor maps Market Context names to FRED series', () => {
  assert.equal(seriesFor('GDP Growth Rate QoQ Final').id, 'A191RL1Q225SBEA');
  assert.equal(seriesFor('GDP Growth Rate QoQ Adv').id, 'A191RL1Q225SBEA');
  assert.equal(seriesFor('PCE Price Index YoY').id, 'PCEPI');
  assert.equal(seriesFor('Core PCE Price Index YoY').id, 'PCEPILFE');
  assert.equal(seriesFor('Unemployment Rate').id, 'UNRATE');
  assert.equal(seriesFor('Something else'), null);
});

test('observe computes year-on-year from a monthly index', () => {
  const idx = monthly([2025, 1], [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 103, 104]);
  const yoy = observe(idx, 'yoy');
  assert.equal(yoy.length, 2);
  assert.equal(yoy[0].date, '2026-01-01');
  assert.ok(Math.abs(yoy[0].value - 3) < 1e-9);
  assert.ok(Math.abs(yoy[1].value - 4) < 1e-9);
  assert.deepEqual(observe([{ date: '2026-07-01', value: 4.3 }], 'level'), [{ date: '2026-07-01', value: 4.3 }]);
});

test('compare flags a stale GDP reading and gives the real trend', () => {
  const spec = seriesFor('GDP Growth Rate QoQ Final');
  const c = compare({ name: 'GDP Growth Rate QoQ Final', value: '2.2%' }, spec, [{ date: '2026-04-01', value: 2.2 }, { date: '2026-07-01', value: 4.3 }]);
  assert.deepEqual(c, { source: 'FRED', series: 'A191RL1Q225SBEA', value: '4.3%', period: '2026-Q3', trend: 'rising', differs: true });
});

test('compare passes a matching reading, steady within 0.05', () => {
  const spec = seriesFor('Unemployment Rate');
  const c = compare({ name: 'Unemployment Rate', value: '4.1%' }, spec, [{ date: '2026-09-01', value: 4.12 }, { date: '2026-10-01', value: 4.1 }]);
  assert.equal(c.differs, false);
  assert.equal(c.trend, 'steady');
  assert.equal(c.period, '2026-10');
});

test('checkUsd attaches checks per theme and survives a failing fetch', async () => {
  const csv = { A191RL1Q225SBEA: 'd,v\n2026-04-01,2.2\n2026-07-01,4.3\n', UNRATE: 'd,v\n2026-09-01,4.2\n2026-10-01,4.1\n' };
  const fetchText = async (id) => { if (!csv[id]) throw new Error('offline'); return csv[id]; };
  const auto = {
    inflation: { name: 'PCE Price Index YoY', value: '3.8%' },
    growth: { name: 'GDP Growth Rate QoQ Final', value: '2.2%' },
    labour: { name: 'Unemployment Rate', value: '4.1%' },
  };
  const notes = await checkUsd(auto, fetchText);
  assert.equal(auto.growth.check.differs, true);
  assert.equal(auto.labour.check.trend, 'falling');
  assert.equal(auto.inflation.check, undefined);
  assert.match(notes.join(' '), /PCEPI.*offline/);
  assert.match(notes.join(' '), /growth 2\.2% vs FRED 4\.3% \(2026-Q3\)/);
});
