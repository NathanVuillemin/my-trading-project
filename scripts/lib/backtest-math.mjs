// Backtest scoring for the desk's Backtest page: for one trade (date, direction, entry, stop) and daily bars,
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
