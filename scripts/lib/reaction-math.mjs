// Usual reaction: how much of a market's daily move its usual drivers (US 10y yield, oil) explain.
// Spec: docs/superpowers/specs/2026-12-18-usual-reaction-design.md. Tests: reaction-math.test.mjs.
import { pearson } from './corr-math.mjs';

const W = 20, TREND = 0.15, WEAK_R2 = 0.1, Z_READ = 1;

// Least squares y = a + b1*x1 + b2*x2. Null when the drivers do not vary independently.
export function fit2(y, x1, x2) {
  const n = y.length;
  if (n < 4) return null;
  const m = (v) => v.reduce((s, x) => s + x, 0) / n;
  const my = m(y), m1 = m(x1), m2 = m(x2);
  let s11 = 0, s22 = 0, s12 = 0, s1y = 0, s2y = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const d1 = x1[i] - m1, d2 = x2[i] - m2, dy = y[i] - my;
    s11 += d1 * d1; s22 += d2 * d2; s12 += d1 * d2; s1y += d1 * dy; s2y += d2 * dy; syy += dy * dy;
  }
  const det = s11 * s22 - s12 * s12;
  if (s11 < 1e-12 || s22 < 1e-12 || Math.abs(det) < 1e-12 * s11 * s22) return null;
  const b1 = (s1y * s22 - s2y * s12) / det, b2 = (s2y * s11 - s1y * s12) / det, a = my - b1 * m1 - b2 * m2;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (y[i] - a - b1 * x1[i] - b2 * x2[i]) ** 2;
  return { a, b1, b2, r2: syy > 1e-18 ? 1 - sse / syy : 0, residSd: Math.sqrt(sse / (n - 3)) };
}

// Daily moves on dates all three series share: market and oil in %, the yield in bp. Inputs: [{ d, v }] by date.
export function alignMoves(market, rate, oil) {
  const R = new Map(rate.map((x) => [x.d, x.v])), O = new Map(oil.map((x) => [x.d, x.v]));
  const rows = market.filter((x) => R.has(x.d) && O.has(x.d));
  const out = { dates: [], y: [], x1: [], x2: [] };
  for (let i = 1; i < rows.length; i++) {
    const p = rows[i - 1].d, d = rows[i].d;
    out.dates.push(d);
    out.y.push((rows[i].v / rows[i - 1].v - 1) * 100);
    out.x1.push((R.get(d) - R.get(p)) * 100);
    out.x2.push((O.get(d) / O.get(p) - 1) * 100);
  }
  return out;
}

// Gap on day t: actual minus what the trailing W-session fit expected (intercept left out: drift, not a reaction).
function gapAt(m, t) {
  const f = fit2(m.y.slice(t - W, t), m.x1.slice(t - W, t), m.x2.slice(t - W, t));
  if (!f) return null;
  const expected = f.b1 * m.x1[t] + f.b2 * m.x2[t];
  return { f, expected, gap: m.y[t] - expected };
}

function corrs(y, x) {
  const c = (k) => (y.length >= k ? pearson(y.slice(-k), x.slice(-k)) : null);
  const d5 = c(5), d20 = c(20), d60 = c(60);
  const diff = d20 != null && d60 != null ? Math.abs(d20) - Math.abs(d60) : null;
  return { d5, d20, d60, trend: diff == null ? null : diff > TREND ? 'strengthening' : diff < -TREND ? 'weakening' : 'steady' };
}

export function reactionRow(m) {
  const n = m.y.length, t = n - 1;
  if (n < W + 1) return null;
  const g = gapAt(m, t);
  if (!g) return null;
  let gap5d = 0;
  for (let k = Math.max(W, n - 5); k < n; k++) { const x = gapAt(m, k); if (x) gap5d += x.gap; }
  const gapZ = g.f.residSd > 1e-12 ? g.gap / g.f.residSd : null;
  const read = g.f.r2 < WEAK_R2 ? 'drivers not in charge' : gapZ == null || Math.abs(gapZ) < Z_READ ? 'in line' : gapZ > 0 ? 'above expected' : 'below expected';
  return {
    asOf: m.dates[t], move: m.y[t], rateBp: m.x1[t], oilPct: m.x2[t],
    expected: g.expected, gap: g.gap, gapZ, gap5d, r2: g.f.r2, bRate: g.f.b1, bOil: g.f.b2, read,
    corr: { rate: corrs(m.y, m.x1), oil: corrs(m.y, m.x2) },
  };
}
