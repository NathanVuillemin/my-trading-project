# Bonds & Credit (Tier 1) on the desk: design

Date: 2026-12-16. Status: draft, waiting for Nathan's approval.

## Intent

Nathan asked what the desk is missing on bonds and credit, measured against what Alfie Kerswell (Market Macro
Hub) actually uses in his posts and chat threads (brain: `Alfie Kerswell Views`, Models and frameworks). The desk
is strong on the US Treasury curve (nominal, real, breakevens, 5y5y), the duration x credit map and MOVE, but thin
on four things Alfie leans on almost daily:

1. **Credit in real time.** HYG is his deciding input ("don't chase a bounce until credit joins"; "HYG selling with
   VIX above 25 = credit problem"). The desk only has the ICE high-yield spread from FRED, a day late.
2. **Credit vs equity / risk-off test.** His four risk-off checks (treasuries bid, curve bull steepens, VIX up,
   credit wider: 3 of 4 = scare, 4 of 4 = genuine growth risk-off) and the credit vs equity test (stocks down with
   credit holding = positioning; credit falling too = real break).
3. **Effective borrowing rate = real yield + credit spread** (15 Dec, "Rally Without Relief"): a bond rally only
   eases conditions if this sum falls; split any nominal 10Y move into its real and breakeven legs.
4. **10Y yields outside the US.** The desk has only 2Ys abroad. Alfie reads bunds trading an oil premium, the OAT
   rally not reaching Treasuries, US yields falling more than bunds while the dollar bid.

Nathan picked Tier 1 (these four) first, and asked to take **as much data from TradingView as possible**
(2026-12-16). He trades the eight FX majors, so the 10Y board and its gaps against the US matter most to him;
the credit pieces are the risk backdrop he reads before a bias.

## Goals

1. **New page `bonds.html`, "Bonds & Credit"**, Markets section, after Regime. Four panels, top to bottom:
   - **Risk-off checks**: Alfie's four checks scored 0-4, for the last session and the last 5 sessions, each check
     with its number and a tick or cross; the verdict ("calm" 0-1, "rotation / in between" 2, "scare" 3,
     "genuine risk-off" 4). Under it the **credit vs equity test** (see Rules).
   - **Credit**: HYG, JNK, LQD, BKLN prices with 1d / 5d / 1m change; HYG/IEF ratio (the real-time credit read)
     with a 60-day sparkline; the spread ladder CCC, HY, BBB, IG (ICE OAS) with level, 1w and 1m change in bp and
     a 1-year percentile; flags: **"HY +50bp in a month"** and **"CCC widening faster than HY"** (CCC 1m change
     more than 2x HY's).
   - **Borrowing rate**: US 10Y real yield + HY OAS (and + IG OAS), 1-year line; beside it the split of the
     nominal 10Y change into real and breakeven legs over a chosen window (20 days, 60 days, or since a date
     Nathan picks; default 20 days), shown as a stacked bar: "of the 10Y's -29bp, -11bp real, -18bp breakeven".
   - **Global 10Y board**: US, DE, GB, JP (10Y and 30Y), CA, AU, NZ, CH, FR, IT: level, 1d / 5d / 1m change in bp,
     10Y gap against the US (bp) and its 1m change; IT-DE and FR-DE spreads with 1m change and a 60-day sparkline;
     each currency's 2s10s where a 2Y exists (US, DE, GB, JP, CA, AU from current sources).
2. **Today page**: one line in the summary, "Risk-off checks 2/4 (5d 3/4) · credit holding", linking to
   `bonds.html`. It does not repeat an HY change: Today's existing Stress cell (`stressRead`, HY level and 4-week
   change) stays as it is, so Today never shows two HY numbers that disagree.
3. **TradingView first, free feeds as backup** (Nathan's choice, approach A). Every number carries its source and
   its as-of time, visible on the page, not only in a tooltip.

## Non-goals

- No bias, no trade signals, no "buy/sell" wording. The page states what moved and how his checks score; Nathan
  forms the read (Ozkar's rule, as on the rest of the desk).
- No Tier 2 items (term premium, Treasury futures COT, duration crowding, auctions), no funding (SOFR, repo).
- No options skew (paid data), no CDX/CDS (TradingView has no symbol, checked 2026-12-16).
- No changes to the Regime page's duration x credit map; it stays as is.
- No Alfie-specific price lines (his HYG 76/77) baked in: those belong in Key Levels if Nathan wants them.

## Anti-goals (failure even if it works)

- **Silent staleness / silent source dropout** (memory: data-source pitfalls). A series that failed in both
  sources shows "no data" and its last good date, never a blank or an old number dressed as today's. A TradingView
  snapshot older than the CI snapshot is never preferred.
- **Mixed-time comparisons without saying so.** A gap or spread computed from two legs with different as-of times
  (e.g. IT 10Y live at 14:40, DE 10Y yesterday's close) shows both times.
- **False precision on FRED-lagged spreads.** ICE OAS values say "ICE via FRED, <date>" even when read through
  TradingView (FRED:BAML... symbols are the same FRED data, still a day late).
- **Raw paid data in the public repo.** From TradingView, commit only latest values and their changes (and the
  derived IT-DE / FR-DE values the task accumulates day by day). No TradingView OHLCV history. Close history from
  free public sources (Yahoo, FRED, Treasury, central banks) may be committed, as `correlations.json` already does.

## Constraints (from the project)

- Canonical repo: `C:\Users\natha\Projects\Trading System` (the OneDrive copy is retired; never edit it).
- The desk is static HTML/JS (`dashboard/desk/`), reading `dashboard/desk/data/*.json` from GitHub main; data
  changes need no deploy. Pages register in `PAGES` in `assets/desk.js`; panels are render functions in `desk.js`;
  shared visuals exist (sparklines, gauges, `srcLink` date stamps).
- CI "Daily desk" (`.github/workflows/whale-flow.yml`, started 4x/day by cron-job.org) runs Node collectors; every
  collector is `continue-on-error`. Collectors use `scripts/lib/corr-sources.mjs` (`fred`, `cb2y`, Yahoo) and
  `scripts/lib/fast-sources.mjs` (Treasury / NY Fed same-evening values, `src` stamps).
- The TradingView MCP (`mcp-tv-*`) works only inside a Claude session, never in CI. Local Claude scheduled tasks
  already commit desk data (news brief, country reads); same pattern here.
- TradingView notes: `mcp-tv-get-symbol-data-batch` returns live quotes for ETFs and TVC yields (checked
  2026-12-16, all 19 Tier 1 symbols "streaming"); FRED-type symbols need `mcp-tv-get-ohlcv` (memory).

## Approaches considered

- **A. TradingView first, free feeds as backup (picked by Nathan).** A CI collector always writes a full snapshot
  from free sources; a local scheduled Claude task writes a TradingView snapshot twice a day; the page takes, per
  series, whichever is newer. Desk stays current if the PC is asleep; Italy, France and NZ (no free daily source)
  go stale visibly instead of wrong.
- **B. TradingView only.** Simplest, but PC off or task failure = whole page stale.
- **C. Free feeds only.** Most robust, but no daily Italy / France / NZ 10Y and credit ETFs only at Yahoo's lag;
  against Nathan's "as much TradingView as possible".

## Design

### Data flow

```
CI (4x/day)   scripts/desk-bonds.mjs            -> dashboard/desk/data/bonds.json      (src: free feeds)
Local task    Claude pulls TV via MCP -> raw files in OS temp
              node scripts/desk-bonds.mjs --tv <dir> -> dashboard/desk/data/bonds-tv.json (src: TradingView)
Desk          bonds.html loads both, merges per series (newer as-of wins), then computes the checks
```

Two files, never one: CI and the local task commit at different times and must not race on the same file.

**One script, two input modes.** `scripts/desk-bonds.mjs` with no flag fetches free sources and writes close
history plus latest values; with `--tv <dir>` it reads the small quote and summary files the task saved and writes
latest values (with time) plus the accumulated IT-DE / FR-DE series. All math lives in
`dashboard/desk/assets/bonds-logic.js`, a UMD file like `desk-logic.js` (loaded by the page with a script tag,
imported by Node for the collector and for unit tests), because Pages publishes only `dashboard/`.

### Series and sources

| Series | TradingView (primary) | Free fallback (CI) |
|---|---|---|
| HYG, JNK, LQD, BKLN, IEF | AMEX:HYG, AMEX:JNK, AMEX:LQD, AMEX:BKLN, NASDAQ:IEF | Yahoo |
| VIX | CBOE:VIX (or TVC:VIX) | Yahoo ^VIX |
| S&P (for credit vs equity) | CME_MINI:ES1! | Yahoo ES=F, then ^GSPC |
| HY, CCC, BBB, IG OAS | not pulled: TradingView's FRED:BAML symbols are the same day-late FRED data | FRED direct |
| US 2Y, 10Y nominal | TVC:US02Y, TVC:US10Y | Treasury fast source, then FRED DGS2/DGS10 |
| US 10Y real, 10Y breakeven | none live: FRED:DFII10 via TV is the same lag | Treasury fast source (DFII10, T10YIE), then FRED |
| DE, GB, JP, CA, AU 10Y (+ JP 30Y) | TVC:DE10Y, GB10Y, JP10Y, JP30Y, CA10Y, AU10Y | Bundesbank, BoE, MoF Japan, Bank of Canada, RBA (extend `cb2y` to a tenor argument) |
| DE, GB, JP, CA, AU 2Y | TVC:DE02Y, GB02Y, JP02Y, CA02Y, AU02Y | existing `cb2y` |
| FR, IT, NZ, CH 10Y | TVC:FR10Y, IT10Y, NZ10Y, CH10Y | none daily: "TradingView only", stale flag when old |

**What TradingView supplies: the latest value, not history.** An MCP response cannot be written to disk except by
the model retyping it, which for ~25 series x 70-260 bars twice a day is costly and can corrupt numbers silently.
So the task makes one `mcp-tv-get-symbol-data-batch` call (columns `close`, `change_abs`, `update_mode`) for every
TradingView symbol and saves that small result. History (typical moves, 1m changes, sparklines, percentiles) comes
from the CI snapshot's free-source closes; the live TradingView value replaces or extends the last point.
Exception, the four series with no free daily source (FR, IT, NZ, CH 10Y): the task also makes two
`mcp-tv-get-ohlcv` calls each with `summary: true` (count 6 and 22) to get 5-day and 1-month changes, and
`desk-bonds.mjs --tv` appends each day's IT-DE and FR-DE value to the series already in `bonds-tv.json`, so their
sparklines fill in over time (seeded once at build time from a TradingView pull in-session).

### Rules (all in `bonds-math.mjs`, thresholds in one exported `RULES` object)

- **1-day = today so far.** The 1-day move is the latest value against the previous completed close: intraday when
  a TradingView value from today is the newest, otherwise the last session. The page labels which ("live 14:40" or
  "last session <date>"). Typical moves always use completed sessions only.
- **Typical move** = standard deviation of daily changes over the 60 sessions before the window (bp for yields and
  spreads, % for prices), same method as Unusual moves on Today.
- **Risk-off checks**, each passes when the move is in the risk-off direction and at least 1 typical move
  (5-day window: 1 typical move x sqrt 5):
  1. Treasuries bid: US 10Y yield down.
  2. Curve bull steepens: US 2s10s up while the 2Y is down.
  3. VIX up (points).
  4. Credit wider: HYG/IEF down (live). The HY OAS change is shown beside it but does not decide, since it lags.
  Score 0-4 for 1 day and 5 days; verdict words as in Goals.
- **Credit vs equity test** (5 days): S&P down 1+ typical move and HYG/IEF not down 1 typical move = "stocks down,
  credit holding: positioning"; both down = "credit falling with stocks: real break"; S&P up while HYG/IEF down 1+
  = "credit not confirming the bounce". Otherwise "no signal".
- **Flags**: HY OAS +50bp or more over 21 sessions; CCC 21-session change more than 2x HY's while both widen.
- **Borrowing rate** = DFII10 + HY OAS (and + IG OAS), on dates both have. **10Y split** over the window: real
  leg = DFII10 change, breakeven leg = T10YIE change, nominal = DGS10 change (the two legs sum to it up to rounding;
  show the residual if it exceeds 2bp).
- **Gaps**: 10Y minus US 10Y in bp; IT-DE, FR-DE in bp. A gap is computed only when both legs have a value; it
  carries both as-of times.

### Merge on the page

For each series key, start from the CI close history; if the TradingView value is newer (its date is later, or
same date and CI holds only a prior close), it becomes today's point (live). Free-source values carry a date only;
a TradingView value with today's date counts as newer than any CI value dated before today. Derived values (gaps,
checks, HYG/IEF, 2s10s, borrowing rate) are then recomputed in the browser from the merged series with
`bonds-logic.js`, so legs from different snapshots combine on one footing. Staleness: amber when a daily series is more
than 1 business day old (2 for ICE OAS), "no data" with the last good date when absent from both.

### Scheduled task "Desk bonds from TradingView"

Local Claude scheduled task, weekdays at 08:40 and 14:40 local (before London's morning and before New York's
open). Steps: `git pull --rebase` in the Projects repo; load the TradingView tools; one batch quote call and the eight
summary OHLCV calls for FR / IT / NZ / CH, each result saved as JSON into a fresh temp folder; run
`node scripts/desk-bonds.mjs --tv <folder>`; validate the JSON;
commit only `dashboard/desk/data/bonds-tv.json` ("Bonds from TradingView (<date> <time>)") and push (pull --rebase
and retry once on rejection); finish with one line naming any symbol that failed. It never edits other files and
forms no views.

## Calls I made (Nathan to check)

- Page placement: a new page rather than adding to Regime (Regime is already long; this is the daily credit read).
- Task times 08:40 and 14:40 local, weekdays only.
- Risk-off thresholds in typical moves (desk's existing method) rather than fixed bp.
- HYG/IEF, not the lagging HY OAS, decides "credit wider".
- BBB added to the spread ladder (cheap, same source) and BKLN to the credit ETFs (floating-rate loans: Alfie's
  small-cap point).

- TradingView supplies the latest values (plus 5-day and 1-month changes for FR / IT / NZ / CH), not history:
  history comes from free sources (builder check, 2026-12-16: retyping MCP history to disk is costly and error-prone).
- The 1-day move is "today so far" when a live TradingView value exists.
- Today's new line shows the checks and the credit test only; the existing Stress cell keeps the HY number.

## Left to the builder

- Exact layout and visuals within each panel, reusing existing desk components and CSS.
- How the CI workflow step is added (mirror an existing desk collector step).
- Test fixtures for `bonds-math.mjs` and for both input modes of `desk-bonds.mjs`.
- README entry for the page (desk README table) and the brain/memory pointer.
