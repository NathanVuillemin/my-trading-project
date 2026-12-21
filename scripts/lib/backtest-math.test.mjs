// Tests for backtest scoring: did price reach 1R / 2R / 3R before the original stop?
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { scoreBacktest } from './backtest-math.mjs';

const bar = (t, o, h, l, c) => ({ t, o, h, l, c });
const long = { date: '2026-01-05', direction: 'long', entry: 1.1000, stop: 1.0900 };   // risk 0.0100
const short = { date: '2026-01-05', direction: 'short', entry: 1.1000, stop: 1.1100 };

describe('scoreBacktest', () => {
  test('long reaches 1R and 2R, then stops before 3R', () => {
    const s = scoreBacktest(long, [
      bar('2026-01-05', 1.0990, 1.1050, 1.0980, 1.1040),
      bar('2026-01-06', 1.1040, 1.1110, 1.1020, 1.1100),   // 1R = 1.1100
      bar('2026-01-07', 1.1100, 1.1205, 1.1090, 1.1150),   // 2R = 1.1200
      bar('2026-01-08', 1.1150, 1.1160, 1.0890, 1.0900),   // stop 1.0900
    ]);
    assert.equal(s.entryTouched, true);
    assert.deepEqual(s.targets[1], { result: 'hit', date: '2026-01-06' });
    assert.deepEqual(s.targets[2], { result: 'hit', date: '2026-01-07' });
    assert.deepEqual(s.targets[3], { result: 'stop', date: '2026-01-08' });
    assert.equal(s.stopDate, '2026-01-08');
    assert.equal(s.mfeR, 2.05);
  });

  test('short mirrors the long', () => {
    const s = scoreBacktest(short, [
      bar('2026-01-05', 1.1010, 1.1020, 1.0950, 1.0960),
      bar('2026-01-06', 1.0960, 1.0970, 1.0790, 1.0800),   // 1R 1.0900, 2R 1.0800
    ]);
    assert.equal(s.targets[1].result, 'hit');
    assert.equal(s.targets[2].result, 'hit');
    assert.equal(s.targets[3].result, 'open');
    assert.equal(s.stopDate, null);
  });

  test('target and stop in the same daily bar is unclear, not guessed', () => {
    const s = scoreBacktest(long, [
      bar('2026-01-05', 1.1000, 1.1000, 1.1000, 1.1000),
      bar('2026-01-06', 1.1000, 1.1105, 1.0895, 1.1000),
    ]);
    assert.equal(s.targets[1].result, 'unclear');
    assert.equal(s.targets[1].date, '2026-01-06');
    assert.equal(s.targets[2].result, 'stop');
  });

  test('bars before the entry date are ignored', () => {
    const s = scoreBacktest(long, [
      bar('2026-01-02', 1.0800, 1.1500, 1.0800, 1.1400),
      bar('2026-01-05', 1.1000, 1.1010, 1.0990, 1.1000),
    ]);
    assert.equal(s.targets[1].result, 'open');
  });

  test('entry price outside the entry-date bar is flagged', () => {
    const s = scoreBacktest({ ...long, entry: 1.2000, stop: 1.1900 }, [bar('2026-01-05', 1.1000, 1.1010, 1.0990, 1.1000)]);
    assert.equal(s.entryTouched, false);
  });

  test('no bar on the entry date leaves entryTouched unknown', () => {
    const s = scoreBacktest(long, [bar('2026-01-06', 1.1000, 1.1010, 1.0990, 1.1000)]);
    assert.equal(s.entryTouched, null);
  });

  test('no bars from the entry date gives null', () => {
    assert.equal(scoreBacktest(long, [bar('2026-01-02', 1, 1, 1, 1)]), null);
  });

  test('time limit: targets not reached by the until date close at market (timeout)', () => {
    const bars = [
      bar('2026-01-05', 1.0990, 1.1050, 1.0980, 1.1040),
      bar('2026-01-06', 1.1040, 1.1110, 1.1020, 1.1100),   // 1R
      bar('2026-01-07', 1.1100, 1.1150, 1.1090, 1.1130),   // limit ends here
      bar('2026-01-08', 1.1130, 1.1400, 1.1120, 1.1350),   // 2R and 3R, too late
    ];
    const s = scoreBacktest(long, bars, [1, 2, 3], { until: '2026-01-07' });
    assert.deepEqual(s.targets[1], { result: 'hit', date: '2026-01-06' });
    assert.deepEqual(s.targets[2], { result: 'timeout', date: '2026-01-07', r: 1.3 });
    assert.deepEqual(s.targets[3], { result: 'timeout', date: '2026-01-07', r: 1.3 });
    assert.equal(s.mfeR, 1.5);
  });

  test('time limit: a short closes at market the right way round', () => {
    const s = scoreBacktest(short, [
      bar('2026-01-05', 1.1000, 1.1020, 1.0990, 1.1010),
      bar('2026-01-06', 1.1010, 1.1050, 1.1000, 1.1040),
    ], [1], { until: '2026-01-06' });
    assert.deepEqual(s.targets[1], { result: 'timeout', date: '2026-01-06', r: -0.4 });
  });

  test('time limit: window still running stays open', () => {
    const s = scoreBacktest(long, [bar('2026-01-05', 1.1, 1.101, 1.099, 1.1), bar('2026-01-06', 1.1, 1.101, 1.099, 1.1)], [1], { until: '2026-01-10' });
    assert.equal(s.targets[1].result, 'open');
  });

  test('entry equal to stop has no R', () => {
    assert.equal(scoreBacktest({ ...long, stop: 1.1000 }, [bar('2026-01-05', 1.1, 1.1, 1.1, 1.1)]), null);
  });
});
