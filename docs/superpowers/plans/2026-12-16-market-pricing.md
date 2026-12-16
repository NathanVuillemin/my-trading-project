# Market Pricing and Fed Dot Plot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show what the market prices for all eight central banks, plus the Fed dot plot and the market-vs-Fed gap, on the desk rail, a new Rates pricing page and the scorecard. Every number shows its retrieval date.

**Architecture:** Two feeds. (1) `fed-dots.json`, built nightly in CI from the Fed's SEP page and FRED. (2) `pricing.json` + `pricing-history.json`, built daily on Nathan's PC by a Claude desktop scheduled task. The task pulls futures closes through the TradingView MCP into a git-ignored raw file, runs a pure-node build, then commits and pushes. The desk reads both files. Shared display logic lives in `desk-logic.js`, and the futures math in `scripts/lib/pricing-math.mjs`. Both are unit-tested with `node --test`.

**Tech Stack:** Node 24 ESM scripts, `node:test`, plain-JS desk (`desk-logic.js` UMD-style globals + `desk.js`, hand-drawn SVG), GitHub Actions (`whale-flow.yml`), TradingView MCP (`mcp-tv-get-symbol-data-batch`, `mcp-tv-get-ohlcv`), Claude desktop scheduled tasks (`mcp__scheduled-tasks__*`).

**Spec:** `docs/superpowers/specs/2026-12-16-market-pricing-design.md`

## Global Constraints

- The desk never forms a bias and shows no trade signal. It shows what is priced.
- Every pricing or dots number shows its retrieval date as visible text (not tooltip-only). Each currency has its own `asOf`.
- Stale = `asOf` more than 2 business days before today. Stale data shows a loud flag, never a quiet old number.
- Quarterly futures never show meeting odds. NZD (1Y yield) is always labelled rough.
- Raw futures closes (price, volume) stay in `data/pricing-raw/` (git-ignored). The repo holds implied rates rounded to 1bp (`rate` with 2 decimals plus `bp` integers), each with its symbol and date. Nothing from Market Context.
- No scraping of RateProbability or CME FedWatch. A plain link to `https://rateprobability.com` on the page is allowed.
- Scorecard prefill: Nathan's typed `priced12m` / `weekChange` always win, including `0`. Prefill is shown as "auto" with its date and is never saved as his value unless he types it.
- A bank without its next meeting dates in `cb-banks.json` shows "12m only", never odds.
- Finished, verified desk work is pushed to main and the Daily desk workflow is started without asking.

## Review Focus

- **Partial pull:** one currency's contracts fail on a day. That currency keeps its previous values, old `asOf` and stale flag, and the other seven update. Test: `build keeps previous currency when its raw symbols are missing` (Task 5).
- **Nathan's `0`:** a typed `priced12m: 0` is his value, and the prefill must not replace it. Test: `pricedRows keeps typed zero over auto` (Task 6).
- **Late-month meeting:** a meeting under 7 days before month end (Fed 27 Jan 2027) uses the next month's contract as the post-meeting rate. Without that, the odds explode. Test: `late-month meeting uses next month` (Task 4).
- **Week change across weekends and holidays:** "wk" compares with 5 history rows back, not 7 calendar days, and is null with fewer than 5 rows. Test: `repricing uses trading rows not calendar days` (Task 4).
- **New SEP page differs:** a SEP whose Figure 2 doesn't parse, or whose median disagrees with FRED, keeps the previous SEP and records the problem. It never writes an empty dot plot. Test: `bad SEP keeps previous` (Task 3).

---

### Task 1: Prove an unattended TradingView pull

Nothing else depends on guessing this. A Claude desktop scheduled task must reach the TradingView MCP with no one at the keyboard and write a file.

