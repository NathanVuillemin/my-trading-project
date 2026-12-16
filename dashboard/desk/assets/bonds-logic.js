// Pure logic for the Bonds & Credit page: moves and typical moves, Alfie Kerswell's four risk-off checks, the credit
// vs equity test, credit flags, the effective borrowing rate (real yield + credit spread), the 10Y real/breakeven
// split, gaps, and the merge of the CI snapshot (data/bonds.json, free sources) with the TradingView snapshot
// (data/bonds-tv.json). Series are arrays of [date 'YYYY-MM-DD', value], oldest first. No DOM and no clock reads:
// callers pass today. Loaded as a plain script before desk.js (sets globals); required by scripts/desk-bonds.mjs and
// the Node tests in scripts/lib/bonds-logic.test.mjs.
(function () {
  const RULES = { typicalWindow: 60, hyFlagBp: 50, hyFlagDays: 21, cccMultiple: 2, staleDays: 1, staleDaysOas: 2, splitResidualBp: 2 };

  // unit: yield and oas are in percent as published (moves in bp), price moves in %, points as is.
  const K = (label, unit, group) => ({ label, unit, group });
  const KEYS = {
    HYG: K('HYG (high-yield bonds)', 'price', 'credit'), JNK: K('JNK (high-yield bonds)', 'price', 'credit'),
    LQD: K('LQD (investment-grade bonds)', 'price', 'credit'), BKLN: K('BKLN (leveraged loans)', 'price', 'credit'),
    IEF: K('IEF (7-10y Treasuries)', 'price', 'credit'),
    VIX: K('VIX', 'points', 'equity'), ES: K('S&P 500 futures', 'price', 'equity'),
    US2Y: K('US 2Y', 'yield', 'us'), US10Y: K('US 10Y', 'yield', 'us'), REAL10Y: K('US 10Y real yield', 'yield', 'us'),
    BE10Y: K('US 10Y breakeven', 'yield', 'us'),
    HY: K('High yield (OAS)', 'oas', 'oas'), CCC: K('CCC & lower (OAS)', 'oas', 'oas'), BBB: K('BBB (OAS)', 'oas', 'oas'),
    IG: K('Investment grade (OAS)', 'oas', 'oas'),
    DE10Y: K('Germany 10Y', 'yield', 'global'), GB10Y: K('UK 10Y', 'yield', 'global'), JP10Y: K('Japan 10Y', 'yield', 'global'),
    JP30Y: K('Japan 30Y', 'yield', 'global'), CA10Y: K('Canada 10Y', 'yield', 'global'), AU10Y: K('Australia 10Y', 'yield', 'global'),
    NZ10Y: K('New Zealand 10Y', 'yield', 'global'), CH10Y: K('Switzerland 10Y', 'yield', 'global'),
    FR10Y: K('France 10Y', 'yield', 'global'), IT10Y: K('Italy 10Y', 'yield', 'global'),
    DE2Y: K('Germany 2Y', 'yield', 'global'), GB2Y: K('UK 2Y', 'yield', 'global'), JP2Y: K('Japan 2Y', 'yield', 'global'),
    CA2Y: K('Canada 2Y', 'yield', 'global'), AU2Y: K('Australia 2Y', 'yield', 'global'),
  };
  const unitOf = (key) => KEYS[key]?.unit || 'yield';

  const rnd = (x, d = 2) => { const f = 10 ** d, v = Math.round(x * f) / f; return v === 0 ? 0 : v; };
  const r6 = (x) => rnd(x, 6);
  const rawMove = (a, b, unit) => (unit === 'price' ? (b / a - 1) * 100 : unit === 'points' ? b - a : (b - a) * 100);
  const move = (a, b, unit) => rnd(rawMove(a, b, unit));

  function dayMove(s, unit) {
    if (!s || s.length < 2) return null;
    const [from, a] = s[s.length - 2], [to, b] = s[s.length - 1];
    return { value: move(a, b, unit), from, to };
  }
  function changeOver(s, n, unit) {
    if (!s || s.length <= n) return null;
    return move(s[s.length - 1 - n][1], s[s.length - 1][1], unit);
  }
  // Standard deviation of daily moves over the `window` sessions before the last 5 (the Unusual moves method).
  function typicalMove(s, unit, window = RULES.typicalWindow) {
    if (!s || s.length < window + 6) return null;
    const pts = s.slice(s.length - 5 - window - 1, s.length - 5), mv = [];
    for (let i = 1; i < pts.length; i++) mv.push(rawMove(pts[i - 1][1], pts[i][1], unit));
    const mean = mv.reduce((a, b) => a + b, 0) / mv.length;
    return Math.sqrt(mv.reduce((a, b) => a + (b - mean) ** 2, 0) / (mv.length - 1));
  }

  const combine = (a, b, fn) => {
    if (!a?.length || !b?.length) return [];
    const mb = new Map(b);
    return a.filter(([d]) => mb.has(d)).map(([d, v]) => [d, r6(fn(v, mb.get(d)))]);
  };
  const ratioSeries = (a, b) => combine(a, b, (x, y) => x / y);
  const diffSeries = (a, b) => combine(a, b, (x, y) => x - y);
  const sumSeries = (a, b) => combine(a, b, (x, y) => x + y);

  function percentile(s, n = 260) {
    if (!s?.length) return null;
    const w = s.slice(-n), last = w[w.length - 1][1];
    return Math.round((w.filter(([, v]) => v <= last).length / w.length) * 100);
  }

  const closes = (m, k) => m?.[k]?.closes || null;
  const VERDICT = ['calm', 'calm', 'rotation / in between', 'scare', 'genuine risk-off'];

  // One check: `dir` -1 = risk-off when the series falls, +1 when it rises. `extra` adds a second condition.
  function check(key, s, unit, dir, span, extra) {
    const typ = typicalMove(s, unit);
    const mv = span === 1 ? dayMove(s, unit)?.value ?? null : changeOver(s, span, unit);
    const to = s?.length ? s[s.length - 1][0] : null;
    if (typ == null || mv == null) return { key, pass: null, value: mv, typical: typ == null ? null : rnd(typ), to };
    const thr = typ * Math.sqrt(span), pass = dir * mv > 0 && dir * mv >= thr && (extra ? extra() : true);
    return { key, pass, value: mv, typical: rnd(thr), to };
  }
  function scoreOf(items) {
    const known = items.filter((i) => i.pass !== null), score = known.filter((i) => i.pass).length;
    // Under three checks with data the score can't reach Alfie's thresholds: no verdict rather than a false "calm".
    return { score, of: known.length, items, verdict: known.length < 3 ? 'not enough data' : VERDICT[score] };
  }
  // Alfie's four risk-off checks: treasuries bid, curve bull steepens, VIX up, credit wider (HYG/IEF, live).
  function riskChecks(m) {
    const y10 = closes(m, 'US10Y'), y2 = closes(m, 'US2Y'), curve = y10 && y2 ? diffSeries(y10, y2) : null;
    const credit = closes(m, 'HYG') && closes(m, 'IEF') ? ratioSeries(closes(m, 'HYG'), closes(m, 'IEF')) : null;
    const at = (span) => scoreOf([
      check('treasuries', y10, 'yield', -1, span),
      check('curve', curve, 'yield', 1, span, () => (span === 1 ? dayMove(y2, 'yield')?.value : changeOver(y2, span, 'yield')) < 0),
      check('vix', closes(m, 'VIX'), 'points', 1, span),
      check('credit', credit, 'price', -1, span),
    ]);
    return { day: at(1), week: at(5) };
  }

  function creditVsEquity(m) {
    const es = closes(m, 'ES'), cr = closes(m, 'HYG') && closes(m, 'IEF') ? ratioSeries(closes(m, 'HYG'), closes(m, 'IEF')) : null;
    const es5 = changeOver(es, 5, 'price'), cr5 = changeOver(cr, 5, 'price');
    const tEs = typicalMove(es, 'price'), tCr = typicalMove(cr, 'price');
    let word = 'no signal';
    if (es5 != null && cr5 != null && tEs != null && tCr != null) {
      const esDown = es5 <= -tEs * Math.sqrt(5), esUp = es5 >= tEs * Math.sqrt(5), crDown = cr5 <= -tCr * Math.sqrt(5);
      if (esDown && !crDown) word = 'stocks down, credit holding: positioning';
      else if (esDown && crDown) word = 'credit falling with stocks: real break';
      else if (esUp && crDown) word = 'credit not confirming the bounce';
    }
    return { word, es5d: es5, credit5d: cr5 };
  }

  function creditFlags(m) {
    const hy21bp = changeOver(closes(m, 'HY'), RULES.hyFlagDays, 'oas'), ccc21bp = changeOver(closes(m, 'CCC'), RULES.hyFlagDays, 'oas');
    return {
      hy50: hy21bp != null && hy21bp >= RULES.hyFlagBp,
      cccFaster: hy21bp != null && ccc21bp != null && hy21bp > 0 && ccc21bp > RULES.cccMultiple * hy21bp,
      hy21bp, ccc21bp,
    };
  }

  const borrowingRate = (m) => ({ hy: sumSeries(closes(m, 'REAL10Y'), closes(m, 'HY')), ig: sumSeries(closes(m, 'REAL10Y'), closes(m, 'IG')) });

  // Split the nominal 10Y change into real and breakeven legs over the window: `from` = sessions back or a date.
  function split10y(m, from) {
    const n = closes(m, 'US10Y'), r = closes(m, 'REAL10Y'), b = closes(m, 'BE10Y');
    if (!n || !r || !b) return null;
    const mr = new Map(r), mb = new Map(b), common = n.filter(([d]) => mr.has(d) && mb.has(d)).map(([d]) => d);
    if (common.length < 2) return null;
    const mn = new Map(n), to = common[common.length - 1];
    const f = typeof from === 'number' ? common[common.length - 1 - from] : common.find((d) => d >= from);
    if (!f || f >= to) return null;
    const nominal = move(mn.get(f), mn.get(to), 'yield'), real = move(mr.get(f), mr.get(to), 'yield'), breakeven = move(mb.get(f), mb.get(to), 'yield');
    return { nominal, real, breakeven, residual: rnd(nominal - real - breakeven), from: f, to };
  }

  function gap(a, b) {
    if (!a?.length || !b?.length) return null;
    const [dateA, va] = a[a.length - 1], [dateB, vb] = b[b.length - 1];
    return { bp: rnd((va - vb) * 100), dateA, dateB };
  }

  // Weekdays after a, up to and including b.
  function businessDays(a, b) {
    let n = 0;
    const d = new Date(`${a}T00:00:00Z`), end = new Date(`${b}T00:00:00Z`);
    for (d.setUTCDate(d.getUTCDate() + 1); d <= end; d.setUTCDate(d.getUTCDate() + 1)) { const w = d.getUTCDay(); if (w && w < 6) n++; }
    return n;
  }

  // Per series: CI close history, with TradingView's value appended as today's live point when it is newer.
  function prevBusinessDay(ymd) {
    const d = new Date(`${ymd}T12:00:00Z`);
    do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
    return d.toISOString().slice(0, 10);
  }
  function mergeSeries(ci, tv, today) {
    const keys = new Set([...Object.keys(ci?.series || {}), ...Object.keys(tv?.quotes || {}), ...Object.keys(tv?.changes || {})]);
    const out = {};
    for (const k of keys) {
      const c = ci?.series?.[k], q = tv?.quotes?.[k], unit = unitOf(k);
      const cl = c?.closes ? c.closes.map((p) => [p[0], p[1]]) : [];
      const lastCi = cl.length ? cl[cl.length - 1][0] : null;
      const e = { closes: cl, live: null, src: c?.src || null, asOf: c?.asOf || lastCi };
      const curve = c?.src?.startsWith('cb:');
      if (q && q.value != null && curve && q.date >= lastCi) {
        // A central bank's 10Y is a fitted-curve point; TradingView's is the benchmark bond, several bp apart. Never
        // splice one onto the other: shift the curve history by the gap measured on the same day (TradingView's
        // previous close vs the curve that day), so levels and 1d are the benchmark's and 5d/1m keep the curve's
        // moves. With no curve point on that day there is nothing to align on: TradingView alone.
        const prevDay = prevBusinessDay(q.date), ref = cl.find((p) => p[0] === prevDay);
        const basis = ref && q.prevClose != null ? q.prevClose - ref[1] : null;
        e.closes = basis != null ? cl.filter((p) => p[0] < q.date).map(([d, v]) => [d, Math.round((v + basis) * 1e4) / 1e4])
          : q.prevClose != null ? [[prevDay, q.prevClose]] : [];
        e.closes.push([q.date, q.value]);
        e.rebased = { from: c.src, basis: basis == null ? null : Math.round(basis * 1e4) / 1e4, on: basis == null ? null : prevDay };
        e.live = q.live === false ? null : { value: q.value, time: q.time };
        e.src = `tv:${q.symbol}`;
        e.asOf = q.date;
      } else if (q && q.value != null && (!lastCi || q.date > lastCi)) {
        // CI a session or more behind (source late or missing a day): TradingView's previous close fills the session
        // before, so the 1-day move is today's alone and not two days folded into one.
        const prevDay = prevBusinessDay(q.date);
        if (q.prevClose != null && lastCi && prevDay > lastCi) cl.push([prevDay, q.prevClose]);
        cl.push([q.date, q.value]);
        e.live = q.live === false ? null : { value: q.value, time: q.time };   // a closed session's quote is a close, not live
        e.src = `tv:${q.symbol}`;
        e.asOf = q.date;
      }
      if (q && (tv?.changes?.[k] || !c)) e.changes = { ...(tv?.changes?.[k] || {}), d1: q.prevClose != null ? move(q.prevClose, q.value, unit) : null };
      if (!e.closes.length) continue;
      e.stale = e.asOf ? businessDays(e.asOf, today) > (unit === 'oas' ? RULES.staleDaysOas : RULES.staleDays) : true;
      out[k] = e;
    }
    return out;
  }

  const BondsLogic = {
    RULES, KEYS, move, dayMove, changeOver, typicalMove, ratioSeries, diffSeries, sumSeries, percentile,
    riskChecks, creditVsEquity, creditFlags, borrowingRate, split10y, gap, mergeSeries, businessDays,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = BondsLogic;
  else window.BondsLogic = BondsLogic;
})();
