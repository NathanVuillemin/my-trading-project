# TradingView Day Trading Setup — Reference
**Updated:** 16 July 2026 (v2 — system-matched multi-timeframe grids) · **Plan:** TradingView Premium · **Prop target:** FTMO (chart futures, execute MT5/cTrader)

## v2 layout structure (matches Final Strategy Breakdown)
Each day-trading layout is a **2×2 grid: Daily / 4H / 1H / 15m**, symbol-synced + crosshair-synced (the 41 macro layouts are single Daily charts since 16 Dec 2026, see the change log below):
- **Daily & 4H panes:** candles + Fractal Structure Break only (clean structure/orderflow read; draw zones & Gann box here)
- **1H & 15m panes:** full template (Sessions H/L + PDH/PDL, SVP HD value lines, Fractals, CVD)
- **Removed everywhere:** Anchored VWAP, Liquidity Heatmap (not part of the system)

## Drawing templates (global, in every drawing's Template menu)
- **P-D Box (Ozkar):** Gann box, levels 0 / 0.5 / 1 only — stretch across the active 4H swing (low→high bullish). A demo box sits on the NQ 4H pane; drag its anchors to the real swing.
- **Demand (open)** — green rectangle · **Supply (open)** — red rectangle · **Mitigated zone** — gray rectangle. Re-style a zone to gray the moment price taps it (lesson 3: tapped = invalid).

## Alert workflow (instead of screen-watching)
After the weekly outlook, mark the open 4H zones → right-click each zone edge → Add alert ("crossing"). The chart calls you when price reaches a POI (entry-model step 2); you then watch for the sweep + 15m fractal break. 2–3 AAA setups/month means alerts do the waiting, not you.

## Layouts (all saved, autosave ON)
| Layout | Symbol | Timeframe | Executes on |
|---|---|---|---|
| Day Trading - NQ | CME_MINI:NQ1! | 15m | FTMO US100 |
| Day Trading - Gold | COMEX:GC1! | 15m | FTMO XAUUSD |
| Day Trading - BTC | BINANCE:BTCUSDT.P | 15m | Phantom (Hyperliquid perps), low leverage |

ES layout deleted 16 Jul 2026 (too correlated with NQ). BTC charted on Binance perp for volume depth; prices track Hyperliquid closely.

Original "Forex" layout left untouched as backup. Why futures symbols: real exchange volume — SVP, heatmap, and CVD are meaningless on CFD tick-volume feeds.

## Indicator template (identical on all 3)

### 1. Sessions Liquidity (Silent)
- Sessions: New York 13:00–22:00, London 07:00–16:00, Tokyo 00:00–09:00 (GMT). Sydney OFF.
- Per session: High/Low ON, Range OFF
- Style → Graphic objects: Boxes OFF, Pane labels OFF, Lines ON
- PDH/PDL enabled
- Note: the pale blue/white background banding is TradingView's built-in ETH/RTH shading (white = US regular hours), not this indicator. Kept intentionally.

### 2. SVP HD (Session Volume Profile)
- Inputs: Sessions = All, Volume = Total, Value Area = 68, Extend POC/VAH/VAL Right = ON
- Style: Volume profile histogram OFF — only 3 lines show:
  - POC: purple, thickness 2
  - VAH / VAL: purple
- Purple = value. VA edges → Fakeout setup; POC → Mean Reversion setup.

### 3. Anchored VWAP
- Color: orange, bands (Plot rows) OFF
- Anchor: 2026-07-10 15:00 (July swing high before current selloff) — **placeholder on Gold/ES; re-anchor to the HTF swing that started each instrument's current macro move** (Inputs → Year/Month/Day/Hour)

### 4. Liquidity Heatmap (Nephew_Sam_)
- Kept with original inputs — zones are small red/green blocks, acceptable
- If it ever gets noisy: raise its minimum-size filter until ~3–6 zones per session, or hide via legend eye

### 5. Fractal Structure Break Indicator
- Unchanged (2 Solid 2 Dotted 50). Black = structure. Nothing else on the chart may be black.

### 6. CVD — Cumulative Volume Delta (TradingView built-in)
- Bottom pane, anchor period 1D
- Use: absorption confirmation at sweep levels. Sweep of a low + CVD still falling + price holding = institutions absorbing sell-side liquidity → A+ confirmation.

### Removed
- %R Trend Exhaustion — oscillator, not part of the location-based system.

