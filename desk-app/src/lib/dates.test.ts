import { ageDays, fmtDate, mondayOf, viewAge, ymd } from './dates';

describe('dates', () => {
  it('ymd formats local date', () => {
    expect(ymd(new Date(2026, 11, 3))).toBe('2026-12-03');
  });
  it('viewAge says today for today', () => {
    expect(viewAge(ymd())).toBe('today');
  });
  it('viewAge pluralises', () => {
    const d = (n: number) => ymd(new Date(Date.now() - n * 864e5));
    expect(viewAge(d(1))).toBe('1 day old');
    expect(viewAge(d(5))).toBe('5 days old');
    expect(ageDays(d(5))).toBe(5);
  });
  it('mondayOf gives the Monday of the week (weekend rolls forward, as v1 scMonday)', () => {
    expect(mondayOf('2026-12-03')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
    expect(mondayOf('2026-12-05')).toBe('2026-12-07');
    expect(mondayOf('2026-12-06')).toBe('2026-12-07');
  });
  it('fmtDate matches v1 formatting', () => {
    expect(fmtDate('2026-12-03')).toBe(
      new Date('2026-12-03T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }),
    );
  });
});
