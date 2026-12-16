# Bonds & Credit (Tier 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Bonds & Credit" desk page (risk-off checks, credit, borrowing rate, global 10Y board) plus a Today line, fed by a CI snapshot from free sources and a twice-daily TradingView snapshot from a local Claude task.

**Architecture:** All math in one UMD file `dashboard/desk/assets/bonds-logic.js` (browser globals + Node `require`), like `desk-logic.js`. `scripts/desk-bonds.mjs` writes `data/bonds.json` (free sources, close history) or, with `--tv <dir>`, `data/bonds-tv.json` (TradingView latest values). The page merges the two per series (newer wins) and computes everything with `bonds-logic.js`.

**Tech Stack:** Node 24 ESM scripts, `node:test`, plain browser JS (no build), GitHub Actions, Claude scheduled task + TradingView MCP.

**Spec:** `docs/superpowers/specs/2026-12-16-bonds-credit-design.md`

## Global Constraints

- Repo: `C:\Users\natha\Projects\Trading System` only. Never edit the OneDrive copy.
- No bias or trade wording on the page; it states moves and how Alfie's checks score.
- Every number shows source and as-of on the page, visibly (not tooltip only).
- From TradingView commit only latest values, their changes, and the accumulated IT-DE / FR-DE series. No TradingView OHLCV history in the repo.
- ICE OAS series always labelled "ICE via FRED, <date>".
- Stale: daily series amber when more than 1 business day old, ICE OAS more than 2; absent from both snapshots = "no data" + last good date.
- Units: yields and OAS stored in percent as published; all changes and gaps shown in bp (x100); ETF/VIX/ES moves in % (VIX in points).
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Mixed dates: a gap whose legs have different as-of dates (IT live today, DE yesterday) must show both dates. Test in Task 1 (`gap` returns both dates).
2. Weekend / holiday run: CI on Monday morning with Friday the last close; 1-day move must be Friday vs Thursday, not zero. Test in Task 1 (`dayMove` uses the last two distinct dates).
3. One source dead: Bundesbank down, TV has DE10Y; or both dead. Board row must show "no data" with last good date, others unaffected. Test in Task 1 (`mergeSeries` with a missing key) and Task 3 (collector keeps going when one fetch throws).
4. TV snapshot older than CI (PC asleep for 2 days): CI values win, TV-only series (FR, IT, NZ, CH) flagged stale. Test in Task 1 (`mergeSeries` prefers newer CI).
5. Too little history (fresh series, under 61 closes): typical move null, check counts as "no data" and the score says "3 of 3 checks" rather than scoring a missing check as a fail. Test in Task 1.

---

### Task 1: `bonds-logic.js` — pure math

**Files:**
- Create: `dashboard/desk/assets/bonds-logic.js` (UMD, same wrapper as `desk-logic.js`: `module.exports` in Node, `Object.assign(window, BondsLogic)` in browser)
- Test: `scripts/lib/bonds-logic.test.mjs` (runs under `npm run test:corr`)

