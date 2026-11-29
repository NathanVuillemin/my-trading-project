# My Book: linked biases, kill switches, levels, ideas and a trade log — design

Status: draft for Nathan's approval, 2026-11-29. Builds on [2026-11-29-knowledge-and-bias-design.md](2026-11-29-knowledge-and-bias-design.md).

## Intent and why
Nathan's routine (his words, 29 Nov): he **reads** data on the desk's Markets pages (Regime, Drivers, Positioning,
Countries, Holdings), on Market Context and daily on Ozkar's Markets Desk. He **writes** his own decisions on the
desk: a bias for each FX pair he trades, and for equities and commodities because they are linked; kill switches
for those biases; key levels; and his trades. Review should update whenever a trade is logged. Ideas stay a separate,
more speculative list (podcasts, videos), but kill switches and key levels can belong to an idea as well as to a bias.

Today the desk cannot do this: kill switches link only to a currency, levels to nothing, and there is nowhere to
log a trade, so Review only grades the weekly scorecard calls. His actual trades (e.g. USDJPY and CHFJPY shorts,
November) happen with no record on the desk.

Success: he can open a bias and see its kill switches, levels and trades; log a trade in under a minute; and Review
shows how his trades did, overall and per bias.

## Goals
1. Kill switches and key levels can be tied to a bias, an idea, or both.
2. A Trades page to log trades, each tied to a bias and optionally an idea, with the result in R worked out.
3. Review shows trade results.
4. Bias rows and idea rows show what hangs off them, one click to the filtered list.

## Non-goals
- No change to the Markets pages, the Scorecard's fields or scoring, Countries, or the Today page's pair cards.
- No money, position size, fees or account balance: results are in R only.
- No broker or Hyperliquid import; trades are typed.
- No partial exits in v1: one exit price per trade (if he scales out, he types the average exit).
- Kill switches do not check prices by themselves (unchanged).

## Anti-goals (would make this a failure even if it works)
- Logging a trade takes more than one short form; if it feels like bookkeeping he will stop, as happened with the
  daily notes (none since 17 Nov).
- Existing saved data (kill switches, levels, ideas, biases, scorecards) breaks or has to be re-entered.
- A deleted bias or idea leaves links that crash a page.

## Constraints
- Static site, one script `dashboard/desk/assets/desk.js`, one JSON file per page in `dashboard/desk/data/`, saved
  through the existing `ghUpdate` / `ghRead` store; local test mode (`desk.store = local`) must keep working.
- Public repo and public site: Nathan is fine with everything here being public, trades included.
- Live prices exist only for the 28 FX pairs (`prices.pairs`); equities and commodities have none on the desk.

## Approaches
1. **Keep the pages, add links (picked by Nathan).** `biasId` / `ideaId` fields on kill switches, levels and trades;
   a new Trades page; Review reads trades; bias and idea rows show counts that link to filtered lists. Least
   rebuilding; each page stays simple; cost is moving between pages.
2. One page per bias holding its kill switches, levels and trades. Rejected: harder to see all kill switches or all
   levels at once, bigger rebuild, ideas fit awkwardly.
3. Trades as entries inside a bias's history. Rejected: Review would have to dig trades out of notes, and a trade on
   an idea with no bias would have nowhere to go.

## Design

### Data
- `killswitches.json`: each kill switch gains optional `biasId` and `ideaId`. `currency` stays (the Today page's pair
  cards and the `?ccy=` filter use it) but becomes optional; the currency list gains a blank choice. When it is left
  blank and the linked bias is an FX pair, saving fills it with the pair's base currency, so the kill switch still
  shows on that pair's card on Today (which matches on currency). A kill switch for an equity or commodity bias may
  stay without a currency; it does not show on Today, whose cards are FX pairs only.
- `levels.json`: each level gains optional `biasId` and `ideaId`. `instrument` accepts any instrument, not only the
  28 pairs (pick from the pairs plus his bias instruments, or type). Distance from price shows only where the desk
  has a price, as now.
