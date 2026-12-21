// Shared pure logic for the Trading Desk: currency and pair constants, bias scores and pair suggestions, saved-entry
// helpers, link status, the scorecard week strip, and the Today parts (overnight prints, my biases, pairs to look at,
// COT freshness, stress read, priced-in rows). No DOM and no clock reads: callers pass today / since. Loaded as a plain
// script before desk.js (sets globals) and required by the Node tests in scripts/lib/desk-logic.test.mjs.
(function () {
  const CCYS = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];
  // Market-convention order: the higher-priority currency is the base of the pair.
  const PAIR_ORDER = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
  const ALL_PAIRS = PAIR_ORDER.flatMap((b, i) => PAIR_ORDER.slice(i + 1).map((q) => b + q));
  // The reasoning sections of a currency bias, in checklist order (keys of data/bias-checklist.json steps).
  const BIAS_SECTIONS = ['economy', 'bank', 'priced', 'drivers', 'positioning'];
  // The economy section is written under sub-headings. Stored as entry.econ; sections.economy keeps them joined into one text.
  const ECON_PARTS = [['growth', 'Growth'], ['labour', 'Labour'], ['inflation', 'Inflation'], ['other', 'Other']];
  const BIAS_DIR = { bullish: 'bull', bearish: 'bear', neutral: 'flat' };
  const BIAS_GAP = 4; // suggest a pair when its two currencies' scores differ by this much
  const TIMEFRAMES = ['days', 'weeks', 'months'];

  // ---------- scores ----------
  // Conviction is 1-5. The first entries used low / medium / high: read them as 2 / 3 / 4.
  const convNum = (c) => { const n = Number(c); return n >= 1 && n <= 5 ? Math.round(n) : ({ low: 2, medium: 3, high: 4 }[c] || 3); };
  const entryScore = (h) => (!h || !BIAS_DIR[h.direction] || h.direction === 'neutral' ? 0 : (h.direction === 'bullish' ? 1 : -1) * convNum(h.conviction));
  const ccyBias = (biases, ccy) => (biases || []).find((b) => b.group === 'currency' && b.instrument === ccy && b.history?.length);
  const ccyScore = (biases, ccy) => entryScore(ccyBias(biases, ccy)?.history[0]);
  const isMajorPair = (p) => p.length === 6 && CCYS.includes(p.slice(0, 3)) && CCYS.includes(p.slice(3));

  // ---------- text ----------
  const econOf = (e) => e?.econ || (e?.sections?.economy ? { other: e.sections.economy } : {});
  const econText = (p) => ECON_PARTS.filter(([k]) => p?.[k]).map(([k, l]) => `${l}: ${p[k]}`).join('\n');
  const summaryLine = (text, max = 140) => {
    const t = String(text ?? '').trim();
    const m = /[.!?](\s|$)|\n/.exec(t);
    const first = (m ? t.slice(0, m.index + (m[0] === '\n' ? 0 : 1)) : t).trim();
    return first.length > max ? first.slice(0, max - 1) + '…' : first;
  };
  // The saved `text` of a currency entry: section titles plus content, then the notes, joined with blank lines (as v1).
  // sections = { economy?, bank?, priced?, drivers?, positioning? } (as stored), econ = { growth?, ... }: when econ has
  // anything it is the economy section, else sections.economy is used. notes = the free box. checklist = bias-checklist.json
  // (for the step titles; may be null). With no section filled the text is the notes alone.
  function biasEntryText(sections, econ, notes, checklist) {
    const secs = { ...(sections || {}) };
    const ec = econText(econ);
    if (ec) secs.economy = ec;
    const title = (k) => (checklist?.steps || []).find((s) => s.key === k)?.title || k;
    const keys = BIAS_SECTIONS.filter((k) => secs[k]);
    const n = (notes || '').trim();
    return keys.length ? [...keys.map((k) => `${title(k)}: ${secs[k]}`), n].filter(Boolean).join('\n\n') : n;
  }

  // ---------- the bias form ----------
  // Values the form edits: { direction, conviction (string), timeframe, econ:{growth..}, sections:{bank..}, notes, watch }.
  // Start from the current entry, or neutral / 3 / weeks for a first write. An old text-only currency entry puts its text
  // in the reasoning box; a non-currency entry keeps its text there too.
  function biasFormStart(current, isCcy) {
    const h = current, legacy = isCcy && !!h?.text && !h.sections;
    return {
      direction: h?.direction ?? 'neutral', conviction: String(convNum(h?.conviction)), timeframe: h?.timeframe ?? 'weeks',
      econ: { ...econOf(h || undefined) }, sections: { ...(h?.sections || {}) },
      notes: (isCcy ? (legacy ? h.text : h?.notes) : h?.text) ?? '', watch: h?.watch ?? '',
    };
  }
  // A stored draft laid over the start values; anything missing or of the wrong type falls back to them.
  function biasFormDraft(base, d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return base;
    const str = (k) => (typeof d[k] === 'string' ? d[k] : base[k]), map = (k) => (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? d[k] : base[k]);
    return { direction: str('direction'), conviction: str('conviction'), timeframe: str('timeframe'), notes: str('notes'), watch: str('watch'), econ: map('econ'), sections: map('sections') };
  }
  // Same string for the same text: tells whether the form differs from what was loaded.
  const biasFormSnap = (v) => JSON.stringify([v.direction, v.conviction, v.timeframe, ECON_PARTS.map(([k]) => v.econ[k] ?? ''), BIAS_SECTIONS.map((k) => v.sections[k] ?? ''), v.notes, v.watch]);
  // The entry to save, or null when nothing is written. Sections and notes only when a section is filled, econ only when
  // not empty (as v1); a non-currency has the reasoning box alone. Callers add `legs` for a pair.
  function biasFormEntry(v, isCcy, checklist, date) {
    const econ = {}, sections = {};
    if (isCcy) {
      ECON_PARTS.forEach(([k]) => { if (v.econ[k]?.trim()) econ[k] = v.econ[k].trim(); });
      BIAS_SECTIONS.forEach((k) => { const t = k === 'economy' ? econText(econ) : (v.sections[k] ?? '').trim(); if (t) sections[k] = t; });
    }
    const notes = v.notes.trim(), filled = Object.keys(sections).length > 0, text = biasEntryText(sections, econ, notes, checklist);
    if (!text) return null;
    return { date, direction: v.direction, conviction: Number(v.conviction), timeframe: v.timeframe, text, watch: v.watch.trim(),
      ...(filled ? { sections, ...(notes ? { notes } : {}) } : {}), ...(Object.keys(econ).length ? { econ } : {}) };
  }

  // ---------- pairs ----------
  // Pair code in market-convention order, e.g. ('JPY','AUD') -> 'AUDJPY'.
  const pairOf = (a, b) => (PAIR_ORDER.indexOf(a) <= PAIR_ORDER.indexOf(b) ? a + b : b + a);
  // Pairs (market quoting, ALL_PAIRS) whose two currencies both have a bias and differ by BIAS_GAP or more, widest first.
  // A currency I have not written yet is not a view, so it never makes a suggestion.
  function pairSuggestions(biases) {
    return ALL_PAIRS.filter((p) => ccyBias(biases, p.slice(0, 3)) && ccyBias(biases, p.slice(3))).map((pair) => {
      const base = pair.slice(0, 3), quote = pair.slice(3), gap = ccyScore(biases, base) - ccyScore(biases, quote);
      return { pair, base, quote, gap, dir: gap > 0 ? 'bullish' : 'bearish', conviction: Math.min(5, Math.round(Math.abs(gap) / 2)) };
    }).filter((s) => Math.abs(s.gap) >= BIAS_GAP).sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  }
  // Has a currency view moved since the pair was confirmed, and do today's scores still point the pair's way?
  function pairDrift(biases, b) {
    const h = b.history?.[0], pair = b.instrument;
    if (!h || !isMajorPair(pair)) return [];
    const out = [], now = ccyScore(biases, pair.slice(0, 3)) - ccyScore(biases, pair.slice(3));
    const moved = Object.values(h.legs || {}).filter((leg) => { const cur = ccyBias(biases, leg.ccy)?.history[0];
      return cur ? cur.date !== leg.date || cur.direction !== leg.direction || convNum(cur.conviction) !== leg.conviction : !!leg.date; });
    if (moved.length) out.push(`${moved.map((l) => l.ccy).join(' and ')} view changed since`);
    const nowDir = now > 0 ? 'bullish' : now < 0 ? 'bearish' : 'neutral';
    if (h.direction !== 'neutral' && (h.legs || nowDir !== 'neutral') && nowDir !== h.direction) out.push(`currencies now say ${nowDir}`);
    return out;
  }
  // A currency's newest view as a pair leg; no bias reads as neutral 0 (as v1).
  function legOf(biases, ccy) {
    const h = ccyBias(biases, ccy)?.history[0];
    return h ? { ccy, direction: h.direction, conviction: convNum(h.conviction), date: h.date, timeframe: h.timeframe } : { ccy, direction: 'neutral', conviction: 0, date: null };
  }
  // A pair lasts only while both views hold: the shorter timeframe (days < weeks < months), weeks when none is known.
  function shorterTimeframe(tfs) {
    const idx = tfs.map((t) => TIMEFRAMES.indexOf(t)).filter((i) => i >= 0);
    return idx.length ? TIMEFRAMES[Math.min(...idx)] : 'weeks';
  }
  // The entry saved when a suggested pair is confirmed: exactly v1's.
  function confirmEntry(biases, s, date) {
    const legs = { base: legOf(biases, s.base), quote: legOf(biases, s.quote) };
    return {
      date, direction: s.dir, conviction: s.conviction, timeframe: shorterTimeframe([legs.base.timeframe, legs.quote.timeframe]),
      text: `${s.base} ${legs.base.direction} ${legs.base.conviction}/5 vs ${s.quote} ${legs.quote.direction} ${legs.quote.conviction}/5.`,
      watch: '', legs,
    };
  }
  // Upsert by instrument: same-day entry replaces, later day goes on top. Unknown fields are kept. Does not mutate.
  function upsertBias(file, instrument, group, entry) {
    const list = file?.biases || [];
    const old = list.find((x) => x.instrument === instrument);
    const item = old
      ? { ...old, group, history: [entry, ...(old.history || []).filter((e) => e.date !== entry.date)] }
      : { id: `b-${Date.now().toString(36)}`, instrument, group, history: [entry] };
    return { ...(file || {}), biases: [...list.filter((x) => x.instrument !== instrument), item] };
  }

  // ---------- links ----------
  // Is the usual relationship in control right now? A link without a 20-day reading has no data yet.
  function linkStatus(l) {
    if (!l.r20 || l.status) return { word: 'no data yet', tone: 'muted' };
    if (l.state === 'in') return l.breaking ? { word: 'breaking now', tone: 'warn' } : { word: 'holding', tone: 'ok' };
    if (l.state === 'out') return { word: 'not holding now', tone: 'warn' };
    return { word: 'no data yet', tone: 'muted' };
  }
  // Newest data date over both sides of the given links (falls back to the correlation's own end dates).
  function newestDate(links) {
    const dates = links.flatMap((l) => [l.lastT?.asOf ?? l.asOfT, l.lastD?.asOf ?? l.asOfD]).filter((d) => !!d);
    return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
  }

  // ---------- week strip ----------
  const THEMES = [['growth', 'Growth'], ['inflation', 'Inflation'], ['labour', 'Labour']];
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  // This week's scorecard read for one currency, in plain words. Null when there is no scorecard or no row.
  function weekStrip(sc, ccy) {
    const c = sc?.currencies?.[ccy];
    if (!sc?.monday || !c) return null;
    const parts = [];
    if (c.lean) parts.push(c.lean[0].toUpperCase() + c.lean.slice(1) + '.');
    for (const [k, label] of THEMES) {
      const t = c[k];
      if (t?.level || t?.dir) parts.push(`${label} ${[t.level, t.dir].filter(Boolean).join(', ')}.`);
    }
    const end = addDays(sc.monday, 6);
    const ifThens = (sc.events || [])
      .filter((e) => e.currency === ccy && e.ifThen && e.date && e.date >= sc.monday && e.date <= end)
      .map((e) => ({ date: e.date, text: e.event ? `${e.event}: ${e.ifThen}` : e.ifThen }));
    return { monday: sc.monday, line: parts.join(' '), ifThens };
  }

  // ---------- journal, week and "used by" ----------
  // A trade's stage. Old trades have no status: closed when exit or closed is set, else open.
  // Same legacy rule as BookMath.statusOf (a test keeps them equal).
  const tradeStatus = (t) => t.status || (t.closed || (t.exit != null && t.exit !== '' && Number.isFinite(Number(t.exit))) ? 'closed' : 'open');
  // Monday (ymd) of the week a date falls in. Weeks run Monday to Sunday.
  const weekMonday = (ymd) => addDays(ymd, -((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const inWeek = (ymd, monday) => !!ymd && ymd >= monday && ymd <= addDays(monday, 6);
  // A planned trade whose week has gone by (it stays Planned until Nathan marks it Skipped or Expired).
  const pastWeek = (t, today) => tradeStatus(t) === 'planned' && !!t.plannedWeek && t.plannedWeek < weekMonday(today);
  // Price against the planned entry: diff in price, pct of entry. Null when either is missing.
  function distToEntry(t, price) {
    const p = Number(price), e = Number(t?.entry);
    if (price == null || price === '' || t?.entry == null || t.entry === '' || !Number.isFinite(p) || !Number.isFinite(e) || !e) return null;
    return { diff: p - e, pct: ((p - e) / e) * 100 };
  }
  // ----- trade journal (planned -> open -> closed). Times are local "YYYY-MM-DDTHH:mm" as typed; `closed` is its date part.
  const TRADE_SETUPS = ['Liquidity entry A', 'Liquidity entry B', 'AAA liquidity'];
  const TRADE_TAGS = ['Good loss', 'Early entry', 'Late entry', 'Moved stop', 'No confirmation', 'Against bias', 'Oversized', 'Chased', 'Exited early'];
  // The list group of a trade: skipped and expired share one.
  const tradeGroup = (t) => { const s = tradeStatus(t); return s === 'planned' || s === 'open' || s === 'closed' ? s : 'skipped'; };
  const numOrNull = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  // "Filled": the fill price and time, status open. Null when either is missing.
  function fillPatch(price, time) {
    const p = numOrNull(price);
    return p == null || !time ? null : { status: 'open', fillPrice: p, fillTime: time };
  }
  // "Close": v = { exit, exitTime, followedPlan ('yes'|'no'|''), wentRight, change, tag, afterChart } as typed. Null without exit price or time.
  // `exit` and `closed` (date of exitTime) are what older readers and the stats use.
  function closePatch(v) {
    const exit = numOrNull(v.exit), time = v.exitTime || '';
    if (exit == null || !time) return null;
    const s = (k) => String(v[k] ?? '').trim();
    return { status: 'closed', exit, exitTime: time, closed: time.slice(0, 10),
      ...(v.followedPlan === 'yes' ? { followedPlan: true } : v.followedPlan === 'no' ? { followedPlan: false } : {}),
      wentRight: s('wentRight'), change: s('change'), tag: s('tag'), afterChart: s('afterChart') };
  }
  // The manage list with one dated note added (new array); null for a blank note.
  const addNote = (t, text, date) => (String(text ?? '').trim() ? [...(t?.manage || []), { date, text: String(text).trim() }] : null);
  // The setup to save: the list choice, or for Other ('__other') the text typed.
  const setupValue = (choice, other) => (choice === '__other' ? String(other ?? '').trim() : choice || '');
  // Which stage a journal action may start from (checked against the freshly read trade before it is saved).
  const ACTION_FROM = { fill: ['planned'], skipped: ['planned'], expired: ['planned'], planned: ['skipped', 'expired'], close: ['open'], note: ['open'] };
  const actionAllowed = (action, status) => (ACTION_FROM[action] || []).includes(status);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dayMonth = (ymd) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
  const levelLabel = (l) => `Level ${l.instrument}${l.level != null && l.level !== '' ? ' ' + l.level : ''}`;
  const ksLabel = (k) => `Kill switch${k.currency ? ' ' + k.currency : ''}`;
  const tradeLabel = (t) => `Trade ${t.instrument} ${t.direction}`;
  // What the book says about one week: levels with a catalyst that week, armed kill switches on the week's pair
  // currencies, and trades planned for or open in the week. Rows sorted by date; undated rows last.
  function weekIfThens(week, { levels = [], killSwitches = [], trades = [] } = {}) {
    if (!week?.monday) return [];
    const ccys = new Set((week.pairs || []).flatMap((p) => [String(p.pair).slice(0, 3), String(p.pair).slice(3, 6)]));
    const rows = [
      ...levels.filter((l) => inWeek(l.catalystDate, week.monday))
        .map((l) => ({ kind: 'level', id: l.id, date: l.catalystDate, label: levelLabel(l), text: l.catalyst || `${l.instrument} ${l.level}` })),
      ...killSwitches.filter((k) => k.status !== 'fired' && ccys.has(k.currency))
        .map((k) => ({ kind: 'killswitch', id: k.id, label: ksLabel(k), text: k.condition || k.kind || 'Armed' })),
      ...trades.filter((t) => t.plannedWeek === week.monday && ['planned', 'open'].includes(tradeStatus(t)))
        .map((t) => ({ kind: 'trade', id: t.id, label: tradeLabel(t), text: tradeStatus(t) === 'open' ? 'Open' : 'Planned' })),
    ];
    return rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => (a.date && b.date ? a.date.localeCompare(b.date) || i - j : a.date ? -1 : b.date ? 1 : i - j)).map(([r]) => r);
  }
  // Which scorecard week the page opens: the hash, else ?week=, else the trading week (a new blank one when it has no file
  // yet). Junk (not YYYY-MM-DD) is ignored.
  function scorecardWeek({ hash = '', asked = '', today, weeks = [] }) {
    const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
    if (ok(hash)) return hash;
    if (ok(asked)) return asked;
    // The trading week: on Saturday and Sunday the coming Monday (same rule as the scorecard's scMonday).
    const dow = new Date(today + 'T12:00:00Z').getUTCDay(), mon = dow === 6 || dow === 0 ? addDays(weekMonday(today), 7) : weekMonday(today);
    return mon;
  }
  // Everything in the book that points at a bias, idea, level ('level'), kill switch ('killswitch') or trade ('trade').
  function usedBy(kind, id, { trades = [], levels = [], killSwitches = [], weeks = [] } = {}) {
    const out = [];
    const link = (x) => (kind === 'bias' ? x.biasId === id : kind === 'idea' ? x.ideaId === id : false);
    for (const t of trades) {
      if (link(t) || (kind === 'level' && (t.levelIds || []).includes(id)) || (kind === 'killswitch' && t.killSwitchId === id)) out.push({ kind: 'trade', id: t.id, label: tradeLabel(t) });
    }
    for (const l of levels) if (link(l)) out.push({ kind: 'level', id: l.id, label: levelLabel(l) });
    for (const k of killSwitches) if (link(k)) out.push({ kind: 'killswitch', id: k.id, label: ksLabel(k) });
    if (['level', 'killswitch', 'trade'].includes(kind)) {
      for (const w of weeks) {
        if (weekIfThens(w, { levels, killSwitches, trades }).some((r) => r.kind === kind && r.id === id)) out.push({ kind: 'week', id: w.monday, label: `Week of ${dayMonth(w.monday)}` });
      }
    }
    return out;
  }
  // Currency for a kill switch with none picked: a currency bias gives its own, a pair bias its base. '' when neither.
  function ksCurrency(bias) {
    const i = bias?.instrument;
    return CCYS.includes(i) ? i : ALL_PAIRS.includes(i) ? i.slice(0, 3) : '';
  }
  // The Economy summary of a currency bias: first sentence of Growth, Labour, Inflation. Newest entry, or with asOf the
  // entry in force on that date (newest dated on or before it). Null when none.
  function econLine(biases, ccy, asOf) {
    const hist = ccyBias(biases, ccy)?.history || [];
    const h = asOf ? hist.find((x) => x.date <= asOf) : hist[0];
    if (!h) return null;
    const e = econOf(h);
    const parts = ECON_PARTS.filter(([k]) => k !== 'other' && e[k]).map(([k, l]) => `${l}: ${summaryLine(e[k])}`);
    if (!parts.length && e.other) parts.push(summaryLine(e.other));
    return parts.length ? { text: parts.join(' · '), date: h.date } : null;
  }
  // A view is old for a scorecard week when written before the weekend that builds it (the Saturday before its Monday).
  function viewBeforeWeek(date, monday) {
    return !!date && date < addDays(monday, -2);
  }

  // ---------- today ----------
  const pad2 = (n) => String(n).padStart(2, '0');
  const localYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  // YYYY-MM-DD of the previous weekday (local date). Monday, Saturday and Sunday all give Friday.
  function lastSession(now) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return localYmd(d);
  }
  const KINDS = ['inflation', 'growth', 'labour'];
  const isObj = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
  const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const str = (x) => (typeof x === 'string' && x ? x : null);
  const dayDiff = (from, to) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 864e5);
  const latestOf = (biases, ccy) => ccyBias(biases, ccy)?.history[0];
  const newestFirst = (a, b) => (a.released < b.released ? 1 : a.released > b.released ? -1 : 0);

  // Prints released on or after `since`, newest first; touchesBias when the currency has a currency bias at all (any direction, neutral included).
  function overnight(reads, biases, since) {
    const rows = [];
    for (const [ccy, prints] of Object.entries(reads?.currencies ?? {})) {
      const touchesBias = !!latestOf(biases, ccy);
      for (const kind of KINDS) {
        const print = prints?.[kind];
        if (print && print.released >= since) rows.push({ ccy, kind, print, touchesBias });
      }
    }
    rows.sort((a, b) => newestFirst(a.print, b.print));
    return { rows, touching: rows.filter((r) => r.touchesBias).length };
  }
  // One row per currency: score, view age, and the reason (if any) to look at it again.
  function biasRows(biases, checklist, links, reads, today, since) {
    return CCYS.map((ccy) => {
      const latest = latestOf(biases, ccy);
      if (!latest) return { ccy, score: null, age: null, flag: 'no bias', detail: '' };
      const base = { ccy, score: entryScore(latest), age: dayDiff(latest.date, today) };
      for (const id of checklist?.links?.[ccy] ?? []) {
        const l = links.find((x) => x.id === id);
        if (!l) continue;
        const st = linkStatus(l);
        if (st.tone === 'warn') return { ...base, flag: 'not holding', detail: `${l.labelT}–${l.labelD}: ${st.word}` };
      }
      // New data = a print released after the bias was last written (strictly), and since the last session.
      const fresh = KINDS.map((k) => reads?.currencies?.[ccy]?.[k])
        .filter((p) => !!p && p.released >= since && p.released > latest.date)
        .sort(newestFirst)[0];
      if (fresh) return { ...base, flag: 'new data', detail: fresh.series };
      return { ...base, flag: 'fine', detail: '' };
    });
  }
  // Top 3 currency-gap pairs plus the scorecard's pairs, one row per pair, widest gap first.
  function pairsToLook(biases, scorecard) {
    const out = pairSuggestions(biases).slice(0, 3)
      .map((s) => ({ pair: s.pair, dir: s.dir === 'bullish' ? 'LONG' : 'SHORT', gap: s.gap, from: ['gap'] }));
    const sp = isObj(scorecard) && Array.isArray(scorecard.pairs) ? scorecard.pairs : [];
    for (const p of sp) {
      if (!isObj(p)) continue;
      const pair = str(p.pair), gap = num(p.diff), dir = p.dir === 'LONG' || p.dir === 'SHORT' ? p.dir : null;
      if (!pair || gap === null || !dir) continue;
      const have = out.find((x) => x.pair === pair);
      if (have) have.from.push('scorecard');
      else out.push({ pair, dir, gap, from: ['scorecard'] });
    }
    return out.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
  }
  // COT is weekly (Friday): fresh under 7 days old.
  function cotLine(positioning, today) {
    const date = positioning?.cotDate;
    return date && dayDiff(date, today) < 7 ? { fresh: true, date } : { fresh: false, text: 'COT due Fri' };
  }
  // VIX/VIX3M ratio and the high-yield spread's 4-week change, read as stress spreading, fading or mixed.
  function stressRead(correlations, drivers) {
    const r = isObj(correlations) && isObj(correlations.vol) && isObj(correlations.vol.term) ? correlations.vol.term.vixOverVix3m : null;
    const rv = isObj(r) ? num(r.value) : null;
    const ratio = rv !== null ? { value: rv, asOf: str(r.asOf) ?? '' } : null;
    const h = isObj(drivers) && isObj(drivers.gold) ? drivers.gold.hySpread : null;
    const hv = isObj(h) ? num(h.value) : null;
    const hist = isObj(h) && Array.isArray(h.history) ? h.history : [];
    const back = Array.isArray(hist[hist.length - 5]) ? num(hist[hist.length - 5][1]) : null;
    const hy = hv !== null && back !== null ? { value: hv, chg4w: hv - back, asOf: str(h.asOf) ?? '' } : null;
    if (!ratio && !hy) return { ratio, hy, word: 'no data yet' };
    const spreading = (ratio && ratio.value >= 1) || (hy && hy.chg4w >= 0.5);
    const fading = ratio && hy && ratio.value < 0.95 && hy.chg4w <= 0;
    return { ratio, hy, word: spreading ? 'stress spreading' : fading ? 'stress fading' : 'mixed' };
  }
  // Priced-in 12-month move and week change for each active currency in the scorecard. With the pricing feed
  // (data/pricing.json), an empty box is prefilled from the futures: source 'auto' with the pricing date; a value
  // Nathan typed (0 included) is his and always wins (source 'mine').
  function pricedRows(scorecard, pricing) {
    if (!isObj(scorecard) || !Array.isArray(scorecard.active)) return [];
    const cur = isObj(scorecard.currencies) ? scorecard.currencies : {};
    return scorecard.active.filter((c) => typeof c === 'string').map((ccy) => {
      const c = cur[ccy];
      const own = { priced12m: isObj(c) ? num(c.priced12m) : null, weekChange: isObj(c) ? num(c.weekChange) : null };
      if (!isObj(pricing)) return { ccy, ...own };
      const p = pricing.currencies?.[ccy], autoM12 = num(p?.priced?.m12), autoW1 = num(p?.change?.w1);
      return {
        ccy,
        priced12m: own.priced12m ?? autoM12, weekChange: own.weekChange ?? autoW1,
        source: own.priced12m != null ? 'mine' : autoM12 != null ? 'auto' : null,
        weekSource: own.weekChange != null ? 'mine' : autoW1 != null ? 'auto' : null,
        asOf: p?.asOf ?? null,
      };
    });
  }

  // ---------- central bank watch (data/cbwatch.json, data/cb-tones.json, data/cb-banks.json) ----------
  // Tone of an entry as shown: Nathan's own tag (cb-tones.json) wins, then Claude's draft, then the word count.
  const CB_TONE_SIGN = { hawkish: 1, neutral: 0, dovish: -1 };
  // Decisions and their records carry more than one speech.
  const CB_WEIGHT = { statement: 3, minutes: 2, presser: 2, report: 2, testimony: 1.5, speech: 1, interview: 1 };
  function cbTone(e, mine) {
    const m = mine?.[e.id];
    if (m && CB_TONE_SIGN[m.tone] != null) return { tone: m.tone, by: 'me' };
    return { tone: CB_TONE_SIGN[e.tone] != null ? e.tone : null, by: e.toneBy || null };
  }
  const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5);
  // Entries of one bank inside [today - days, today], policy-setters only unless all = true.
  function cbWindow(entries, ccy, today, days, { all = false, from = 0 } = {}) {
    // Payments, supervision and stability talks (mp: false) stay out unless all = true.
    return (entries || []).filter((e) => e.ccy === ccy && (all || (e.voter !== false && e.mp !== false))
      && daysBetween(e.date, today) <= days && daysBetween(e.date, today) >= from);
  }
  // Net tone of a bank over a window: weighted mean of +1 / 0 / -1, from -1 (all dovish) to +1 (all hawkish).
  function cbNetTone(entries, ccy, today, { days = 30, from = 0, mine = null } = {}) {
    let w = 0, s = 0; const n = { hawkish: 0, neutral: 0, dovish: 0 };
    for (const e of cbWindow(entries, ccy, today, days, { from })) {
      const t = cbTone(e, mine).tone; if (!t) continue;
      const k = CB_WEIGHT[e.kind] || 1; w += k; s += k * CB_TONE_SIGN[t]; n[t]++;
    }
    return { score: w ? Math.round((s / w) * 100) / 100 : null, count: n.hawkish + n.neutral + n.dovish, ...n };
  }
  // Shift: the last 30 days against the 60 before. A move of 0.4 or more on the -1..+1 scale counts.
  function cbShift(entries, ccy, today, mine = null) {
    const now = cbNetTone(entries, ccy, today, { days: 30, mine }), before = cbNetTone(entries, ccy, today, { days: 90, from: 31, mine });
    if (now.score == null || before.score == null) return { now: now.score, before: before.score, delta: null, label: null };
    const delta = Math.round((now.score - before.score) * 100) / 100;
    return { now: now.score, before: before.score, delta, label: delta >= 0.4 ? 'turning hawkish' : delta <= -0.4 ? 'turning dovish' : null };
  }
  // Tone trail: one point per entry over `days`, x from 0 (oldest day) to 1 (today), y = +1 / 0 / -1.
  function cbTrail(entries, ccy, today, { days = 90, mine = null } = {}) {
    return cbWindow(entries, ccy, today, days, { all: true }).map((e) => {
      const t = cbTone(e, mine);
      return { id: e.id, date: e.date, x: 1 - daysBetween(e.date, today) / days, y: t.tone ? CB_TONE_SIGN[t.tone] : null, voter: e.voter, kind: e.kind, by: t.by };
    }).sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  // The line to quote for a bank: newest entry from someone who sets policy with a quote, else the newest with one.
  function cbLatest(entries, ccy) {
    const own = (entries || []).filter((e) => e.ccy === ccy && (e.quote || e.toneNote)).sort((a, b) => (a.date < b.date ? 1 : -1));
    return own.find((e) => e.voter === true && e.mp !== false) || own.find((e) => e.mp !== false) || own[0] || null;
  }
  // The newest decision record (the bank's statement, minutes, presser or report: never a speech or interview)
  // with Claude's facts (rate, move, vote, guidance, priority, changed), or null.
  const CB_DECISION_KINDS = ['statement', 'minutes', 'presser', 'report'];
  function cbDecision(entries, ccy) {
    return (entries || []).filter((e) => e.ccy === ccy && CB_DECISION_KINDS.includes(e.kind) && e.facts && (e.facts.rate || e.facts.guidance)).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
  }
  // Next policy decision on or after today: { date, days } or null when the calendar has none left.
  function nextMeeting(meetings, today) {
    const d = (meetings || []).filter((m) => m >= today).sort()[0];
    return d ? { date: d, days: daysBetween(today, d) } : null;
  }
  // A print against its previous and its consensus. dir: the number went up / down / flat; surprise: beat / miss /
  // inline / null (no consensus); supports: +1 when it helps the currency (higher inflation and growth, lower
  // unemployment), -1 when it weighs, 0 flat. For an unemployment series "beat" means lower than expected.
  function printSurprise(p) {
    if (!p || p.actual == null) return null;
    const inv = /unemploy|jobless|claimant/i.test(p.series || '') ? -1 : 1;
    const sg = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
    const dirN = p.previous == null ? 0 : sg(p.actual - p.previous);
    const vs = p.consensus == null ? null : sg((p.actual - p.consensus) * inv);
    return {
      dir: dirN > 0 ? 'up' : dirN < 0 ? 'down' : 'flat', surprise: vs == null ? null : vs > 0 ? 'beat' : vs < 0 ? 'miss' : 'inline',
      gap: p.consensus == null ? null : Math.round((p.actual - p.consensus) * 100) / 100, supports: vs != null && vs !== 0 ? vs : sg(dirN * inv),
    };
  }

  // ---------- market pricing (data/pricing.json, data/fed-dots.json) ----------
  // Weekdays after `a` up to and including `b`.
  function businessDaysBetween(a, b) {
    let n = 0;
    for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) { const w = new Date(d + 'T12:00:00Z').getUTCDay(); if (w !== 0 && w !== 6) n++; }
    return n;
  }
  const pricingStale = (asOf, today) => !asOf || businessDaysBetween(asOf, today) > 2;
  const bpText = (n) => (n == null ? null : `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n)}bp`);
  // The parts of one rail line: next-meeting odds (only where the futures allow it), 12-month pricing, week change.
  function pricingRail(cur, today) {
    if (!isObj(cur)) return null;
    const next = cur.oddsAvailable ? (cur.meetings || []).find((m) => m.date >= today) : null;
    return {
      odds: next ? `${MONTHS[Number(next.date.slice(5, 7)) - 1]} ${next.label}` : null,
      m12: bpText(num(cur.priced?.m12)),
      qualifier: cur.rough ? 'rough' : cur.kind === 'quarterly' ? 'qtrly' : null,
      wk: bpText(num(cur.change?.w1)),
      asOf: cur.asOf ?? null,
      stale: pricingStale(cur.asOf, today),
    };
  }
  // Pricing of currency a minus currency b at each horizon (bp); null where either side has none.
  function pricingPairDiff(a, b) {
    const d = (k) => { const x = num(a?.priced?.[k]), y = num(b?.priced?.[k]); return x == null || y == null ? null : x - y; };
    return { m3: d('m3'), m6: d('m6'), m12: d('m12') };
  }
  // Market rate on a date read off a pricing path (linear between points); null outside the path.
  function pathAt(path, date) {
    const t = (x) => new Date(x + 'T12:00:00Z').getTime(), p = (path || []).filter((x) => num(x.rate) != null);
    for (let i = 0; i < p.length; i++) {
      if (p[i].date === date) return p[i].rate;
      if (i && p[i - 1].date < date && p[i].date > date) return p[i - 1].rate + (p[i].rate - p[i - 1].rate) * ((t(date) - t(p[i - 1].date)) / (t(p[i].date) - t(p[i - 1].date)));
    }
    return null;
  }
  // Market minus the Fed's dots median at each year-end (bp). The dots are the rate after the year's last meeting, so
  // where the priced meetings reach past the year, use the post-meeting rate of its last one (today's rate when none
  // is left); beyond them, the futures path at mid-December.
  function dotsGap(sep, usdCur) {
    const out = {}, ms = (usdCur?.meetings || []).filter((m) => num(m.post) != null);
    for (const y of sep?.years || []) {
      if (!/^\d{4}$/.test(y) || num(sep.median?.[y]) == null) continue;
      const end = `${y}-12-31`, inYear = ms.filter((m) => m.date <= end);
      const r = ms.some((m) => m.date > end) ? (inYear.length ? inYear.at(-1).post : num(usdCur?.anchor?.rate)) : pathAt(usdCur?.path, `${y}-12-15`);
      if (r == null) continue;
      const g = (r - sep.median[y]) * 100;
      out[y] = Math.sign(g) * Math.round(Math.abs(Number(g.toFixed(6))));
    }
    return out;
  }

  // Today hero (2026-12-18): the headline states the finding, the line under it counts what needs a look.
  // key = dayPct | wtdPct | m1Pct on prices.currencies (each currency against the other seven, averaged).
  const HERO_SPAN = { dayPct: 'today', wtdPct: 'the week', m1Pct: 'the month' };
  function todayHeadline(currencies, key) {
    const xs = Object.entries(currencies || {}).filter(([, v]) => Number.isFinite(v?.[key])).sort((a, b) => b[1][key] - a[1][key]);
    if (xs.length < 2) return null;
    const lead = xs[0], lag = xs.at(-1), span = HERO_SPAN[key] || 'the week';
    if (Math.max(Math.abs(lead[1][key]), Math.abs(lag[1][key])) < 0.1) {
      return { lead: null, lag: null, text: key === 'dayPct' ? 'A quiet day for currencies.' : `A quiet ${span.replace('the ', '')} for currencies.` };
    }
    return { lead: lead[0], lag: lag[0], text: `${lead[0]} leads ${span}. ${lag[0]} lags.` };
  }
  const NUM_WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const countOf = (n, one, many) => `${NUM_WORD[n] ?? n} ${n === 1 ? one : many}`;
  function todayLine({ pairs, releases, since, hot }) {
    const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
    const a = pairs ? `${countOf(pairs, 'pair', 'pairs')} on watch` : 'no pair stands out';
    const b = releases == null ? 'releases not loaded' : releases ? `${countOf(releases, 'release', 'releases')} since ${since}` : `nothing released since ${since}`;
    const c = hot ? `${countOf(hot, 'kill switch', 'kill switches')} fired or near` : 'no kill switches near';
    return `${cap(`${a}, ${b}, ${c}`)}.`;
  }

  // Backtest page: summary per target (1R, 2R, 3R) from each trade's check (scripts/backtest-check.mjs). A hit wins
  // k R, a stop loses 1R; open and unclear (target and stop in one daily bar) are counted apart and left out of R.
  // reached1R keeps only trades that hit 1R: Ozkar's filtered-winners sample ("how far does a right trade run").
  // limit (months, e.g. 6) reads the check made with that time limit (check.limits[limit]): a target not reached in
  // time is a timeout, closed at market, counted as resolved at its own R. limit null = no time limit.
  const btTargets = (t, limit) => (limit ? t.check?.limits?.[limit]?.targets : t.check?.targets);
  function btStats(trades, { reached1R = false, limit = null } = {}) {
    const keep = reached1R ? trades.filter((t) => btTargets(t, limit)?.[1]?.result === 'hit') : trades;
    const round = (v) => Math.round(v * 100) / 100;
    const sum = (list) => [1, 2, 3].map((k) => {
      const xs = list.map((t) => btTargets(t, limit)?.[k]).filter(Boolean), count = (r) => xs.filter((x) => x.result === r).length;
      const wins = count('hit'), stops = count('stop'), timeouts = xs.filter((x) => x.result === 'timeout'), resolved = wins + stops + timeouts.length;
      const totalR = round(wins * k - stops + timeouts.reduce((a, x) => a + x.r, 0));
      return { k, resolved, wins, open: count('open'), unclear: count('unclear'), timeout: timeouts.length,
        winRate: resolved ? Math.round((wins / resolved) * 1000) / 10 : null, totalR, avgR: resolved ? round(totalR / resolved) : null };
    });
    const group = (field) => [...new Set(keep.map((t) => t[field]))].sort().map((key) => {
      const list = keep.filter((t) => t[field] === key);
      return { key, n: list.length, targets: sum(list) };
    });
    return { n: keep.length, unchecked: keep.filter((t) => !t.check).length, targets: sum(keep), byInstrument: group('instrument'), byDirection: group('direction') };
  }

  const DeskLogic = {
    btStats, btTargets,
    CB_TONE_SIGN, CB_WEIGHT, cbTone, cbWindow, cbNetTone, cbShift, cbTrail, cbLatest, cbDecision, nextMeeting, printSurprise,
    CCYS, PAIR_ORDER, ALL_PAIRS, BIAS_SECTIONS, ECON_PARTS, BIAS_DIR, BIAS_GAP,
    convNum, entryScore, ccyBias, ccyScore, isMajorPair, econOf, econText, summaryLine, biasEntryText, biasFormStart, biasFormDraft, biasFormSnap, biasFormEntry,
    pairOf, pairSuggestions, pairDrift, legOf, shorterTimeframe, confirmEntry, upsertBias,
    linkStatus, newestDate, weekStrip, lastSession, overnight, biasRows, pairsToLook, cotLine, stressRead, pricedRows,
    addDays, tradeStatus, weekMonday, inWeek, pastWeek, distToEntry, weekIfThens, scorecardWeek, usedBy, econLine, viewBeforeWeek, ksCurrency,
    businessDaysBetween, pricingStale, pricingRail, pricingPairDiff, pathAt, dotsGap,
    todayHeadline, todayLine,
    actionAllowed, TRADE_SETUPS, TRADE_TAGS, tradeGroup, fillPatch, closePatch, addNote, setupValue,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = DeskLogic;
  else Object.assign(window, DeskLogic);
})();