**Interfaces (Produces):** series are arrays of `[date 'YYYY-MM-DD', value]`, oldest first.
- `RULES = { typicalWindow: 60, hyFlagBp: 50, hyFlagDays: 21, cccMultiple: 2, staleDays: 1, staleDaysOas: 2, splitResidualBp: 2 }`
- `KEYS` — object of series keys to `{ label, unit: 'yield'|'oas'|'price'|'points', group: 'credit'|'oas'|'us'|'global'|'equity' }` for: HYG JNK LQD BKLN IEF VIX ES US2Y US10Y REAL10Y BE10Y HY CCC BBB IG DE10Y GB10Y JP10Y JP30Y CA10Y AU10Y NZ10Y CH10Y FR10Y IT10Y DE2Y GB2Y JP2Y CA2Y AU2Y
- `move(a, b, unit) -> number` — bp for yield/oas `(b-a)*100`, % for price `(b/a-1)*100`, points for points.
- `dayMove(series, unit) -> { value, from, to } | null` — last vs previous distinct date.
- `changeOver(series, n, unit) -> number|null` — last vs n sessions back.
- `typicalMove(series, unit, window = RULES.typicalWindow) -> number|null` — sd of daily moves over the `window` sessions before the last 5; null under `window + 6` points.
- `ratioSeries(a, b) -> series`, `diffSeries(a, b) -> series`, `sumSeries(a, b) -> series` — on shared dates.
- `percentile(series, n = 260) -> number|null` — rank of last value within last n, 0-100.
- `riskChecks(m) -> { day: Check, week: Check }` where `m` is the merged map (Task 1 `mergeSeries` output, using `.closes`), `Check = { score, of, items: [{ key: 'treasuries'|'curve'|'vix'|'credit', pass: true|false|null, value, typical }], verdict }`. Verdict: 0-1 `calm`, 2 `rotation / in between`, 3 `scare`, 4 `genuine risk-off`; when `of < 4`, verdict computed on passes only and the UI shows "of N".
- `creditVsEquity(m) -> { word, es5d, credit5d }` — words exactly: `stocks down, credit holding: positioning` / `credit falling with stocks: real break` / `credit not confirming the bounce` / `no signal`.
- `creditFlags(m) -> { hy50: bool, cccFaster: bool, hy21bp, ccc21bp }`
- `borrowingRate(m) -> { hy: series, ig: series }` — REAL10Y + HY, REAL10Y + IG.
- `split10y(m, from) -> { nominal, real, breakeven, residual, from, to }` in bp; `from` = a date or a session count (20, 60).
- `gap(a, b) -> { bp, dateA, dateB } | null` — latest a minus latest b, both dates kept.
- `mergeSeries(ci, tv, today) -> { [key]: { closes, live: { value, time } | null, src, asOf, stale } }` — CI closes; if a TV quote's date is later than CI's last date, append it as today's point and set `live`; TV-only keys (no CI series) get `closes` from nothing but `live` plus `changes`; `stale` by `RULES.staleDays` / `staleDaysOas` in business days against `today`.

- [ ] **Step 1: Write failing tests** in `scripts/lib/bonds-logic.test.mjs`:
  - `move`: yield 4.80 to 4.85 = 5 (bp, rounded to 0.1); price 100 to 101 = 1 (%).
  - `dayMove` on `[['2026-12-10',4.8],['2026-12-11',4.9],['2026-12-14',4.85]]` → `{ value: -5, from: '2026-12-11', to: '2026-12-14' }`.
  - `typicalMove` on 66 points alternating +1bp/-1bp → about 1 (sd); on 60 points → null.
  - `riskChecks` fixture where 10Y -10bp, 2Y -12bp (2s10s +2 with typical 1), VIX +3 (typical 1), HYG/IEF -1% (typical 0.3) → `day.score === 4`, `verdict === 'genuine risk-off'`; same fixture without VIX history → `day.of === 3`.
  - `creditVsEquity`: ES -3% over 5d (typical 1% daily), HYG/IEF -0.1% → `stocks down, credit holding: positioning`.
  - `creditFlags`: HY from 3.30 to 3.80 over 21 sessions → `hy50 true`; CCC +120bp vs HY +50bp → `cccFaster true`.
  - `split10y` 20 sessions: DGS10 -29bp, DFII10 -11bp, T10YIE -18bp → `{ nominal: -29, real: -11, breakeven: -18, residual: 0 }`.
  - `gap` IT 4.11 @ 2026-12-16 vs DE 3.09 @ 2026-12-15 → `{ bp: 102, dateA: '2026-12-16', dateB: '2026-12-15' }`.
  - `mergeSeries`: TV quote dated today later than CI → appended + `live` set; CI last date later than TV → TV ignored; key missing from both → absent; FR10Y TV-only 3 business days old → `stale true`.
- [ ] **Step 2:** Run `node --test scripts/lib/bonds-logic.test.mjs` — FAIL (module not found).
- [ ] **Step 3:** Implement `bonds-logic.js` with the interfaces above. No DOM, no clock reads (`today` passed in).
- [ ] **Step 4:** Run `npm run test:corr` — all pass, including existing tests.
- [ ] **Step 5:** Commit `Bonds logic: risk-off checks, credit flags, borrowing rate, merge`.

### Task 2: 10Y (and 30Y) yields from central banks

**Files:**
- Modify: `scripts/lib/corr-sources.mjs` — `cb2y(ccy)` becomes `cbYield(ccy, tenor = '2Y')`; keep `export const cb2y = (ccy) => cbYield(ccy, '2Y')` so callers are unchanged.

