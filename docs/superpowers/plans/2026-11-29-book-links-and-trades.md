# My Book links and trade log — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Link kill switches, key levels and trades to biases and ideas, add a Trades page, and show trade results on Review.

**Architecture:** Pure maths (R, stats, link counts) lives in a new classic script `dashboard/desk/assets/book-math.js` that sets browser globals and also exports for Node tests. Page code stays in `desk.js` renderers, saved through the existing `ghUpdate`/`loadLive` store, one JSON file per page.

**Tech Stack:** Vanilla JS static site, `node --test` for the helpers.

**Spec:** `docs/superpowers/specs/2026-11-29-book-links-and-trades-design.md`

## Global Constraints
- No change to Markets pages, Scorecard fields/scoring, Countries, Today's pair cards.
- Results in R only; R computed, never stored. Zero risk shows "—".
- Existing data files load unchanged; missing `biasId`/`ideaId` means "not linked".
- Local test mode (`sessionStorage['desk.store'] = 'local'`) keeps working.
- My Book nav order: Scorecard · Bias · Trades · Kill Switches · Key Levels · Review · Ideas.

## Review Focus
1. A link to a deleted bias or idea: page loads, shows "(deleted bias)" / "(deleted idea)".
2. A trade with entry equal to stop: R "—", excluded from stats averages, no NaN anywhere.
3. Open trade on an instrument with no desk price (equity, commodity, unknown pair): live R "—".
4. Kill switch left without currency and linked to an FX bias: saved with the base currency, still on Today.
5. Empty `trades.json` / missing file: Trades and Review render empty states, no error.

---

### Task 1: Book maths helpers

**Files:**
- Create: `dashboard/desk/assets/book-math.js`
- Create: `scripts/lib/book-math.test.mjs` (picked up by `npm run test:corr`)
- Modify: every `dashboard/desk/*.html`: add `<script src="assets/book-math.js" defer></script>` before the `desk.js` tag.

**Interfaces — Produces (globals in the browser, `module.exports` in Node):**
- `tradeR(t) -> { risk: number|null, resultR: number|null, plannedR: number|null }`: long R = (exit−entry)/|entry−stop|, short = (entry−exit)/risk; plannedR uses `target`; null when risk is 0 or a field is missing.
- `isOpen(t) -> boolean`: no `closed` and no `exit`.
- `liveR(t, last) -> number|null`: same formula with `last` as exit.
- `againstBias(t) -> boolean`: long with `biasDirection === 'bearish'` or short with `'bullish'`.
- `tradeStats(trades) -> { closed, wins, winRate, totalR, avgR, best, worst, byMonth: [{ month, n, totalR, avgR }], byBias: [{ biasId, instrument, direction, n, totalR, avgR }] }`: closed trades with a non-null resultR only; win = resultR > 0; month = `closed.slice(0,7)`, newest first; byBias keyed by `biasId + biasDirection`, trades without biasId under biasId null.
- `linkCounts(field, id, { killSwitches, levels, trades }) -> { ks, lv, tr }`: count items whose `[field] === id`.

- [ ] Write tests: `tradeR` long win (entry 1, stop 0.9, exit 1.2 → 2), short (entry 150, stop 151, exit 147 → 3), zero risk → nulls; `isOpen`; `liveR`; `againstBias`; `tradeStats` on 2 closed (+2, −1) and 1 open → closed 2, wins 1, winRate 50, totalR 1, avgR 0.5, best 2, worst −1, byMonth/byBias rows; zero-risk closed trade excluded; `linkCounts`.
- [ ] Run `npm run test:corr`: new tests fail (module missing).
- [ ] Implement `book-math.js` (UMD-lite: `const BookMath = {...}; if (typeof module !== 'undefined') module.exports = BookMath; else Object.assign(window, BookMath);`).
- [ ] Run `npm run test:corr`: all pass.
- [ ] Commit.

### Task 2: Trades page

**Files:** Create `dashboard/desk/trades.html` (copy of `ideas.html` shell, `data-page="trades"`); modify `desk.js` PAGES (add Trades, reorder My Book), add `render.trades`.

**Interfaces — Consumes:** Task 1 helpers; `loadLive('biases'|'ideas'|'trades', true)`, `ghUpdate('trades', fn, msg)`, `loadPrices()`/`prices.pairs[instrument].last`.
**Produces:** `trades.json` `{ trades: [{ id, instrument, group, direction, biasId, ideaId, biasDirection, biasDate, opened, entry, stop, target, closed, exit, notes, chart }] }`; URL filters `?bias=<id>`, `?idea=<id>`.

- [ ] Form: bias select (blank allowed) fills instrument, group, default direction (bullish→long, bearish→short); idea select; snapshot `biasDirection`/`biasDate` from bias `history[0]` on create only.
- [ ] List: open first then closed, newest first; result R coloured; open FX trades live R; "against bias" pill; bias/idea names linked or "(deleted …)".
- [ ] Verify in local test mode: add, edit, delete, reload persists.
- [ ] Commit.

### Task 3: Kill switch and level links

**Files:** `desk.js` `render.killswitches`, `render.levels`.

- [ ] Both forms gain "For bias" / "For idea" selects; rows show linked names; filters `?bias=`, `?idea=` (AND with `?ccy=`).
- [ ] Kill switch currency gains blank option; on save, blank + FX-pair bias → base currency (`instrument.slice(0,3)` when instrument is in `ALL_PAIRS`).
- [ ] Levels instrument: input with datalist of `ALL_PAIRS` + bias instruments; distance only where a price exists.
- [ ] Verify: linked kill switch shows on Today's pair card; filtered pages show only linked items.
- [ ] Commit.

### Task 4: Bias and Ideas rows

**Files:** `desk.js` `render.bias`, `render.ideas`.

- [ ] Each row: "n kill switches · n levels · n trades" (via `linkCounts`) linking to filtered pages; Bias rows also show open trades' live R.
- [ ] Bias page hint: this week's confirmed scorecard pairs (`scorecard-index` week = `scMonday()`) with no bias, each "+ Add bias" pre-filled.
- [ ] Delete confirm names how many linked items and that re-adding will not re-attach them.
- [ ] Verify and commit.

### Task 5: Review trades section

**Files:** `desk.js` `render.review`.

- [ ] Above scorecard grading: stat tiles from `tradeStats`; tables by month and by bias (instrument + direction); open trades with live R. Empty state when no trades.
- [ ] Verify: 2 closed (+2, −1) and 1 open → 2 closed, 1 win, 50%, +1.0R total, +0.5R average.
- [ ] Commit.

### Task 6: End-to-end check and publish
- [ ] Spec's verification list in local test mode; console clean on every My Book page; existing pages unchanged.
- [ ] Clear local test data, push to main.
