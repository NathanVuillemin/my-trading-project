# Analyst Views Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TradingView indicator that draws analyst views with live VALID / KILLED / EXPIRED status, fed from the daily Substack debrief.

**Architecture:** Generic Pine v6 script (`tradingview/analyst-views.pine`, public) whose views come from a text-area input. A Node helper turns the private `inbox/substack/chart-views.json` into that input text per pair; a browser snippet writes it into every chart of the pair's layout with `setInputValues`.

**Tech Stack:** Pine Script v6, Node (ESM, `node --test`), TradingView browser API.

**Spec:** `docs/superpowers/specs/2026-12-15-analyst-views-design.md`

## Global Constraints

- View line: `date | level | kill | expiry | note | watch | status`; `#` comments and blank lines ignored.
- Kill: `<price` daily close below, `>price` daily close above, `-` none; checked on confirmed daily closes after `date`.
- Expiry: after 22:00 UTC on the expiry date; empty expiry = date + 14 days.
- Author = text before the first `:` in note; Alfie blue `#2f81f7`, Ozkar orange `#f0883e`, others grey.
- All inputs `display = display.none`. No analyst text in the repo.

## Review Focus

- Malformed line (missing fields, non-number level): skipped, not a runtime error; table shows "bad line N".
- View dated in the future or before chart history: line still drawn from the first bar available.
- More than 12 views: first 12 used, table footer says how many were cut.
- Weekly chart: kill must still see every daily close (daily-context state, not weekly sampling).
- JSON entry without kill and without expiry: helper gives expiry date + 14 days.

---

### Task 1: Pine script

**Files:** Create `tradingview/analyst-views.pine`

- [x] Inputs: `views` (input.text_area), `showOld` (bool, true: draw killed/expired greyed), `showTable` (bool, true), `showRange` (bool, true: live 1y high/low), `rangeLen` (int 252).
- [x] `parse()` in a daily `request.security` context keeps `var int killedMask` (bit i set once daily `close[1]` after view date breaches kill i); chart side reads the mask.
- [x] On last bar: lines from view date (extend right), label "Author dd Mon · note · STATUS · exp dd Mon", dotted kill line for live views; table bottom left: author/date, level, status, kill/watch.
- [x] 1y range: `request.security(..., "D", ta.highest(high, rangeLen)[1])` / lowest, step lines labelled at last bar.
- [x] Compile: translate_light POST returns `success: true`, no errors.
- [x] Test cases on a chart: a kill already breached shows KILLED; an expiry in the past shows EXPIRED; a manual status shows that text; a bad line shows "bad line".

### Task 2: Views helper (TDD)

**Files:** Create `scripts/chart-views.mjs`, `scripts/chart-views.test.mjs`

**Interfaces:** `toViewText(entries: Entry[]) -> string`, `Entry = {date, level?, kill?, expiry?, author, note, watch?, status?}`; CLI `node scripts/chart-views.mjs <PAIR>` prints the text for that pair from `inbox/substack/chart-views.json`.

- [x] Tests: full entry renders the exact line; missing kill and expiry gives `-` and date + 14 days; `|` in note is replaced by `/`; unknown pair prints empty string.
- [x] Run `node --test scripts/chart-views.test.mjs`: fail, implement, pass.

### Task 3: Charts and data

- [x] Save script to the account; write current Alfie views for EURUSD and GBPUSD into `chart-views.json`.
- [x] Add Views to all four charts of EUR/USD (vOjRf0EL) and GBP/USD (Bs5ezGP7); fill inputs via snippet `tradingview/tv-sync-views.js`; delete the fixed lines (EUR 1.10 and 1.0722, GBP 1.2708 and 1.2815).
- [x] Reload both layouts: instances present, statuses right, screenshot.

### Task 4: Debrief hook and docs

- [x] Add the chart-views step to the substack-digest agent instructions (write/refresh entries per pair, mark event kills via `status`).
- [x] Guide doc, playbook §11, memory; commit public files; push.
