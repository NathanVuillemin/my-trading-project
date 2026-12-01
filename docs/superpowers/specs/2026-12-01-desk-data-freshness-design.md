# Desk data freshness and source links: design

Approved by Nathan 2026-12-01.

## Intent
Nathan wants to always look at the most current data the sources allow, and to check any date himself: next to
each date, a small link to where that data point was retrieved.

## Findings
- The desk is built in GitHub's cloud. The TradingView MCP only works from Nathan's PC session, not from that job,
  so it cannot feed the desk unattended. Not used; the faster sources below are reachable from the cloud.
- Lag that can be cut (sources available sooner):
  - US nominal yields (DGS2/5/10/30, DGS3MO) and real yields (DFII5/10/30): FRED repeats the Treasury's daily
    curves one business day later. Read the Treasury's daily par and real yield curves directly: same numbers,
    published the same evening.
  - Breakevens and the 5y5y forward (T5YIE, T10YIE, T5YIFR): worked out from the Treasury curves (nominal minus
    real; forward from the 5Y and 10Y), same day.
  - 2s10s (T10Y2Y): from the Treasury curve, same day.
  - Overnight reverse repo (RRPONTSYD): New York Fed publishes it the same afternoon; FRED a day later.
  - US-hours markets (VIX, bank ETFs, equity baskets, MOVE): no run happens while the US market is open, so they
    show yesterday's close all day. Add a run during US hours.
- Lag that cannot be cut (the source itself is that slow): ICE credit spreads (HY, IG: one day), Fed balance sheet,
  TGA, H.8 deposits, Fed credit (weekly), CPI and other monthly data, COT (weekly, Friday for Tuesday), TIC, IMF.
- Broad dollar (DTWEXBGS) is the Fed's weekly H.10 release, up to a week old. Same-day alternative: DXY (Yahoo
  DX-Y.NYB), a narrower index (EUR-heavy) but the one traders watch and quote intraday.

## Decisions to approve
1. **Treasury curves replace FRED** for US nominal and real yields, breakevens, 5y5y and 2s10s. FRED stays as a
   fallback when the Treasury file fails.
2. **NY Fed replaces FRED for reverse repo.**
3. **DXY replaces the broad dollar** on the gold drivers panel (label changes to "Dollar (DXY)").
4. **A fourth run at 17:47 UTC weekdays** (18:47 his time, US session) so US markets show intraday values.
   Public repo: Actions minutes are free.
5. **Source links:** each data item carries `src` (a human page: the FRED series page, the Yahoo quote page, the
   Treasury curve page for the month, CFTC, MoF...). Each panel's date stamp becomes the per-source dates with a
   small link each, e.g. `Treasury 01/12 ↗ · ICE via FRED 30/11 ↗`, so the slow source is visible, not hidden
   behind the newest date.

## Approaches
1. **Faster official sources in the cloud job + per-source stamps (picked).** Unattended, same numbers as before.
2. TradingView MCP from his PC on a local schedule: rejected, the desk would depend on the PC being on.

## Left to the builder
Exact link targets per series, stamp styling, fallback wording.