- New `trades.json`: `{ trades: [ { id, instrument, group, direction, biasId, ideaId, opened, entry, stop, target,
  closed, exit, notes, chart } ] }`, newest first.
  - `group`: pair / equity / commodity (as on Bias). `direction`: long / short.
  - `opened`, `closed`: dates. A trade with no `closed` and no `exit` is open.
  - `target`, `ideaId`, `notes`, `chart` (a link, e.g. TradingView) optional. `biasId` expected but not forced (a
    trade on an idea alone is allowed).
  - `biasDirection`, `biasDate`: copied from the bias's current history entry when the trade is saved. A bias is one
    record per instrument and its direction can flip, so this snapshot is the only way to know later which view a
    trade was taken under. Not re-copied on later edits of the trade.
  - A trade against its bias (long on a bearish bias, short on a bullish one) is marked "against bias" on its row.
  - R is computed, never stored: risk = |entry − stop|; result R = (exit − entry) / risk for long, (entry − exit) /
    risk for short. Planned R to target the same way. Zero risk shows "—".
- `biases.json` and `ideas.json`: unchanged.

### Pages
- **Trades** (new, `trades.html`, My Book). List: open trades first, then closed, newest first. Each row: instrument,
  direction, bias and idea names (linked), entry / stop / exit, result R (coloured), dates, notes. Open FX trades show
  their live R from desk prices. One form (new / edit / delete) like the other My Book pages; picking a bias fills
  instrument, group and a default direction (bullish = long, bearish = short). Filters `?bias=<id>` and `?idea=<id>`.
- **Kill Switches** and **Key Levels**: the form gains "For bias" and "For idea" selects (blank allowed); rows show
  the bias / idea name as a link; filters `?bias=<id>` and `?idea=<id>` alongside the existing ones.
- **Bias**: each row shows "n kill switches · n levels · n trades" linking to the filtered pages, and the open trades'
  current R. Above the list, a read-only hint: this week's confirmed scorecard pairs that have no bias yet, each with
  "+ Add bias" pre-filled. (Light link only; the Scorecard itself is unchanged, per the earlier "fully separate"
  decision.)
- **Ideas**: each row shows the same counts and links.
- **Review**: new "Trades" section above the scorecard grading: closed-trade count, wins, win rate, total R, average
  R, best and worst; a table by month (month of the close date) and a table by bias: one row per bias instrument,
  split by the direction snapshot (e.g. USDJPY bearish, USDJPY bullish), with count, total R, average R; open trades
  listed with live R where available. A win is result R above 0. Existing scorecard grading kept below.
- **Nav (My Book):** Scorecard · Bias · Trades · Kill Switches · Key Levels · Review · Ideas (Ideas last: it is the
  separate, speculative list).

### Links to deleted items
A kill switch, level or trade whose `biasId` / `ideaId` no longer exists shows "(deleted bias)" / "(deleted idea)"
and still loads. Deleting a bias or idea that has linked items asks for confirmation and says how many. Re-adding
the same instrument later makes a new bias; old links are not re-attached (the confirm says so).

### Existing trades
His November trades (USDJPY, CHFJPY shorts) are not typed in by the build. He logs them himself on the Trades page
once it is live, or sends entry, stop, exit and dates in chat for Claude to enter.

## Calls made by Claude (Nathan to check)
- One bias and one idea per kill switch, level or trade (not many-to-many).
- R only, one exit per trade, no fees.
- The scorecard-to-bias hint on the Bias page (a hint, not a merge).
- Ideas moved to the end of the My Book bar.
- Blank kill-switch currency filled from a linked FX bias's base currency, so it stays on Today.
- Each trade keeps a snapshot of its bias's direction and date; Review's by-bias table splits by that direction;
  trades against their bias are marked.
- No re-attaching links when a deleted bias is re-added.
- November trades: logged by Nathan after the build, not by it.

## Left to the builder
Styling, wording of empty states, exact column order, how `?bias=` and `?ccy=` combine (AND), whether R maths lives in
a small pure helper with a unit test or is checked in the browser only.

## Verification
In local test mode: create a bias and an idea; add a kill switch and a level linked to each; log one closed winning
and one closed losing trade and one open FX trade; Bias row shows the right counts and links; filtered pages show
only the linked items; Review shows 2 closed, 1 win, 50%, correct total and average R; delete the idea, pages still
load with "(deleted idea)". Existing saved kill switches, ideas and scorecards still load unchanged.
