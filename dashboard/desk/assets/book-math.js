// My Book maths for the Trading Desk: trade results in R, trade stats for Review, and counts of what hangs off a
// bias or an idea. Pure functions, no DOM. Loaded as a plain script before desk.js (sets globals) and required by
// the Node tests in scripts/lib/book-math.test.mjs.
(function () {
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

  // R = what the trade made, in units of what it risked (planned entry to stop). Short trades gain when price falls.
  // The result is measured from the fill price when one is set, else from the planned entry.
  function rOf(t, out) {
    const entry = num(t.entry), stop = num(t.stop), x = num(out);
    if (entry == null || stop == null || x == null) return null;
    const risk = Math.abs(entry - stop);
    if (!risk) return null;
    const from = num(t.fillPrice) ?? entry;
    return (t.direction === 'short' ? from - x : x - from) / risk;
  }

  function tradeR(t) {
    const entry = num(t.entry), stop = num(t.stop);
    const risk = entry != null && stop != null && Math.abs(entry - stop) ? Math.abs(entry - stop) : null;
    if (risk == null) return { risk: null, resultR: null, plannedR: null };
    return { risk, resultR: rOf(t, t.exit), plannedR: rOf(t, t.target) };
  }

  // A trade's stage. Same rule as DeskLogic.tradeStatus (kept here so this file stands alone; a test keeps them equal):
  // an explicit status wins, else closed when exit or closed is set, else open.
  const statusOf = (t) => t.status || (t.closed || num(t.exit) != null ? 'closed' : 'open');
  // Open = filled and running. Planned, skipped and expired trades are not open.
  const isOpen = (t) => statusOf(t) === 'open';
  const liveR = (t, last) => rOf(t, last);
  const againstBias = (t) => (t.direction === 'long' && t.biasDirection === 'bearish') || (t.direction === 'short' && t.biasDirection === 'bullish');

  // Closed trades with a result only. Win = result above 0 R. Months by close date, newest first.
  // Skipped and expired trades are listed apart (newest planned week first), without R.
  function tradeStats(trades) {
    const all = trades || [];
    const done = all.filter((t) => statusOf(t) === 'closed').map((t) => ({ t, r: tradeR(t).resultR })).filter((x) => x.r != null);
    const sum = (a) => a.reduce((s, x) => s + x.r, 0);
    const group = (keyOf, make) => {
      const m = new Map();
      for (const x of done) { const k = keyOf(x.t); if (!m.has(k)) m.set(k, { ...make(x.t), items: [] }); m.get(k).items.push(x); }
      return [...m.values()].map(({ items, ...g }) => ({ ...g, n: items.length, wins: items.filter((x) => x.r > 0).length, winRate: (items.filter((x) => x.r > 0).length / items.length) * 100, totalR: sum(items), avgR: sum(items) / items.length }));
    };
    const when = (t) => t.plannedWeek || t.opened || t.closed || '';
    const side = (t) => (!['bullish', 'bearish'].includes(t.biasDirection) ? 'none' : againstBias(t) ? 'against' : 'with');
    const plan = (t) => (t.followedPlan === true ? 'followed' : t.followedPlan === false ? 'not' : 'unset');
    const rs = done.map((x) => x.r), wins = rs.filter((r) => r > 0).length;
    return {
      closed: done.length, wins,
      winRate: done.length ? (wins / done.length) * 100 : null,
      totalR: sum(done), avgR: done.length ? sum(done) / done.length : null,
      best: rs.length ? Math.max(...rs) : null, worst: rs.length ? Math.min(...rs) : null,
      byMonth: group((t) => String(t.closed || '').slice(0, 7) || 'undated', (t) => ({ month: String(t.closed || '').slice(0, 7) || 'undated' }))
        .sort((a, b) => b.month.localeCompare(a.month)),
      byBias: group((t) => `${t.biasId || ''}|${t.biasDirection || ''}`, (t) => ({ biasId: t.biasId || null, instrument: t.instrument, direction: t.biasDirection || null })),
      bySetup: group((t) => t.setup || 'none', (t) => ({ setup: t.setup || 'none' })),
      bySession: group((t) => t.session || 'none', (t) => ({ session: t.session || 'none' })),
      byBiasSide: group(side, (t) => ({ side: side(t) })),
      byPlan: group(plan, (t) => ({ plan: plan(t) })),
      skipped: all.filter((t) => ['skipped', 'expired'].includes(t.status)).sort((a, b) => when(b).localeCompare(when(a))),
    };
  }

  // The bias's view in force on a date: its newest entry dated on or before it. A trade logged with a date before the
  // bias was first written takes the oldest entry; no date takes the current one.
  function biasViewAt(bias, date) {
    const h = bias?.history || [];
    if (!h.length) return null;
    if (!date) return h[0];
    return h.filter((x) => x.date <= date).sort((a, b) => b.date.localeCompare(a.date))[0]
      || [...h].sort((a, b) => a.date.localeCompare(b.date))[0];
  }

  function linkCounts(field, id, { killSwitches = [], levels = [], trades = [] } = {}) {
    const n = (list) => list.filter((x) => x[field] === id).length;
    return { ks: n(killSwitches), lv: n(levels), tr: n(trades) };
  }

  const BookMath = { rOf, tradeR, statusOf, isOpen, liveR, againstBias, tradeStats, biasViewAt, linkCounts };
  if (typeof module !== 'undefined' && module.exports) module.exports = BookMath;
  else Object.assign(window, BookMath);
})();
