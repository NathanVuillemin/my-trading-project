# Substack tracker - design

Approved by Nathan 2026-12-02 (short design, small project).

## Intent
Nathan follows macro writers on Substack (Alfie Kerswell / Market Macro Hub, Ozkar Meyssen, more later).
He wants what they say kept in his brain so Claude knows their current macro reads, and he can build
trade ideas, biases and economy-diagnosis models from them.

## Goals
- Every new post from a tracked author lands in the brain as an attributed digest note.
- One rolling "Views" note per author: current stance per currency / asset / central bank, dated,
  with flips kept as history.
- Adding an author = one line in a config file.
- Runs daily on Nathan's PC without him doing anything.

## Non-goals / anti-goals
- AI does not form Nathan's bias (Ozkar's rule). Notes attribute every view; no "buy/sell" from Claude.
- No author text in the public repo. Raw posts stay in git-ignored `inbox/substack/`.
- No paywall bypass. Paid MMH posts are tracked from the public TL;DR the feed carries; the note says so.

## Approaches considered
1. **RSS feed collector + Claude digest (picked).** Public feeds work for both authors with no login.
   Free posts give full text, paid MMH posts give TL;DR + "Where We Stand", which carry the calls.
2. Gmail as source. Same paywalled text as RSS (free tier), more noise and parsing. Rejected.
3. GitHub CI. Cannot reach the private vault; would put paid text in the public repo. Rejected.

## Design
- `config/substack.json`: list of `{ name, slug, feed, focus }`.
- `scripts/substack-pull.mjs`: fetch each feed, convert each item's HTML to plain text, write
  `inbox/substack/<slug>/<YYYY-MM-DD>-<post-slug>.md` with frontmatter (author, title, url, date,
  paywalled, chars). Skip files that already exist. Print JSON list of new files. Pure parsing
  functions tested with `node --test`.
- Agent `substack-digest` (Claude Code, in the Omni agents folder linked as `.claude/agents`): reads new
  inbox files, writes one vault note per post under `AI vault/Trading/Sources/Substack/<Author>/`, then
  updates `<Author> Views.md`. Notes record calls with the author's horizon tags, data named, FX majors
  touched, short attributed quotes only.
- Index note `Substack Tracker.md`; author hub notes link to their Views note.
- Daily local scheduled Claude task runs pull + agent.

## Left to the builder
Note wording, feed parsing details, schedule hour (picked: 07:30 local, before Nathan's day).
