# Usual reaction table (Drivers page): design

**Why:** tell at a glance whether a market's move today is explained by its usual drivers (US 10y yield, oil) or by
something else (positioning, a sector story, a currency shock). A big gap is a reason to look, not a signal.

**What:** one panel on the Drivers page. Rows: DXY, EURUSD, GBPUSD, USDJPY, AUDUSD, NZDUSD, USDCAD, USDCHF, AUDJPY,
S&P 500, Nasdaq 100, Russell 2000, DAX, gold. Columns: last move, expected move, gap (residual), gap in typical-gap
units, 5-day gap, fit quality, correlation to the 10y and to oil over 5/20/60 days with a strengthening/weakening mark.

**Method (per market):**
- Daily moves on dates shared by the market, the US 10y yield (^TNX) and WTI (CL=F): market % change, yield bp change,
  oil % change.
- Fit market move = a + b1·(10y bp) + b2·(oil %) by least squares over the 20 sessions before the last one.
- Expected = b1·today's 10y move + b2·today's oil move (intercept left out: it is drift, not a reaction).
- Gap = actual − expected; gap z = gap ÷ standard deviation of the fit's residuals in that window.
- 5-day gap = sum of the last 5 daily gaps, each from its own trailing 20-session fit.
- Correlation 5/20/60 days of market moves with each driver; "strengthening" when |20d| exceeds |60d| by 0.15,
  "weakening" when it falls short by 0.15.
- Fit R² under 0.1 = rates and oil explain little lately; the gap is then read as "drivers not in charge".

**Approaches considered:** (1) single driver (10y only) is simpler but misses oil days; (2) two-factor fit (chosen),
which is what the source does; (3) a full factor model with dollar/VIX is more than asked.

**Constraints:** keyless data (Yahoo, already used by desk-drivers.mjs); pure maths in `scripts/lib/reaction-math.mjs`
with node tests; read-only description, no buy/sell wording. Close times differ (DAX closes before New York), noted
on the page.
