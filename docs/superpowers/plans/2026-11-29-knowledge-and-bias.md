# Knowledge section and Bias page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add a Knowledge nav section (Playbook, Technical Setup) and a Bias page in My Book.
**Architecture:** `SECTIONS`/`PAGES` in `dashboard/desk/assets/desk.js` drive the nav; new `render.bias` saves to
`data/biases.json` via `ghUpdate`. New shell `dashboard/desk/bias.html`.
**Tech Stack:** vanilla JS, static pages, GitHub contents API.
**Spec:** `docs/superpowers/specs/2026-11-29-knowledge-and-bias-design.md`

## Global Constraints
- No dependencies; follow the Ideas page pattern (form panel, `save(change, label)`, local test mode).
- Every typed value escaped with `esc`.

## Review Focus
- No `biases.json` yet: page renders empty groups, first save creates the file.
- Same instrument added twice (any case, e.g. `eurusd`): edits the existing entry, no duplicate.
- Same-day re-save replaces today's history entry; a later day adds one.
- Empty reasoning or instrument: refused, nothing saved.
- Nav: a Knowledge page highlights Knowledge and opens its row.

No unit-test harness for `desk.js`; verify in the local preview with `?store=local`.

### Task 1: Knowledge section
- [ ] `SECTIONS` gains `{ id: 'knowledge', label: 'Knowledge' }`; Playbook and Technical Setup get `section: 'knowledge'`;
  add `{ id: 'bias', href: 'bias.html', label: 'Bias', section: 'book' }` after Ideas. Update the comment above.
- [ ] Verify: Playbook page shows Knowledge active with its row.

### Task 2: Bias page
- [ ] `bias.html` shell (copy of `ideas.html`, `data-page="bias"`, title "Bias").
- [ ] `render.bias`: three panels (Currency pairs, Equities, Commodities); each row: instrument, direction pill
  (bull/bear/flat), conviction · timeframe, age badge (warn when > 7 days), text, Edit, "earlier" details.
  Form: instrument, group, direction, conviction, timeframe, reasoning. Save upserts by uppercase instrument.
- [ ] Verify the Review Focus cases in local test mode.

### Task 3: Docs, commit
- [ ] README pages table and data table; commit and push.
