# Desk ideas backlog (Market Macro Hub + Ozkar material)

Collecting only. Nothing here is built until Nathan says "that's all the ideas for now".

## Source A: "Mini course: VIX, credit spreads and breadth" (Ozkar, 25 Nov 2026, PDF)

Core question of the course: is market stress spreading or fading? Vol = fear, credit = is it real, breadth = how far it spread.

| # | Idea | Desk today | Data |
|---|------|-----------|------|
| A1 | Stress regime read: Healthy uptrend / Fragile top / Correction / Crisis from vol + credit + breadth, one line "stress spreading / fading" | Regime dial (04/05) exists; bounce check panel (Drivers) has RSP-SPY, IWM, realised vs VIX | derived |
| A2 | VIX panel: level with zones (15/20/30/40), rule of 16 (expected daily S&P move), VIX/VIX3M ratio with contango/inverted tag and "all-clear under 0.95" | VIX only as a number (gold stack, news facts) | Yahoo ^VIX, ^VIX3M |
| A3 | VVIX and MOVE gauges (vol of vol, bond vol; MOVE up with VIX = stress in rates too) | none | Yahoo ^VVIX, ^MOVE |
| A4 | Realised 20-day vs VIX: fear premium vs complacency tag | realised vol computed inside bounce check, not shown as its own gauge | already computed |
| A5 | Credit ladder: HY OAS + CCC + IG spreads, 1-month change, "CCC widening faster than HY" flag, "+50bp in a month" flag | HY OAS in gold driver stack only | FRED BAMLH0A0HYM2, BAMLH0A3HYC, BAMLC0A0CM (one day late) |
| A6 | HYG/IEF ratio as the real-time credit read; confirmation test "stocks down + credit calm = positioning, credit wider = funding stress" | none | Yahoo HYG, IEF |
| A7 | Breadth: % S&P above 20/50/200-day with washout (<20%) and stretched (>85%) zones; equal weight vs cap weight; small caps vs S&P | RSP-SPY and IWM inside bounce check | S5TW/S5FI/S5TH are TradingView-only (npm run tradingview); RSP/SPY/IWM on Yahoo |
| A8 | Expert extras: new highs vs lows, A/D line, McClellan, Zweig thrust, BKLN/BIZD, NFCI, SLOOS | none | mostly paid or heavy; NFCI on FRED |
| A9 | Five-minute daily routine as a checklist (curve inverted? credit move with stocks? breadth? outliers? one line) | DAILY_QUESTIONS on Today page; reaction logging (00.7) | n/a |
| A10 | Gauge threshold table + practice questions as a reference card | Playbook page | n/a |

FX link: risk-off regime drives JPY/CHF bid and AUD/NZD offered (AUDJPY), so the stress read feeds pair choice.

## Data via TradingView MCP (tested 28 Nov 2026)

Nathan pays for TradingView AI + MCP. `mcp-tv-get-ohlcv` returned daily history for CBOE:VIX3M, TVC:MOVE,
INDEX:S5FI (% S&P above 50-day), FRED:BAMLH0A3HYC (CCC spread). The quote batch tool misses index/FRED symbols;
use OHLCV for those. Economic calendar gives confirmed central-bank dates and UTC times.

Constraint: the MCP is only reachable from a Claude session, not from GitHub Actions. Any desk panel fed by it
must be written by a local scheduled Claude task (like desk-news-brief) that commits a JSON, not by nightly CI.

Fri 27 Nov read: VIX 23.81 / VIX3M 23.82 (ratio about 1.00, at the line), MOVE 95.3, S&P above 50-day 63.4%,
CCC spread 14.17% (above the course's 10% stress line), HYG 76.61.
