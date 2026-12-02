# Substack Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull tracked Substack authors' posts daily and keep attributed digests plus a rolling Views note per author in the brain vault.

**Architecture:** Node script reads RSS feeds into git-ignored `inbox/substack/`; a Claude agent turns new files into vault notes; a local scheduled task runs both daily.

**Tech Stack:** Node 24 (built-in fetch, node:test), no new dependencies; Claude Code agent markdown; scheduled-tasks MCP.

**Spec:** `docs/superpowers/specs/2026-12-02-substack-tracker-design.md`

## Global Constraints
- No author text committed: raw posts only under `inbox/` (already git-ignored).
- No new npm dependencies.
- Every view in a note attributed to its author; no bias formed by Claude.
- Vault root: `C:\Users\natha\Projects\Omni AI system\AI vault`.

## Review Focus
- Feed fetch fails for one author: other authors still pulled, failure reported, exit code non-zero only if all fail.
- Re-run same day: no duplicate files (existing filename skipped).
- HTML entities and `<br>`/`<p>` in content: readable paragraphs, entities decoded.
- Post with no `content:encoded` (description only): falls back to description, marked `paywalled: true`.
- Paid MMH post: `paywalled` true when text ends at the paywall marker or is under 2500 chars for an MMH daily.

---

### Task 1: Feed collector

**Files:**
- Create: `config/substack.json`, `scripts/substack-pull.mjs`, `scripts/substack-pull.test.mjs`
- Modify: `package.json` (scripts `substack`, `test:substack`)

**Interfaces:**
- Produces: `parseFeed(xml: string) -> Item[]` where `Item = { title, url, date (YYYY-MM-DD), slug, html, text, paywalled }`;
  `htmlToText(html: string) -> string`; CLI `node scripts/substack-pull.mjs [--since YYYY-MM-DD]` prints `{ new: [{author, file, title, date, paywalled}] , errors: [] }`.

- [ ] Test: `parseFeed` on a two-item fixture returns titles, ISO dates, slug from `/p/<slug>`, and `paywalled` true for item with `Keep reading with` / without content.
- [ ] Test: `htmlToText('<p>A &amp; B</p><p>C</p>')` equals `'A & B\n\nC'`.
- [ ] Implement, run `node --test scripts/substack-pull.test.mjs` - PASS.
- [ ] Run live: `node scripts/substack-pull.mjs` - files appear under `inbox/substack/`; second run prints `new: []`.
- [ ] Commit.

### Task 2: Digest agent + vault structure

**Files:**
- Create: `C:\Users\natha\Projects\Omni AI system\agents\...\substack-digest.md` (wherever `.claude/agents` links), vault `Trading/Sources/Substack/Substack Tracker.md`, `Alfie Kerswell.md` hub, `<Author> Views.md` x2.
- Modify: vault `Ozkar Meyssen.md`, `Trading Information Stack.md` (pointers).

- [ ] Agent spec: inputs = new inbox files; outputs = per-post note (frontmatter type source, tags substack/<author>; sections: In short, Calls (with horizon), Data named, Touches FX majors, Watch), then Views update.
- [ ] Commit agent in Omni repo only if it is a git repo the user tracks; trading repo commits nothing from vault.

### Task 3: Backfill + schedule + verify
- [ ] Run agent over all current inbox files (4 Ozkar, 20 MMH).
- [ ] `brain_search "Alfie USD"` and `brain_search "Ozkar Fed"` return the new notes.
- [ ] Create daily scheduled task 07:30 local.
