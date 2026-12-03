# Desk v2, stage 2 (Today) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the v2 Today page at `/desk/v2/#/today`, a one-screen morning summary with four parts: the overnight bar, my biases, pairs to look at and daily numbers. Also close the three Bias gaps parked from stage 1.

**Architecture:** Today has no pane layout (the spec's one exception). It reads data files only and saves nothing.
- All derivations live in pure, tested functions in `desk-app/src/lib/today.ts`.
- Live pair prices come from a typed port of v1's price path in `desk-app/src/lib/prices.ts`. That path is the `desk-live` reference closes plus Coinbase quotes.
- Components in `desk-app/src/today/` only lay out what those functions return.

There are no new data feeds. Every number comes from a file the nightly job or a local task already writes.

**Tech Stack:** as stage 1 (Vite 6, React 18, TS strict, react-router-dom 6 HashRouter, Vitest 3, pnpm 11.14.0).

**Spec:** `docs/superpowers/specs/2026-12-03-desk-v2-design.md` (section "Today", "Settled after the builder check").

## Global Constraints

- Every stage-1 global constraint holds (`docs/superpowers/plans/2026-12-03-desk-v2-stage1-shell-bias.md`, "Global Constraints").
- Every data box shows the date of its newest data. Stale data is never shown as current. A box whose source is
  missing shows "No data yet" and the rest of the page still renders.
- Today saves nothing. v1 Today (`render.hub`) keeps its daily-note form: v2 has no daily note, so no data is
  editable in both desks. v1 is unchanged in this stage.
- One rule for "holding": `linkStatus` in `desk-app/src/lib/links.ts`. No second rule.
- The desk never forms a view. "Pairs to look at" ranks Nathan's own scores only.
- First screen readable in a few seconds: the overnight bar is one line, and its detail opens on click.
- The old daily checklist (`DAILY_QUESTIONS`) is not ported.

## Rulings in this plan (Claude's calls, each with its cost if wrong)

- **Overnight releases come from `country-reads.json`.** A print counts as overnight when `released` falls on or after the last trading day. That file holds only the newest inflation, growth and labour print per economy. The spec's fuller feed of all releases with actual vs forecast comes from the local TradingView task and arrives with the Stress page in stage 4. If wrong: until then the bar undercounts minor releases.
- **The stress read uses existing data only**:
  - VIX/VIX3M from `correlations.json` `vol.term.vixOverVix3m`;
  - HY spread and its 4-week change from `drivers.json` `gold.hySpread.history`.
  - CCC spread and breadth need new feeds and come in stage 4. The word rule is in Task 2. If wrong: a coarser read until stage 4.
- **Planned trades in "Pairs to look at" are left out.** `trades.json` has no Planned state until stage 3. If wrong: none, the row appears in stage 3.
- **`/` opens Today**, not Bias, because the top bar puts Today first. If wrong: a one-line route change.
- **COT counts as fresh while `cotDate` is under 7 days old.** After that the line reads "COT due Fri", per the spec.

## Review Focus

1. **Weekend / Monday morning:** "last session" is Friday, so Friday's prints count as overnight on Monday. Test in Task 1.
2. **A currency with no bias:** the row shows "no bias yet", links to `/book/bias/<CCY>` and has no flag. Test in Task 2.
3. **A missing or failed data file** (news, positioning, drivers, live prices unreachable): its box shows "No data yet" or "prices not reachable", and every other box renders. Test in Task 4.
4. **Stale COT** (report over 7 days old): shows "COT due Fri", never old numbers. Test in Task 2.
5. **Phone width (360px):** boxes stack with no horizontal page scroll. Check in Task 6.

---

## File Structure

```
desk-app/src/
  lib/prices.ts (+ test)      v1 price path, typed: reference closes + Coinbase quotes, fxClosed, pair stats
  lib/today.ts  (+ test)      lastSession, overnight, biasRows, pairsToLook, cotLine, stressRead, pricedRows
  today/TodayPage.tsx (+ test) loads data, lays out the four parts
  today/OvernightBar.tsx       one line, click opens detail (releases + news brief today and week)
  today/MyBiases.tsx           one row per currency
  today/PairsToLook.tsx        widest gaps + this week's scorecard pairs
  today/DailyNumbers.tsx       prices, rates, VIX/VIX3M, priced per bank, gold, oil, COT, stress
  App.tsx                      /today route, / → /today
  bias/*                       stage-1 parked gaps (Task 5)
desk-app/test/fixtures/        + news.json, positioning.json (trimmed), drivers.json (trimmed), live.json (trimmed)
```

### Task 1: Live prices `lib/prices.ts` and `lastSession`

**Files:** Create `desk-app/src/lib/prices.ts`, `desk-app/src/lib/prices.test.ts`, fixture `test/fixtures/live.json`. Add `lastSession` to `desk-app/src/lib/today.ts` with its test.

**Interfaces:**
- Produces:
  - `type PairStat = { last: number; dayPct: number; wtdPct: number }`
  - `type Prices = { pairs: Record<string, PairStat>; refAsOf: string; quoteTime: number | null; closed: boolean; lastClose: string }`
  - `derivePrices(ref: RefFile, quotes: Record<string, number> | null, now: Date): Prices | null`. Returns null when there are fewer than 25 reference dates.
  - `fxClosed(now: Date): boolean`
  - `loadPrices(): Promise<Prices | null>`
  - `lastSession(now: Date): string`, the YYYY-MM-DD of the previous weekday. Monday gives Friday; Saturday and Sunday also give Friday.
- Port from v1 `dashboard/desk/assets/desk.js` 152–229:
  - `REF_URL`;
  - `QUOTES_URL`;
  - the GitHub-API copy when a token exists;
  - `data/live.json` on localhost;
  - newest `asOf` wins;
  - USD-per-unit conversion;
  - the `prev`/`wk` session logic;
  - the closed-market fallback.

  Drop what Today does not show: `m1Pct`, `typicalPct`, `x`, `hi20`/`lo20` and the currency averages. That keeps the port small; stage 3 adds them if Review needs them.

- [ ] Write the tests first:
  - `fxClosed` is true Sat 12:00 and Fri 18:00 New York time, and false Tue 10:00.
  - `derivePrices` on the fixture gives EURUSD `last` equal to `quotes.EUR / quotes.USD` when the market is open.
  - With `quotes = null`, `last` falls back to the newest reference close.
  - Fewer than 25 dates gives null.
  - `lastSession`: 2026-12-07 (Mon) gives `2026-12-04`, 2026-12-05 (Sat) gives `2026-12-04`, 2026-12-03 (Thu) gives `2026-12-02`.
- [ ] Run `pnpm --dir desk-app test prices today` and see it fail. Implement. Run again and see it pass.
- [ ] Commit `feat(desk-v2): live pair prices and last session`.

### Task 2: Today derivations `lib/today.ts`

**Files:** Modify `desk-app/src/lib/today.ts`, `desk-app/src/lib/today.test.ts`; fixtures `news.json`, `positioning.json`, `drivers.json` trimmed from `dashboard/desk/data/` (keep only fields read here).

**Interfaces** (all pure; `today`/`since` are YYYY-MM-DD):
- `overnight(reads: CountryReads | null, biases: Bias[], since: string): { rows: { ccy: string; kind: 'inflation'|'growth'|'labour'; print: Print; touchesBias: boolean }[]; touching: number }`
  - Takes prints with `released >= since`, newest first.
  - `touchesBias` means the currency has a currency bias whose latest entry is not neutral.
- `biasRows(biases: Bias[], checklist: Checklist | null, links: Link[], reads: CountryReads | null, today: string, since: string): { ccy: string; score: number | null; age: number | null; flag: 'not holding' | 'new data' | 'fine' | 'no bias' ; detail: string }[]`
  - Gives the 8 currencies in `CCYS` order.
  - Flag priority:
    1. `'no bias'` when the currency has no bias;
    2. `'not holding'` when any of its `checklist.links` gets `linkStatus` tone `'warn'`;
    3. `'new data'` when it has a print `released >= since`;
    4. otherwise `'fine'`.
  - `detail` names what raised the flag: the link's `labelT`–`labelD` pair, or the print series.
- `pairsToLook(biases: Bias[], scorecard: unknown): { pair: string; dir: 'LONG'|'SHORT'; gap: number; from: ('gap'|'scorecard')[] }[]`
  - Takes the top 3 of `pairSuggestions` by gap, merged with the scorecard's `pairs[]` (`{pair, dir, diff}`), deduped by pair, with `from` listing each source.
  - Sorted by gap, widest first.
- `cotLine(positioning: { cotDate?: string } | null, today: string): { fresh: true; date: string } | { fresh: false; text: 'COT due Fri' }`. Fresh when `ageDays(cotDate) < 7`.
- `stressRead(correlations: unknown, drivers: unknown): { ratio: { value: number; asOf: string } | null; hy: { value: number; chg4w: number; asOf: string } | null; word: 'stress spreading' | 'stress fading' | 'mixed' | 'no data yet' }`
  - `hy.chg4w` is the value minus the point 4 entries back in the weekly `history`, in percentage points.
  - Word rule, from Ozkar's course (backlog A2/A5):
    - spreading when `ratio >= 1` (VIX curve inverted) or `chg4w >= 0.5` (+50bp in a month);
    - fading when `ratio < 0.95` and `chg4w <= 0`;
    - mixed otherwise;
    - "no data yet" when both are null.
- `pricedRows(scorecard: unknown): { ccy: string; priced12m: number | null; weekChange: number | null }[]`. Takes the scorecard's `active` currencies from `currencies[c].priced12m` / `.weekChange`.

- [ ] Write the tests first, one per bullet above, plus the Review Focus items:
  - a currency with no bias gives the `'no bias'` row;
  - a stale COT gives `'COT due Fri'`;
  - a link with no data (`status` set) never raises `'not holding'`;
  - `stressRead` returns `ratio 1.0, chg4w 0` as spreading, `0.9, -0.1` as fading, `0.97, 0.2` as mixed.
- [ ] Run the tests and see them fail. Implement. Run them and see them pass.
- [ ] Commit `feat(desk-v2): Today derivations`.

### Task 3: Overnight bar and My biases

**Files:** Create `desk-app/src/today/OvernightBar.tsx`, `desk-app/src/today/MyBiases.tsx`, `desk-app/src/today/today.test.tsx`; styles in `desk-app/src/theme.css`.

**Interfaces:** Consumes `overnight`, `biasRows` (Task 2) and `news.json` (`brief {date, summary[], watch[], sources[]}`, `week {weekOf, happened[], ahead[], sources[]}`).

- OvernightBar:
  - Shows one line: `N releases since <weekday>, M touch my biases · News brief`.
  - The line is a button. Click opens the detail below it:
    - each release as series, period, actual vs consensus (previous in muted text), and the currency, with a chip when it touches a bias;
    - then the news brief, today and week, with the same lists and the "old" pill rule as v1 `desk.js` 443–446.
  - The date shown is `country-reads.updated` and the brief date.
- MyBiases:
  - One row per currency: code, signed score (bull/bear colour), age (amber when over 7 days, as on Bias), and the flag.
  - The `not holding` flag is amber with its `detail` as text. `new data` is accent. `fine` is muted. `no bias` reads "no bias yet".
  - Each row links to `/book/bias/<CCY>`.
- [ ] Tests (Testing Library):
  - the collapsed bar shows the counts;
  - a click shows a release row and the brief summary;
  - MyBiases renders 8 rows;
  - the USD row links to `#/book/bias/USD`.
- [ ] Commit `feat(desk-v2): Today overnight bar and my biases`.

### Task 4: Pairs to look at, Daily numbers, Today page and route

**Files:** Create `desk-app/src/today/PairsToLook.tsx`, `desk-app/src/today/DailyNumbers.tsx`, `desk-app/src/today/TodayPage.tsx`, `desk-app/src/today/TodayPage.test.tsx`. Modify `desk-app/src/App.tsx`, `desk-app/src/App.test.tsx`.

**Interfaces:** Consumes Tasks 1–3 and `useData`.
- `TodayPage` calls `useData(['biases','bias-checklist','correlations','country-reads','scorecard-index','news','positioning','drivers'], ['news','positioning','drivers','country-reads'])`.
- It finds this week's scorecard with `currentMonday`. That function is private in `bias/BiasPage.tsx` 33–36; move it to `lib/week.ts`, export it, and use it from both pages.
- It calls `loadPrices()` on mount and every 60 s.
- PairsToLook: one row per pair with the pair, LONG/SHORT pill, `gap +N` and where it comes from ("score gap", "this week's scorecard"), plus live `last` and `dayPct` when prices load. Each row links to `/book/bias/<PAIR>`.
- DailyNumbers is a compact grid. Each cell has its own as-of date:
  - Nathan's pair prices: the pairs from PairsToLook, from `prices.ts`.
  - DXY: `correlations` link `dxy-us2y` `lastT`.
  - US 2Y and 10Y: `correlations.rates.nominal.y2/.y10` `value` and `chg21bp`.
  - VIX and VIX/VIX3M: `vol.gauges[key=vix]`, `vol.term.vixOverVix3m`.
  - Gold: `gold-dxy` `lastT`.
  - Oil: `usdcad-wti` `lastD`.
  - Priced per bank: `pricedRows`; null shows "not filled", linking to v1 `../scorecard.html`.
  - COT: `cotLine`. Fresh shows "COT <date>" linking to v1 `../positioning.html`; otherwise "COT due Fri".
  - Stress: `stressRead` word plus ratio and HY; the click goes to `/markets/stress`.
- Routes: `/today` renders `TodayPage` inside `Shell` (no left nav items). `/` redirects to `/today`.
- [ ] Tests:
  - the page renders all four parts from fixtures;
  - with `news`, `positioning` and `drivers` missing (mocked 404), the page still renders and those boxes show "No data yet";
  - with prices null, the pair rows show "prices not reachable";
  - `/` lands on Today.
- [ ] Commit `feat(desk-v2): Today page`.

### Task 5: Bias gaps parked from stage 1

**Files:** Modify `desk-app/src/bias/BiasPage.tsx`, `desk-app/src/bias/PairView.tsx`, `desk-app/src/bias/BiasView.tsx` and their tests.

- A currency with no bias opens straight onto the form, showing its checklist beside each section (spec: "A currency with no bias opens straight onto the checklist").
- Pair view shows the "This week" strip for both currencies: `weekStrip` for base and quote, stacked.
- Checklist mode shows each step's title and question only. Add, per step, its `ask`, its `where` list, and this currency's items from `checklist.currencies[<CCY>][<step key>]` (`bias-checklist.json`).
- [ ] Tests:
  - opening `/book/bias/NZD` with no NZD bias shows the form and the first checklist item;
  - a pair shows two week lines;
  - USD checklist mode shows the first `currencies.USD.economy` item.
- [ ] Commit `feat(desk-v2): bias opens on checklist, week strip on pairs`.

### Task 6: End-to-end check, docs, ask before deploy

- [ ] Run `pnpm --dir desk-app test` and `pnpm --dir desk-app build`. Both pass.
- [ ] Run the local server (`node scripts/serve-desk.mjs`, port 8787) and open `/desk/v2/?store=local#/today`:
  - all four parts render with real data;
  - the overnight detail opens;
  - a bias row opens Bias;
  - at 360px there is no horizontal scroll;
  - the console is clean.
- [ ] Update `STATUS.md` (top note), `dashboard/desk/README.md` (Today row) and memory `cockpit-architecture.md`.
- [ ] Commit `docs: desk v2 stage 2 (Today)`.
- [ ] **Stop and ask Nathan** before merging to main, pushing and running the workflow.

## Later
- Stage 3: Trades (Planned state), Kill Switches, Key Levels, Ideas, Review, Scorecard. Planned trades join Pairs to look at.
- Stage 4: Markets and Knowledge, including the Stress page and its new feeds (CCC, breadth, VIX3M history, full overnight releases from the local TradingView task).
- Stage 5: switch-over.
