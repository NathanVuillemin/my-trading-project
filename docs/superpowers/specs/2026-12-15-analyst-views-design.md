# Analyst Views indicator — design

Approved 2026-12-15 (short design, small project).

## Intent

Nathan wants analyst views (Alfie first, Ozkar later) on his TradingView charts, but never as lines that
silently go stale. Every view must show when it was said, what kills it (a price or an event) and when it
expires, so he can see at a glance whether it is still valid and when to drop it. New views come from the
daily Substack debrief.

## Goals

- One indicator, "Analyst Views", that draws each view as a line with author, date, status, kill level and expiry.
- Status computed live: VALID, KILLED (daily close through the kill price), EXPIRED (date passed), or a manual
  status (an event kill such as "ECB signalled done", or "superseded").
- Live 1-year high and low (rolling, from daily data) replace the hand-drawn 1-year-low lines.
- Views update without re-adding the indicator on every chart.

## Non-goals / anti-goals

- No trade signals, entries or advice. The indicator only shows what the analyst said and whether its own
  conditions still hold.
- No analyst content in the public repo: the script is generic; the views text lives in the chart settings
  and in the git-ignored `inbox/substack/chart-views.json`.
- No view without a kill switch or an expiry: a view that comes without either gets a 14-day expiry.

## Approaches considered

1. **Pine script with views in a text-area input (picked).** Views are typed into the indicator's settings,
   one per line. Changing them is `setInputValues` on the chart instance, so there is no version bump and no
   re-add. Status is computed from price and date.
2. Plain TradingView drawings with long labels. Easy to update, but no automatic status: Nathan would still
   have to judge each line. Rejected.
3. Views hard-coded in the script. Every change is a new version, and TradingView keeps each chart on the
   version it was added with, so every chart would need the indicator re-added. Rejected.

## How it works

View line format (one per line, `|`-separated, blank lines and `#` comments ignored):

```
date | level | kill | expiry | note | watch | status
2026-12-11 | 1.10 | <1.0722 | 2026-12-22 | Alfie: euro favoured, fair value ~1.10 | ECB hikes and signals done; strong PCE 23 Dec |
```

- `date`: day the view was given (YYYY-MM-DD). The line starts there.
- `level`: price of the line, or `-` for a view with no level (table only).
- `kill`: `<price` = killed by a daily close below; `>price` = by a daily close above; `-` = none.
- `expiry`: YYYY-MM-DD; expired after the New York close (22:00 UTC) that day. Empty = date + 14 days.
- `note`: author first, then a colon (`Alfie: ...`); the author sets the colour (Alfie blue, Ozkar orange).
- `watch`: event kill switches that price cannot check, shown in the table.
- `status`: optional manual override (`killed: ECB signalled done`, `superseded`), set by the debrief.

Kill checks run on confirmed daily closes after the view date (no repaint), computed in a daily
`request.security` context so they work on any chart timeframe.

## Update flow

1. The daily Substack debrief writes each author's chart views per pair to `inbox/substack/chart-views.json`.
2. A sync step (browser pane, TradingView signed in) writes each pair's lines into the Views instance on every
   chart of that pair's layout. It runs when the desktop app session can drive the browser; otherwise on request.

## Left to the builder

Colours, label wording, table position (bottom left; Macro Board is top right, the Event Levels warning bottom right).
