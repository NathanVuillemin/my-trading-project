# Macro Backtest Lab — design

Date: 2026-12-21. Status: approach and parameters approved by Nathan (option A); this document awaits his review.

## Intent

Nathan's method is top-down macro: read the economy, infer what the central bank is forced to do, compare with
what is priced, trade the gap (brain: "2026-11-01 Top-Down Macro Strategy", "Trading Routine Backbone"). His
weekly build ranks currencies and pairs the strongest against the weakest. He wants to know whether that kind of
ranking has had an edge over the past twenty years, and which steps of the build earn their place.

He asked for a Claude artifact he can talk to (voice or text) and in which he picks which macro indicators to
test. The page must answer "what happened if I had followed these rules", never "what to trade".

## Goals

- Pick indicators, weights and lookbacks in the page, or say what to test and let Claude set the controls.
- Run a backtest of a currency-ranking portfolio over 2007 to today, all 8 currencies, signals read weekly.
- Test how long to hold: Nathan holds trades longer than a week, so every setup can be run at several holding
  periods (1 to 26 weeks, or until the signal flips) and compared side by side (his request, 2026-12-21).
- Show results Nathan can read at a glance (he prefers visuals): equity curve, stats, yearly bars, per-pair
  contribution, drop-one-indicator test, today's ranking.
- Numbers he can trust: no look-ahead, costs and swap included, build period and check period shown apart.

## Non-goals (version 1)

- Entries, stops, chart timing. The test holds a macro bias for a week, close to close. Chart entries
  (AAA Liquidity System) are a separate layer.
- Daily signals or holds shorter than a week (see Data).
- The usual-reaction gap strategy (Hub panel): a 5–20 day mean-reversion test, version 2.
- His own discretionary call, Ozkar's or Market Context's readings, Alfie's views: no history; forward-test only.
- Event if/then tests: no actual-vs-forecast history in the available sources.

## Anti-goals (failure even if it runs)

- Look-ahead: using an inflation print or COT report before it was published.
- Over-fitting: a result tuned on all twenty years with no untouched period.
- Claude in the page giving buy/sell advice. It explains results only.
- TradingView data committed to the public repo (licence). It stays in Nathan's account (page database).

## Constraints

- Public repo (github.com/NathanVuillemin/my-trading-project). MMH content never enters it.
- IC Markets symbols for FX (IC RULE). Checked: `ICMARKETS:EURUSD` weekly history starts 2003-12.
- Artifact runtime contract 0.2.111. Capabilities used: `mcp` (TradingView MCP connector, tool `mcp-tv-get-ohlcv`),
  `db` (cache), `sample` (ask Claude, with page tools), `dictation` (mic).
- Tests with `node --test`; engine logic must be testable in Node and runnable in the browser unchanged.

## Approaches considered

- **A. Page loads its own data (picked).** The page calls Nathan's TradingView connector, caches series in the
  page database, runs every backtest in the browser. Fast reruns, no Claude usage per run, data never in the
  repo. Cost: first load about 40 connector calls; needs the connector signed in.
- B. Data pack built in this session and shipped as an artifact file. Faster first load, but heavy Claude usage
  to build and manual refreshes.
- C. Page as a remote control, backtests run by Claude locally. Slow and costs usage every run.

## Design

### Data (all weekly bars, `interval: "1W"`)

Weekly bars are my call: signals are read weekly, holds are whole weeks, a 20-year weekly series is about 1,050
bars (one connector call each, small cache), and volatility from weekly returns is adequate for sizing.

| Series | Symbols | Notes |
|---|---|---|
| FX (7 USD legs) | `ICMARKETS:EURUSD, GBPUSD, AUDUSD, NZDUSD, USDCAD, USDCHF, USDJPY` | 28 crosses derived from these |
| 2y yield | `TVC:US02Y, DE02Y, GB02Y, JP02Y, AU02Y, NZ02Y, CA02Y, CH02Y` | EUR uses Germany. NZ02Y starts 2016-04 |
| 1y yield | `TVC:US01Y, DE01Y, GB01Y, JP01Y, AU01Y, NZ01Y, CA01Y, CH01Y` | for repricing and swap |
| Policy rate | `ECONOMICS:USINTR, EUINTR, GBINTR, JPINTR, AUINTR, NZINTR, CAINTR, CHINTR` | sparse bars, forward-fill |
| CPI YoY | `ECONOMICS:USIRYY, EUIRYY, GBIRYY, JPIRYY, AUIRYY, NZIRYY, CAIRYY, CHIRYY` | monthly (AU, NZ quarterly) |
| Unemployment | `ECONOMICS:USUR, EUUR, GBUR, JPUR, AUUR, NZUR, CAUR, CHUR` | |
| GDP YoY | `ECONOMICS:USGDPYY, EUGDPYY, …` | quarterly |
| Risk gauge | `TVC:VIX` | regime filter |
| COT | CFTC public data, repo script | see below |

