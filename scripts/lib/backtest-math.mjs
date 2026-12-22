// Backtest scoring for the Backtesting Lab's Technical tab: for one trade (date, direction, entry, stop) and daily bars,
// did price reach each target (in R, from the original stop) before the stop? No breakeven, no trailing.
// A daily bar that touches both a target and the stop cannot say which came first: that target is 'unclear'
// and left for a look on the chart. Results per target: hit | stop | open (neither yet) | unclear | timeout.
// With a time limit (`until`, a date), a target neither reached nor stopped by then is a 'timeout': the trade is
// closed at market on the last bar on or before `until`, its result `r` in R (between -1 and the target).

export const TARGETS = [1, 2, 3];
export const LIMIT_MONTHS = 6;

// The same day n calendar months later (the month's last day when it is shorter: 31 Aug + 6 months = 28/29 Feb).
export function monthsLater(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

const round2 = (v) => Math.round(v * 100) / 100;

// bars: [{ t: 'YYYY-MM-DD', o, h, l, c }] ascending. Returns null when there is no R or no bar from the entry date.
export function scoreBacktest(trade, bars, targets = TARGETS, { until = null } = {}) {
  const risk = Math.abs(trade.entry - trade.stop);
  const from = bars.filter((b) => b.t >= trade.date && (!until || b.t <= until));
  if (!risk || !from.length) return null;
  const isLong = trade.direction === 'long';
  const first = from[0];
  const out = {
    entryTouched: first.t === trade.date ? first.l <= trade.entry && trade.entry <= first.h : null,
    targets: Object.fromEntries(targets.map((k) => [k, { result: 'open', date: null }])),
    stopDate: null, mfeR: 0, lastBar: from[from.length - 1].t,
  };
  for (const b of from) {
    const fav = (isLong ? b.h - trade.entry : trade.entry - b.l) / risk;
    const stopped = isLong ? b.l <= trade.stop : b.h >= trade.stop;
    for (const k of targets) {
      const t = out.targets[k];
      if (t.result !== 'open') continue;
      const reached = fav >= k - 1e-9;
      if (reached || stopped) out.targets[k] = { result: reached && stopped ? 'unclear' : reached ? 'hit' : 'stop', date: b.t };
    }
    if (stopped) { out.stopDate = b.t; break; }
    out.mfeR = Math.max(out.mfeR, fav);
  }
  // The limit has passed (a bar exists on or after it): what is still open closes at market.
  if (until && bars.some((b) => b.t >= until)) {
    const last = from[from.length - 1], r = round2(((isLong ? last.c - trade.entry : trade.entry - last.c)) / risk);
    for (const k of targets) if (out.targets[k].result === 'open') out.targets[k] = { result: 'timeout', date: last.t, r };
  }
  out.mfeR = round2(out.mfeR);
  return out;
}

// Technical tab summary per target (1R, 2R, 3R) from each trade's check (scripts/backtest-check.mjs). A hit wins
// k R, a stop loses 1R; open and unclear (target and stop in one daily bar) are counted apart and left out of R.
// reached1R keeps only trades that hit 1R: Ozkar's filtered-winners sample ("how far does a right trade run").
// limit (months, e.g. 6) reads the check made with that time limit (check.limits[limit]): a target not reached in
// time is a timeout, closed at market, counted as resolved at its own R. limit null = no time limit.
// avgDays: average calendar days from the entry to the result (target, stop or timeout) over resolved trades.
export const btTargets = (t, limit) => (limit ? t.check?.limits?.[limit]?.targets : t.check?.targets);
export function btStats(trades, { reached1R = false, limit = null } = {}) {
  const keep = reached1R ? trades.filter((t) => btTargets(t, limit)?.[1]?.result === 'hit') : trades;
  const round = (v) => Math.round(v * 100) / 100;
  const days = (t, x) => (Date.parse(x.date) - Date.parse(t.date)) / 864e5;
  const sum = (list) => [1, 2, 3].map((k) => {
    const pairs = list.map((t) => [t, btTargets(t, limit)?.[k]]).filter(([, x]) => x), xs = pairs.map(([, x]) => x), count = (r) => xs.filter((x) => x.result === r).length;
    const held = pairs.filter(([t, x]) => /^(hit|stop|timeout)$/.test(x.result) && x.date && t.date).map(([t, x]) => days(t, x));
    const wins = count('hit'), stops = count('stop'), timeouts = xs.filter((x) => x.result === 'timeout'), resolved = wins + stops + timeouts.length;
    const totalR = round(wins * k - stops + timeouts.reduce((a, x) => a + x.r, 0));
    return { k, resolved, wins, open: count('open'), unclear: count('unclear'), timeout: timeouts.length,
      winRate: resolved ? Math.round((wins / resolved) * 1000) / 10 : null, totalR, avgR: resolved ? round(totalR / resolved) : null,
      avgDays: held.length ? Math.round(held.reduce((a, b) => a + b, 0) / held.length) : null };
  });
  const group = (field) => [...new Set(keep.map((t) => t[field]))].sort().map((key) => {
    const list = keep.filter((t) => t[field] === key);
    return { key, n: list.length, targets: sum(list) };
  });
  return { n: keep.length, unchecked: keep.filter((t) => !t.check).length, targets: sum(keep), byInstrument: group('instrument'), byDirection: group('direction') };
}
