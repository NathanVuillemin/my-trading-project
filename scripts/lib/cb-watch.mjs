// Central Bank Watch: pure parts of the collector (scripts/desk-cbwatch.mjs). Feed parsing, which items are policy
// communication, who spoke and whether they vote, and a word-count tone draft with its key quote.
// No network and no clock: the collector passes text and dates in. Tested by cb-watch.test.mjs.
//
// The tone here is a DRAFT from counting phrases, not a reading of the speech. It only says which way the words
// lean; Nathan confirms or changes it on the Central Bank Watch page, and Claude can redraft on request. Neither
// forms his bias.

// ---------- feeds ----------
// Official feeds, keyless. The BIS central bankers' speeches feed adds Reserve Bank presidents (the Fed Board feed
// has only governors), euro-area national governors and full speech texts for BoC and RBA (their own feeds list
// them; BoC's speech links are video pages). RBNZ web pages refuse scripts (403); its news feed works.
export const SOURCES = [
  { key: 'fed_speech', ccy: 'USD', url: 'https://www.federalreserve.gov/feeds/speeches.xml', kind: 'speech' },
  { key: 'fed_testimony', ccy: 'USD', url: 'https://www.federalreserve.gov/feeds/testimony.xml', kind: 'testimony' },
  { key: 'fed_policy', ccy: 'USD', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml', kind: 'policy' },
  { key: 'ecb', ccy: 'EUR', url: 'https://www.ecb.europa.eu/rss/press.html', kind: 'mixed' },
  { key: 'boe_speech', ccy: 'GBP', url: 'https://www.bankofengland.co.uk/rss/speeches', kind: 'speech' },
  { key: 'boe_news', ccy: 'GBP', url: 'https://www.bankofengland.co.uk/rss/news', kind: 'policy' },
  { key: 'boj', ccy: 'JPY', url: 'https://www.boj.or.jp/en/rss/whatsnew.xml', kind: 'mixed' },
  // BoJ's English feed has no speeches: its yearly speeches page is a plain table (`{year}` filled by the collector).
  { key: 'boj_speech', ccy: 'JPY', url: 'https://www.boj.or.jp/en/about/press/koen_{year}/index.htm', kind: 'speech', parse: 'bojTable' },
  { key: 'rbnz', ccy: 'NZD', url: 'https://www.rbnz.govt.nz/feeds/news', kind: 'mixed' },
  { key: 'snb', ccy: 'CHF', url: 'https://www.snb.ch/public/en/rss/speeches', kind: 'speech' },
  { key: 'snb_mopo', ccy: 'CHF', url: 'https://www.snb.ch/public/rss/en/mopo', kind: 'policy' },
  { key: 'boc_policy', ccy: 'CAD', url: 'https://www.bankofcanada.ca/content_type/press-releases/feed/', kind: 'policy' },
  { key: 'boc_speech', ccy: 'CAD', url: 'https://www.bankofcanada.ca/content_type/speeches/feed/', kind: 'mixed' },
  { key: 'rba_policy', ccy: 'AUD', url: 'https://www.rba.gov.au/rss/rss-cb-media-releases.xml', kind: 'policy' },
  { key: 'rba_speech', ccy: 'AUD', url: 'https://www.rba.gov.au/rss/rss-cb-speeches.xml', kind: 'speech' },
  { key: 'fed_dallas', ccy: 'USD', url: 'https://www.dallasfed.org/rss/speeches.xml', kind: 'speech' },
  { key: 'bis', ccy: null, url: 'https://www.bis.org/doclist/cbspeeches.rss', kind: 'speech' },
];
export const FED_CALENDAR = 'https://www.federalreserve.gov/json/calendar.json';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', eacute: 'é', iacute: 'í', aacute: 'á', oacute: 'ó', uacute: 'ú', ccaron: 'č', scaron: 'š', zcaron: 'ž' };
export const decode = (s) => String(s ?? '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]).trim() : ''; };

// RSS 2.0 and RSS 1.0 (RDF, BIS) items: { title, link, description, date (YYYY-MM-DD), category, creator }.
export function parseFeed(xml) {
  const body = String(xml || '').replace(/^﻿/, '');
  return body.split(/<item[\s>]/).slice(1).map((raw) => {
    const x = raw.split('</item>')[0];
    const pub = tag(x, 'pubDate') || tag(x, 'dc:date');
    const d = pub ? new Date(pub) : null;
    return {
      title: tag(x, 'title').replace(/\s+/g, ' '),
      link: tag(x, 'link').replace(/([^:])\/\//g, '$1/'),
      description: tag(x, 'description').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      date: d && !Number.isNaN(+d) ? ymdIn(d, pub) : null,
      category: tag(x, 'category'),
      creator: tag(x, 'dc:creator'),
    };
  }).filter((i) => i.title && i.link);
}
// The publication day as the publisher wrote it (a +0900 or +1300 date stays on its own calendar day).
function ymdIn(d, raw) {
  const m = String(raw).match(/([+-])(\d{2}):?(\d{2})\s*$/);
  const off = m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
  return new Date(+d + off * 60000).toISOString().slice(0, 10);
}

// BoJ speeches table: Date | "SURNAME Given, Role" | linked title. Items in the feed shape, speaker in creator.
export function parseBojTable(html, base = 'https://www.boj.or.jp') {
  const M = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, June: 5, Jun: 5, July: 6, Jul: 6, Aug: 7, Sept: 8, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  return [...String(html || '').matchAll(/<tr>\s*<td>([\s\S]*?)<\/td>\s*<td>([\s\S]*?)<\/td>\s*<td>\s*<a href="([^"]+)">([\s\S]*?)<\/a>/g)].map((m) => {
    const dt = decode(m[1]).replace(/\s+/g, ' ').trim().match(/^([A-Za-z]+)\.?\s+(\d+),\s+(\d{4})/);
    const who = decode(m[2]).replace(/\s+/g, ' ').trim(), [nm, ...role] = who.split(',');
    const [sur, ...given] = nm.trim().split(' ');
    const date = dt && M[dt[1]] != null ? `${dt[3]}-${String(M[dt[1]] + 1).padStart(2, '0')}-${dt[2].padStart(2, '0')}` : null;
    return { title: decode(m[4]).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), link: new URL(m[3], base).href, description: who, date,
      category: 'Speech', creator: `${given.join(' ')} ${sur.charAt(0)}${sur.slice(1).toLowerCase()}`.trim(), role: role.join(',').trim() };
  }).filter((i) => i.date);
}

