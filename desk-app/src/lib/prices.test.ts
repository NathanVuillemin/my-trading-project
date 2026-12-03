import { describe, expect, it, vi } from 'vitest';
import live from '../../test/fixtures/live.json';
import { derivePrices, fxClosed, type RefFile } from './prices';

const ref = live as RefFile;
const N = ref.history.dates.length;
const quotes = { USD: 1, EUR: 1.2, GBP: 1.3, JPY: 0.0065, CHF: 1.25, CAD: 0.73, AUD: 0.66, NZD: 0.6 };
const pct = (a: number, b: number) => (a / b - 1) * 100;
const ix = (d: string) => ref.history.dates.indexOf(d);

describe('fxClosed', () => {
  it('is shut Saturday and after Friday 17:00 New York, open midweek', () => {
    expect(fxClosed(new Date('2026-12-05T17:00:00Z'))).toBe(true); // Sat 12:00 NY
    expect(fxClosed(new Date('2026-12-04T23:00:00Z'))).toBe(true); // Fri 18:00 NY
    expect(fxClosed(new Date('2026-12-01T15:00:00Z'))).toBe(false); // Tue 10:00 NY
  });
});

describe('derivePrices', () => {
  const open = new Date('2026-12-03T15:00:00Z'); // Thu, market open

  it('has enough fixture history', () => expect(N).toBeGreaterThanOrEqual(25));

  it('uses live quotes for last when open', () => {
    const p = derivePrices(ref, quotes, open)!;
    expect(p.closed).toBe(false);
    expect(p.pairs.EURUSD.last).toBeCloseTo(quotes.EUR / quotes.USD, 10);
    expect(p.pairs.EURGBP.last).toBeCloseTo(quotes.EUR / quotes.GBP, 10);
    expect(p.quoteTime).toBe(open.getTime());
    expect(p.refAsOf).toBe(ref.asOf);
    expect(p.lastClose).toBe(ref.history.dates[N - 1]);
  });

  it('measures day against the last session before today and week against the last close before Monday (Fri 27 Nov)', () => {
    const p = derivePrices(ref, quotes, open)!;
    const eur = ref.history.usd.EUR;
    expect(p.pairs.EURUSD.dayPct).toBeCloseTo(pct(1.2, eur[ix('2026-12-02')]), 8);
    expect(p.pairs.EURUSD.wtdPct).toBeCloseTo(pct(1.2, eur[ix('2026-11-27')]), 8);
  });

  it('falls back to the newest reference close without quotes', () => {
    const p = derivePrices(ref, null, open)!;
    expect(p.pairs.EURUSD.last).toBeCloseTo(ref.history.usd.EUR[N - 1], 10);
    expect(p.quoteTime).toBeNull();
  });

  it('holds the last close while the market is shut, day = last session vs the one before', () => {
    const p = derivePrices(ref, quotes, new Date('2026-12-05T17:00:00Z'))!;
    const eur = ref.history.usd.EUR;
    expect(p.closed).toBe(true);
    expect(p.pairs.EURUSD.last).toBeCloseTo(eur[N - 1], 10);
    expect(p.pairs.EURUSD.dayPct).toBeCloseTo(pct(eur[N - 1], eur[N - 2]), 8);
  });

  it('reports the quote fetch time when given', () => {
    expect(derivePrices(ref, quotes, open, 12345)!.quoteTime).toBe(12345);
  });

  it('flags refStale only when the file was written on the base session day and the market is open', () => {
    const base = ref.history.dates[ix('2026-12-02')];
    expect(derivePrices({ ...ref, asOf: `${base}T20:00:00Z` }, quotes, open)!.refStale).toBe(true);
    expect(derivePrices({ ...ref, asOf: '2026-12-03T01:00:00Z' }, quotes, open)!.refStale).toBe(false);
    expect(derivePrices({ ...ref, asOf: `${base}T20:00:00Z` }, quotes, new Date('2026-12-05T17:00:00Z'))!.refStale).toBe(false);
  });

  it('returns null with fewer than 25 dates', () => {
    const short: RefFile = {
      asOf: ref.asOf,
      history: { dates: ref.history.dates.slice(-24), usd: Object.fromEntries(Object.entries(ref.history.usd).map(([c, v]) => [c, v.slice(-24)])) },
    };
    expect(derivePrices(short, quotes, open)).toBeNull();
  });
});

describe('loadPrices', () => {
  it('keeps the last good quotes and their fetch time when a later quote fetch fails', async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'] });
    let quotesOk = true;
    const rates = { EUR: '0.8', GBP: '0.7', JPY: '150', CHF: '0.9', CAD: '1.4', AUD: '1.5', NZD: '1.7' };
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      if (u.includes('coinbase')) return quotesOk ? new Response(JSON.stringify({ data: { rates } })) : new Response('', { status: 500 });
      return new Response(JSON.stringify(ref));
    }));
    try {
      const { loadPrices } = await import('./prices');
      const t1 = new Date('2026-12-03T15:00:00Z');
      vi.setSystemTime(t1);
      const a = (await loadPrices())!;
      expect(a.quoteTime).toBe(t1.getTime());
      expect(a.pairs.EURUSD.last).toBeCloseTo(1 / 0.8, 10);
      quotesOk = false;
      vi.setSystemTime(new Date('2026-12-03T15:05:00Z'));
      const b = (await loadPrices())!;
      expect(b.quoteTime).toBe(t1.getTime());
      expect(b.pairs.EURUSD.last).toBeCloseTo(1 / 0.8, 10);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('retries the reference file on the next poll when every source failed', async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'] });
    let refOk = false;
    const f = vi.fn(async (u: string) => {
      if (u.includes('coinbase')) return new Response('', { status: 500 });
      return refOk ? new Response(JSON.stringify(ref)) : new Response('', { status: 503 });
    });
    vi.stubGlobal('fetch', f);
    const refCalls = () => f.mock.calls.filter(([u]) => !String(u).includes('coinbase')).length;
    try {
      const { loadPrices } = await import('./prices');
      vi.setSystemTime(new Date('2026-12-03T15:00:00Z'));
      expect(await loadPrices()).toBeNull();
      const failed = refCalls();
      expect(failed).toBeGreaterThan(0);
      refOk = true;
      vi.setSystemTime(new Date('2026-12-03T15:01:00Z')); // well inside the 10 minute TTL
      expect(await loadPrices()).not.toBeNull();
      expect(refCalls()).toBeGreaterThan(failed);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});
