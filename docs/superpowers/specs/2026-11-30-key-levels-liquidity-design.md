# Key Levels: liquidity type, clearer side and status (small change)

Draft 2026-11-30, waiting for Nathan's approval.

## Intent
Nathan marks technical liquidity levels next to the fundamental ones, sometimes pairing a liquidity level with a
data print that could drive price into it. A level may belong to a bias, an idea, both, or nothing.
He did not know what Side meant, nor which Status fits a liquidity level.

## Findings
- Bias and idea links on the level form are already optional ("—"). Only the labels need to say so.
- "+ level" from a currency bias (USD) pre-fills the instrument with "USD", which has no price; a level needs a pair.

## My calls
- New family **Liquidity** with one type `liquidity` ("Resting stops and orders: prior highs and lows, equal
  highs/lows, session ranges. Price is drawn to it, then reverses or runs").
- Form labels: "For bias (optional)", "For idea (optional)".
- **Side** renamed **Role** with plain labels: resistance (sellers expected, above price), support (buyers expected,
  below price), pivot (either way). For a liquidity level it becomes: buy-side liquidity (above highs: short
  stops, breakout buys) / sell-side liquidity (below lows: long stops, breakout sells). Stored keys: cap / floor /
  pivot unchanged; liquidity uses `bsl` / `ssl`.
- **Status** for a liquidity level shows its own words on the same stored keys: untested = resting (not taken yet),
  defended = swept (taken, then reversed), broken = run (taken, kept going); reference and historical as now.
- **Who acts here** becomes **Pool** for liquidity: a select (prior day, prior week, prior month high/low, equal
  highs/lows, Asia / London / New York session, swing high/low, trendline, other).
- New optional **Catalyst** on every level: the data print or event that could move price to it, plus its date.
  The row shows it as a pill ("CPI · Wed 10 Dec"), amber when within 2 days.
- The form redraws its Role / Status / Pool choices when the type changes, keeping what was typed.
- From a currency bias, the instrument starts empty and the list shows only that currency's pairs.

## Approaches
1. **New type in `levels.json` + type-aware form (picked).** Keeps one list, one table, one data file.
2. A separate liquidity page: rejected, he wants liquidity and fundamental levels side by side.

## Data
Level gains `pool` (liquidity only), `catalyst`, `catalystDate`. `levels.json` gains family `liquidity` and type
`liquidity`.
