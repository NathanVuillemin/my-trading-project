# Bonds from TradingView: procedure for the scheduled task

Run by the local Claude task "Desk bonds from TradingView" (weekdays 08:40 and 14:40 local). It writes
`dashboard/desk/data/bonds-tv.json`, the TradingView half of the Bonds & Credit page. The free-source half
(`bonds.json`) comes from CI (`scripts/desk-bonds.mjs` in the Daily desk workflow). TradingView MCP tools only
work inside a Claude session, which is why this half runs locally.

Run every command from `C:\Users\natha\Projects\Trading System`. Touch no file other than
`dashboard/desk/data/bonds-tv.json` and files in the temp folder below. Never edit code, never switch branches,
stash, rebase interactively or resolve conflicts by hand. Never form a view on markets: this only moves numbers.

## 0. Up to date

`git pull --ff-only origin main`. If it fails, stop and report the git message.

## 1. Quotes (one call)

Make a temp folder: `$env:TEMP\desk-bonds-tv` (create it, empty it if it exists).

Call `mcp-tv-get-symbol-data-batch` with columns `["close","change_abs","update_mode"]` and these 24 symbols:

```
AMEX:HYG AMEX:JNK AMEX:LQD AMEX:BKLN NASDAQ:IEF CBOE:VIX SP:SPX
TVC:US02Y TVC:US10Y TVC:DE10Y TVC:GB10Y TVC:JP10Y TVC:JP30Y TVC:CA10Y TVC:AU10Y
TVC:NZ10Y TVC:CH10Y TVC:FR10Y TVC:IT10Y
TVC:DE02Y TVC:GB02Y TVC:JP02Y TVC:CA02Y TVC:AU02Y
```

Save the whole JSON response, unchanged, as `quotes.json` in the temp folder.

## 2. Changes for the four TradingView-only 10Ys

For each of FR10Y, IT10Y, NZ10Y, CH10Y (symbol `TVC:<KEY>`), call `mcp-tv-get-ohlcv` twice with
`summary: true`: once with `count: 6`, once with `count: 22`. Save each whole response unchanged as
`<KEY>-5.json` (count 6) and `<KEY>-21.json` (count 22) in the temp folder. Eight files.

## 3. Build

`node scripts/desk-bonds.mjs --tv "$env:TEMP\desk-bonds-tv"`

Expected: `bonds-tv.json: 24 quotes`. Then check the file:

`node -e "const j=require('./dashboard/desk/data/bonds-tv.json');if(Object.keys(j.quotes).length<20||!j.derived?.ITDE?.length)process.exit(1);console.log(j.asOf,Object.keys(j.quotes).length,'missing:',j.missing.join(',')||'none')"`

If it exits non-zero or fewer than 20 quotes came back, do not commit: `git checkout -- dashboard/desk/data/bonds-tv.json`
and report what was missing.

## 4. Publish

```
git add dashboard/desk/data/bonds-tv.json
git commit -m "Bonds from TradingView (<YYYY-MM-DD HH:MM>)" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
git push origin main
```

If the push is rejected, `git pull --rebase origin main` then push again; try up to 3 times. If it still fails,
report it and leave the commit local.

## 5. Final message

One line: time, quote count, missing symbols (or none), Italy − Germany and France − Germany in bp
(last values of `derived.ITDE` / `derived.FRDE`), and whether the push landed.
