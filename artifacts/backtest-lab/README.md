# Backtesting Lab

Claude artifact (private). Two halves:

- **Macro**
  - *Currency ranking*: ranks the eight majors weekly by chosen macro indicators and holds the strongest against the weakest.
  - *Pricing vs Fed guidance*: compares what the market prices for the next 12 months (1y Treasury yield minus the middle of the Fed's target range) with the Fed's own dot-plot path over the same 12 months. When the market prices at least the threshold (bp) more than the Fed, the Fed is the dovish one, so the rule shorts USD. When it prices at least that much less, the rule buys USD. The partner is one of:
    - the opposite currency (strongest or weakest on "economy vs priced")
    - the other seven as a basket
    - one fixed currency

    The page also shows a sweep over thresholds and forward returns. This test covers USD only, since the Fed is the only major central bank that publishes a rate path (dot plots archived since December 2015).
- **Technical**: setups from Nathan's backtesting sessions, shown by pair and by side, with total R per target (1R, 2R, 3R before the original stop, time limit 1/3/6 months or none) and how long each was held. Logging a session (restarted empty 2026-12-22):
  1. Nathan backtests on TradingView, one Long or Short Position drawing per trade, then says the pair, timeframe and dates.
  2. Claude runs `scripts/tv-read-positions.js` in that chart page (signed-in browser) and saves the JSON it returns.
  3. `npm run backtest:import -- positions.json --from YYYY-MM-DD --to YYYY-MM-DD --tf 4H --session "EURCHF 2002-2010"` adds the trades (entry, stop, side, date, timeframe; logic left empty).
  4. `npm run backtest:check` scores them on IC Markets daily bars (keyless TradingView feed, back to 1989); rebuild and republish the page.
  5. Nathan writes the logic of each trade in the Setups table; it is saved in the page database (`logic/<setup id>`), never in this repo.

## Files

| File | What | Rebuild |
|---|---|---|
| `page.html` | page source | edit by hand |
| `index.html` | built page: `page.html` with `scripts/lib/macro-bt.mjs` and `scripts/lib/backtest-math.mjs` inlined | `node scripts/build-macro-bt-page.mjs` |
| `cot-history.json` | CFTC positioning | `node scripts/macro-bt-cot.mjs` |
| `fed-dots-history.json` | median dot per year-end for every dot plot (ALFRED FEDTARMD) | `node scripts/macro-bt-dots.mjs` (needs `FRED_API_KEY`), after each dot plot |
| `backtests.json` | technical setups and their price checks (no logic) | `npm run backtest:import`, then `npm run backtest:check` |

The page fetches its TradingView series in the browser through the TradingView connector and keeps them in its own database, never in this repo. Local check: launch config `macro-bt`, open `?mock` for synthetic data. The `#macro`, `#guidance` and `#technical` hashes open each tab.