**Interfaces (Produces):** `cbYield(ccy: 'EUR'|'GBP'|'JPY'|'CAD'|'AUD', tenor: '2Y'|'10Y'|'30Y') -> Map<date, pct>`; throws `${ccy} ${tenor}: no free daily source` otherwise. Sources: Bank of Canada Valet `BD.CDN.10YR.DQ.YLD`; BoE IADB 10Y nominal par yield (`IUDMNPY`, confirm on the IADB code list); RBA F2 column picked by header (`10 yrs`); MoF JGB CSV column picked by header row (`10Y`, `30Y`); Bundesbank key with `R10XX` in place of `R02XX`. Pick columns by header name, not index, for RBA and MoF.

- [ ] **Step 1:** Run `node -e "import('./scripts/lib/corr-sources.mjs').then(async m=>{for(const c of ['EUR','GBP','JPY','CAD','AUD'])console.log(c,[...(await m.cb2y(c))].at(-1))})"` and save the output (baseline 2Y values).
- [ ] **Step 2:** Implement `cbYield`.
- [ ] **Step 3:** Rerun Step 1 — identical 2Y values. Then run the same for `cbYield(c,'10Y')` and `cbYield('JPY','30Y')` — each prints a date within 3 business days and a value between 0 and 8 (compare against TradingView: DE10Y ~3.09, GB10Y ~4.95, JP10Y ~2.57, JP30Y ~3.8, CA10Y ~3.55, AU10Y ~4.67 on 2026-12-16).
- [ ] **Step 4:** `npm run test:corr` passes. Commit `Central-bank 10Y and 30Y yields (cbYield)`.

### Task 3: `desk-bonds.mjs` free-source mode + CI step

**Files:**
- Create: `scripts/desk-bonds.mjs`
- Modify: `.github/workflows/whale-flow.yml` — new step after "Yields and holdings for the desk", `id: bonds`, `continue-on-error: true`, `run: node scripts/desk-bonds.mjs`; add `dashboard/desk/data/bonds.json` to whatever the commit step stages if it lists files explicitly.

**Interfaces (Produces):** `dashboard/desk/data/bonds.json`:
`{ asOf, generatedAt, series: { [KEY]: { src, asOf, closes: [[date, v], ...] } }, errors: [string] }`. Closes kept: 300 for US10Y US2Y REAL10Y BE10Y HY CCC BBB IG; 90 for the rest. Sources: Yahoo (`yahooDaily`) HYG JNK LQD BKLN IEF `^VIX` (VIX) `ES=F` (ES, fall back to `^GSPC`); `fred()` DGS2 DGS10 DFII10 T10YIE BAMLH0A0HYM2 BAMLH0A3HYC BAMLC0A4CBBB BAMLC0A0CM (fast sources apply automatically); `cbYield` for DE/GB/JP/CA/AU 10Y, JP30Y and their 2Ys. `src` codes: `yahoo:<sym>`, `SRC[id]` for FRED, `cb:<ccy>` for central banks. Each fetch wrapped so one failure adds to `errors` and the rest continue.

- [ ] **Step 1:** Implement; also support `--json` (print instead of write), like `correlations.mjs`.
- [ ] **Step 2:** Run `node scripts/desk-bonds.mjs --json | node -e "const j=JSON.parse(require('fs').readFileSync(0));console.log(Object.keys(j.series).length, j.errors)"` — expect 26 keys (all KEYS except NZ10Y CH10Y FR10Y IT10Y) and an empty or explained errors list.
- [ ] **Step 3:** Temporarily point one Yahoo symbol at a bogus ticker; rerun — that key missing, its error listed, all others present. Revert.
- [ ] **Step 4:** Run without `--json`; file written, under 400 KB. Commit `desk-bonds: free-source bonds snapshot + CI step` (script, workflow, first `bonds.json`).

### Task 4: `--tv` mode

**Files:**
- Modify: `scripts/desk-bonds.mjs`
- Create: `scripts/lib/fixtures/bonds/tv/quotes.json` (a real `mcp-tv-get-symbol-data-batch` response, as saved), `scripts/lib/fixtures/bonds/tv/IT10Y-5.json`, `IT10Y-21.json` (real `mcp-tv-get-ohlcv` `summary: true` responses)
- Test: `scripts/lib/bonds-tv.test.mjs`

