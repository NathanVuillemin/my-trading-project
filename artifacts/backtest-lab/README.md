# Backtesting Lab

Claude artifact (private). Two halves:

- **Macro**
  - *Currency ranking*: ranks the eight majors weekly by chosen macro indicators and holds the strongest against the weakest.
  - *Pricing vs Fed guidance*: compares what the market prices for the next 12 months (1y Treasury yield minus the middle of the Fed's target range) with the Fed's own dot-plot path over the same 12 months. When the market prices at least the threshold (bp) more than the Fed, the Fed is the dovish one, so the rule shorts USD. When it prices at least that much less, the rule buys USD. The partner is one of:
    - the opposite currency (strongest or weakest on "economy vs priced")
    - the other seven as a basket
    - one fixed currency

    The page also shows a sweep over thresholds and forward returns. This test covers USD only, since the Fed is the only major central bank that publishes a rate path (dot plots archived since December 2015).
- **Technical**: chart setups in `backtests.json`, scored by `npm run backtest:check` on daily bars. For each setup it records whether 1R, 2R or 3R was reached before the original stop, with a time limit of 1, 3 or 6 months, or none.

## Files

| File | What | Rebuild |
|---|---|---|
| `page.html` | page source | edit by hand |
| `index.html` | built page: `page.html` with `scripts/lib/macro-bt.mjs` and `scripts/lib/backtest-math.mjs` inlined | `node scripts/build-macro-bt-page.mjs` |
| `cot-history.json` | CFTC positioning | `node scripts/macro-bt-cot.mjs` |
| `fed-dots-history.json` | median dot per year-end for every dot plot (ALFRED FEDTARMD) | `node scripts/macro-bt-dots.mjs` (needs `FRED_API_KEY`), after each dot plot |
| `backtests.json` | technical setups and their price checks | `npm run backtest:check` |

The page fetches its TradingView series in the browser through the TradingView connector and keeps them in its own database, never in this repo. Local check: launch config `macro-bt`, open `?mock` for synthetic data. The `#macro`, `#guidance` and `#technical` hashes open each tab.
