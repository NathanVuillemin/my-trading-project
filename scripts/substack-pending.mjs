// Lists the Substack post files in inbox/substack/<author>/ that still need a note: no vault note and no
// draft carries their url yet. Used by the daily Substack run to hand exactly these posts to the free-model
// agent substack-digest-free (drafts) before Claude reviews them.
//
//   node scripts/substack-pending.mjs            # JSON { pending: [abs paths, oldest first], drafts: [abs paths] }
//   node scripts/substack-pending.mjs --vault <dir>
//
// Posts only; chat threads (inbox/substack/<author>/chat/) stay with the Claude run.

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const INBOX = join(REPO, 'inbox', 'substack');
const DRAFTS = join(INBOX, 'drafts');
const at = process.argv.indexOf('--vault');
const VAULT_SUB = at > 0 ? resolve(process.argv[at + 1]) : 'C:/Users/natha/Projects/Omni AI system/AI vault/Trading/Sources/Substack';

const urlOf = (file) => (readFileSync(file, 'utf8').match(/^url:\s*(\S+)/m) || [])[1] || null;

function mdFiles(dir, recurse) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return recurse ? mdFiles(p, true) : [];
    return name.endsWith('.md') ? [p] : [];
  });
}

const done = new Set([...mdFiles(VAULT_SUB, true), ...mdFiles(DRAFTS, false)].map(urlOf).filter(Boolean));
const authors = existsSync(INBOX) ? readdirSync(INBOX).filter((d) => d !== 'drafts' && statSync(join(INBOX, d)).isDirectory()) : [];
const posts = authors.flatMap((a) => mdFiles(join(INBOX, a), false));
const pending = posts.filter((p) => { const u = urlOf(p); return u && !done.has(u); })
  .sort((a, b) => a.split(/[\\/]/).pop().localeCompare(b.split(/[\\/]/).pop()));

console.log(JSON.stringify({ pending, drafts: mdFiles(DRAFTS, false) }, null, 2));
