import { describe, expect, it } from 'vitest';
import { lastSession } from './today';

describe('lastSession', () => {
  it('Monday gives Friday', () => expect(lastSession(new Date(2026, 11, 7, 12))).toBe('2026-12-04'));
  it('Saturday gives Friday', () => expect(lastSession(new Date(2026, 11, 5, 12))).toBe('2026-12-04'));
  it('Sunday gives Friday', () => expect(lastSession(new Date(2026, 11, 6, 12))).toBe('2026-12-04'));
  it('Thursday gives Wednesday', () => expect(lastSession(new Date(2026, 11, 3, 12))).toBe('2026-12-02'));
});
