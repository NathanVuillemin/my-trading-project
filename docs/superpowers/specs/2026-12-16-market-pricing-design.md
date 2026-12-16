# Market pricing and Fed dot plot on the desk: design

Date: 2026-12-16. Status: draft, waiting for Nathan's approval of the whole document.

## Intent

Nathan keeps hearing "what is priced" and "the dot plot" on macro podcasts. He wants both on the desk, next to the
central-bank rail, so that beside what each bank *says* (Central Bank Watch) he sees:

- what the market has priced for each of the eight banks: hikes or cuts, by when, and how sure;
- for the Fed, what the officials themselves project (the dot plot), and the gap between them and the market;
- how that pricing moved: what a print or a speech actually changed.

Today the desk shows only Market Context's one-word label ("Hikes priced") and 2Y minus policy. The scorecard has a
hand-filled "Priced 12m (bp)" field that is mostly empty. The Market Context brain note already names this gap: no
meeting-by-meeting path, no gap between pricing and anyone's expected path.

Nathan chose to build all eight currencies at once rather than the Fed first (2026-12-16).

## Goals

1. **Market path per bank (all eight).** Implied policy-rate path from rate futures, with:
   - cumulative bp priced at 3, 6 and 12 months;
   - next-meeting odds (hike / hold / cut %) where the futures allow it (see Coverage);
   - change against 1 day and 1 week ago (repricing).
2. **Fed dot plot.** Every official's dot per year-end and longer run (counts per level), median, range, central
   tendency; plus the SEP's inflation projections (PCE and core PCE medians). Keep each SEP so the drift of the
   median and the long-run dot can be shown.
3. **Gap, USD.** Market path against the dots median at each year-end, in bp.
4. **Where it shows.**
   - Rail: one compact line per currency under the existing pricing line, e.g. `Jan 82% hike · 12m +38bp · wk +5bp`.
   - New page `pricing.html` ("Rates pricing", markets section, next to Central Banks): the USD dots-versus-market
     chart (as shown in chat on 2026-12-16), a small-multiple path chart per currency, a next-meeting odds table,
     a 60-day trend of "12m priced" per currency, and a two-currency picker that shows the difference of their
     paths (pair view).
5. **Scorecard.** Prefill the scorecard's `priced12m` and `weekChange` from this feed when Nathan left them empty.
   This is data, not bias. A value he typed always wins and is never overwritten. A prefilled value is marked as
   prefilled (e.g. "auto") with its as-of date, so he can tell it from his own. (Approved by Nathan 2026-12-16.)
6. **Retrieval dates always visible (Nathan, 2026-12-16).** Every place a pricing or dots number appears shows when
   its data was last retrieved: the rail line, each chart and table on the pricing page, the dots chart (SEP date
   and when the desk last fetched it), and the scorecard prefill. Shown as a visible date, not only in a tooltip.
   Each currency carries its own date, since one contract pull can fail while the others succeed. This goes
   alongside the stale flag in Anti-goals.

## Non-goals

- No trade signals and no bias. The desk shows what is priced; Nathan forms the read (Ozkar's rule: AI does not
  form his bias).
- No scraping of RateProbability or CME FedWatch: both block scripts (Cloudflare / timeout, checked 2026-12-16).
  A plain link to RateProbability on the page is fine.
- No intraday pricing. One snapshot a day is enough for v1.
- No other banks' "own path" in v1 (RBNZ OCR track, BoE market-conditioning path). Possible later.

## Anti-goals (failure even if it works)

- **False precision.** Quarterly futures must not be shown as meeting odds. NZD from a bond yield must be marked
  rough. Every number says which instrument it came from.
- **Silent staleness.** A pricing snapshot older than 2 business days shows a loud stale flag on the rail and page,
  never a quiet old number (see data-source pitfalls: silent source dropout).
- **Paid data in the public repo.** Only derived implied rates go into the repo; raw futures closes stay in a
  git-ignored local file. Nothing from Market Context.

## Constraints

- **TradingView MCP is only reachable inside a Claude session**, not from GitHub Actions and not from the existing
  node-only scheduled task (`\Omni\Scorecard daily fill` runs `market-context-pull.mjs`, no model). So futures come
  from a local daily Claude scheduled task.
- `get_symbol_data_batch` misses some symbols that `get_ohlcv` serves (JPY TONA, dated futures). The pull uses
  batch first and OHLCV for the misses.
- FRED and the Fed's SEP page work from scripts (checked 2026-12-16), so the dot plot runs in the nightly CI.
- Desk conventions: data in `dashboard/desk/data/*.json`, loaded with `loadLive`; pure logic in
  `dashboard/desk/assets/desk-logic.js` with node tests; meeting dates in `cb-banks.json` (incomplete for 2027,
  see "Settled after the builder check").
- Finished, verified desk work is pushed to main and the Daily desk run is started without asking.

## Coverage (checked on TradingView 2026-12-16)

| Ccy | Instrument | Symbol root | Shape | Meeting odds? |
|---|---|---|---|---|
| USD | 30-day Fed funds | `CBOT:ZQ` (batch) | monthly | yes |
| USD | 3M SOFR (beyond 13 months) | `CME:SR3` (batch) | quarterly | no |
| EUR | €STR futures | `CME:ESR` (batch, thin volume) | quarterly | no |
| EUR | 3M Euribor (liquid fallback) | `EUREX:FEU3` (batch) | quarterly | no |
| EUR | ECB-dated €STR | `ICEEUR:EMP` (not yet resolved) | per meeting | yes, if it resolves |
| GBP | 3M SONIA | `ICEEUR:SO3` (batch) | quarterly | no |
| GBP | MPC-dated SONIA | `ICEEUR:MPC` (not yet resolved) | per meeting | yes, if it resolves |
| JPY | 3M TONA | `OSE:TOA3M` (OHLCV only) | quarterly | no |
| JPY | BoJ-dated TONA | `ICEEUR:BOJ` (OHLCV, `BOJ1!` works) | per meeting | yes |
| CHF | 3M SARON | `ICEEUR:SA3` (batch) | quarterly | no |
| CAD | 3M CORRA | `TMX:CRA` (batch) | quarterly | no |
| AUD | 30-day interbank cash rate | `ASX24:IB` (batch) | monthly | yes |
| NZD | none found (no NZ bank bill futures on TradingView) | `TVC:NZ01Y` 1Y govt yield | single point | no, marked rough |

