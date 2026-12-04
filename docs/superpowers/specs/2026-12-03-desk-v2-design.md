> **Note 2026-12-03:** Nathan chose to build these features into the current desk (approach B) instead of a new
> app. Desk v2 (`desk-app/`, `/desk/v2/`) was removed; last v2 commit 9bfb32f. Plan:
> `docs/superpowers/plans/2026-12-03-desk-v1-bias-today.md`. The rest of this spec still binds for behaviour.

# Trading Desk version 2: design

Status: draft for Nathan's approval, 2026-12-03. Mockups: `2026-12-03-desk-redesign-examples.html` in this folder
(published as the "Desk redesign examples" artifact; "Your desk, version 2" at the top is the agreed shape).

## Intent

Nathan uses the desk mostly to build and update his bias on the eight FX currencies, every day. Today's Bias page
shows each currency's full write-up at once: too much reading and writing on one screen. He wants to pick a
currency, see and write everything about it in one place, and see beside it the markets that usually move with it
(for USD: the dollar index, the 2Y, gold...) and whether those links still hold. This is the start of a full
redesign: he expects to keep changing the desk, so the code must be easy to extend with more complex screens.

Who uses it: Nathan daily (desktop first, phone sometimes). Ozkar has the link for viewing only.

How Nathan works (his words, paraphrased): he gathers data in the Markets Desk, Market Context and TradingView,
then writes it into the desk. Once his biases are written, the daily job is updating them as new data comes out and
checking that the correlations still move the right way.

## Goals

1. One layout everywhere: **sections across the top, the section's pages down the left, three panes**
   (left = list, middle = the opened item, right = the evidence for it). Today is the one exception.
2. Bias page: pick a currency, read it in short form (one line per section, click to open), write it in the same
   pane, with the checklist of what data to put in beside each section.
3. Right pane on Bias: the markets linked to that currency, each with its price, its usual relationship and
   whether it is holding now (from the desk's nightly correlation set).
4. My Book pages stay separate pages, but **data is written once and shows wherever it applies**.
5. A real trade journal with a Planned state.
6. Today: a one-screen morning summary.
7. Clean code built to grow: a component framework, typed data, tests.

## Non-goals

- No new data sources beyond those named below. Markets content stays what it is today, moved into the new layout.
- No change to how Ozkar views it (still view-only, same link).
- No trading advice: the desk shows Nathan's views and data, never a call of its own (Trading Routine Backbone,
  principle 5). "Pairs to look at" ranks Nathan's own scores; it does not form a view.

## Anti-goals (would make it a failure even if it works)

- A morning where the desk Nathan relies on is broken or half-migrated.
- Typing the same thing twice in two places (the reason Countries "My read" goes).
- A screen as dense as today's Bias page: the first screen of any page must be readable in a few seconds.
- Any number shown without its date, or stale data shown as current (the desk's existing rule: every data box
  shows the date of its newest data).

## Constraints

- Hosted on GitHub Pages from `dashboard/`, deployed by the "Daily desk" workflow (`.github/workflows/whale-flow.yml`),
  triggered 4x a day by cron-job.org plus a GitHub cron backup.
- Saving goes through the GitHub contents API with a token held in the browser (see `ghUpdate` in
  `dashboard/desk/assets/desk.js`). Local test mode `?store=local` must keep working in v2.
- The repo is public: no personal data (holdings, capital) in it. Account size is not stored; risk is a %.
- The TradingView MCP is reachable only from a Claude session on Nathan's PC, never from the GitHub job. Anything
  sourced from it is written by a local scheduled task that commits a JSON file.
- Dark palette only (Nathan). Start from the current desk's tokens (`dashboard/desk/assets/desk.css` `:root`).

## Approaches considered

- **A. Version 2 beside the current desk, then switch.** New desk at `/desk/v2/`; the current desk keeps working
  until v2 covers everything, then v2 takes over `/desk/`. Ozkar's link never breaks.
- **B. Rebuild the current desk in place.** No second copy, but every step lands on the live desk mid-redesign.
- **C. Rewrite in a component framework.** Cleanest long term, easiest to add complex screens; costs a build step.

**Picked: A using C's method** (Nathan): v2 is a new framework app built beside the current desk. When Nathan is
happy with it, it replaces the current desk.

## Decisions

### Navigation and layout
- Top bar: **Today · My Book · Markets · Knowledge**, in that order (My Book next to Today: it is where he works).
- Left: the section's pages. The page you are on opens out to show its items (Bias shows the currencies with their
  scores, then pairs, then other markets).
