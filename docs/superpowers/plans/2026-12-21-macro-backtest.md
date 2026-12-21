# Macro Backtest Lab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private Claude artifact where Nathan picks macro indicators (or says what to test), and the page backtests a currency-ranking portfolio over 2007–today at several holding periods.

**Architecture:** A pure ES-module engine (`scripts/lib/macro-bt.mjs`, tested in Node) is inlined into one HTML page. The page loads weekly series through Nathan's TradingView connector (`mcp` capability), caches them in the page database (`db`), runs backtests in the browser, and exposes page tools to Claude (`sample`) with a mic (`dictation`). COT history (public CFTC data) is built by a repo script and shipped as an artifact file.

**Tech Stack:** Vanilla JS (ES2022), `node --test`, claude-artifacts runtime contract 0.2.111, inline SVG charts.

**Spec:** `docs/superpowers/specs/2026-12-21-macro-backtest-design.md`

## Global Constraints

- FX symbols are IC Markets: `ICMARKETS:EURUSD, GBPUSD, AUDUSD, NZDUSD, USDCAD, USDCHF, USDJPY`.
- Default start `2007-01-01`; build period 2007-01-01 to 2018-12-31; check period 2019-01-01 to today.
- Lags: monthly economic series +45 days from reference date; quarterly +75 days; policy rate 0; COT +3 days; market series 0.
- Minimum 4 currencies with a score in a week, else flat that week.
- Gross leverage cap 3×; target volatility 10% a year; vol window 26 weeks.
- Holding periods offered: 1, 2, 4, 8, 13, 26 weeks, and "until flip" with minimum hold 4 weeks.
- TradingView data never written to the repo. Only the engine, page source and COT file (public domain) are committed.
- Claude in the page describes results only, never trade advice.
- Tests: `npm run test:corr` (= `node --test "scripts/lib/*.test.mjs"`) must stay fully green.
- Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A series with a gap in the middle (NaN weeks): that currency drops out of those weeks only; nothing crashes, no NaN reaches equity. Test in Task 3.
2. Fewer than 4 currencies scored in a week (early NZD, missing data): portfolio flat that week, equity unchanged. Test in Task 5.
3. The last weekly bar is still forming: it must not produce a return or a signal. Test in Task 2.
4. Tied scores: ranking stays deterministic (tie broken by fixed currency order). Test in Task 3.
5. Connector fails for some series during load: page runs on cache plus what loaded, lists missing series, indicators needing them are disabled with a reason. Check in Task 9.

---

### Task 1: Connector and Claude spike (gate)

**Files:**
- Create: `artifacts/macro-backtest/spike.html`

**Interfaces:**
- Produces: proof that page code can call `mcp-tv-get-ohlcv` on the "TradingView MCP" connector and that `sample` can call a page tool.

- [ ] **Step 1:** Read `guide` topics `pages` and `design`, and `describe_capabilities` for `mcp` with `types: true`.
- [ ] **Step 2:** Write `spike.html`: on a button click, `callTool` `mcp-tv-get-ohlcv` with `{symbol:"ICMARKETS:EURUSD", interval:"1W", count:1200, format:"columns"}`, show bar count and first/last date; save it to db doc `series/ICMARKETS:EURUSD` and read it back; a second button asks `sample` "How many bars are loaded?" with a tool `getBarCount`; a mic button using `dictation` fills the question box.
- [ ] **Step 3:** Publish as a new artifact (title "Macro Backtest Lab"), then `declare_capabilities` `{mcp:{servers:[{server:"TradingView MCP", tools:["mcp-tv-get-ohlcv"]}]}, db:{}, sample:{}, dictation:{}}`.
- [ ] **Step 4:** Ask Nathan to open it and press both buttons. Expected: about 1,200 bars from 2003-12; Claude answers with the count. If either fails: stop, report the error to Nathan, do not continue.

### Task 2: Weekly alignment, lags and cross rates

**Files:**
- Create: `scripts/lib/macro-bt.mjs`, `scripts/lib/macro-bt.test.mjs`

