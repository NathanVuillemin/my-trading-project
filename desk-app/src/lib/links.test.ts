import { linkStatus, newestDate, type Link } from './links';

const base = { id: 'x', target: 'A', driver: 'B', labelT: 'A', labelD: 'B', typical: 'positive', story: '' } as const;
const r20 = { r: 0.4, normal: { p10: 0.1, p50: 0.3, p90: 0.6 } };

test('in control reads holding', () => {
  expect(linkStatus({ ...base, r20, state: 'in' } as Link)).toEqual({ word: 'holding', tone: 'ok' });
});
test('in control and breaking reads breaking now, warn', () => {
  expect(linkStatus({ ...base, r20, state: 'in', breaking: true } as Link)).toEqual({ word: 'breaking now', tone: 'warn' });
});
test('out of control reads not holding now, warn', () => {
  expect(linkStatus({ ...base, r20, state: 'out' } as Link)).toEqual({ word: 'not holding now', tone: 'warn' });
});
test('no data status reads no data yet, muted', () => {
  expect(linkStatus({ ...base, status: 'no data' } as Link)).toEqual({ word: 'no data yet', tone: 'muted' });
});
test('no r20 reads no data yet even without a status', () => {
  expect(linkStatus({ ...base } as Link)).toEqual({ word: 'no data yet', tone: 'muted' });
});

test('newestDate is the latest as-of across both sides of every link', () => {
  const a = { ...base, lastT: { value: 1, chg1d: 0, asOf: '2026-12-01' }, lastD: { value: 1, chg1d: 0, asOf: '2026-12-03' } } as Link;
  const b = { ...base, lastT: { value: 1, chg1d: 0, asOf: '2026-12-02' }, lastD: null } as Link;
  expect(newestDate([a, b])).toBe('2026-12-03');
  expect(newestDate([{ ...base } as Link])).toBeNull();
});