- Middle: the opened item. Right: the evidence for it.
- On a phone the left list becomes a strip that scrolls sideways; panes stack.
- **Rule for what goes where:** My Book = what Nathan writes. Markets = data he looks at. Knowledge = what he is
  learning.

### Pages per section
| Section | Pages (left list, in order) |
|---|---|
| Today | one summary screen |
| My Book | Bias, Trades, Kill Switches, Key Levels, Ideas, Review, Scorecard |
| Markets | Regime, Drivers, Stress (new: VIX, credit, breadth), Positioning, Countries, Holdings |
| Knowledge | Playbook, Technical Setup |

### Bias
- Left: the 8 currencies (score -5..+5, signed conviction, as now), then confirmed pairs, then equities and
  commodities.
- Middle, reading: header (direction, conviction, timeframe, written date and age, amber when over a week old);
  each section as one summary line that opens to the full text; Watch line; buttons Update, Checklist, History.
- Middle, writing: Update opens the form in the same pane; each section shows its checklist item ("what data to put
  in", from `data/bias-checklist.json`) beside it. A currency with no bias opens straight onto the checklist.
- A thin **"This week"** strip under the view: this week's Scorecard line for that currency (or both currencies for
  a pair) and the if/thens dated this week. Click jumps to the Scorecard.
- Right: **Markets that test this view**, from `data/correlations.json` links for that currency (25 links today):
  name, price, change, a meter of the last 20 days' correlation against its usual band, and a status:
  *holding*, *stronger than usual* (outside the band in the usual direction) or *not holding now* (outside the band
  the other way, amber). Below it, **this economy's latest prints** (from the Countries data).
- Pair view: picking a pair shows both currencies' views side by side, plus the pair's legs drift warning (exists
  today in `pairDrift`).

### Scorecard
- Stays its own page in My Book. Its weekly view line now comes from the Bias Economy section (replacing Countries
  "My read").
- Its if/then list for a week **automatically includes** every key level, kill switch and planned trade dated in
  that week, for the pairs in play, next to the events written on the Scorecard itself.

### Links across My Book
- Bias, Key Levels, Kill Switches, Ideas, Trades and Scorecard stay separate pages, each readable on its own.
- Links are picked once (dropdowns, as today: `biasId`, `ideaId`, level ids) and shown everywhere they apply.
- Each item's right pane lists what uses it ("used by: USD bias, week of 7 Dec scorecard, idea X").

### Trades (journal)
- Lifecycle: **Planned → Open → Closed**, plus **Skipped / Expired** for a plan that never fills.
- Planned: instrument, direction, reason (Nathan's words), linked bias (snapshot of the view at that moment, as
  `biasDirection`/`biasDate` today), linked key level(s), kill switch, idea, setup type, planned entry, stop,
  target, risk % of account, session (Asia / London / NY), chart link.
- Confirm filled (Nathan does this by hand): actual entry price and time. R uses the actual entry.
- While open: dated management notes (stop moved, partials).
- Closed: exit price and time, result in R (worked out, never typed), followed my plan yes/no, what went right,
  what I'd change, tag (mistake type or "good loss"), after-chart link.
- Planned trades appear in that week's Scorecard if/then and on Today with their distance to entry.
- Review: results by setup, session, with/against bias, plan followed or not; skipped setups kept.

### Today
- **Overnight bar** (one line): releases since the last session, how many touch Nathan's biases, link to the news
  brief. Click opens the detail: each release with actual vs forecast and the bias it touches; the news brief
  (today + week, as now) lives inside it.
- **My biases**: one row per currency: score, age, one flag (a linked market not holding / new data today / fine).
- **Pairs to look at**: widest score gaps, this week's Scorecard pairs, planned trades with distance to entry.
- **Daily numbers**: Nathan's pairs' prices, DXY, US 2Y and 10Y, VIX/VIX3M, what is priced for each central bank,
  gold, oil; **COT positioning only while the report is under a week old** (otherwise "COT due Fri"); a compact
  **stress read** (VIX/VIX3M, HY spread, CCC spread, breadth: "stress spreading / fading"), click opens Markets →
  Stress.
- The old daily checklist (`DAILY_QUESTIONS`) is removed.

### Countries
- Data only: each country's stats, releases and central bank. The "My read" box is removed.
- Stays in Markets. Existing "My read" texts (`data/views.json`) are kept and shown in that currency's bias history.

