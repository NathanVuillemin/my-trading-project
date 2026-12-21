# Desk pricing pull (daily scheduled task "Desk pricing pull", weekdays 18:15 Berlin)

> Since 2026-12-21 this runs as code with no model: `node scripts/pricing-scan.mjs --publish` (keyless TradingView
> scanner + public quote websocket), Windows task "Omni\Desk pricing scan", weekdays 08:30, 18:05 and 22:30. The steps
> below are the manual fallback when that script fails (log: %USERPROFILE%\.omniroute\logs\pricing-scan.log).

Pulls rate-futures prices from the TradingView MCP (at 18:15 Berlin CME and ICE are still trading: these are
latest prices, not settlements) and publishes what they imply to the desk
(`dashboard/desk/data/pricing.json`, `pricing-history.json`). The TradingView MCP is only reachable from a Claude
session, which is why this runs as a Claude desktop scheduled task and not in GitHub Actions. The 18:45 Daily desk
run then deploys it.

Repo: `C:\Users\natha\Projects\Trading System` (use absolute paths; run commands from this folder; never the old OneDrive copy).
Work on branch `main`. Do not touch any other file than the ones named here. Raw closes stay in
`data/pricing-raw/` (git-ignored) and are never committed.

0. Safety check, before anything else: `git branch --show-current` must print `main`, and `git diff --cached --quiet`
   must succeed (nothing staged). If either fails, stop: do not switch branches, stash or commit; end with
   "PRICING PULL FAILED: repo not on a clean main" and what you saw.
1. Run `node scripts/desk-pricing.mjs --symbols`. It prints JSON `{date, batch: [...], ohlcv: [...]}`.
2. Fetch the closes:
   - `batch`: call `mcp-tv-get-symbol-data-batch` in chunks of at most 50 symbols. Use each symbol's last price
     (close). Its date is the quote's own last-trade date when the tool returns one (convert to the UTC calendar
     date); only when it returns no time at all, use today. A quote whose last trade is older than today keeps that
     older date, so a holiday or a dead symbol never looks fresh.
   - `ohlcv`: call `mcp-tv-get-ohlcv` for each symbol, daily bars, count 1. Use the bar's close and the bar's date:
     the UTC calendar date of its timestamp, except a bar stamped at 12:00 UTC or later, which is a session that
     opened the evening before (CME, TVC:NZ01Y) and takes the next calendar date. Several calls per message is fine.
   - A symbol that errors ("invalid symbol", no data) is a miss: note it and go on. Far contracts that are not
     listed yet are expected misses. Retry a failing call once at most.
3. Write `data/pricing-raw/<date>.json` (date from step 1):
   `{ "retrievedAt": "<ISO now>", "quotes": { "<symbol>": { "close": <number>, "date": "YYYY-MM-DD", "via": "batch" | "ohlcv" } } }`
   Only symbols that returned a number go in `quotes`.
4. Run `node scripts/desk-pricing.mjs --build data/pricing-raw/<date>.json`. It prints one line per currency.
5. Publish:
   - `git add dashboard/desk/data/pricing.json dashboard/desk/data/pricing-history.json`
   - `git commit -m "Pricing snapshot <date>"` (skip if nothing changed)
   - `git pull --rebase --autostash`, then `git push`. If the push is rejected, pull and push once more.
   - If the rebase stops on a conflict: `git rebase --abort`, leave the local commit unpushed, and end with
     "PRICING PULL FAILED: rebase conflict" and the files named. Never resolve a conflict by editing files.
6. Final message: the build lines from step 4, the number of misses, and the commit hash. If more than 2 currencies
   printed `PROBLEM`, or the TradingView MCP was not reachable at all, start the message with
   "PRICING PULL FAILED:" and say why. Never edit code to make a run pass.
