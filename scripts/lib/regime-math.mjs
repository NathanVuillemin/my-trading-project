// Per-market regime table (Drivers page): trend × volatility state and how long such states last.
// Trend: close vs its 21-day EMA. Volatility: 20-day stdev of daily log moves vs its own 1-year median.
// Odds: over the last `lookback` days, how often the current state was still in place 1 and 21 days on.

const EMA = 21, VOL_WIN = 20, VOL_YEAR = 252;

// closes [{d, v}] oldest first -> [{d, state, trend, vol, distPct, volRatio}] from the first day with a year of vol history.
export function regimeStates(closes) {
  const v = closes.map((x) => x.v), n = v.length;
  if (n < VOL_WIN + VOL_YEAR) return [];
  const k = 2 / (EMA + 1);
  const ema = []; let e = v.slice(0, EMA).reduce((s, x) => s + x, 0) / EMA;
  for (let i = 0; i < n; i++) { if (i >= EMA) e = v[i] * k + e * (1 - k); ema.push(i >= EMA - 1 ? e : null); }
  const ret = v.map((x, i) => (i ? Math.log(x / v[i - 1]) : null));
  const vol = new Array(n).fill(null);
  for (let i = VOL_WIN; i < n; i++) {
    const w = ret.slice(i - VOL_WIN + 1, i + 1), m = w.reduce((s, x) => s + x, 0) / VOL_WIN;
    vol[i] = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (VOL_WIN - 1));
  }
  const out = [];
  for (let i = VOL_WIN + VOL_YEAR - 1; i < n; i++) {
    const year = vol.slice(i - VOL_YEAR + 1, i + 1).sort((a, b) => a - b), med = year[Math.floor(VOL_YEAR / 2)];
    const trend = v[i] >= ema[i] ? 'up' : 'down', vs = vol[i] > med ? 'volatile' : 'calm';
    out.push({ d: closes[i].d, state: `${trend}-${vs}`, trend, vol: vs, distPct: (v[i] / ema[i] - 1) * 100, volRatio: med > 0 ? vol[i] / med : null });
  }
  return out;
}

// states [{d, state}] -> current state, days in it, odds it holds tomorrow / 21 days on, average finished run.
export function regimeSummary(states, lookback = 1600) {
  if (!states.length) return null;
  const s = states.slice(-lookback).map((x) => x.state), n = s.length, cur = s[n - 1];
  let days = 1; while (days < n && s[n - 1 - days] === cur) days++;
  let stay = 0, from = 0, stay21 = 0, from21 = 0;
  for (let i = 0; i < n - 1; i++) if (s[i] === cur) { from++; if (s[i + 1] === cur) stay++; }
  for (let i = 0; i + 21 < n; i++) if (s[i] === cur) { from21++; if (s[i + 21] === cur) stay21++; }
  // Finished runs of the current state; the last (ongoing) run is left out, and so is a first run the window cut.
  const runs = []; let start = 0;
  for (let i = 1; i <= n; i++) if (i === n || s[i] !== s[i - 1]) { runs.push({ state: s[start], len: i - start, start }); start = i; }
  const done = runs.slice(0, -1).filter((r) => r.state === cur && !(r.start === 0 && states.length > lookback));
  return {
    state: cur, days,
    pStay: from ? stay / from : null,
    p21: from21 ? stay21 / from21 : null,
    usualRun: done.length ? done.reduce((t, r) => t + r.len, 0) / done.length : null,
    sample: n,
  };
}
