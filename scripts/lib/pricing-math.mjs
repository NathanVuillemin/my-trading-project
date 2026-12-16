// Market pricing math for the desk: rate-futures contract codes, the policy path a futures strip implies, the odds
// of a move at each meeting, the bp priced over a horizon, and how pricing moved since earlier snapshots.
// Pure: no network and no clock; dates are 'YYYY-MM-DD' strings passed in. Tested by pricing-math.test.mjs.
//
// Futures price = 100 - rate. Monthly contracts (30-day Fed funds, ASX 30-day cash rate) settle on the month's
// average rate, so a meeting inside a month is read the CME FedWatch way: the month's average mixes the rate
// before the meeting (d days) with the rate after it. Quarterly contracts (3M SOFR, SONIA, SARON, CORRA, TONA,
// Euribor) give a 3-month average only, so they make a path but never meeting odds.

const CODES = 'FGHJKMNQUVXZ';
const QUARTER = [3, 6, 9, 12];
const pad = (n) => String(n).padStart(2, '0');
const round2 = (x) => Math.round(Number(x.toFixed(6)) * 100) / 100;
const round3 = (x) => Math.round(Number(x.toFixed(6)) * 1000) / 1000;
const ymOf = (d) => d.slice(0, 7);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toMs = (d) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d, n) => fromMs(toMs(d) + n * 864e5);
const nextYm = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`; };

export function contractCodes(root, kind, today, count) {
  let [y, m] = today.split('-').map(Number);
  const out = [];
  while (out.length < count) {
    if (kind === 'monthly' || QUARTER.includes(m)) out.push(`${root}${CODES[m - 1]}${y}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export function contractMonth(symbol) {
  const m = /([FGHJKMNQUVXZ])(\d{4})$/.exec(symbol);
  return m ? `${m[2]}-${pad(CODES.indexOf(m[1]) + 1)}` : null;
}

function thirdWednesday(ym) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return `${ym}-${pad(1 + ((3 - first + 7) % 7) + 14)}`;
}

// Odds label of a move: under a tenth of a step reads as a hold; above one step, one full move plus the odds of
// the next. Odds use the unrounded move (20.5bp of a 25bp step = 82%).
function meetingOf(date, pre, post, stepBp) {
  const move = Number(((post - pre) * 100).toFixed(6));
  const odds = Math.abs(move) / stepBp, word = move > 0 ? 'hike' : 'cut';
  const pct = (x) => `${Math.round(x * 100)}%`;
  const label = odds < 0.1 ? `hold ${pct(1 - odds)}` : odds <= 1 ? `${word} ${pct(odds)}` : `1 ${word} + ${pct(Math.min(odds - 1, 1))}`;
  return { date, pre: round3(pre), post: round3(post), moveBp: Math.round(move), odds: Math.round(odds * 100) / 100, label };
}

export function monthlyPath(quotes, anchor, meetings, today, stepBp = 25) {
  const avg = new Map();
  const path = [];
  for (const q of quotes) {
    const ym = contractMonth(q.symbol);
    if (!ym || !Number.isFinite(q.close)) continue;
    avg.set(ym, 100 - q.close);
    path.push({ date: `${ym}-15`, rate: round2(100 - q.close), symbol: q.symbol });
  }
  path.sort((a, b) => (a.date < b.date ? -1 : 1));
  const future = (meetings || []).filter((d) => d > today).sort();
  const meetingIn = (ym) => future.find((d) => ymOf(d) === ym);
  const out = [];
  const months = [...avg.keys()].sort();
  let pre = anchor;
  for (const ym of months) {
    const a = avg.get(ym), mt = meetingIn(ym);
    if (!mt) {
      if (ym > ymOf(today)) pre = a; // the current month's average mixes in days before today: path point only
      continue;
    }
    const [y, m] = ym.split('-').map(Number);
    const N = daysIn(y, m), day = Number(mt.slice(8));
    const nx = nextYm(ym);
    const post = N - day < 7 && !meetingIn(nx) && avg.has(nx) ? avg.get(nx) : (a - pre * (day / N)) / (1 - day / N);
    out.push(meetingOf(mt, pre, post, stepBp));
    pre = post;
  }
  return { path, meetings: out };
}

export function quarterlyPath(quotes, today) {
  const path = quotes.filter((q) => contractMonth(q.symbol) && Number.isFinite(q.close))
    .map((q) => ({ date: addDays(thirdWednesday(contractMonth(q.symbol)), 45), rate: round2(100 - q.close), symbol: q.symbol }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return { path };
}

export function datedMeetings(quotes, meetings, anchor, stepBp = 25) {
  const ms = [...(meetings || [])].sort();
  let pre = anchor;
  return quotes.map((q) => ({ ym: contractMonth(q.symbol), q })).filter((x) => x.ym && Number.isFinite(x.q.close))
    .sort((a, b) => (a.ym < b.ym ? -1 : 1))
    .flatMap(({ ym, q }) => {
      const mt = ms.find((d) => ymOf(d) === ym);
      if (!mt) return [];
      const m = meetingOf(mt, pre, 100 - q.close, stepBp);
      pre = 100 - q.close;
      return [m];
    });
}

// bp priced `months` ahead: the path read at today + months, minus the anchor. Null when the path stops short of
// the horizon. Monthly and quarterly points are period averages, read linearly between points (from today's anchor
// to the first). A point marked `step` is a meeting-dated rate: the rate before it holds until that meeting.
export function pricedAt(path, anchor, today, months) {
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, Math.min(d, daysIn(y + Math.floor((m - 1 + months) / 12), ((m - 1 + months) % 12) + 1)))).getTime();
  const pts = [{ t: toMs(today), r: anchor }, ...path.map((p) => ({ t: toMs(p.date), r: p.rate, step: !!p.step }))].sort((a, b) => a.t - b.t);
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t >= t) {
      const a = pts[i - 1], b = pts[i];
      const r = b.t === t || b.t === a.t ? b.r : b.step ? a.r : a.r + (b.r - a.r) * ((t - a.t) / (b.t - a.t));
      return Math.round(Number(((r - anchor) * 100).toFixed(6)));
    }
  }
  return null;
}

// Change of today's 12-month pricing against 1 and 5 snapshots back for this currency (trading rows, not
// calendar days, so weekends and holidays don't stretch the week).
export function repricing(rows, ccy, todayM12) {
  const mine = (rows || []).filter((r) => r.ccy === ccy && r.m12 != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  const back = (n) => (mine.length >= n && todayM12 != null ? todayM12 - mine[mine.length - n].m12 : null);
  return { d1: back(1), w1: back(5) };
}