**Interfaces:**
- Consumes: `KEYS` from Task 1.
- Produces: `TV_SYMBOLS` exported from `scripts/desk-bonds.mjs`: KEY → TradingView symbol (`AMEX:HYG`, `AMEX:JNK`, `AMEX:LQD`, `AMEX:BKLN`, `NASDAQ:IEF`, `CBOE:VIX`, `CME_MINI:ES1!`, `TVC:US02Y`, `TVC:US10Y`, `TVC:DE10Y`, `TVC:GB10Y`, `TVC:JP10Y`, `TVC:JP30Y`, `TVC:CA10Y`, `TVC:AU10Y`, `TVC:NZ10Y`, `TVC:CH10Y`, `TVC:FR10Y`, `TVC:IT10Y`, `TVC:DE02Y`, `TVC:GB02Y`, `TVC:JP02Y`, `TVC:CA02Y`, `TVC:AU02Y`). `TV_ONLY = ['FR10Y','IT10Y','NZ10Y','CH10Y']`.
- `parseTv(dir, prev, now) -> bonds-tv object` exported for tests. Files in `dir`: `quotes.json`, `<KEY>-5.json`, `<KEY>-21.json`.
- `dashboard/desk/data/bonds-tv.json`: `{ asOf: ISO time, quotes: { [KEY]: { value, prevClose, date, time, symbol } }, changes: { [KEY]: { c5, c21, asOf } }, derived: { ITDE: [[date, bp]], FRDE: [[date, bp]] }, missing: [KEY] }`. `prevClose = close - change_abs`. `derived` carries `prev.derived` forward, sets today's IT-DE and FR-DE (from today's quotes, replacing a same-date point), keeps last 260.

- [ ] **Step 1:** Save the fixtures by calling the MCP in-session (`quotes.json` with columns `close, change_abs, update_mode` for all `TV_SYMBOLS`; IT10Y summaries with count 6 and 22) and writing them with Write. Small files; check two numbers by eye against the call output.
- [ ] **Step 2:** Write failing tests: `parseTv` gives `quotes.HYG.value === <fixture close>`, `prevClose` = close − change_abs; `changes.IT10Y.c21` = fixture `summary.net_change * 100` (bp); `derived.ITDE` gets today's point = (IT − DE) x 100; a `prev` with 3 ITDE points keeps them and adds one; a symbol absent from quotes lands in `missing`.
- [ ] **Step 3:** Run — FAIL. Implement `parseTv` and the `--tv <dir>` branch (reads previous `bonds-tv.json` if present, writes the new one).
- [ ] **Step 4:** `npm run test:corr` passes. Commit `desk-bonds --tv: TradingView latest values`.

### Task 5: `bonds.html` page

**Files:**
- Create: `dashboard/desk/bonds.html` (copy of `regime.html`, `data-page="bonds"`, title `Bonds & Credit · Trading Desk`, adds `<script src="assets/bonds-logic.js" defer></script>` before `desk.js`)
- Modify: `dashboard/desk/assets/desk.js` — `PAGES` entry `{ id: 'bonds', href: 'bonds.html', label: 'Bonds & Credit', section: 'markets' }` after `regime`; `srcLink` cases `tv` (label `TradingView <id>`, url `https://www.tradingview.com/symbols/<id with ':' → '-'>/`) and `cb` (label per bank, url of its data page: Bundesbank, BoE IADB, MoF JGB, BoC Valet, RBA F2); `render.bonds = async (main) => …`
- Modify: `dashboard/desk/assets/desk.css` only if existing classes cannot carry it.

**Interfaces:** Consumes `load('bonds')`, `load('bonds-tv', true)`, every Task 1 function. Window picker for `split10y`: 20 / 60 sessions / date input; default 20.

