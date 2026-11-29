# Knowledge section and Bias page — design (small change)

Approved by Nathan 2026-11-29.

## Intent
Split the desk so My Book is only for building biases and ideas, and learning material has its own home.
Add a place to hold his bias per instrument: currency pairs, equities, commodities.

## Decisions (Nathan's)
- Fourth top header named **Knowledge**: Playbook and Technical Setup move there; future learning pages go there.
- Bias page is **fully separate** from the Scorecard. Scorecard stays as is; integration maybe later.

## My calls
- Review stays in My Book (it grades his own calls).
- My Book order: Scorecard, Ideas, Bias, Kill Switches, Key Levels, Review.
- Bias fields: instrument (typed), group (pair / equity / commodity), direction (bullish / bearish / neutral),
  conviction (low / medium / high), timeframe (days / weeks / months), reasoning text.
- History: each edit adds a dated entry (one per day per instrument; a same-day edit replaces it). Earlier
  entries listed under the current one. Age badge, amber after 7 days.
- Delete removes the instrument after a confirm.
- Kill switches not linked yet.

## Approaches
1. **New page `bias.html` + `data/biases.json`, saved through the existing `ghUpdate` store (picked).** Same pattern
   as Ideas and views.json.
2. Put biases on the Ideas page: rejected, ideas are raw inputs with their own lifecycle.
3. Fold into the Scorecard: rejected by Nathan.

## Data
`biases.json`: `{ biases: [{ id, instrument, group, history: [{ date, direction, conviction, timeframe, text }] }] }`,
history newest first.

## Left to the builder
Styling, empty-state wording, sort order within a group (newest update first).