// ---------- who spoke ----------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const surname = (name) => norm(name).replace(/\b(dr|mr|ms|mrs|sir|professor|prof)\.?\s+/g, '').trim().split(/\s+/).at(-1);
// Find a roster member named in some text (surname match, whole word).
export function findMember(bank, text) {
  const t = ` ${norm(text).replace(/[^a-z\s-]/g, ' ')} `;
  return (bank?.members || []).find((m) => t.includes(` ${surname(m.name)} `)) || null;
}
const GOV_ROLE = /\b(first |senior )?deputy governor\b|\bgovernor\b/i;
// Voter flag: true (votes / sits on the rate-setting body), false (takes part or staff, no vote), null (unknown).
export function voterOf(bank, member, roleText, year, speaker = null) {
  if (!bank) return null;
  const role = `${member?.role || ''} ${roleText || ''}`;
  if (bank.voterInstitutions) {                      // Fed: governors always, presidents by the year's rotation
    if (member?.board) return true;
    if (/board of governors/i.test(roleText || '')) return true;
    const list = bank.voterInstitutions[year] || bank.voterInstitutions[Object.keys(bank.voterInstitutions).sort().at(-1)] || [];
    if (list.some((c) => role.includes(c))) return true;
    return /federal reserve bank|fed\b/i.test(role) ? false : null;
  }
  if (member) return true;
  if (/assistant governor/i.test(role)) return false;
  if (bank.roleRule === 'governor') return GOV_ROLE.test(role);
  return speaker ? false : null;   // full roster checked: a named speaker not on it is staff
}

