// Backtest scoring for the desk's Backtest page: for one trade (date, direction, entry, stop) and daily bars,
// did price reach each target (in R, from the original stop) before the stop? No breakeven, no trailing.
// A daily bar that touches both a target and the stop cannot say which came first: that target is 'unclear'
// and left for a look on the chart. Results per target: hit | stop | open (neither yet) | unclear.

export const TARGETS = [1, 2, 3];

// bars: [{ t: 'YYYY-MM-DD', o, h, l, c }] ascending. Returns null when there is no R or no bar from the entry date.
export function scoreBacktest(trade, bars, targets = TARGETS) {
  const risk = Math.abs(trade.entry - trade.stop);
  const from = bars.filter((b) => b.t >= trade.date);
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
  out.mfeR = Math.round(out.mfeR * 100) / 100;
  return out;
}