So five currencies get next-meeting odds if the dated contracts resolve (USD, AUD, JPY, plus EUR and GBP), and all
eight get a 12-month priced figure.

## Approaches considered

- **A. Fed first, then the rest.** Fastest to something useful. Not chosen: Nathan wants all eight together.
- **B. All eight from futures at once (chosen).** One local daily pull, one compute module, one page. More symbol
  work up front; NZD is the weak spot.
- **C. Dot plot only.** Cheap and CI-only, but it changes four times a year and misses daily repricing. Rejected.

## Design

### Data flow

1. **Dots, nightly CI** — new `scripts/desk-dots.mjs`, step in `whale-flow.yml`:
   - find the latest SEP from the Fed's FOMC calendar page (`fomcprojtabl<YYYYMMDD>.htm` links);
   - parse Figure 2 (counts per rate level per year-end and longer run) and the projections table (PCE, core PCE,
     unemployment, GDP medians);
   - cross-check the median against FRED (`FEDTARMD`, `FEDTARMDLR`); disagreement is logged in the file, not fatal;
   - write `dashboard/desk/data/fed-dots.json`, keeping earlier SEPs (append when the date is new).
2. **Futures, local daily** — a Claude desktop scheduled task (weekdays, after the European close, e.g. 18:30
   Berlin):
   - `scripts/desk-pricing.mjs --symbols` prints the contract list to fetch (next N contracts per root, generated
     from today's date; N about 13 monthly or 8 quarterly);
   - Claude fetches closes through the TradingView MCP (batch, then OHLCV for misses) and saves them to
     `data/pricing-raw/<date>.json` (git-ignored);
   - `scripts/desk-pricing.mjs --build <raw file>` computes and writes `dashboard/desk/data/pricing.json` and
     appends one row per currency to `dashboard/desk/data/pricing-history.json`;
   - commit and push to main.
3. **Desk** reads `pricing.json`, `pricing-history.json`, `fed-dots.json`, `cb-banks.json`.

### Overnight anchors (today's rate each path starts from)

From FRED in the compute step where it exists (EFFR, SONIA, €STR, policy range); otherwise the policy rate already
in the scorecard's `auto.rates`. Each currency records which anchor it used.

### Calculations (pure functions in desk-logic.js, unit-tested)

- **Monthly-average futures (ZQ, IB) and meeting-dated futures:** implied rate = 100 − price. For a meeting month
  with d days before the meeting out of N: post-meeting rate = (avg − pre × d/N) / (1 − d/N), where pre is the
  rate going into that month; chain month to month (the FedWatch method). Odds of a move = (post − pre) / 25bp,
  split into hold / one move / two moves.
- **3M futures:** implied 3M average rate per IMM quarter, placed at the quarter's midpoint. Cumulative priced =
  implied − anchor.
- **12m priced:** path value 12 months out minus anchor, in bp; 3m and 6m the same way.
- **Repricing:** today's 12m priced minus the value 1 and 5 trading days earlier in the history file.
- **USD gap:** market path at each year-end (Dec contract) minus dots median, in bp.

### Page and rail

- Rail line per currency: next-meeting odds where available, else `12m +38bp (quarterly)`; week change; the
  retrieval date (e.g. `· 16 Dec`); stale flag.
- `pricing.html`: as in Goals 4. Dots chart: bubbles sized by number of officials, market path line, today's rate
  dashed. Visual first, numbers second (Nathan prefers visuals).

## Settled after the builder check

- **Meeting dates (first step of the build).** `cb-banks.json` has 2027 dates for USD, EUR and JPY only. GBP stops at
  2027-04-29, and CAD, AUD, NZD and CHF have only their past December 2026 meeting. The build starts by adding the
  full 2027 schedules for all eight banks from each bank's published calendar (web search where the site blocks
  scripts) and noting the source in the file. Until a bank has its next dates, it shows "12m only", never odds.
  Odds computed against a wrong date would look right and be wrong.
- **Public paths (my call).** The repo stores the implied rate per contract, rounded to 1bp, with instrument and
  date. That is enough to plot the full paths. Raw closes (price, volume) stay local in `data/pricing-raw/`
  (git-ignored). Market data, not keys or personal data, so it is fine in the public repo.
- **History on day one (my call).** One-off best-effort backfill. Pull 60 days of OHLCV for the contracts live
  today, and compute "12m priced" from whatever contracts covered each past day. Backfilled rows are marked
  `rebuilt: true`. If expired contracts aren't served, the trend starts empty and fills daily, and the week change
  appears after 5 trading days.
- **Prove the scheduled task first.** Step 1 of the plan: a test scheduled Claude task that only calls the
  TradingView MCP and writes one file. Nothing else gets built on it until that works unattended.

## Left to the builder

- Exact contract-code generation per exchange and how many contracts to pull.
- Whether EUR uses `CME:ESR` or Euribor minus a measured basis, depending on which has live prices on the day.
- Chart library: reuse whatever the desk already draws with (it draws its own SVG today).
- Exact JSON shapes, as long as each value carries its instrument and date.
- Scheduled-task wording and the exact time.