// ---------- which items count ----------
// Returns null for items that are not monetary-policy communication (statistics, supervision notices, scams...).
const POLICY_KINDS = [
  [/FOMC statement|issues FOMC statement/i, 'statement'],
  [/^Minutes of the Federal Open Market Committee/i, 'minutes'],
  [/Monetary Policy Summary|Bank Rate (maintained|increased|reduced|cut)/i, 'statement'],
  [/Minutes of the Monetary Policy (Committee|Meeting)/i, 'minutes'],
  [/Monetary Policy Report/i, 'report'],
  [/Statement on Monetary Policy/i, 'statement'],
  [/Summary of Opinions at the Monetary Policy Meeting/i, 'minutes'],
  [/Outlook for Economic Activity and Prices/i, 'report'],
  [/Monetary Policy Statement|Official Cash Rate|\bOCR\b|Monetary Policy Review/i, 'statement'],
  [/Bank of Canada (?:maintains|raises|increases|lowers|reduces|cuts) (?:the |its )?(?:policy rate|target for the overnight rate)/i, 'statement'],
  [/Summary of Governing Council deliberations/i, 'minutes'],
  [/Monetary Policy Decision/i, 'statement'],
  [/Minutes of the Monetary Policy (?:Board|Meeting of the)/i, 'minutes'],
  [/Monetary policy assessment/i, 'statement'],
];
// Talks about payments, supervision, financial stability and the like: kept in the log, left out of the tone gauges.
const NON_MP = /payment|tokeni[sz]|digital (?:euro|pound|currency)|stablecoin|supervis|financial stability|macroprudential|operational risk|cyber|banknote|bank note|climate|islamic finance|pension|insurance|resolution|clearing|settlement|regulat|fintech|crypto|literacy|inclusion|governor'?s challenge|diversity/i;
export const isMonetary = (e) => ['statement', 'minutes', 'report', 'presser'].includes(e.kind) || !NON_MP.test(`${e.title} ${e.summary || ''}`);
export function classify(src, item) {
  const t = item.title, u = item.link, d = item.description;
  if (src.key === 'boc_speech') return /^Speech:/i.test(t) ? 'speech' : /^Press Conference:/i.test(t) ? 'presser' : null;
  if (src.key === 'snb_mopo') return /Monetary policy assessment/i.test(t) ? 'statement' : null;
  if (src.key === 'ecb') {
    if (/\/press\/key\//.test(u)) return 'speech';
    if (/\/press\/inter\//.test(u)) return 'interview';
    if (/\/press\/press_conference\//.test(u)) return 'presser';
    if (/\/press\/accounts\//.test(u)) return 'minutes';
    if (/\/press\/pr\/date\/.*\.mp\d/.test(u) || /monetary policy decisions/i.test(t)) return 'statement';
    return null;
  }
  if (src.key === 'snb') return /news conference|introductory remarks/i.test(t) ? 'presser' : 'speech';
  if (src.kind === 'speech' || src.kind === 'testimony') return src.kind;
  for (const [re, k] of POLICY_KINDS) if (re.test(t)) return k;
  if (src.key === 'boj' && /^(speech|remarks)\b|speech by|remarks by/i.test(t)) return 'speech';
  if (src.key === 'rbnz' && /(governor|chief economist)\b.*\b(said|speech|outlines|remarks)/i.test(`${t} ${d}`)) return 'speech';
  return null;
}

// Speaker name from each feed's habits, then matched to the roster.
export function speakerOf(src, item, bank) {
  const t = item.title, d = item.description;
  let name = '', role = '';
  if (src.key === 'fed_dallas') { const m = findMember(bank, d); name = m?.name || (d.match(/bys+(?:Dallas Feds+)?(?:Senior Vice President|Vice President|President)?s*([A-Z][a-z]+(?:s+[A-Z][a-z-]+)+)/) || [])[1] || ''; role = m ? m.role : (d.match(/Dallas Fed ([A-Za-z ]+?) [A-Z][a-z]+ [A-Z]/) || [])[1] || ''; }
  else if (src.key.startsWith('fed_')) name = src.key === 'fed_policy' ? 'FOMC' : t.split(',')[0];
  else if (src.key === 'ecb') name = (t.match(/^\s*([^:]{3,60}):/) || [])[1] || '';
  else if (src.key.startsWith('boe')) name = (t.match(/\s[-–−]\s+(?:speech|remarks|interview|panel)\b.*?\bby\s+(.+?)\s*$/i) || [])[1] || (src.key === 'boe_news' ? 'MPC' : '');
  else if (src.key === 'snb') { const code = (item.link.match(/_([a-z]+)\/?$/) || [])[1]; const m = (bank?.members || []).find((x) => x.code && x.code === code); name = m?.name || ''; }
  else if (src.key === 'boj') name = (t.match(/(?:Governor|Deputy Governor|Member of the Policy Board)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/) || [])[0] || (/policy|opinions|outlook/i.test(t) ? 'Policy Board' : '');
  else if (src.key === 'rbnz') { const m = `${t} ${d}`.match(/((?:Deputy |Assistant )?Governor|Chief Economist)\s+(?:Dr\.?\s+|Mr\.?\s+|Ms\.?\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/); name = m ? m[2] : /statement|ocr|cash rate/i.test(t) ? 'Monetary Policy Committee' : ''; role = m ? m[1] : ''; }
  else if (src.key === 'boj_speech') { name = item.creator; role = item.role || ''; }
  else if (src.key === 'boc_speech') { const m = d.match(/((?:Senior )?(?:Deputy )?Governor)\s+([A-Z][a-z]+ [A-Z][a-z]+)/); name = m ? m[2] : ''; role = m ? m[1] : ''; }
  else if (src.key === 'rba_speech') { const m = d.match(/by\s+(?:Dr\.?\s+)?([^,]+),\s+([^,]+?)(?:,|\s+(?:to|at|before)\b|$)/); name = m ? m[1] : ''; role = m ? m[2] : ''; }
  else if (src.key === 'bis') {
    const m = d.match(/by\s+(?:Mr|Ms|Mrs|Dr|Prof|Professor|Sir)\.?\s+([^,]+),\s+([^,]+?)(?:,\s+at\b|,\s+before\b|,\s+to\b|$)/) || d.match(/by\s+([^,]+),\s+([^,]+)/);
    name = item.creator || (m ? m[1] : ''); role = m ? m[2] : '';
  }
  const member = findMember(bank, `${name} ${['bis', 'fed_dallas'].includes(src.key) ? '' : t}`);
  return { speaker: member?.name || name.trim() || null, role: member?.role || role.trim() || null, member };
}

// BIS covers every central bank: map the institution in its byline to one of ours.
const BIS_INST = [
  [/Federal Reserve/i, 'USD'], [/European Central Bank/i, 'EUR'], [/Bank of England/i, 'GBP'], [/Bank of Japan/i, 'JPY'],
  [/Bank of Canada/i, 'CAD'], [/Reserve Bank of Australia/i, 'AUD'], [/Reserve Bank of New Zealand/i, 'NZD'], [/Swiss National Bank/i, 'CHF'],
];
export function bisCcy(item, banks) {
  const hit = BIS_INST.find(([re]) => re.test(item.description));
  if (hit) return hit[1];
  // Euro-area national governors sit on the ECB Governing Council: count them for EUR.
  return findMember(banks?.EUR, `${item.creator} ${item.description.split(',')[0]}`) ? 'EUR' : null;
}

// ---------- tone draft ----------
const HAWK = [
  /inflation (?:is |remains |has remained |has been |is still |still )?(?:too high|elevated|persistent(?:ly high)?|sticky|stubborn)/,
  /upside risks? to (?:the )?(?:inflation|price)/, /(?:further|additional) (?:tightening|rate increases|rate hikes|hikes|increases in (?:bank rate|interest rates|the policy rate))/,
  /(?:raise|raising|increase|increasing|hike|hiking|lift|lifting) (?:interest |policy |the policy |bank )?rates?\b/, /rate (?:increase|hike)s?\b/,
  /(?:restrictive|tight) for (?:longer|some time|a while)|remain(?:s|ing)? (?:sufficiently )?restrictive|higher for longer/,
  /premature to (?:cut|ease|lower|reduce)|not (?:yet )?(?:the )?time to (?:cut|ease)|no (?:rush|hurry) to (?:cut|ease|lower)/,
  /second[- ]round effects/, /inflation expectations (?:are |have )?(?:rising|risen|drifting|de-?anchor)/, /wage (?:growth|pressures?) (?:is |are |remains? )?(?:strong|elevated|high|robust)/,
  /tight labou?r market/, /overheat/, /vigilan(?:t|ce)/, /price pressures? (?:remain|persist|are building)/, /not (?:yet )?(?:confident|convinced) that inflation/, /more work to do/,
];
// A decision to move the rate counts double.
const HAWK_ACT = [/(?:raise|raised|increase|increased|lift|lifted) (?:the )?(?:target range|bank rate|policy rate|cash rate|ocr|official cash rate|key (?:ecb )?interest rates)/];
const DOVE = [
  /downside risks?/, /(?:cut|cutting|lower|lowering|reduce|reducing|ease|easing) (?:interest |policy |the policy |bank )?rates?\b/, /rate (?:cut|reduction)s?\b/,
  /(?:further|additional) (?:easing|cuts|rate cuts|reductions)/, /less restrictive/, /(?:remove|removing|reduce|reducing|dial back) (?:some )?(?:policy )?restraint/,
  /(?:weak|weaker|weakening|soft|softer|softening|subdued|sluggish) (?:demand|growth|activity|economy|labou?r market|consumption)/, /labou?r market (?:is |has been )?(?:cooling|loosening|softening|weakening)/,
  /unemployment (?:is |has been )?(?:rising|risen|increasing|edging up)/, /\bslack\b/, /disinflation/,
  /inflation (?:is |has been )?(?:falling|easing|moderating|declining|coming down|returning to (?:the )?target|back to (?:the )?target)/, /below (?:the |our )?(?:inflation )?target/, /accommodat/,
];
const DOVE_ACT = [/(?:lower|lowered|reduce|reduced|cut) (?:the )?(?:target range|bank rate|policy rate|cash rate|ocr|official cash rate|key (?:ecb )?interest rates)/];
const POLICY_WORD = /inflation|interest rate|policy rate|bank rate|cash rate|monetary policy|tighten|easing|prices|labou?r market|wages?|growth/i;
const count = (s, list) => list.reduce((n, re) => n + (s.match(new RegExp(re.source, 'g')) || []).length, 0);

export function sentences(text) {
  return String(text || '').replace(/\s+/g, ' ')
    .split(/(?<=(?<!\b[A-Z]|\bMr|\bMs|\bDr|\bSt|\bNo)[.!?])\s+(?=[“"'‘(]?[A-Z])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 40 && s.length <= 420 && s.split(' ').length >= 7 && !/cookie|javascript|subscribe|copyright|footnote|\bslide\b|©/i.test(s));
}

// { tone: hawkish | dovish | neutral, hawk, dove, quote } from the text of a statement or speech. Below 2 policy
// phrases the draft says neutral (too little to read); the quote is the sentence that leans most the draft's way.
// Sentences naming a year before `fromYear` are history ("we began raising the policy rate in June 2022") and skipped.
export function toneDraft(text, fromYear = null) {
  const old = (s) => fromYear && [...s.matchAll(/\b(?:19|20)\d{2}\b/g)].some((m) => +m[0] < fromYear);
  const ss = sentences(text).filter((s) => !old(s));
  let hawk = 0, dove = 0;
  const scored = ss.map((s) => { const low = s.toLowerCase(); const h = count(low, HAWK) + 2 * count(low, HAWK_ACT), d = count(low, DOVE) + 2 * count(low, DOVE_ACT); hawk += h; dove += d; return { s, h, d, p: POLICY_WORD.test(s) ? 1 : 0 }; });
  const total = hawk + dove, net = total ? (hawk - dove) / total : 0;
  const tone = total < 2 || Math.abs(net) < 0.34 ? 'neutral' : net > 0 ? 'hawkish' : 'dovish';
  // A question ("what does this mean for policy?") sets up the answer: it is never the key quote while a statement is there.
  const lean = (x) => (tone === 'hawkish' ? x.h - x.d : tone === 'dovish' ? x.d - x.h : x.h + x.d) * 10 + x.p - (/\?[."”’]*$/.test(x.s) ? 100 : 0);
  const best = scored.filter((x) => x.p || x.h || x.d).sort((a, b) => lean(b) - lean(a) || a.s.length - b.s.length)[0];
  let quote = best?.s || null;
  if (quote && quote.length > 300) quote = quote.slice(0, 297).replace(/\s+\S*$/, '') + '…';
  return { tone, hawk, dove, quote };
}

// Plain text of an HTML page: main/article body when there is one.
export function pageText(html) {
  const h = String(html || '');
  const body = (h.match(/<(?:main|article)\b[\s\S]*?<\/(?:main|article)>/i) || [h])[0];
  return decode(body.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<nav[\s\S]*?<\/nav>|<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<\/(p|li|h\d|div|br)>/gi, '. ').replace(/<[^>]+>/g, ' ')).replace(/\s*\.\s*\.\s*/g, '. ').replace(/\s+/g, ' ').trim();
}

// ---------- entries ----------
export const entryId = (url) => { let h = 5381; for (const c of String(url)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h.toString(36); };

// Feed items -> entries for one source. banks = cb-banks.json `banks`.
export function toEntries(src, items, banks) {
  return items.map((it) => {
    const kind = classify(src, it);
    if (!kind || !it.date) return null;
    const ccy = src.ccy || bisCcy(it, banks);
    if (!ccy) return null;
    const bank = banks[ccy];
    const { speaker, role, member } = speakerOf(src, it, bank);
    if (src.key === 'fed_dallas' && !member) return null;   // staff remarks: the president only
    const committee = ['statement', 'minutes', 'report', 'presser'].includes(kind) && !member;
    let title = it.title;
    if (src.key.startsWith('fed_') && src.key !== 'fed_policy') title = title.replace(/^[^,]+,\s*/, '');
    if (src.key === 'ecb') title = title.replace(/^\s*[^:]{3,60}:\s*/, '');
    if (src.key.startsWith('boe')) title = title.replace(/\s+[-–−]\s+(?:speech|remarks|interview|panel)\b.*$/i, '');
    if (src.key === 'boc_speech' && /\s[—–]\s/.test(it.description)) title = it.description.split(/\s+[—–]\s+/)[0];   // "Speech: Economic Club of Canada" -> the speech's own title
    if (src.key.startsWith('snb')) title = title.replace(/^\d{4}-\d{2}-\d{2}\s*-\s*/, '');
    return {
      id: entryId(it.link), ccy, date: it.date, kind, title: title.trim(), speaker: committee ? bank.committee : speaker,
      role: committee ? null : role, voter: committee ? true : voterOf(bank, member, role, it.date.slice(0, 4), speaker),
      url: it.link, src: src.key, summary: it.description && src.key !== 'bis' ? it.description.slice(0, 400) : null,
    };
  }).filter(Boolean).map((e) => ({ ...e, mp: isMonetary(e) }));
}

// The same speech can come from a bank's own feed and from BIS: keep the bank's own (it has the better link).
export function dedupe(entries) {
  const key = (e) => `${e.ccy}|${surname(e.speaker || '')}|${norm(e.title).replace(/[^a-z]/g, '').slice(0, 40)}`;
  const own = new Map();
  for (const e of entries) if (e.src !== 'bis') own.set(key(e), e);
  const near = (a, b) => Math.abs(new Date(a) - new Date(b)) <= 10 * 864e5;
  return entries.filter((e) => {
    if (e.src !== 'bis') return true;
    if (own.has(key(e))) return false;
    return !entries.some((o) => o.src !== 'bis' && o.ccy === e.ccy && o.speaker && e.speaker && surname(o.speaker) === surname(e.speaker) && near(o.date, e.date) && o.kind === e.kind);
  });
}

// Upcoming Fed speeches, testimony and FOMC days from the Board's calendar JSON.
export function fedUpcoming(json, today, days = 21, banks = null) {
  const end = new Date(new Date(today + 'T12:00:00Z').getTime() + days * 864e5).toISOString().slice(0, 10);
  return (json?.events || []).flatMap((e) => {
    if (!/^(Speech|Testimony|Discussion|Remarks|FOMC)/i.test(e.title || '') && e.type !== 'FOMC') return [];
    const day = String(e.days || '').split(/[-–,]/)[0].trim();
    if (!e.month || !/^\d+$/.test(day)) return [];
    const date = `${e.month}-${day.padStart(2, '0')}`;
    if (date < today || date > end) return [];
    const who = (e.title.match(/-\s*(.+)$/) || [])[1] || null;
    const member = who ? findMember(banks?.USD, who) : null;
    return [{ ccy: 'USD', date, time: e.time || null, kind: e.type === 'FOMC' ? 'meeting' : /testimony/i.test(e.title) ? 'testimony' : 'speech',
      title: decode(e.description || e.title).replace(/<[^>]+>/g, '').trim(), speaker: member?.name || who, voter: member ? voterOf(banks.USD, member, '', date.slice(0, 4)) : null,
      url: e.link || e.live || 'https://www.federalreserve.gov/newsevents/calendar.htm' }];
  }).sort((a, b) => (a.date < b.date ? -1 : 1));
}

// ---------- schedules: where and when they speak next ----------
// Banks' own event calendars, read for what is still ahead: decision days, speeches, hearings, minutes.
// The Fed's Board calendar is fedUpcoming above; the ECB's speaking calendar is script-rendered (not read).
export const SCHEDULES = [
  { key: 'boc_events', ccy: 'CAD', url: 'https://www.bankofcanada.ca/content_type/upcoming-events/feed/' },
  { key: 'boe_events', ccy: 'GBP', url: 'https://www.bankofengland.co.uk/rss/events' },
  { key: 'snb_events', ccy: 'CHF', url: 'https://www.snb.ch/public/rss/en/events' },
];
function scheduleKind(key, t) {
  if (key === 'boc_events') return /Interest Rate Announcement/i.test(t) ? 'meeting' : /^Speech:/i.test(t) ? 'speech' : /Summary of Deliberations/i.test(t) ? 'minutes' : /Monetary Policy Report/i.test(t) ? 'report' : null;
  if (key === 'boe_events') {
    if (/call for papers|prudential regulation|financial stability report|settlement|diversity|cost of living/i.test(t)) return null;
    return /select committee|lords economic affairs|oral evidence/i.test(t) && /monetary|economic affairs|oral evidence/i.test(t) ? 'testimony'
      : /\bspeech\b|in conversation|fireside|\bpanel\b|\bremarks\b|keynote/i.test(t) ? 'speech' : null;
  }
  if (key === 'snb_events') return /Monetary policy assessment.*press release/i.test(t) ? 'meeting' : /Summary of monetary policy discussion/i.test(t) ? 'minutes' : /\bSpeech by\b/i.test(t) ? 'speech' : null;
  return null;
}
// Items from a schedule feed -> [{ccy, date, time, kind, title, speaker, voter, url}], everything dated from `today` on.
export function toUpcoming(sched, items, banks, today) {
  const bank = banks[sched.ccy];
  return items.flatMap((it) => {
    const kind = scheduleKind(sched.key, it.title);
    const date = sched.key === 'snb_events' ? (it.title.match(/^(\d{4}-\d{2}-\d{2})/) || [])[1] : it.date;
    if (!kind || !date || date < today) return [];
    const title = it.title.replace(/^\d{4}-\d{2}-\d{2}\s*-\s*/, '').replace(/^Speech:\s*/i, '').trim();
    const member = kind === 'meeting' ? null : findMember(bank, it.title);
    return [{ ccy: sched.ccy, date, time: null, kind, title: kind === 'meeting' ? `${bank.committee} decision` : title,
      speaker: kind === 'meeting' ? bank.short : member?.name || null, voter: kind === 'meeting' ? true : member ? true : null, url: it.link, src: sched.key }];
  });
}
