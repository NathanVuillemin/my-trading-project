# Bias rail and Central Bank Watch: design (2026-12-08)

## Intent
Nathan builds most of his FX views from what central banks say and consider (brain note "2026-12-08 Desk idea -
Bias rail and Central Bank Watch"). The desk spread central-bank facts over Countries, Bias and the scorecard. Two
linked features: a right-hand glass rail with the points he uses most when writing a bias, and a Central Bank Watch
page that logs what each of the eight banks said, with a tone trail.

## Goals / non-goals / anti-goals
- Goal: one glance per currency: bank lean, next decision, tone of recent words, rate and pricing, latest prints, latest voter quote.
- Goal: a dated, sourced log per bank (statements, minutes, pressers, speeches) with speaker, voter flag, tone, quote.
- Goal: visuals first (gauge, dot trail, chips), numbers second.
- Non-goal: market pricing path meeting by meeting (Markets Desk has it), full-text archive of speeches.
- Anti-goal: the desk forming his bias. Tone is labelled a draft until he tags it; nothing writes to `biases.json`.

## Constraints
- Public repo: only official public sources and short quotes; no Market Context material beyond what the scorecard
  auto-fill already publishes (`auto.rates`).
- Keyless sources that run in GitHub Actions. RBNZ web pages refuse scripts (403): not worked around (its feed
  summary is read instead). No browser User-Agent spoofing.
- Static pages; saves through the existing GitHub contents API store.

## Approaches considered
1. **Collector + word-count draft + Nathan's tag (chosen).** Daily CI collector reads official feeds and drafts tone by
   phrase counting; Claude can redraft on request (`--pending` / `--apply`); Nathan confirms on the page. Runs every
   day without anyone, honest about being a draft, keeps the call his.
2. Claude-only tagging on request (like `country-reads.json`). Better reads, but the page goes stale between asks.
3. Nathan tags everything by hand. Most faithful, but 100+ entries a month is not going to happen.

## Decisions (my calls, stated to Nathan)
- Sources: Fed (speeches, testimony, monetary press), Dallas Fed speeches, ECB press, BoE speeches and news, BoJ
  what's new and speeches page, BoC press releases and speeches, RBA media releases and speeches, RBNZ news, SNB
  speeches and monetary policy assessments, BIS central bankers' speeches (Fed presidents, euro-area governors).
  Where they speak next: Fed Board calendar, BoC / BoE / SNB event feeds; decision days found there merge with the
  hand list.
- Non-monetary items (payments, digital euro, supervision, stability) are kept but flagged `mp: false` and left out
  of the gauges.
- Claude's drafts can carry decision facts (rate, move, vote, guidance, priority, what changed) and a one-line read;
  the rail shows the last decision's facts (statement, minutes, presser or report only). Claude can add an entry no
  feed carries (interview, fireside chat) through `--apply`.
- Voter: from `cb-banks.json` (rosters checked 2026-12-08 on official pages; Fed rotation by year; role rule where
  rosters could not be fetched).
- Tone precedence: Nathan (`cb-tones.json`) > Claude draft > word count.
- Rail: on every page except Central Banks; open by default on Today and Bias, a tab elsewhere; remembered per page.
- Meetings: hand list (December from TradingView calendar, 2027 from official calendars).

## Left open
- BoC, RBA, RBNZ 2027 decision days beyond what their calendars publish; ECB speaking calendar (script-rendered).
- AUD is thin: the RBA speeches feed is short.
- Whether Nathan wants the rail open on more pages by default.
