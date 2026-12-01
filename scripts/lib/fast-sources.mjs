// fast-sources.mjs: same-day sources for FRED series that FRED itself only repeats a business day later.
// FRED's US Treasury yields (DGS*), TIPS real yields (DFII*) and everything derived from them come from the
// Treasury's daily curves, which the Treasury publishes the same evening; FRED's overnight reverse repo comes
// from the New York Fed, published the same afternoon. freshTail(id) returns the points the fast source has
// AFTER a given date, so a collector keeps FRED's long history and only adds the newer days on top.
// Derived series use FRED's own formulas (checked 2026-12-01 against overlapping days).
// Nathan, 2026-12-01: cut every avoidable lag.

const UA = { 'User-Agent': 'Mozilla/5.0 (my-trading-project desk)' };
const r2 = (n) => Math.round(n * 100) / 100;

async function getText(url) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30000) });
    if (r.ok) return r.text();
    if (attempt === 0 && (r.status === 429 || r.status >= 500)) { await new Promise((res) => setTimeout(res, 3000)); continue; }
    throw new Error(`HTTP ${r.status}`);
  }
}

const TSY = 'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv';
// One Treasury curve for this year and last (a January run still needs December), as date -> { column: value }.
async function treasuryCurve(type) {
  const y = new Date().getUTCFullYear(), out = new Map();
  for (const year of [y - 1, y]) {
    const text = await getText(`${TSY}/${year}/all?type=${type}&field_tdr_date_value=${year}&page&_format=csv`);
    const [head, ...lines] = text.trim().split(/\r?\n/);
    const cols = head.split(',').map((c) => c.replace(/"/g, '').trim().toUpperCase());
    for (const line of lines) {
      const cells = line.split(','), [mm, dd, yyyy] = cells[0].split('/');
      if (!yyyy) continue;
      const row = {};
      cols.forEach((c, i) => { if (i && cells[i] !== '' && Number.isFinite(+cells[i])) row[c] = +cells[i]; });
      out.set(`${yyyy}-${mm}-${dd}`, row);
    }
  }
  if (!out.size) throw new Error(`Treasury ${type}: empty`);
  return out;
}

let curves = null;   // fetched once per process
const getCurves = () => (curves ||= Promise.all([treasuryCurve('daily_treasury_yield_curve'), treasuryCurve('daily_treasury_real_yield_curve')])
  .then(([nom, real]) => ({ nom, real })));

const forward5y5y = (n5, r5, n10, r10) => {
  const b5 = (n5 - r5) / 100, b10 = (n10 - r10) / 100;
  return r2((((1 + b10) ** 10 / (1 + b5) ** 5) ** 0.2 - 1) * 100);
};
// FRED id -> value from one day's { nom, real } rows (undefined when the day lacks a column).
const FROM_CURVES = {
  DGS3MO: (n) => n['3 MO'], DGS2: (n) => n['2 YR'], DGS5: (n) => n['5 YR'], DGS10: (n) => n['10 YR'], DGS30: (n) => n['30 YR'],
  DFII5: (n, r) => r?.['5 YR'], DFII10: (n, r) => r?.['10 YR'], DFII30: (n, r) => r?.['30 YR'],
  T10Y2Y: (n) => (n['10 YR'] != null && n['2 YR'] != null ? r2(n['10 YR'] - n['2 YR']) : undefined),
  T5YIE: (n, r) => (n['5 YR'] != null && r?.['5 YR'] != null ? r2(n['5 YR'] - r['5 YR']) : undefined),
  T10YIE: (n, r) => (n['10 YR'] != null && r?.['10 YR'] != null ? r2(n['10 YR'] - r['10 YR']) : undefined),
  T5YIFR: (n, r) => (n['5 YR'] != null && r?.['5 YR'] != null && n['10 YR'] != null && r?.['10 YR'] != null
    ? forward5y5y(n['5 YR'], r['5 YR'], n['10 YR'], r['10 YR']) : undefined),
};

async function nyfedRrp(since) {
  const j = JSON.parse(await getText(`https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json?startDate=${since}`));
  const out = new Map();
  for (const op of j?.repo?.operations || []) if (op.operationDate && Number.isFinite(op.totalAmtAccepted)) out.set(op.operationDate, r2(op.totalAmtAccepted / 1e9 * 1000) / 1000);
  return out;   // billions of dollars, as FRED's RRPONTSYD
}

// Where each fast series is published, for the desk's source links (desk.js builds the URL from the code).
export const FAST_SRC = { ...Object.fromEntries(Object.keys(FROM_CURVES).map((id) => [id, id.startsWith('DFII') ? 'treasury:real' : id === 'T5YIE' || id === 'T10YIE' || id === 'T5YIFR' ? 'treasury:both' : 'treasury:nominal'])), RRPONTSYD: 'nyfed:rrp' };
export const hasFast = (id) => id in FAST_SRC;

// Points the fast source has after `afterDate`, as [[date, value], ...] oldest first. Empty when it has none
// or fails (the collector then simply keeps FRED's data; the failure is returned for the warnings list).
export async function freshTail(id, afterDate) {
  try {
    if (id === 'RRPONTSYD') return { points: [...(await nyfedRrp(afterDate)).entries()].filter(([d]) => d > afterDate).sort() };
    const fn = FROM_CURVES[id];
    if (!fn) return { points: [] };
    const { nom, real } = await getCurves();
    const points = [...nom.keys()].filter((d) => d > afterDate).sort()
      .map((d) => [d, fn(nom.get(d), real.get(d))]).filter(([, v]) => v != null && Number.isFinite(v));
    return { points };
  } catch (e) { return { points: [], error: `${id} fast source: ${e.message}` }; }
}