**Interfaces:**
- Produces:
  - `weekGrid(t: number[], nowSec: number): number[]` — weekly bar times (unix sec) from the FX leg, dropping a last bar whose week has not closed (`t + 7*86400 > nowSec`).
  - `alignWeekly(series: {t:number[], c:number[]}, grid: number[], lagDays = 0): number[]` — per grid week, last `c` with `t + lagDays*86400 <= gridWeek + 7*86400 - 1` (the week's close), else `NaN`; forward-fills.
  - `usdValue(legs: Record<string, number[]>): Record<CCY, number[]>` — USD value of one unit of each of `EUR GBP AUD NZD USD CAD CHF JPY` (USD = 1; USDxxx legs inverted).
  - `pairSymbol(long: CCY, short: CCY): {symbol: string, side: 1|-1}` — IC Markets cross using base priority `EUR GBP AUD NZD USD CAD CHF JPY`.
  - `prepareData(raw, cot, nowSec): Data` — `raw = {fx:{EURUSD:{t,c},…}, y2:{CCY:{t,c}}, y1, policy, cpi, unemp, gdp, vix:{t,c}}`; applies lags from Global Constraints (`cpi`, `unemp` monthly +45, except AUD/NZD CPI +75; `gdp` +75); returns `{grid, fx: usdValue, y2, y1, policy, cpi, unemp, gdp, vix, cot}` all arrays on `grid`.

- [ ] **Step 1: Write failing tests**
  - `alignWeekly` with a monthly series dated 2020-01-01 and lag 45 returns NaN for weeks closing before 2020-02-15 and the value from then on.
  - `weekGrid` drops a final bar 3 days old and keeps one 8 days old.
  - `usdValue({EURUSD:[1.1], USDJPY:[100], …})` gives `EUR 1.1`, `JPY 0.01`, `USD 1`.
  - `pairSymbol('JPY','GBP')` → `{symbol:'GBPJPY', side:-1}`; `pairSymbol('EUR','USD')` → `{symbol:'EURUSD', side:1}`.
- [ ] **Step 2:** `npm run test:corr` → new tests FAIL (module missing).
- [ ] **Step 3:** Implement the five functions.
- [ ] **Step 4:** `npm run test:corr` → all PASS.
- [ ] **Step 5:** Commit `Macro backtest: weekly alignment, lags and cross rates`.

### Task 3: Indicators, z-scores and combined score

**Files:**
- Modify: `scripts/lib/macro-bt.mjs`, `scripts/lib/macro-bt.test.mjs`

**Interfaces:**
- Consumes: `Data` from Task 2.
- Produces:
  - `INDICATORS: Record<id, {label, needs: string[], lookback: number|null}>` for ids `nom2y real2y chg2y reprice infl jobs growth policy econVsPriced` with defaults from the spec table (lookbacks: chg2y 4 weeks, reprice 4 weeks, infl 3 months = 13 weeks, jobs 13 weeks, growth 1 quarter = 13 weeks, policy 6 months = 26 weeks).
  - `indicatorRaw(id, data, lookback): Record<CCY, number[]>` — formulas exactly as the spec table; `infl` = (cpi − cpi[w−L]) + 0.5 × (cpi − 2); `reprice` uses `y1 − policy`; `econVsPriced` = z(infl+jobs+growth) − z(y1 − policy).
  - `zCross(raw): Record<CCY, number[]>` — per week z-score over currencies with finite values; NaN for all if fewer than 4 finite.
  - `combine(params, data): Record<CCY, number[]>` — weighted sum of enabled indicators' z; a currency is NaN in a week if any enabled indicator is NaN for it.
  - `rankRow(scoreRow: Record<CCY, number>): CCY[]` — finite currencies sorted by score desc, ties by order `EUR GBP AUD NZD USD CAD CHF JPY`.

- [ ] **Step 1: Write failing tests**
  - `real2y` for y2 = 4.8, cpi = 2.7 gives 2.1.
  - `zCross` of `{A:1,B:2,C:3,D:4}` gives mean 0, `D` highest; with only 3 finite → all NaN.
  - NaN gap: a currency NaN in week 5 is NaN in `combine` for week 5 only and finite in weeks 4 and 6 (Review Focus 1).
  - `rankRow({EUR:1, GBP:1, JPY:-1, USD:0})` → `['EUR','GBP','USD','JPY']` (Review Focus 4).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `Macro backtest: indicators and ranking`.

### Task 4: COT index and filters

**Files:**
- Modify: `scripts/lib/macro-bt.mjs`, `scripts/lib/macro-bt.test.mjs`

**Interfaces:**
- Produces:
  - `cotIndex(rows: [dateStr, levNet, amNet, oi][], grid, lookbackWeeks = 156): number[]` — 0–100 position of `levNet` within its trailing window, aligned to grid with +3 day lag.
  - `applyCrowding(score, cot, thr = 90): score'` — currency in top half with index ≥ thr, or bottom half with index ≤ 100 − thr: score − 0.5. Applied per week before ranking.
  - `alreadyGone(pairRet4w: number, pairVolW: number, k = 2): boolean` — true when `pairRet4w > k * pairVolW * 2`.
  - `riskOff(vix: number[], w): boolean` — VIX at week w above the 80th percentile of the trailing 52 weeks.

- [ ] **Step 1: Write failing tests:** `cotIndex` of a rising series ends at 100; crowding cut lowers a top-half currency with index 95 by 0.5 and leaves index 80 alone; `alreadyGone(0.05, 0.01)` true, `(0.03, 0.01)` false; `riskOff` true on a spike above 52 weeks of flat values.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `Macro backtest: COT index and filters`.

### Task 5: Portfolio with holding periods, carry, costs, sizing

**Files:**
- Modify: `scripts/lib/macro-bt.mjs`, `scripts/lib/macro-bt.test.mjs`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces:
  - `DEFAULT_PARAMS` = `{start:'2007-01-01', end:null, indicators:{real2y:{on:true,weight:1,lookback:null}, reprice:{on:true,weight:1,lookback:4}, …others on:false}, filters:{crowded:{on:false,thr:90}, alreadyGone:{on:false,k:2}, regime:{on:false,mode:'half'}}, pairs:3, hold:{mode:'fixed', weeks:4, minWeeks:4}, sizing:'vol', targetVol:0.10, levCap:3, costs:{on:true, mult:1}}`.
  - `COST_BP: Record<symbol, number>` one-way cost in basis points of price: EURUSD 0.8, USDJPY 0.9, GBPUSD 1.0, AUDUSD 1.0, USDCAD 1.2, USDCHF 1.2, NZDUSD 1.5, EURGBP 1.5, EURJPY 1.5, GBPJPY 2.0, AUDJPY 1.8, default 2.5.
  - `runBacktest(data, params): Result` — `Result = {weeks:number[], ret:number[], equity:number[], lev:number[], trades:{symbol, side, open, close, ret}[], perPair:Record<symbol, number>, flatWeeks:number}`.
    - Fixed hold H: H tranches, each 1/H of capital; tranche k rebalances on weeks where `(w − start) % H === k`, holding the `params.pairs` pairs from `rankRow` (best vs worst, 2nd vs 2nd-worst, …).
    - Flip mode: open when the pair enters the slots; close when its long currency leaves the top half or its short currency the bottom half, and it has been held ≥ `minWeeks`.
    - Pair weekly return = `side × (price[w+1]/price[w] − 1) + side × (y1[long] − y1[short]) / 100 / 52` (policy rate when y1 is NaN); cost `COST_BP/1e4 × mult` on every open and close.
    - Vol sizing: weight ∝ 1 / (26-week stdev of pair weekly returns), scaled so the portfolio's ex-ante vol is `targetVol/√52` per week assuming zero correlation, then capped so gross ≤ `levCap`.
    - Week with fewer than 4 ranked currencies: no new positions; open fixed-hold tranches stay until their scheduled close.
    - `alreadyGone`/`crowded` apply only when a position opens; `regime` scales exposure (flat or half) in risk-off weeks.

- [ ] **Step 1: Write failing tests** with a small synthetic `Data` (8 currencies, 60 weeks):
  - Long EUR / short USD with EURUSD +1% every week, costs off, equal sizing, 1 pair, H = 1: weekly return ≈ 1% each week.
  - Carry: flat prices, y1 EUR 5 / USD 1: weekly return = 0.04/52.
  - Costs on, H = 1, ranking unchanged: cost paid only at the first open.
  - H = 4: on week 1 only one quarter of capital is invested.
  - Flip mode with `minWeeks` 4: a ranking flip at week 2 does not close the pair before week 4.
  - Only 3 currencies scored for 10 weeks: `ret` = 0 for those weeks and `flatWeeks` = 10 (Review Focus 2).
  - Leverage never exceeds 3.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `Macro backtest: portfolio, holding periods, carry and costs`.

### Task 6: Stats, holding-period comparison, signal decay, drop-one

**Files:**
- Modify: `scripts/lib/macro-bt.mjs`, `scripts/lib/macro-bt.test.mjs`

**Interfaces:**
- Produces:
  - `stats(result, fromIso, toIso): {cagr, vol, sharpe, maxDD, winWeeks, winTrades, avgHoldWeeks, turnover, costDrag}`.
  - `periods(result): {full, build, check}` using the Global Constraints dates.
  - `compareHolds(data, params): {label, result, stats}[]` for H in 1, 2, 4, 8, 13, 26 and `'flip'`.
  - `signalDecay(data, params, horizons = [1,2,4,8,13,26]): {h, avgRet, hitRate, n}[]` — average forward return of the top-vs-bottom pairs h weeks after each signal week, no costs.
  - `dropOne(data, params): {id, sharpe, cagr, deltaSharpe}[]` — re-run with each enabled indicator off.
  - `carryBenchmark(data, params): Result` — same holding and sizing, ranking by 1y yield only (3 highest vs 3 lowest).
  - `todayRanking(data, params): {ranking: CCY[], pairs: {symbol, side}[], asOf}`.

- [ ] **Step 1: Write failing tests:** `stats` of +1% every week gives `winWeeks` 1 and `maxDD` 0; a −10% then +5% path gives `maxDD` 0.10; `compareHolds` returns 7 rows with labels `1,2,4,8,13,26,flip`; `signalDecay` on a synthetic trend gives positive `avgRet` at every horizon; `dropOne` returns one row per enabled indicator.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS, full suite green.
- [ ] **Step 5:** Commit `Macro backtest: stats, hold comparison, signal decay`.

### Task 7: COT history builder

**Files:**
- Create: `scripts/macro-bt-cot.mjs`, `artifacts/macro-backtest/cot-history.json`

**Interfaces:**
- Produces: `cot-history.json` = `{generatedAt, source, ccy: {EUR:[[date, levNet, amNet, oi],…], … USD}}` from 2007-01, weekly.

- [ ] **Step 1:** Reuse the TFF endpoint and market names from `scripts/desk-positioning.mjs`; page by `report_date_as_yyyy_mm_dd >= '2007-01-01'`; derive USD as the desk does.
- [ ] **Step 2:** Run `node scripts/macro-bt-cot.mjs`. Expected: 8 currencies, about 1,000 rows each, last date within 10 days.
- [ ] **Step 3:** Commit `Macro backtest: COT history file (CFTC public data)`.

### Task 8: Page — data loading, controls, results

**Files:**
- Create: `artifacts/macro-backtest/page.html`, `scripts/build-macro-bt-page.mjs`

**Interfaces:**
- Consumes: engine exports (Tasks 2–6); `cot-history.json` fetched relative to the page.
- Produces: `index.html` with the engine inlined (build script replaces a `/*ENGINE*/` marker with the module body minus `export` keywords).

- [ ] **Step 1:** Loader: symbol list from the spec Data table; for each, read `series/<symbol>` from db; fetch via `callTool` if missing or older than 7 days; show progress "n of 41"; save `{symbol, fetchedAt, t, c}`. Failures are listed by symbol; indicators whose `needs` miss data are disabled with the reason (Review Focus 5).
- [ ] **Step 2:** Controls: indicator toggles with weight and lookback, filters, pairs 1–5, hold (1/2/4/8/13/26/flip, min hold), sizing, costs on/off and multiplier, dates.
- [ ] **Step 3:** Results: equity curve with build/check shading and carry benchmark; stats for full/build/check plus "setups run: n"; yearly bars; per-pair contribution; drop-one table; hold comparison (one curve per H + table); signal-decay bars; today's ranking labelled "what the rules show". Footnotes: revised data, flat modern spreads.
- [ ] **Step 4:** `node scripts/build-macro-bt-page.mjs` writes `artifacts/macro-backtest/index.html`.
- [ ] **Step 5:** Local check in the browser pane with a mock connector (a `?mock` flag that serves synthetic series): no console errors, a run completes, hold comparison shows 7 rows.
- [ ] **Step 6:** Commit `Macro backtest: page with controls and results`.

### Task 9: Talking to it, saved setups, publish

**Files:**
- Modify: `artifacts/macro-backtest/page.html`

- [ ] **Step 1:** Claude panel: text box, mic (`dictation`, hidden when null), `sample` with tools `getParams`, `setParams(partial)`, `runBacktest`, `compareHolds`, `getResults`. System text: describe results and what drove them; never recommend trades or sizes; flag few-trade results and build-only results; mention the setups-run count when praising a check-period result.
- [ ] **Step 2:** Saved setups in db `setups/<name>`; run counter in db `meta/runs`.
- [ ] **Step 3:** Rebuild, re-check locally with mock (ask flow hidden when `sample` is null, no errors).
- [ ] **Step 4:** Republish the artifact from Task 1 with `index.html` + `cot-history.json` via `publish_files`; capabilities already declared.
- [ ] **Step 5:** Nathan's first load: all series load or the missing list is shown; one default run and a hold comparison complete; Claude answers "test real gap only with 8-week holds" by setting controls and running.
- [ ] **Step 6:** Commit `Macro backtest: Claude panel and saved setups`; push to main.
