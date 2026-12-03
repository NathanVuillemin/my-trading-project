// Typed port of the live-price layer in dashboard/desk/assets/desk.js (read-only). Reference closes come from
// the `desk-live` branch (written by scripts/desk-live.mjs); live quotes from Coinbase's keyless exchange rates.
// Trimmed to what Today shows: last, day % and week-to-date % per pair.
import { ALL_PAIRS, CCYS } from './bias';
import { GH, ghHeaders, token } from './store';

export type RefFile = { asOf: string; history: { dates: string[]; usd: Record<string, number[]> } };
export type PairStat = { last: number; dayPct: number; wtdPct: number };
export type Prices = {
  pairs: Record<string, PairStat>;
  refAsOf: string;
  quoteTime: number | null;
  closed: boolean;
  /** The close for the day change's base session is not final yet (file written that same day). */
  refStale: boolean;
  lastClose: string;
};

const REF_URL = `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/desk-live/live.json`;
const QUOTES_URL = 'https://api.coinbase.com/v2/exchange-rates?currency=USD';
const MIN_DATES = 25;
const REF_TTL = 10 * 60000;

/** Spot FX trades Sunday 17:00 to Friday 17:00 New York time; outside that the desk holds Friday's close. */
export function fxClosed(now: Date): boolean {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  const h = Number(p.hour);
  return (p.weekday === 'Fri' && h >= 17) || p.weekday === 'Sat' || (p.weekday === 'Sun' && h < 17);
}

const pct = (a: number, b: number) => (a / b - 1) * 100;

/**
 * Pure. `quotes` is USD per unit of each currency (USD = 1), or null to fall back to the newest reference close.
 * `quotedAt` is when the quotes were fetched (defaults to `now`).
 */
export function derivePrices(
  ref: RefFile,
  quotes: Record<string, number> | null,
  now: Date,
  quotedAt: number = now.getTime(),
): Prices | null {
  const H = ref.history, dates = H.dates, N = dates.length;
  if (N < MIN_DATES) return null;
  const hv = (c: string, i: number) => (c === 'USD' ? 1 : H.usd[c][i]);
  const todayUtc = now.toISOString().slice(0, 10);
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)))
    .toISOString().slice(0, 10);
  const closed = fxClosed(now);
  let prev = N - 1;
  while (prev > 0 && dates[prev] >= todayUtc) prev--; // last session before today
  if (closed) prev = N - 2; // FX shut: today = the last session, against the one before
  let wk = prev;
  while (wk > 0 && dates[wk] >= monday) wk--; // last close before this week
  const liveUsd: Record<string, number> = (!closed && quotes) || Object.fromEntries(CCYS.map((c) => [c, hv(c, N - 1)]));
  const stat = (b: string, q: string): PairStat => {
    const s = (i: number) => hv(b, i) / hv(q, i), px = liveUsd[b] / liveUsd[q];
    return { last: px, dayPct: pct(px, s(prev)), wtdPct: pct(px, s(wk)) };
  };
  return {
    pairs: Object.fromEntries(ALL_PAIRS.map((p) => [p, stat(p.slice(0, 3), p.slice(3))])),
    refAsOf: ref.asOf,
    quoteTime: quotes ? quotedAt : null,
    closed,
    refStale: !closed && ref.asOf.slice(0, 10) <= dates[prev],
    lastClose: dates[N - 1],
  };
}

const getJson = (u: string, init: RequestInit = {}): Promise<RefFile | null> =>
  fetch(u, { cache: 'no-store', ...init }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

let refData: RefFile | null = null;
let refLoadedAt = 0;

// Newest asOf wins: GitHub API with a token (no CDN delay), the raw file (CDN-cached up to 5 min), and on a
// local preview the copy written by `npm run desk:live` (v2 is served one folder below data/).
async function loadRef(): Promise<void> {
  const t = Date.now();
  const localhost = ['localhost', '127.0.0.1'].includes(location.hostname);
  const got = await Promise.all([
    getJson(`${REF_URL}?t=${t}`),
    token.get()
      ? getJson(`https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/live.json?ref=desk-live&t=${t}`, {
          headers: { ...ghHeaders(), Accept: 'application/vnd.github.raw+json' },
        })
      : null,
    localhost ? getJson(`../data/live.json?t=${t}`) : null,
  ]);
  const best = got.filter((j): j is RefFile => !!j?.history?.dates?.length).sort((a, b) => (a.asOf < b.asOf ? 1 : -1))[0];
  if (!best) return; // every source failed: leave refLoadedAt alone so the next poll retries
  if (!refData || best.asOf >= refData.asOf) refData = best;
  refLoadedAt = t;
}

// Coinbase rates are units of each currency per USD; the desk works in USD per unit.
// A failed fetch keeps the last good quotes (and their fetch time).
let quotes: { t: number; usd: Record<string, number> } | null = null;
async function loadQuotes(): Promise<void> {
  try {
    const r = await fetch(QUOTES_URL, { cache: 'no-store' });
    if (!r.ok) return;
    const rates = (await r.json())?.data?.rates || {};
    const usd: Record<string, number> = { USD: 1 };
    for (const c of CCYS) {
      if (c === 'USD') continue;
      const v = Number(rates[c]);
      if (!(v > 0)) return;
      usd[c] = 1 / v;
    }
    quotes = { t: Date.now(), usd };
  } catch {
    /* keep the last quotes */
  }
}

export async function loadPrices(): Promise<Prices | null> {
  await Promise.all([Date.now() - refLoadedAt > REF_TTL ? loadRef() : null, loadQuotes()]);
  return refData ? derivePrices(refData, quotes?.usd ?? null, new Date(), quotes?.t) : null;
}
