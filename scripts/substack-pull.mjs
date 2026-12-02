#!/usr/bin/env node
// Pull new posts from the Substack authors in config/substack.json into inbox/substack/<author>/.
// inbox/ is git-ignored: the authors' text never enters this public repo.
// The substack-digest agent turns the new files into brain notes.
//
// Authors with `substackUserId` also get their Substack Chat threads, into inbox/substack/<author>/chat/.
//
// Usage: node scripts/substack-pull.mjs [--since YYYY-MM-DD] [--only <author-slug>]
// Prints JSON: { new: [{ author, file, title, date, paywalled }], errors: [{ author, error }] }

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', middot: '·',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', bull: '•', times: '×', euro: '€', pound: '£',
};

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/ /g, ' ');
}

// Substack's closing "Read more" link: present only when the feed truncated a paid post.
const READ_MORE = /<p>\s*<a [^>]*href="[^"]*\/p\/[^"]*"[^>]*>\s*Read more\s*<\/a>\s*<\/p>\s*$/i;

// Lines Substack adds around attachments and sign-up boxes: no content.
const BOILERPLATE = [/^Download$/, /^[\d.]+\s?[KMG]B ∙ PDF file$/, /^Thanks for reading!.*Subscribe/i];

export function htmlToText(html) {
  const s = html
    .replace(READ_MORE, '')
    .replace(/<(script|style|svg|form|button)[\s\S]*?<\/\1>/gi, '')
    .replace(/<p[^>]*class="button-wrapper"[^>]*>[\s\S]*?<\/p>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>\s*(<p[^>]*>)?/gi, '\n\n- ')
    .replace(/<h[1-6][^>]*>/gi, '\n\n## ')
    .replace(/<\/(p|h[1-6]|li|ul|ol|div|blockquote|figure|figcaption|pre|table|tr)>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(s)
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter((l) => !BOILERPLATE.some((re) => re.test(l)))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`));
  return m ? m[1] : null;
};

export function parseFeed(xml) {
  return xml.split(/<item>/).slice(1).map((raw) => {
    const it = raw.split('</item>')[0];
    const url = (tag(it, 'link') || '').trim();
    const content = tag(it, 'content:encoded');
    const description = decodeEntities(tag(it, 'description') || '').trim();
    const paywalled = content == null || READ_MORE.test(content);
    return {
      title: decodeEntities(tag(it, 'title') || '').trim(),
      url,
      date: new Date(tag(it, 'pubDate')).toISOString().slice(0, 10),
      slug: (url.match(/\/p\/([^/?#]+)/) || [])[1] || 'post',
      author: decodeEntities(tag(it, 'dc:creator') || '').trim(),
      paywalled,
      text: content == null ? description : htmlToText(content),
    };
  });
}

function fileBody(author, item) {
  const fm = [
    '---',
    `author: ${author.name}`,
    `publication: ${author.publication}`,
    `title: ${JSON.stringify(item.title)}`,
    `url: ${item.url}`,
    `date: ${item.date}`,
    `paywalled: ${item.paywalled}`,
    `chars: ${item.text.length}`,
    `pulled: ${new Date().toISOString().slice(0, 10)}`,
    '---',
  ].join('\n');
  const note = item.paywalled ? '\n> Paid post: the public feed carries only the part above the paywall.\n' : '';
  return `${fm}\n# ${item.title}\n${note}\n${item.text}\n`;
}

// Substack Chat threads (the author's short intraday notes and round-ups). They never reach the RSS
// feed or email, only the public profile feed. Keeps the author's own threads with real content.
export function parseChatFeed(json, { userId, minChars = 120 }) {
  return (json.items || [])
    .map((it) => ({ it, c: it.community_post }))
    .filter(({ c }) => c && (c.user_id ?? c.user?.id) === userId)
    .map(({ it, c }) => {
      const text = String(c.body || '').replace(/​/g, '').replace(/\n{3,}/g, '\n\n').trim();
      const pub = c.publication_id ?? it.publication?.id;
      return {
        id: c.id,
        date: c.created_at.slice(0, 10),
        time: c.created_at.slice(11, 16),
        url: `https://substack.com/chat/${pub}/post/${c.id}`,
        text,
      };
    })
    .filter((t) => t.text.replace(/https?:\/\/\S+/g, '').trim().length >= minChars);
}

async function pullChat(author, { since }) {
  const dir = join(ROOT, 'inbox', 'substack', author.slug, 'chat');
  mkdirSync(dir, { recursive: true });
  const fresh = [];
  let cursor = null;
  for (let page = 0; page < 3; page++) {
    const url = `https://substack.com/api/v1/reader/feed/profile/${author.substackUserId}` + (cursor ? `?cursor=${encodeURIComponent(cursor)}` : '');
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (substack-pull)' } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for chat feed of ${author.name}`);
    const json = await res.json();
    const threads = parseChatFeed(json, { userId: author.substackUserId });
    let seenOld = false;
    for (const t of threads) {
      if (since && t.date < since) { seenOld = true; continue; }
      const file = join(dir, `${t.date}-${t.time.replace(':', '')}-${String(t.id).slice(0, 8)}.md`);
      if (existsSync(file)) { seenOld = true; continue; }
      const fm = ['---', `author: ${author.name}`, `publication: ${author.publication}`, 'kind: chat',
        `url: ${t.url}`, `date: ${t.date}`, `time: ${t.time} UTC`, `chars: ${t.text.length}`,
        `pulled: ${new Date().toISOString().slice(0, 10)}`, '---'].join('\n');
      writeFileSync(file, `${fm}\n# ${author.name} chat ${t.date} ${t.time} UTC\n\n${t.text}\n`);
      fresh.push({ author: author.name, file: file.slice(ROOT.length + 1).replace(/\\/g, '/'), title: `chat ${t.date} ${t.time}`, date: t.date, paywalled: false });
    }
    cursor = json.nextCursor;
    if (seenOld || !cursor) break;
  }
  return fresh;
}

async function pullAuthor(author, { since }) {
  const res = await fetch(author.feed, { headers: { 'User-Agent': 'Mozilla/5.0 (substack-pull)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${author.feed}`);
  const items = parseFeed(await res.text());
  const dir = join(ROOT, 'inbox', 'substack', author.slug);
  mkdirSync(dir, { recursive: true });
  const fresh = [];
  for (const item of items) {
    if (since && item.date < since) continue;
    const file = join(dir, `${item.date}-${item.slug}.md`);
    if (existsSync(file)) continue;
    writeFileSync(file, fileBody(author, item));
    fresh.push({ author: author.name, file: file.slice(ROOT.length + 1).replace(/\\/g, '/'), title: item.title, date: item.date, paywalled: item.paywalled });
  }
  return fresh;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
  const since = opt('--since');
  const only = opt('--only');
  const authors = JSON.parse(readFileSync(join(ROOT, 'config', 'substack.json'), 'utf8')).authors
    .filter((a) => !only || a.slug === only);
  const out = { new: [], errors: [] };
  for (const a of authors) {
    try { out.new.push(...await pullAuthor(a, { since })); }
    catch (e) { out.errors.push({ author: a.name, error: String(e.message || e) }); }
    if (a.substackUserId) {
      try { out.new.push(...await pullChat(a, { since })); }
      catch (e) { out.errors.push({ author: `${a.name} (chat)`, error: String(e.message || e) }); }
    }
  }
  out.new.sort((x, y) => x.date.localeCompare(y.date));
  console.log(JSON.stringify(out, null, 2));
  if (authors.length && out.errors.length === authors.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
