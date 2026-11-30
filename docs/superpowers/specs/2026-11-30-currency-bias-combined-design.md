# Currency biases and combined pairs: design (small change)

Draft 2026-11-30, waiting for Nathan's approval.

## Intent
For FX, Nathan writes his bias **per currency** (EUR, AUD, CHF...): direction, reasoning, the data points to watch,
and the kill switches that go with it. A combined view then puts the currencies side by side and turns the
strong-vs-weak gaps into pair biases (AUD bullish + CHF bearish = long AUDCHF). He writes individually; the desk
combines.

## Decisions (Nathan's)
- Currency biases are written one currency at a time.
- Combined view = **ranking + I confirm**: the desk ranks currencies and suggests pairs; he confirms the ones he
  wants, and each confirmed pair becomes a saved pair bias (trades, kill switches and levels can link to it).

## My calls
- Bias page order: Currencies, Strength ranking, Combined pairs, Equities, Commodities.
- Currencies: the 8 majors (USD EUR GBP JPY CHF AUD NZD CAD) always listed; one with no bias shows "+ write".
- Currency bias fields: direction, conviction, timeframe, reasoning, **data points to watch** (new field, also offered
  on equities and commodities). Kill switches: the existing links (kill switch "For bias") show under each bias.
- Ranking out of 5 (Nathan, 2026-11-30): conviction is rated **1-5** on every bias (replaces low/medium/high).
  Score = +conviction when bullish, -conviction when bearish, 0 neutral, so each currency sits between -5 and +5.
- Ranking: horizontal bars from -5 to +5, strongest at top (blue bullish, red bearish).
- Suggestions: every major pair where both currencies have a written bias and the two scores differ by 4 or more
  (an unwritten currency is not a view; found in testing, it flooded the list), widest gap first, in market quoting
  (AUDCHF, not CHFAUD), long when the base currency scores higher. Already-confirmed pairs are not suggested again.
- Confirm: saves a pair bias with direction from the gap, conviction = gap / 2 rounded, capped at 5
  (gap 4 = 2/5, gap 10 = 5/5), and a snapshot of both currencies' views (direction, conviction, date). He can then edit it like any bias and add
  a pair-level note.
- Drift flag on a confirmed pair: "currency view changed since" when either currency bias was updated after the
  pair was confirmed; "currencies now say the other way" when today's scores point the other direction.
- The scorecard hint ("this week's pairs with no bias") stays, and now opens a pair bias.

## Approaches
1. **Ranking + confirm, saved pair biases (picked by Nathan).** Pairs are real records: trades and kill switches can
   link to them, Review can grade them.
2. Fully automatic list, nothing saved: simpler, but nothing for trades to link to and no pair-level note.

## Data
`biases.json` items: `{ id, instrument, group: 'currency'|'pair'|'equity'|'commodity', history: [entry] }`.
Entry: `{ date, direction, conviction (1-5), timeframe, text, watch }`. Pair entries made by Confirm also carry
`legs: { base: { ccy, direction, conviction, date }, quote: { ... } }`. No live biases yet, so no migration.

## Left to the builder
Styling, wording, exact bar layout.
