// Pure parts of the Fed dot plot feed: read the Summary of Economic Projections page (Figure 2: how many officials
// put the rate at each level for each year-end; Table 1: the projection medians), find the newest SEP on the FOMC
// calendar page, and merge a new SEP into data/fed-dots.json. No network and no clock: scripts/desk-dots.mjs
// passes the pages and the time in. Tested by fed-dots.test.mjs.

const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#\d+;|&\w+;/g, '').replace(/\s+/g, ' ').trim();

// Rows of the first <table> after `marker`, each a list of cell texts.
function tableAfter(html, marker) {
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const j = html.indexOf('<table', i), k = html.indexOf('</table>', j);
  if (j < 0 || k < 0) return null;
  return [...html.slice(j, k).matchAll(/<tr[\s\S]*?<\/tr>/g)].map((r) => [...r[0].matchAll(/<t[hd][\s\S]*?<\/t[hd]>/g)].map((c) => text(c[0])));
}

function medianOf(levels) {
  const xs = levels.flatMap(({ rate, n }) => Array(n).fill(rate)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const m = xs.length / 2;
  return xs.length % 2 ? xs[Math.floor(m)] : (xs[m - 1] + xs[m]) / 2;
}

const VARS = [['gdp', /^Change in real GDP/], ['unemployment', /^Unemployment rate/], ['pce', /^PCE inflation/], ['corePce', /^Core PCE inflation/]];

export function parseSep(html, date, url) {
  const fig = tableAfter(html, 'Figure 2.');
  if (!fig || fig.length < 3) return { error: `SEP ${date}: no Figure 2 table` };
  const years = fig[0].slice(1).filter(Boolean);
  if (!years.length) return { error: `SEP ${date}: Figure 2 has no year columns` };
  const dots = Object.fromEntries(years.map((y) => [y, []]));
  for (const row of fig.slice(1)) {
    const rate = Number(row[0]);
    if (!Number.isFinite(rate)) continue;
    years.forEach((y, i) => { const n = Number(row[i + 1]); if (row[i + 1] && n > 0) dots[y].push({ rate, n }); });
  }
  for (const y of years) dots[y].sort((a, b) => b.rate - a.rate);
  if (!Object.values(dots).some((l) => l.length)) return { error: `SEP ${date}: Figure 2 has no dots` };
  const median = Object.fromEntries(years.map((y) => [y, medianOf(dots[y])]));
  const projections = {};
  const t1 = tableAfter(html, 'Table 1.') || [];
  for (const [key, re] of VARS) {
    const row = t1.find((r) => re.test(r[0] || ''));
    projections[key] = row ? Object.fromEntries(years.map((y, i) => [y, row[i + 1] === '' || row[i + 1] == null ? null : Number(row[i + 1])]).filter(([, v]) => v != null && Number.isFinite(v))) : {};
  }
  return { date, url, years, dots, median, projections };
}

export function latestSepLink(calendarHtml) {
  const dates = [...String(calendarHtml).matchAll(/fomcprojtabl(\d{4})(\d{2})(\d{2})\.htm/g)].map((m) => `${m[1]}-${m[2]}-${m[3]}`).sort();
  const d = dates.at(-1);
  return d ? { date: d, url: `https://www.federalreserve.gov/monetarypolicy/fomcprojtabl${d.replaceAll('-', '')}.htm` } : null;
}

const NOTE = 'Fed dot plot: every FOMC participant\'s projected year-end federal funds rate (Figure 2 of the Summary of Economic Projections, counts per level), medians, and the SEP inflation, unemployment and GDP medians. Newest SEP first. Written by scripts/desk-dots.mjs (nightly CI); the medians are checked against FRED FEDTARMD / FEDTARMDLR and any disagreement is listed in problems.';

export function mergeSeps(file, sep, fred, retrievedAt) {
  const seps = [...(file?.seps || [])];
  const problems = [];
  if (sep?.error) problems.push(sep.error);
  else if (sep) {
    if (fred) {
      for (const [y, v] of Object.entries(fred.median || {})) {
        const mine = sep.median[y];
        if (mine != null && v != null && Math.abs(mine - v) > 0.05) problems.push(`SEP ${sep.date}: ${y} median ${mine} vs FRED ${v}`);
      }
      const lr = sep.median['Longer run'];
      if (lr != null && fred.longRun != null && Math.abs(lr - fred.longRun) > 0.05) problems.push(`SEP ${sep.date}: longer-run median ${lr} vs FRED ${fred.longRun}`);
    }
    const i = seps.findIndex((s) => s.date === sep.date);
    if (i >= 0) seps[i] = sep; else seps.push(sep);
  }
  seps.sort((a, b) => (a.date < b.date ? 1 : -1));
  return { note: NOTE, retrievedAt, problems, seps };
}