Panels, top to bottom (spec Goals 1): Risk-off checks (day and 5d, four items with value, typical move, tick/cross/"no data", verdict, then the credit vs equity word); Credit (ETF rows 1d/5d/1m; HYG/IEF with 60-day sparkline; OAS ladder CCC/HY/BBB/IG with level in bp, 1w, 1m, 1-year percentile, "ICE via FRED, <date>"; the two flags as amber pills when true); Borrowing rate (1-year line of REAL10Y+HY and REAL10Y+IG, the split as a stacked bar with the sentence "of the 10Y's Xbp, Ybp real, Zbp breakeven", residual shown when over 2bp); Global 10Y board (rows US DE GB JP JP30Y CA AU NZ CH FR IT: level, 1d/5d/1m bp, gap vs US and its 1m change, 2s10s where a 2Y exists; then IT-DE and FR-DE with 1m change and sparkline from `derived`). Each value cell shows its source via `srcLink` and its date; "live HH:MM" when from TradingView today; amber when stale.

- [ ] **Step 1:** Implement page + render.
- [ ] **Step 2:** `npm run desk`, open `bonds.html` in the browser pane: no console errors; four panels render with real data; each row shows a source and a date.
- [ ] **Step 3:** Delete `bonds-tv.json` locally (or rename) and reload: page still renders from CI; FR/IT/NZ/CH rows say "no data". Restore.
- [ ] **Step 4:** Commit `Bonds & Credit page`.

### Task 6: Today line

**Files:** Modify `dashboard/desk/assets/desk.js` (`dailyHtml` in the Today renderer, next to the Stress cell); `dashboard/desk/index.html` adds the `bonds-logic.js` script tag.

- [ ] **Step 1:** Add a cell `Risk-off checks`: `"<day.score>/<day.of> (5d <week.score>/<week.of>) · <creditVsEquity word short form>"` linking to `bonds.html`, with the newest as-of date; `noData` when `bonds.json` is missing. The Stress cell is unchanged.
- [ ] **Step 2:** Reload Today in the browser pane: cell present, link works, Stress cell identical to before.
- [ ] **Step 3:** Commit `Today: risk-off checks line`.

### Task 7: Scheduled task, seed, docs

**Files:**
- Create: `C:\Users\natha\.claude\scheduled-tasks\desk-bonds-tv\SKILL.md` via `mcp__scheduled-tasks__create_scheduled_task`, cron `40 8,14 * * 1-5`, title "Desk bonds from TradingView".
- Modify: `dashboard/desk/README.md` (page table row + data-flow note), brain/memory pointer (memory `cockpit-architecture`: add the task; `tradingview-mcp`: note the task).

Task prompt (steps, in the style of `refresh-country-reads`): `git pull --rebase` in the Projects repo; load the TradingView tools with ToolSearch; one `mcp-tv-get-symbol-data-batch` call for all symbols in `TV_SYMBOLS` (read them with `node -e "import('./scripts/desk-bonds.mjs')..."` or list them in the prompt) with columns `close, change_abs, update_mode`, saved as `quotes.json` in a fresh temp folder; `mcp-tv-get-ohlcv` `summary: true` count 6 and 22 for FR10Y IT10Y NZ10Y CH10Y saved as `<KEY>-5.json` / `<KEY>-21.json`; `node scripts/desk-bonds.mjs --tv <folder>`; validate JSON parses; commit only `dashboard/desk/data/bonds-tv.json` as `Bonds from TradingView (<date> <HH:MM>)` + Co-Authored-By line; push (pull --rebase and retry once); one final line naming any missing symbol. Never touch other files; form no views.

- [ ] **Step 1:** Seed `derived.ITDE` / `FRDE` with 60 sessions: in-session `mcp-tv-get-ohlcv` (`format: columns`, count 60) for TVC:IT10Y, TVC:FR10Y, TVC:DE10Y; compute daily spreads with a short node script fed from a file you write; check 3 values by hand against the call output.
- [ ] **Step 2:** Create the task; trigger it once with `run_scheduled_task`; confirm a `Bonds from TradingView` commit lands and the page shows "live HH:MM".
- [ ] **Step 3:** README + memory. Commit `Bonds & Credit: docs`.

### Task 8: Verify and ship

- [ ] **Step 1:** `npm run test:corr` all pass.
- [ ] **Step 2:** Browser pane: `bonds.html` and `index.html` at desktop and mobile widths; screenshot each.
- [ ] **Step 3:** Push to main; run Daily desk (`gh workflow run whale-flow.yml`); confirm the `bonds` step succeeded and `bonds.json` updated in the run's commit.
