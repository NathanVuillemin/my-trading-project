// Validates the Alfie/Ozkar views brief data before it is published.
// Usage: node scripts/views-brief/check.mjs inbox/substack/brief.json
// Exit 0 = OK; exit 1 = problems listed, do not publish.
import { readFileSync } from 'node:fs';

const file = process.argv[2] || 'inbox/substack/brief.json';
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const str = v => typeof v === 'string' && v.trim().length > 0;

let d;
try {
  d = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  console.error(`FAIL ${file}: ${e.message}`);
  process.exit(1);
}

need(/^\d{4}-\d{2}-\d{2}$/.test(d.date || ''), 'date must be YYYY-MM-DD');
for (const k of ['updated', 'window', 'headline']) need(str(d[k]), `${k} missing`);
need(Array.isArray(d.takeaways) && d.takeaways.length >= 2 && d.takeaways.every(str), 'takeaways: 2+ strings');

const VERDICTS = ['agree', 'split', 'partly', 'one'];
need(Array.isArray(d.map) && d.map.length >= 4, 'map: 4+ rows');
(d.map || []).forEach((r, i) => {
  const at = `map[${i}] ${r.market || ''}`;
  need(str(r.market), `${at}: market missing`);
  need(Array.isArray(r.scale) && r.scale.length === 2 && r.scale.every(str), `${at}: scale must be [low, high]`);
  need(VERDICTS.includes(r.verdict), `${at}: verdict must be one of ${VERDICTS.join('/')}`);
  const views = [r.alfie, r.ozkar].filter(Boolean);
  need(views.length >= 1, `${at}: needs at least one author view`);
  if (r.verdict === 'one') need(views.length === 1, `${at}: verdict "one" but both authors have a view`);
  else need(views.length === 2, `${at}: verdict "${r.verdict}" needs both authors`);
  for (const v of views) {
    need(Number.isInteger(v.lean) && v.lean >= -2 && v.lean <= 2, `${at}: lean must be an integer -2..2`);
    need(str(v.say), `${at}: say missing`);
  }
});

const TAGS = ['new', 'changed', 'held'];
need(Array.isArray(d.authors) && d.authors.length >= 1, 'authors missing');
(d.authors || []).forEach((a, i) => {
  const at = `authors[${i}] ${a.name || ''}`;
  need(['alfie', 'ozkar'].includes(a.key), `${at}: key must be alfie or ozkar`);
  for (const k of ['name', 'pub', 'lastWhat', 'read']) need(str(a[k]), `${at}: ${k} missing`);
  need(/^\d{4}-\d{2}-\d{2}$/.test(a.last || ''), `${at}: last must be YYYY-MM-DD`);
  need(Array.isArray(a.calls) && a.calls.length >= 1, `${at}: calls missing`);
  (a.calls || []).forEach((c, j) => {
    for (const k of ['market', 'view', 'horizon', 'said']) need(str(c[k]), `${at} calls[${j}]: ${k} missing`);
    need(TAGS.includes(c.tag), `${at} calls[${j}]: tag must be new/changed/held`);
  });
  (a.flips || []).forEach((f, j) => {
    for (const k of ['date', 'market', 'from', 'to']) need(str(f[k]), `${at} flips[${j}]: ${k} missing`);
  });
  (a.posts || []).forEach((p, j) => {
    need(str(p.date) && str(p.title), `${at} posts[${j}]: date and title needed`);
    need(p.url === '' || p.url === undefined || /^https:\/\//.test(p.url), `${at} posts[${j}]: url must be https or empty`);
  });
});

need(Array.isArray(d.watch), 'watch must be a list');
(d.watch || []).forEach((w, i) => {
  need(str(w.when) && str(w.event), `watch[${i}]: when and event needed`);
  need(str(w.alfie) || str(w.ozkar), `watch[${i}]: needs at least one author's read`);
});

if (problems.length) {
  console.error(`FAIL ${file}\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`OK ${file}: ${d.map.length} markets, ${d.authors.length} authors, ${d.watch.length} watch items`);