### Markets → Stress (new page)
From Ozkar's mini course (backlog items A1-A7 in `mmh-ideas-backlog.md`): VIX with zones and rule of 16,
VIX/VIX3M ratio, VVIX, MOVE, realised 20-day vs VIX, HY/CCC/IG spreads with 1-month change and "CCC faster than
HY" flag, HYG/IEF, % of S&P above 20/50/200-day, equal weight vs S&P, small caps vs S&P, and the four-regime read.

### Data sources for the new items
- Nightly job (cloud): VIX, VIX3M, VVIX, MOVE, HYG, IEF, RSP, SPY, IWM from Yahoo; HY, CCC, IG spreads from FRED
  (BAMLH0A0HYM2, BAMLH0A3HYC, BAMLC0A0CM).
- Local morning task (TradingView MCP, extends the existing `desk-news-brief` task): overnight releases with actual
  and forecast, and breadth (INDEX:S5TW/S5FI/S5TH), written to a JSON file and committed.

### Look
- Dark only, the current desk's palette and the mockup's components. Green/red only for direction, amber only for
  "look at this". Every data box keeps its newest-data date.

## Build approach (decided)
- A new app in its own folder (e.g. `desk-app/`), built into `dashboard/desk/v2/` by the Daily desk workflow before
  the Pages deploy step. Build output is not committed.
- Stack: Vite + React + TypeScript, hash routing (GitHub Pages has no server routes), plain CSS with design tokens,
  Vitest for tests. No UI kit. *(Claude's call: Nathan asked for clean, long-term code; this is the smallest
  standard stack that gives it.)*
- Shared logic (saving to GitHub, local test mode, prices, dates, scoring) is ported once into typed modules with
  tests, not copied loosely.
- Order: app shell + navigation + Bias first, then Today, then the other My Book pages, then Markets and Knowledge.
  Each stage is usable on its own at `/desk/v2/`.
- Switch-over when Nathan says so: v2 moves to `/desk/`, the old desk moves to `/desk/v1/` for a while.

## Saving while both desks run (Nathan, 2026-12-03)
- **Save in v2 only.** Both desks read the same data files. When a v2 page ships, the matching v1 page becomes
  read-only, with a note linking to its v2 page. No page is ever editable in both desks at once, so v1 can never
  overwrite fields v2 added.
- v2 schema changes stay additive (new fields only, nothing renamed or removed) so v1's read-only pages still
  render until the switch.
- At switch-over there is no data to move: v2 takes over `/desk/`.

## Settled after the builder check (Claude's calls unless marked)
- **Bias sections** are the existing ones, unchanged: Economy (Growth, Labour, Inflation, Other), Central bank,
  Priced, Drivers, Positioning, plus Also and Watch (`BIAS_SECTIONS`, `ECON_PARTS`, `bias-checklist.json`). The
  mockup's labels were illustrative.
- **Summary lines are derived, not typed**: the first sentence of each section (cut at about 140 characters). No
  extra writing for Nathan, no schema change, existing biases need no migration.
- **Scorecard view line** = the Bias Economy section's summary lines (Growth, Labour, Inflation), joined.
- **Which correlation links a currency shows**: its own `group` links in `correlations.json`, plus for USD the gold
  links (gold-dxy, gold-real10y). Kept as a small per-currency list in `bias-checklist.json` so it can be edited
  without code.
- **Prices for linked markets and daily numbers**: the nightly correlations job already pulls every series it
  correlates; it also writes each series' latest value, change and date into `correlations.json`. Pair prices keep
  the current live path. Anything only TradingView has (breadth, overnight releases) comes from the local task.
- **One rule for "holding"**, shared by Bias, Today and Drivers: the existing `state` (in / out, with hysteresis)
  and `breaking` / `wrongWay` flags in `correlations.json`. Words: in = holding; in and breaking = breaking now;
  out = not holding now (amber). No second rule.
- **Kill switches in a week's if/then**: armed kill switches (not fired) whose currency is in one of that week's
  scorecard pairs. Levels by `catalystDate`; planned trades by their planned week.
- Build output is not committed; a failed v2 build must not block deploying the current desk.

## Left to the builder
- Folder name, component breakdown, state management, chart drawing (inline SVG is fine), test depth per module.
- Exact wording of labels and empty states, in the desk's existing plain style.
- How the workflow installs and builds the app (pnpm is already used in the repo).