A currency joins the ranking only from the first week all its enabled indicators have data (NZD from 2016 when
a 2y indicator is on). The page shows coverage per currency.

**Publication lag (no look-ahead).** Economic bars are dated to the reference period. A value is usable from:
monthly series reference month + 45 days; quarterly series quarter end + 75 days; policy rates from the bar date
(decided at the meeting); COT report date + 3 days (Tuesday data, Friday release, usable at the next weekly close).
Market series (FX, yields, VIX) are usable at their weekly close.

**COT.** CFTC data is public domain. A repo script `scripts/macro-bt-cot.mjs` pulls weekly Traders in Financial
Futures history from 2007 (same endpoints as `scripts/desk-positioning.mjs`) for the 7 currency futures (USD is
the inverse aggregate, as the desk derives it) and writes `artifacts/macro-backtest/cot-history.json`:
`{ccy: [[date, levFundsNet, assetMgrNet, openInterest], ...]}`. It ships as an artifact file; the page computes
the 3-year positioning index itself.

**Cache.** One db document per series, `series/<symbol>`, `{symbol, fetchedAt, t:[...], c:[...]}`. Refresh
button re-fetches anything older than 7 days. If the connector is unavailable the page runs on the cache and says
how old it is.

### Indicators (per currency, per week)

Each enabled indicator produces a raw value per currency, then a cross-sectional z-score across the currencies
available that week. Higher z = stronger currency.

| Id | Raw value | Default lookback |
|---|---|---|
| `nom2y` | 2y yield | — |
| `real2y` | 2y yield − CPI YoY (latest published) | — |
| `chg2y` | change in 2y yield over N weeks | 4 |
| `reprice` | change over N weeks in (1y yield − policy rate) = 12-month pricing proxy | 4 |
| `infl` | CPI YoY minus its value N months earlier, plus level above 2% (half weight) | 3 |
| `jobs` | minus change in unemployment over N months (falling unemployment = stronger) | 3 |
| `growth` | change in GDP YoY over N quarters | 1 |
| `policy` | change in policy rate over N months | 6 |
| `econVsPriced` | z(infl + jobs + growth) − z(1y − policy) : economy hotter than priced = stronger | — |

Combined score = weighted sum of enabled z-scores (default weight 1 each).

### Filters

- `crowded`: leveraged-funds net position index over 3 years (0–100). If a currency is long-side with index
  ≥ 90, or short-side with index ≤ 10, its score is cut by 0.5 (one notch, Backbone step 7). Threshold editable.
- `alreadyGone`: skip a pair whose 4-week return in the signal direction exceeds K × its weekly volatility ×
  √4 (default K = 2). Backbone step 9.
- `regime`: when VIX is above its trailing 52-week 80th percentile, either go flat or halve exposure (choice).

### Portfolio

- Rank currencies by combined score. Hold N pairs (default 3): best vs worst, 2nd best vs 2nd worst, 3rd vs 3rd.
  Each pair maps to the IC Markets cross (e.g. long GBP / short JPY = long GBPJPY).
- Size each pair to equal volatility (26-week weekly returns), total target 10% a year; option equal notional.
- Weekly return per pair = price return + carry − costs. Carry = (1y yield long ccy − 1y yield short ccy) / 52.
  Cost = spread in % of price on every change of position (typical IC Markets Raw spread + commission per pair,
  table in the engine, editable in the page). Costs can be switched off.
- Signals are read at each weekly close, using data published by then.

### Holding period

Nathan holds trades longer than a week, so how long a position is kept is a parameter, not fixed:

- **Fixed hold of H weeks**, H in {1, 2, 4, 8, 13, 26}. To keep the result from depending on which week the test
  happens to start, the portfolio runs H staggered tranches: each week one tranche (1/H of the capital) opens the
  pairs the ranking shows that week and holds them for H weeks unchanged. The total is the average of the open
  tranches. With H = 1 this is plain weekly rebalancing.
