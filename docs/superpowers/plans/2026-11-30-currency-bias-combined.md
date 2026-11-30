# Currency biases and combined pairs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Bias page holds one bias per major currency (conviction 1-5, data points to watch), ranks them -5..+5 and
turns wide gaps into pair biases Nathan confirms.
**Architecture:** All in `render.bias` in `dashboard/desk/assets/desk.js` plus small helpers next to it; data stays in
`data/biases.json` through `ghUpdate`. Styles in `assets/desk.css`.
**Tech Stack:** vanilla JS, static pages, GitHub contents API.
**Spec:** `docs/superpowers/specs/2026-11-30-currency-bias-combined-design.md`

## Global Constraints
- Majors = `CCYS`; market quoting = `PAIR_ORDER` (earlier one is base); colours `var(--bull)` / `var(--bear)`.
- Conviction 1-5 on every bias. Score = +c bullish, -c bearish, 0 neutral. Suggest when |gap| >= 4.
  Pair conviction = min(5, round(gap / 2)).
- Every typed value escaped with `esc`. Trades form keeps `BIAS_GROUPS` (pair / equity / commodity).

## Review Focus
- Currency with no bias: scores 0, listed as "+ write", still ranked (neutral).
- Old string convictions (low/medium/high) read as 2/3/4 so nothing breaks.
- Confirming a pair that already has a typed pair bias updates that bias (upsert by instrument), no duplicate.
- Pair confirmed, then a currency bias updated later: "currency view changed since" flag.
- Scores now point the other way from a confirmed pair: "currencies now say <dir>" flag.

No unit-test harness for `desk.js`; verify in the local preview with `?store=local`.

### Task 1: Helpers
- [ ] `convNum(c) -> 1..5` (numbers pass, low/medium/high = 2/3/4, else 3); `ccyScore(bias) -> -5..5`;
  `pairOf(a, b) -> { pair, base, quote }` in market quoting; `pairSuggestions(biases) -> [{ pair, gap, dir }]`.

### Task 2: Currency biases
- [ ] Form: group select gains Currency; for currency the instrument is a select of `CCYS`. Conviction select 1-5.
  New "Data points to watch" textarea (`watch`). Entry saves `conviction` as a number and `watch`.
- [ ] Currencies panel lists all 8 majors; unwritten ones show "+ write" (opens the form preset to that currency).
- [ ] Rows show "conviction n/5" and the watch text.

### Task 3: Ranking and combined pairs
- [ ] Strength panel: SVG bars -5..+5 per currency, strongest first.
- [ ] Combined pairs panel: suggestions with Confirm (saves pair bias with `legs`), then confirmed pair biases with
  the drift flags. Typed pair biases (group pair) show here too.

### Task 4: Verify, docs, commit
- [ ] Run the Review Focus cases in local test mode; README rows; commit; push and deploy on Nathan's word.
