// Cross-check the US readings that the scorecard auto-fill takes from Market Context against FRED.
//
// Why (2026-11-29): Market Context's USD growth series is "GDP Growth Rate QoQ Final", so for about two months
// after each quarter it shows the previous quarter (Q2 2.2% while Q3 was already 4.3%). And its "direction" is
// where it projects a series is heading, not what the last prints did (PCE marked "falling" while it rose
// 3.6 -> 3.8%). This adds, beside each US reading, FRED's latest value, its period, the trend of the last two
// prints, and whether it differs from what Market Context showed. It changes no label: it only adds evidence.
// FRED's public CSV needs no key. A fetch that fails is reported and skipped; it never blocks the fill.

// Market Context series name -> FRED series. 'yoy' = 12-month change of a monthly index, 'level' = as published.
const SERIES = [
  [/^GDP Growth Rate QoQ/i, { id: 'A191RL1Q225SBEA', transform: 'level', freq: 'q' }],
  [/^Core PCE Price Index YoY/i, { id: 'PCEPILFE', transform: 'yoy', freq: 'm' }],
  [/^PCE Price Index YoY/i, { id: 'PCEPI', transform: 'yoy', freq: 'm' }],
  [/^Core Inflation Rate YoY/i, { id: 'CPILFESL', transform: 'yoy', freq: 'm' }],
  [/^Inflation Rate YoY/i, { id: 'CPIAUCSL', transform: 'yoy', freq: 'm' }],
  [/^Unemployment Rate/i, { id: 'UNRATE', transform: 'level', freq: 'm' }],
];
const THEMES = ['inflation', 'growth', 'labour'];

export const seriesFor = (name) => SERIES.find(([re]) => re.test(String(name || '').trim()))?.[1] ?? null;

export function parseCsv(text) {
  return String(text).trim().split(/\r?\n/).slice(1).map((l) => l.split(','))
    .filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && v !== '.' && v !== '' && Number.isFinite(Number(v)))
    .map(([d, v]) => ({ date: d, value: Number(v) }));
}

export function observe(rows, transform) {
  if (transform !== 'yoy') return rows;
  const byDate = new Map(rows.map((r) => [r.date, r.value]));
  return rows.flatMap((r) => {
    const prev = byDate.get(`${Number(r.date.slice(0, 4)) - 1}${r.date.slice(4)}`);
    return prev ? [{ date: r.date, value: (r.value / prev - 1) * 100 }] : [];
  });
}

const period = (date, freq) => (freq === 'q' ? `${date.slice(0, 4)}-Q${Math.floor((Number(date.slice(5, 7)) - 1) / 3) + 1}` : date.slice(0, 7));
const round1 = (v) => Math.round(v * 10) / 10;

export function compare(mc, spec, obs) {
  const last = obs.at(-1), prev = obs.at(-2);
  const diff = prev ? last.value - prev.value : 0;
  const trend = !prev ? '' : diff > 0.05 ? 'rising' : diff < -0.05 ? 'falling' : 'steady';
  const shown = parseFloat(String(mc.value).replace(',', '.'));
  return {
    source: 'FRED', series: spec.id, value: `${round1(last.value)}%`, period: period(last.date, spec.freq), trend,
    differs: !Number.isFinite(shown) || Math.abs(round1(last.value) - shown) >= 0.05,
  };
}

export async function fetchFred(id) {
  const from = `${new Date().getUTCFullYear() - 3}-01-01`;
  const res = await fetch(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}&cosd=${from}`, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

// Adds `check` to each US theme in `auto` (the scorecard's row.auto). Returns notes worth printing.
export async function checkUsd(auto, fetchText = fetchFred) {
  const notes = [];
  for (const key of THEMES) {
    const mc = auto?.[key], spec = mc && seriesFor(mc.name);
    if (!spec) continue;
    try {
      const obs = observe(parseCsv(await fetchText(spec.id)), spec.transform);
      if (!obs.length) throw new Error('no observations');
      mc.check = compare(mc, spec, obs);
      if (mc.check.differs) notes.push(`USD ${key} ${mc.value} vs FRED ${mc.check.value} (${mc.check.period})`);
    } catch (e) {
      notes.push(`USD ${key}: FRED ${spec.id} unavailable (${e.message})`);
    }
  }
  return notes;
}