### 7. HTF Highs (own script, `tradingview/htf-highs.pine`)
- Added 18 Nov 2026. Pine Editor → paste → Save → Add to chart, on every pane (it reads the pane's timeframe).
- Daily/weekly panes show yearly + 3-month highs; intraday panes show 6-month, monthly, weekly and previous-day highs. Each level has its own on/off per chart type in the inputs.
- Default = previous completed period (PYH, P3MH, PMH, PWH, PDH). Switch "Level" to "Current period" for the running high.
- Levels at the same price merge into one line ("PYH / P3MH"). Colour dark gold, so it clashes with nothing below.
- PDH overlaps Sessions Liquidity's PDH/PDL: turn one off.
- v3 (18 Nov 2026, styled after Fabio's chart): thin 1px line from the wick that made the high to the right edge of the visible chart, one colour per level (Y blue, 6M green, 3M purple, M red, W orange, D grey), short tag above the line end. Hover a tag for the exact price. If the wick is older than the chart's loaded history the line starts at the period open instead.

### 8. Event Levels (Alfie's script, saved in the account as "Event Levels")
- High and low of each FOMC / CPI / NFP / PPI / retail-sales day in the last year, kept until price trades through. Dashed lines, name + date labels.
- Source kept locally in `tradingview/third-party/` (git-ignored: someone else's code, repo is public).
- Release dates are hard-coded (built 2026-11-17). Alfie's refresh job doesn't run here, so the chart shows a warning after 8 Dec 2026 until the dates are updated.
- On every chart of all 30 layouts (28 desk pairs + Gold + silver) since 18 Nov 2026, next to HTF Highs.
- Labels end at the last candle and run left (v4, 15 Dec 2026), so the price scale no longer clips them.
- Dates refreshed 15 Dec 2026 to the end of 2027 (Fed, BLS, BEA, Census, ECB). Currency-aware: US releases show only when USD is in the pair; the other currency's central bank / CPI / jobs dates are added pair by pair (EUR done; GBP done in v5, 15 Dec 2026: BoE, UK CPI, UK labour market, from BoE MPC 2027 provisional dates and the ONS release calendar). v6 (15 Dec 2026) adds JPY, AUD, NZD, CAD and CHF: BoJ / RBA / RBNZ / BoC / SNB, CPI and jobs, past dates from the TradingView calendar, 2027 from each official schedule. Some 2027 lists stop early because the publishers have not set them yet (JP CPI/LFS Mar, ABS CPI/Labour Force May, Stats NZ CPI Jul / HLFS May, StatCan CPI/LFS Jun); the chart names any list that has run out in an orange note bottom right. Times: CAD 8:30 ET (BoC 9:45), CHF 8:30 Zurich, Asian releases before the New York day starts. EUR/USD stays on v4 and GBP/USD on v5 (their dates are the same).
- "Group" input: Central banks / Inflation / Jobs / Growth. Macro-set-up layouts carry one hidden copy per group; switch a group on with its legend eye.
- 18 Nov 2026: on every pane of all 28 desk-pair layouts (8 majors, every cross), plus Gold and silver. The 13 pairs that had no layout (EURGBP, EURAUD, EURNZD, EURCAD, GBPCAD, AUDNZD, AUDCAD, NZDUSD, NZDCAD, NZDCHF, NZDJPY, CADCHF, CADJPY) were copied from the EUR/JPY layout (D / 1H / 4H / 15m, IC Markets feed, Fractal Structure Break + HTF Highs).
- GBP/USD became a 2x2 grid (1W / 4H / 1H / 15m) on 15 Dec 2026, set up like EUR/USD. USD/JPY, AUD/USD, NZD/USD, USD/CAD, USD/CHF and the Dollar Index (TVC:DXY) followed the same day: same 2x2 grid and the same indicator set, copied from the GBP/USD panes (per-timeframe study templates), with Volume on the 1H pane. Existing drawings and each layout's feed (IC or FOREXCOM) were kept. On DXY the Macro Board reads "No 2y yields for this pair" (an index has no base/quote currency) and Event Levels shows US releases only. The fixed drawn lines (EUR/USD 1.10 and 1y low 1.0722, GBP/USD 1y low 1.2815 and Apr-2025 low 1.2708) were removed the same day: Analyst Views (11) now draws the analyst levels with their kill switches, and its 1y high/low refreshes daily.
- 15 Dec 2026, the 21 cross layouts (every pair of EUR, GBP, JPY, AUD, NZD, CAD, CHF without USD) got the same 2x2 grid (1W / 1H / 4H / 15m, was D / 1H / 4H / 15m) and indicator set from the same templates, Volume on the 1H pane. GBP/CHF was single-pane and CHF/JPY had 3 panes; both are 2x2 now. The AUD/CHF layout held a TVC:EU02Y pane, which is now AUD/CHF 1H. Feeds kept (IC; FOREXCOM for GBP/JPY, OANDA for GBP/CHF and GBP/NZD). Event Levels shows both currencies' releases (no US releases on crosses); the Macro Board reads the base-minus-quote 2y gap (e.g. GB02Y-JP02Y). Analyst Views is loaded with no text: no analyst cross calls yet, so it shows the 1y high / low only.
- 15 Dec 2026, Gold (IC:XAUUSD) and silver (FX:XAGUSD, the feed holding its drawings; the IC 15m pane moved to FX) got the same 2x2 grid and set, with Macro Board v2 on the weekly pane. Event Levels shows US releases there.
- 15 Dec 2026, index layouts: S&P 500 (IC:US500), US2000 (IC), GER40 (FOREXCOM), JP225 (IC) and JPN225 (PEPPERSTONE) got the 2x2 grid and the macro set, merged into each chart so existing studies (FSB, Volume) stayed; Macro Board v3 on the weekly. S&P 500, GER40 and JP225 were single charts. "Day Trading - NQ" (now IC:US30, with CVD and Sessions Liquidity on the Daily / 4H / 1H / 15m day-trading grid) was left as it is.
- 15 Dec 2026, IC rule: every currency-pair layout charts the IC Markets feed so the pair can be traded from TradingView. AUD/USD, USD/CHF, GBP/JPY (FOREXCOM) and GBP/CHF, GBP/NZD (OANDA) were moved to IC. Drawings are stored per feed, so the AUD/USD (1) and USD/CHF (6) drawings were copied onto IC (the originals stay under the old feed). EUR/USD and GBP/USD were brought up to Event Levels v6.0 and Volume on the 1H; EUR/USD's fourth pane was 1H and is now 15m. All 28 desk pairs now pass: IC feed, 2x2 1W / 1H / 4H / 15m, Event Levels v6.0, Macro Board, Analyst Views, Volume.
- Same day, the non-FX macro layouts moved to IC too: silver FX:XAGUSD -> IC:XAGUSD, GER40 FOREXCOM -> IC:DE40, JPN225 PEPPERSTONE -> IC:JP225, Brent TRADENATION:BRENT -> IC:XBRUSD, Crude oil TVC:USOIL and CL NYMEX_DL:CL1! -> IC:XTIUSD (CL now shows the same WTI price as Crude oil). Drawings were copied; Brent's were rescaled (Trade Nation quotes in cents and rolls futures months, so each point was divided by that week's TN/IC close ratio, about 100-104). TradingView shares drawings across layouts by ticker, so layouts on the same IC ticker (JP225 + JPN225, Crude oil + CL) show the same drawings. Copper (FX:COPPER) and DXY (TVC:DXY) stay: IC has no copper or dollar index on TradingView.
- 15 Dec 2026, commodity layouts: Crude oil (TVC:USOIL), Brent (TRADENATION:BRENT, the feed holding the drawings), Copper (FX:COPPER) and CL (NYMEX_DL:CL1!) got the same merged 2x2 macro set with Macro Board v4 on the weekly. Crude oil's old Event Levels v1.0 was swapped for v6.0.
- 15 Dec 2026, BTCUSD layout (IC:BTCUSD; the Day Trading - BTC layout above no longer exists): same merged 2x2 macro set, Macro Board v5 on the weekly.
- 16 Dec 2026, all 41 macro layouts (28 FX pairs, DXY, gold, silver, indices, oil, copper, BTC) collapsed to **one Daily chart** at Nathan's request (AUD/JPY he set to a single 4H himself). The chart kept is the former weekly pane, so it carries the full macro set (Macro Board v6, Analyst Views, Event Levels, Extremes, HTF Highs, FSB). Crude oil and Brent had drifted to TVC:USOIL / IC:XTIUSD and were reset to IC:XTIUSD / IC:XBRUSD.

### 9. Macro Board (own script, `tradingview/macro-board.pine`)
- Added 15 Dec 2026 to the weekly pane of macro-set-up layouts (all 8 USD layouts, and the 21 crosses since the same day). Small panel top right: 2y rate gap (base minus quote) and 1-week change, the fair value it implies (daily close regressed on the gap, 120 days) and price's distance from it in sigma, then the linked markets currently moving with or against the pair (5-day changes, 60-day r > 0.35, 20-day r agreeing). v2 (same day, Gold and silver only so far): on XAU / XAG the US 10y real yield (FRED:DFII10) replaces the 2y gap (fair value = price regressed on the real yield), and on gold the dollar index (DXY) replaces the gold row. FX layouts stay on v1, which reads the same on currency pairs. v3 (same day, index layouts): stock indices (TradingView type "index") fit on the US 10y real yield (US indices) or their home 2y yield (DE02Y for GER40, JP02Y for Japan), add a home-currency row (DXY, EUR/USD, USD/JPY), and skip the S&P 500 row on the S&P itself. v4 (commodity layouts): oil and copper fit on the dollar index (DXY), skip their own row, and add the US 10y breakeven (oil) or AUD/USD (copper). v5 (BTC): crypto fits on the US 10y real yield (liquidity) and adds a Nasdaq 100 row (the desk's BTC correlation pair).
- Draws the fair-value line for the last year; sigma bands and the middle-40% range shading are optional inputs. Replaces the earlier Rate Gap Fair Value and Driver Board panels.
- v6 (16 Dec 2026, on every macro layout): FX pairs shade the chart background by 2y gap size - blue = LARGE (gap at or above 1.0 pp, input "Large gap from"), grey = SMALL (0 up to that), orange = INVERTED (below 0) - and the panel's top row names the regime in the same colour. Non-FX charts read as before. The fair-value line is a staircase on intraday charts because it is built from daily data; it is grey while the 60-day fit is weak (|r| < 0.5) and blue once it holds.

### 10. Extremes (Alfie's ATR bands, private, `tradingview/third-party/`)
- Prior closed day / week / month close ± 0.5 and ± 1 ATR(14, EMA). Hidden by default on macro-set-up layouts; weekly pane shows W+M bands, 4H D+W, 1H D.

### 11. Analyst Views (own script, `tradingview/analyst-views.pine`, account "Analyst Views")
- Added 15 Dec 2026 to every pane of the 8 USD layouts (EUR, GBP, JPY, AUD, NZD, CAD, CHF, DXY) and the 21 crosses (no views there yet); AUD/NZD/CAD/CHF have no Alfie pair call yet, so only the 1y high / low shows there. Draws each analyst view (Alfie first, Ozkar later) as a line with its kill switch and expiry, so a view never goes stale silently.
- The views live in the "views" text box (input), one line per view: `date | level | kill | expiry | Author: note | watch | status`. Kill `<1.0750` / `>1.10` = a daily close through that price ends the view. Expiry runs to 22:00 UTC that day; left blank it is date + 14 days.
- States: VALID (solid line in the author's colour: Alfie blue, Ozkar orange, dotted red kill line), KILLED (closed through the kill), EXPIRED (past expiry), or the written status (superseded / killed: reason / closed). Inactive views turn dashed grey; "show old views" hides them.
- Table bottom left (weekly pane only; off on 4H / 1H / 15m): view, level, status + expiry, kill and watch items. Footer reports bad lines.
- Can also draw the 1y high / low from daily data (input "show live 1-year high / low"). Switched off on every layout 16 Dec 2026: Nathan uses the Macro Board gap shading instead.
- Data: git-ignored `inbox/substack/chart-views.json`, kept by the daily Substack debrief (Step 4b of the substack-digest agent). `node scripts/chart-views.mjs EURUSD` renders a pair's text; in a signed-in TradingView tab, `tradingview/tv-sync-views.js` writes it into every Analyst Views instance of the open layout and saves. Changing the input needs no re-add of the indicator.

## Drawing horizontal liquidity lines
- Hold **Shift** while drawing a trend line: it locks to 0° / 45° / 90°, so flat is easy. Let go of the mouse before Shift.
- Turn on **magnet** (left toolbar, Strong) so the first click lands exactly on the wick high.
- Or use the **Horizontal ray** tool from the lines menu: one click on the wick, flat by design.

## Color discipline
purple = value (POC/VA) · orange = AVWAP · black = structure/fractals · blue/red thin lines = session H/L, PDH/PDL · red/green = candles + heatmap zones only

## Open items
1. **Real-time CME data**: TradingView shows futures ~10 min delayed without the CME bundle add-on (a few €/mo). Required before live/funded trading; optional during backtesting.
2. Re-anchor AVWAP on Gold and ES.
3. FTMO funded-account rule to encode: no order actions 2 min before/after major news (NFP, CPI, FOMC) on XAUUSD/DXY.
4. Plan: 2 weeks TradingView paper trading + session-sweep backtest (NQ, Gold) before FTMO Challenge.