- **Hold until the signal flips**: a pair is opened when it enters the top-vs-bottom slots and kept until its
  long currency drops out of the top half or its short currency out of the bottom half, with a minimum hold of
  M weeks (default 4). This is closest to how he holds a bias until a kill switch fires.
- Swap accrues weekly for every open position; costs are paid when a tranche opens or closes a pair.
- `alreadyGone` and `crowded` apply at the moment a position opens, not afterwards.

**Holding-period comparison.** One button runs the current setup at every H in {1, 2, 4, 8, 13, 26} plus "until
flip", and shows one curve per holding period on a chart and a table with yearly return, Sharpe, worst drawdown,
% winning trades, average trade length and cost drag. Beside it, a **signal decay** chart: average return of the
ranked pairs over the next 1, 2, 4, 8, 13 and 26 weeks after the signal, so he can see how long the edge lasts.

### Results

- Equity curve with the build period (2007–2018) and check period (2019–today) shaded, against a carry-only
  benchmark (hold the 3 highest vs 3 lowest 1y-yield currencies).
- Stats for full, build and check periods: yearly return, volatility, Sharpe, worst drawdown, % winning weeks,
  average holding weeks, turnover.
- Bars per year. Contribution per pair. Drop-one-indicator table (re-runs with each enabled indicator removed).
- Today's ranking and the pairs the rules would hold, labelled "what the rules show", not advice.

### Talking to it

- Text box and mic (`dictation`). The request goes to `sample` with page tools: `getParams`, `setParams`,
  `runBacktest`, `compareHolds`, `getResults`. Claude sets controls, runs, and explains the outcome in plain words.
- The prompt tells Claude: describe results and what drove them; never recommend trades or sizes; say when a
  result rests on few trades or only the build period.
- Saved setups: named parameter sets in db (`setups/<name>`), so he can compare later.

### Code layout

- `scripts/lib/macro-bt.mjs`: pure engine (align series with lags, indicators, z-scores, filters, portfolio,
  stats). No DOM, no fetch. Tests in `scripts/lib/macro-bt.test.mjs`.
- `scripts/macro-bt-cot.mjs`: COT history builder.
- `artifacts/macro-backtest/page.html`: page source (UI, connector loading, db cache, Claude panel).
- `scripts/build-macro-bt-page.mjs`: inlines the engine into the page and writes `artifacts/macro-backtest/index.html`
  for publishing with the COT file.

## Answers to the builder check (2026-12-21)

- **Connector from page code.** Contract 0.2.111 documents `mcp.callTool` from page JS and `sample` with page
  tools. Rate limits are not documented, so plan task 1 is a spike: publish a bare page that loads one series and
  asks Claude one question through a tool. If it fails, stop and return to Nathan before building more.
- **History depth (probed):** weekly 2y from 2003 for US, DE, AU, CA; JP02Y from 2006-07; CH02Y and GB yields from
  2006-12; NZ02Y from 2016-04; NZ01Y only from 2021-11. EUINTR (ECB main refinancing rate) from 1998.
- **Minimum to rank (my call):** at least 4 currencies with data that week, else the portfolio is flat that week.
  Default start 2007-01; effective coverage per currency shown in the page.
- **Revisions (my call):** TradingView economic series are taken as served (latest revised values). Known bias,
  small for CPI, larger for GDP and jobs; the page footnote says so. Dates are reference-period, so the lag rules
  apply as written.
- **Policy rate:** EUR uses `EUINTR` (main refinancing rate).
- **Swap (my call):** the 1y yield difference stands in for swap (IC Markets swap history does not exist); sign is
  long currency minus short currency. Where a 1y yield is missing (NZD before 2021-11), the policy rate is used.
- **Repricing for NZD** exists only from 2021-11 (needs NZ01Y); before that NZD is left out of `reprice`.
- **Build and check periods (my call):** shown apart, not locked. The page counts how many setups were run and
  shows it beside the check-period stats, so a result found after many tries reads as such.
- **Leverage (my call):** gross exposure capped at 3× equity; the page shows average and peak leverage.
- **Spreads (my call):** one flat modern table for all years, flagged as understating 2008-era costs; a cost
  multiplier control (default 1×) lets him stress it.
- **USD COT:** copy the desk's derivation in `scripts/desk-positioning.mjs`.
- **Verification:** engine fully tested in Node; page checked in the browser pane with a mock connector; the real
  connector path is confirmed by the spike and by Nathan's first load.

## Left to the builder

Visual layout and chart drawing (follow the desk's liquid-glass tokens loosely; light and dark), exact spread
table values, wording of labels, how progress of the first data load is shown.
