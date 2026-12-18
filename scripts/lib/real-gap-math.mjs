// Real 2y gap (Rates Pricing page): each currency's 2y yield minus the inflation expected over the next year,
// and each pair's gap between the two. The month-ago figure holds today's inflation forecast fixed, so the
// 1-month change is the change in yields.

const ORDER = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];   // pair naming order, base first
const FLAT = 0.05;   // a real gap that moved less than 5bp in a month has not moved

export function parsePct(x) {
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  const m = String(x ?? '').trim().match(/^-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

// y2 { CCY: { now, m1 } | null }, infl { CCY: number | null }, pairs { PAIR: { m1Pct } }
export function realGap({ y2, infl, pairs }) {
  const ccys = [...new Set([...Object.keys(y2), ...Object.keys(infl)])];
  const cur = {}, missing = [];
  for (const c of ccys) {
    const y = y2[c], i = infl[c];
    if (y?.now == null || i == null) { missing.push(c); continue; }
    cur[c] = { ccy: c, y2: y.now, infl: i, real: y.now - i, chg1m: y.m1 == null ? null : y.now - y.m1 };
  }
  const out = [];
  for (let a = 0; a < ORDER.length; a++) for (let b = a + 1; b < ORDER.length; b++) {
    const B = cur[ORDER[a]], Q = cur[ORDER[b]];
    if (!B || !Q) continue;
    const pair = ORDER[a] + ORDER[b], chg1m = B.chg1m == null || Q.chg1m == null ? null : B.chg1m - Q.chg1m;
    const m1 = pairs[pair]?.m1Pct ?? null;
    out.push({
      pair, nominal: B.y2 - Q.y2, real: B.real - Q.real, chg1m, pairM1: m1,
      follows: chg1m == null || m1 == null || Math.abs(chg1m) < FLAT ? null : Math.sign(chg1m) === Math.sign(m1),
    });
  }
  return { currencies: Object.values(cur).sort((x, y) => y.real - x.real), pairs: out, missing };
}