**Files:**
- Create: `scripts/pricing-pull.md` (the scheduled task's procedure, filled in for real in Task 9; for now a 5-line test version)
- Modify: `.gitignore` (add `data/pricing-raw/`)

**Interfaces:**
- Produces: the proven pattern. A scheduled task with prompt "follow `scripts/pricing-pull.md`" can call `mcp-tv-get-symbol-data-batch` and write `data/pricing-raw/<YYYY-MM-DD>.json`.

- [ ] **Step 1:** Write the test version of `scripts/pricing-pull.md`. It fetches `CBOT:ZQF2027` and `ICEEUR:SO3H2027` with `mcp-tv-get-symbol-data-batch` and `OSE:TOA3MH2027` with `mcp-tv-get-ohlcv` (count 1). It writes `{ "retrievedAt": <ISO>, "quotes": { "<symbol>": { "close": n, "date": "YYYY-MM-DD", "via": "batch"|"ohlcv" } } }` to `data/pricing-raw/test.json`.
- [ ] **Step 2:** Add `data/pricing-raw/` to `.gitignore`.
- [ ] **Step 3:** Create the scheduled task with `mcp__scheduled-tasks__create_scheduled_task`: name "Desk pricing pull (test)", working folder this repo, prompt "Follow scripts/pricing-pull.md exactly." Then start it with `mcp__scheduled-tasks__run_scheduled_task`.
- [ ] **Step 4:** Check with `mcp__scheduled-tasks__list_task_runs` that the run finished, and `cat data/pricing-raw/test.json`. Expected: 3 quotes with numeric closes. If the run stops on a permission or tool-approval prompt, stop the plan and report to Nathan. Every other task depends on this.
- [ ] **Step 5:** Delete the test task. Commit `.gitignore` and `scripts/pricing-pull.md` ("Pricing pull: prove scheduled TradingView access").

### Task 2: 2027 meeting calendars for all eight banks

**Files:**
- Modify: `dashboard/desk/data/cb-banks.json` (`meetings` for GBP, CAD, AUD, NZD, CHF; check USD/EUR/JPY run through Dec 2027; add Fed 2027-12-08 if published; update `note` with sources and date)
- Test: `scripts/lib/cb-watch.test.mjs`

- [ ] **Step 1: Write the failing test** `every bank has 2027 meetings through October`. For each of the eight banks in `cb-banks.json`, assert there are at least 4 meetings in 2027 and that the last one is ≥ `2027-10-01`. SNB meets quarterly, so its rule is ≥ 4 meetings and last ≥ `2027-09-01`.
- [ ] **Step 2:** Run `node --test scripts/lib/cb-watch.test.mjs`. Expected: FAIL for GBP, CAD, AUD, NZD, CHF.
- [ ] **Step 3:** Fill the dates from each bank's published 2027 schedule: BoE MPC dates, BoC "schedule for 2027", RBA board meetings 2027, RBNZ MPS/MPR dates 2027, SNB assessments 2027. Use web search where the bank's site blocks scripts, and cross-check the next 31 days with `mcp-tv-get-economic-calendar`. Store the decision day, the date the rate change is announced. Record the source per bank in `note`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit ("Central bank calendar: 2027 schedules for all eight banks").

### Task 3: Fed dot plot feed (CI)

**Files:**
- Create: `scripts/lib/fed-dots.mjs` (pure: parse and merge), `scripts/desk-dots.mjs` (network + write)
- Create: `scripts/lib/fixtures/fed-dots/sep-20261209.htm` (copy of the real page, trimmed to the Table 1 and Figure 2 sections)
- Test: `scripts/lib/fed-dots.test.mjs`
- Modify: `.github/workflows/whale-flow.yml` (step `id: dots`, `continue-on-error: true`, after the cbwatch step, run `node scripts/desk-dots.mjs`; add its outcome to the summary table), `package.json` (`"dots": "node scripts/desk-dots.mjs"`, `"test:pricing": "node --test scripts/lib/pricing-math.test.mjs scripts/lib/fed-dots.test.mjs scripts/lib/pricing-desk.test.mjs"`)
- Writes: `dashboard/desk/data/fed-dots.json`

**Interfaces:**
- Produces: `parseSep(html: string, date: 'YYYY-MM-DD', url: string) -> Sep | { error: string }`, where `Sep = { date, url, years: string[], dots: { [year]: { rate: number, n: number }[] }, median: { [year]: number }, projections: { pce: {[year]: number}, corePce: {[year]: number}, unemployment: {...}, gdp: {...} } }`. Years are `'2026'..'2029'` and `'Longer run'`.
- Produces: `latestSepLink(calendarHtml: string) -> { date, url } | null`. It reads `fomcprojtabl<YYYYMMDD>.htm` links on `https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm`.
- Produces: `mergeSeps(file: FedDotsFile | null, sep: Sep | {error}, fred: { median: {[year]: number}, longRun: number } | null, retrievedAt: ISO) -> FedDotsFile`, where `FedDotsFile = { note, retrievedAt, problems: string[], seps: Sep[] }` (newest first, one per date).

- [ ] **Step 1: Write the failing tests**
  - `parseSep reads Figure 2`: on the fixture, `dots['2027']` deep-equals `[{rate:4.875,n:8},{rate:4.625,n:9},{rate:3.625,n:1}]` (order high to low), `dots['2026']` is `[{rate:4.125,n:18}]`, `median['2027'] === 4.625`, and `projections.pce['2027'] === 2.4`.
  - `latestSepLink finds newest`: on a string with two links (`fomcprojtabl20260916.htm`, `fomcprojtabl20261209.htm`), it returns date `2026-12-09`.
  - `mergeSeps appends new date and keeps old`.
  - `bad SEP keeps previous`: `mergeSeps(fileWithOne, {error:'no Figure 2'}, ...)` keeps `seps.length === 1` and `problems` contains `'no Figure 2'`.
  - `FRED disagreement is recorded not fatal`: FRED median 2027 4.9 vs parsed 4.625 gives a `problems` entry, and the SEP is still stored.
- [ ] **Step 2:** Run `node --test scripts/lib/fed-dots.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `scripts/lib/fed-dots.mjs`. Compute the median from the dots, not from the table. The table's median is the midpoint, so it must equal FRED `FEDTARMD` to 0.05. Then implement `scripts/desk-dots.mjs`: fetch the calendar page, then the SEP page (User-Agent `Mozilla/5.0`, 20s timeout), then FRED `FEDTARMD` and `FEDTARMDLR` via the keyless `fredgraph.csv` (as `scripts/fred-macro.mjs` does). Merge and write. Exit 0 even when a fetch fails, recording it in `problems`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Run `node scripts/desk-dots.mjs`. Expected: `fed-dots.json` with `seps[0].date === '2026-12-09'`.
- [ ] **Step 5:** Commit ("Fed dot plot feed: SEP parser, FRED cross-check, nightly CI step").

### Task 4: Pricing math (pure)

**Files:**
- Create: `scripts/lib/pricing-math.mjs`
- Create: `config/pricing-instruments.json`
- Test: `scripts/lib/pricing-math.test.mjs`

**Interfaces:**
- `config/pricing-instruments.json`: `{ "<CCY>": { "kind": "monthly"|"quarterly"|"dated"|"yield", "roots": [{ "root": "CBOT:ZQ", "count": 13, "fetch": "batch"|"ohlcv", "label": "30-day Fed funds" }], "extend": { "root": "CME:SR3", "count": 8, "fetch": "batch", "label": "3M SOFR" } | null, "anchor": { "fred": "EFFR" } | { "scorecard": true }, "stepBp": 25 } }`. Values come from the spec's Coverage table: USD monthly ZQ + SR3; EUR quarterly `CME:ESR` with `EUREX:FEU3` as fallback root, plus dated `ICEEUR:EMP` if it resolves; GBP quarterly `ICEEUR:SO3`, plus dated `ICEEUR:MPC` if it resolves; JPY dated `ICEEUR:BOJ` (ohlcv) + quarterly `OSE:TOA3M` (ohlcv); CHF quarterly `ICEEUR:SA3`; CAD quarterly `TMX:CRA`; AUD monthly `ASX24:IB`; NZD yield `TVC:NZ01Y` (ohlcv). Anchors: USD `EFFR`, GBP `IUDSOIA`, EUR `ECBESTRVOLWGTTRMDMNRT`, others the scorecard policy rate.
- Produces:
  - `contractCodes(root: string, kind: 'monthly'|'quarterly', today: 'YYYY-MM-DD', count: number) -> string[]`. Month codes `F G H J K M N Q U V X Z`. Monthly starts at the current month. Quarterly uses H M U Z from the next one on or after today. Example: `'CBOT:ZQZ2026'`.
  - `contractMonth(symbol: string) -> 'YYYY-MM'`
  - `monthlyPath(quotes: {symbol, close}[], anchor: number, meetings: string[], today) -> { path: {date, rate, symbol}[], meetings: Meeting[] }`, where `Meeting = { date, pre, post, moveBp, label }`. The label is like `'hike 82%'`, `'cut 40%'`, `'hold 95%'` or `'1 hike + 30%'`.
  - `quarterlyPath(quotes, today) -> { path }`, with each point dated at contract-month third Wednesday + 45 days.
  - `datedMeetings(quotes, meetings: string[], anchor) -> Meeting[]`, where a dated contract's implied rate is the post-meeting rate of the meeting in that contract month.
  - `pricedAt(path, anchor, today, months: number) -> number | null` (bp, integer; linear interpolation; null if the path ends before the horizon)
  - `repricing(historyRows: {date, ccy, m12}[], ccy, todayM12) -> { d1: number|null, w1: number|null }`, comparing with 1 and 5 rows back for that currency.

- [ ] **Step 1: Write the failing tests** (values from the real 16 Dec 2026 closes):
  - `contractCodes monthly`: `contractCodes('CBOT:ZQ','monthly','2026-12-16',3)` deep-equals `['CBOT:ZQZ2026','CBOT:ZQF2027','CBOT:ZQG2027']`.
  - `contractCodes quarterly`: `contractCodes('ICEEUR:SO3','quarterly','2026-12-16',2)` deep-equals `['ICEEUR:SO3Z2026','ICEEUR:SO3H2027']`.
  - `late-month meeting uses next month`: ZQ closes Dec 95.9325, Jan 95.835, Feb 95.655, Mar 95.58, anchor 4.14, meetings `['2027-01-27','2027-03-17']`. The Jan meeting has `post === 4.345`, `moveBp === 21` and label `'hike 82%'`.
  - `mid-month meeting uses the formula`: Mar meeting (17th, N=31, d=17) with pre 4.345 and Mar avg 4.42 gives `post` ≈ 4.511 (±0.005).
  - `pricedAt 12m USD`: the path from the full ZQ strip (Dec26–Dec27 closes: 95.9325, 95.835, 95.655, 95.58, 95.49, 95.425, 95.38, 95.36, Aug missing, 95.38, 95.40, 95.445, 95.50) plus the `SR3Z2027` extend point (95.475), with anchor 4.14, gives `pricedAt(..., '2026-12-16', 12) === 36`. Today + 12 months falls after the Dec 2027 mid-month point, so the extend point is needed.
  - `pricedAt beyond path is null`.
  - `repricing uses trading rows not calendar days`: with 6 USD rows (m12 30,31,32,33,34,35), `repricing(rows,'USD',38)` gives `{ d1: 3, w1: 7 }`. With 3 rows, `w1 === null`.
  - `quarterly never has meetings`: the `quarterlyPath` result has no `meetings` key.
- [ ] **Step 2:** Run `node --test scripts/lib/pricing-math.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement. The current month's contract is a path point only, because its meeting (if any) has passed. Chaining starts at the first month after today's month, with `pre` = anchor. Then, in month order:
  ```
  no meeting in month:              post = avg; next pre = avg
  meeting on day m of N days, effective day m+1, d = m days at pre:
    if N - m < 7 and next month has no meeting:  post = avg(next month)
    else:                                         post = (avg - pre*d/N) / (1 - d/N)
  move = (post - pre) * 100 (unrounded); moveBp = round(move); odds = |move| / stepBp   (20.5bp → 82%, not 84%)
  label: odds < 0.5 → 'hold ' + round((1-odds)*100) + '%'; odds ≤ 1 → (hike|cut) + ' ' + round(odds*100) + '%';
         odds > 1 → '1 ' + (hike|cut) + ' + ' + round((odds-1)*100) + '%'
  ```
  Path point per monthly contract = mid-month (15th), rate = 100 − close, rounded to 2 decimals.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit ("Pricing math: contract codes, meeting odds, paths, repricing").

### Task 5: Pricing build CLI

**Files:**
- Create: `scripts/desk-pricing.mjs`
- Create: `scripts/lib/fixtures/pricing/raw-2026-12-16.json` (today's real closes for all eight, in the raw format from Task 1)
- Test: add to `scripts/lib/pricing-math.test.mjs` (build is exported as a pure function)
- Modify: `package.json` (`"pricing": "node scripts/desk-pricing.mjs"`)
- Writes: `dashboard/desk/data/pricing.json`, `dashboard/desk/data/pricing-history.json`

**Interfaces:**
- Consumes: everything in Task 4. `cb-banks.json` meetings (Task 2).
- Produces: CLI
  - `node scripts/desk-pricing.mjs --symbols [--date YYYY-MM-DD]` prints JSON `{ batch: string[], ohlcv: string[] }` for today's contracts.
  - `node scripts/desk-pricing.mjs --build data/pricing-raw/<date>.json` writes both data files.
  - `--backfill data/pricing-raw/backfill.json` takes raw with `quotes[symbol].history: {date, close}[]` and writes history rows with `rebuilt: true` for each past trading day it can price.
- Produces: `buildPricing(raw, instruments, banks, anchors: {[ccy]: {rate, source, date}}, previous: PricingFile|null, history: HistoryFile|null) -> { pricing: PricingFile, history: HistoryFile }`.
  - `PricingFile = { note, updated: ISO, currencies: { [ccy]: { asOf, retrievedAt, kind, instrument, anchor: {rate, source, date}, path, meetings?: Meeting[], priced: { m3, m6, m12 }, change: { d1, w1 }, rough: boolean, oddsAvailable: boolean, problem?: string } } }`
  - `HistoryFile = { note, rows: { date, ccy, m12, rebuilt?: true }[] }`, keeping the last 260 rows per currency, with one row per (date, ccy) and the newest write winning.
- `oddsAvailable` = kind is monthly or dated, AND the bank has a meeting after today in `cb-banks.json`.

- [ ] **Step 1: Write the failing tests**
  - `build all eight from fixture`: all eight currencies are present, USD `priced.m12 === 36`, `asOf === '2026-12-16'`, NZD `rough === true` and `oddsAvailable === false`, CAD `oddsAvailable === false`.
  - `build keeps previous currency when its raw symbols are missing`: remove the CAD quotes from the raw. CAD equals `previous.currencies.CAD` (same `asOf`) plus `problem` mentioning missing symbols, and USD is updated.
  - `bank without future meetings shows no odds`: with AUD meetings set to `['2026-12-08']`, AUD has `oddsAvailable === false` and no `meetings`.
  - `history appends one row per currency and dedupes same date`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement `buildPricing`. The CLI reads files, fetches FRED anchors (keyless `fredgraph.csv`; on failure use the scorecard policy rate and record `source: 'scorecard'`), calls `buildPricing` and writes. Strip `volume` and raw `close` from the output.
- [ ] **Step 4:** Run the tests. Expected: PASS. Then `node scripts/desk-pricing.mjs --build scripts/lib/fixtures/pricing/raw-2026-12-16.json` writes both files, and `git diff --stat` shows them.
- [ ] **Step 5:** Commit ("Pricing build: all eight banks, partial-pull safe, history").

### Task 6: Desk logic for pricing

**Files:**
- Modify: `dashboard/desk/assets/desk-logic.js` (new section "market pricing"; export the new names; extend `pricedRows`)
- Test: `scripts/lib/pricing-desk.test.mjs`

**Interfaces:**
- Produces (globals and `module.exports`):
  - `businessDaysBetween(a, b) -> number`
  - `pricingStale(asOf, today) -> boolean` (true when more than 2 business days)
  - `pricingRail(cur, today) -> { odds: string|null, m12: string|null, qualifier: 'qtrly'|'rough'|null, wk: string|null, asOf, stale }`, where odds = `'<Mon> <label>'` for the next meeting (e.g. `'Jan hike 82%'`) only if `cur.oddsAvailable`, and m12/wk are formatted `'+36bp'` / `'-4bp'`.
  - `pricingPairDiff(a, b, today) -> { m3, m6, m12 }` (bp, a minus b; null where either is null)
  - `dotsGap(sep, usdCur) -> { [year]: number }` = market rate at mid-December of that year (via the path) minus the dots median, in bp, only for years the path covers.
  - `pricedRows(scorecard, pricing?)` → each row gains `source: 'mine'|'auto'|null` and `asOf`. The typed value wins whenever it is not null (0 counts as typed). Otherwise it takes `pricing.currencies[ccy].priced.m12` / `change.w1` with `source: 'auto'`.

- [ ] **Step 1: Write the failing tests**
  - `stale after 2 business days`: asOf Thu `2026-12-10`, today Mon `2026-12-14` is not stale (2 business days). Today Tue `2026-12-15` is stale.
  - `rail shows odds only when available`, plus `rail marks quarterly and rough`.
  - `pricedRows keeps typed zero over auto`: a scorecard row with `priced12m: 0` and pricing m12 36 gives `{ priced12m: 0, source: 'mine' }`.
  - `pricedRows prefills empty with auto and date`: `priced12m: null` gives `{ priced12m: 36, source: 'auto', asOf: '2026-12-16' }`.
  - `pair diff GBP minus USD`.
  - `dotsGap 2027`: with the dots fixture (median 4.625) and the USD path (Dec 2027 4.50), `dotsGap(...)['2027'] === -13`. Rounding is half away from zero on (4.50 − 4.625)·100.
- [ ] **Step 2:** Run `node --test scripts/lib/pricing-desk.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement. No DOM, no clock: today is passed in.
- [ ] **Step 4:** Run `npm run test:pricing` and `node --test scripts/lib/desk-logic.test.mjs` (existing `pricedRows` tests still pass). Expected: PASS.
- [ ] **Step 5:** Commit ("Desk logic: pricing rail, stale check, pair diff, dots gap, scorecard prefill").

### Task 7: Rail line and scorecard prefill

**Files:**
- Modify: `dashboard/desk/assets/desk.js`: `loadCb()` also loads `pricing` (optional); `rail()` adds one `rail-l3` line per currency; the Today "Priced per bank" cell uses `pricedRows(card, pricing)`; the scorecard form's `Priced 12m (bp)` and `Week's change (bp)` fields. The rail section starts at `desk.js:3554`, the Today cell is near `:498`, and the form fields near `:795`.
- Modify: `dashboard/desk/assets/desk.css` (`.rail-stale` loud style, `.auto-tag`)

**Interfaces:**
- Consumes: `pricingRail`, `pricedRows(card, pricing)` from Task 6.

- [ ] **Step 1:** The rail line, after the existing pricing line, renders as `Jan hike 82% · 12m +36bp · wk +5bp · 16 Dec`. Quarterly shows `12m +38bp (qtrly)` and NZD shows `12m ~+73bp (rough)`. When stale, prefix the line with a `STALE` badge (`.rail-stale`) and keep the date. When there is no pricing file, show `Pricing not loaded`. The line links to `pricing.html#<CCY>`.
- [ ] **Step 2:** Scorecard fields: when Nathan's value is null and pricing has one, the input shows the auto number as `placeholder` and an `.auto-tag` reads `auto · 16 Dec`. Saving an untouched field stores null. The Today cell shows auto values with `auto` and the pricing date.
- [ ] **Step 3:** Rail footer text adds "Pricing: rate futures via TradingView, implied rates; date per line."
- [ ] **Step 4:** Verify in the browser pane (`npm run desk`, open `index.html` and `scorecard.html`):
  - the rail shows eight pricing lines, each with a date;
  - setting `pricing.json` USD `asOf` to 5 days ago in DevTools-fetched data shows STALE (revert after);
  - the scorecard shows the `auto · <date>` tags;
  - the console has no errors.
- [ ] **Step 5:** Commit ("Desk: pricing line on the rail, scorecard prefill with dates").

### Task 8: Rates pricing page

**Files:**
- Create: `dashboard/desk/pricing.html` (copy of `cbwatch.html` with `data-page="pricing"` and title `Rates Pricing · Trading Desk`)
- Modify: `dashboard/desk/assets/desk.js` (nav entry `{ id: 'pricing', href: 'pricing.html', label: 'Rates pricing', section: 'markets' }` after `cbwatch` at `:23`; `render.pricing`)
- Modify: `dashboard/desk/assets/desk.css`

**Interfaces:**
- Consumes: `pricing.json`, `pricing-history.json`, `fed-dots.json`, `cb-banks.json`; `pricingRail`, `pricingStale`, `pricingPairDiff`, `dotsGap`, `nextMeeting`.

- [ ] **Step 1:** Header and date strip. The page head carries one line of explanation, then a visible strip: `Futures: <newest asOf> (per currency below) · Dots: SEP <date>, fetched <retrievedAt date>`, plus a `RateProbability →` link.
- [ ] **Step 2:** The USD dots-vs-market SVG chart, matching the chart shown in chat on 2026-12-16:
  - bubbles per year-end sized by `n`, plus a longer-run column;
  - the market path line;
  - today's anchor as a dashed line;
  - gap chips per year from `dotsGap`;
  - a second small line of the median by SEP date (drift) from `seps[]`.
- [ ] **Step 3:** Eight small-multiple path charts (one per currency, same y-scale per row of four, anchor dashed). Each card shows `m3/m6/m12`, `wk`, its own `asOf`, the instrument label, and the `qtrly`/`rough`/STALE marks.
- [ ] **Step 4:** Next-meeting odds table (currencies with `oddsAvailable`, next 3 meetings each, with dates) and a 60-day "12m priced" sparkline per currency from history. Rebuilt rows are drawn hollow.
- [ ] **Step 5:** Pair picker: two selects over `CCYS`, showing the `pricingPairDiff` m3/m6/m12 and both paths overlaid.
- [ ] **Step 6:** Verify in the browser pane:
  - every chart renders;
  - every card shows a date;
  - the mobile preset has no horizontal scroll;
  - the console has no errors.
  Screenshot for Nathan.
- [ ] **Step 7:** Commit ("Desk: Rates pricing page with dot plot, paths, odds, pair view").

### Task 9: Daily scheduled pull, backfill, go live

**Files:**
- Modify: `scripts/pricing-pull.md` (real procedure)
- Modify: `dashboard/desk/README.md` (feeds list: pricing, fed-dots; how the pull runs)

- [ ] **Step 1:** Write the real procedure in `scripts/pricing-pull.md`:
  1. run `node scripts/desk-pricing.mjs --symbols`;
  2. fetch `batch` symbols in chunks of 50, then each `ohlcv` symbol (count 1), recording misses;
  3. write `data/pricing-raw/<today>.json`;
  4. run `--build` on that file;
  5. `git add dashboard/desk/data/pricing*.json`, commit "Pricing snapshot <date>", `git pull --rebase --autostash`, push;
  6. if more than 2 currencies failed, say so in the run's final message.
- [ ] **Step 2:** Backfill once, in this session. For each symbol from `--symbols`, plus last 60 days' expired contracts (generate with `contractCodes` from 60 days ago), get 60 daily bars via `mcp-tv-get-ohlcv`. Write `data/pricing-raw/backfill.json` and run `--backfill`. If expired contracts return `invalid symbol`, keep only the days the live contracts can price, and note it in the history `note`.
- [ ] **Step 3:** Create the scheduled task "Desk pricing pull": weekdays 18:15 Europe/Berlin, so the 18:45 cron-job.org Daily desk run publishes it. Prompt: "Follow scripts/pricing-pull.md exactly." Run it once with `run_scheduled_task` and check the run log and the new commit.
- [ ] **Step 4:** Run all tests: `npm run test:pricing`, `node --test scripts/lib/desk-logic.test.mjs scripts/lib/cb-watch.test.mjs`. Expected: all pass.
- [ ] **Step 5:** Push main, start the Daily desk (`gh workflow run whale-flow.yml`), and wait for it with `gh run watch`. Open the published desk and check:
  - the rail lines;
  - the pricing page;
  - the `fed-dots` step outcome in the run summary.
- [ ] **Step 6:** Commit the README and procedure ("Pricing: daily scheduled pull and docs"), then push.
