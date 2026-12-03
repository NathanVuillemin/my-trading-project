# Desk v2, stage 1 (app frame, save layer, Bias) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `/desk/v2/` with the new navigation and a complete Bias page (read, write, pairs, linked markets), and make the old Bias page read-only.

**Architecture:** A Vite + React + TypeScript app in `desk-app/`, built by the Daily desk workflow into `dashboard/desk/v2/` (not committed) and deployed with the rest of `dashboard/`. It reads and writes the same `dashboard/desk/data/*.json` files as the current desk through a typed port of the current GitHub save layer, with the same browser keys, so a token or local-test session carries over. Later stages (Today, other My Book pages, Markets, Knowledge, switch-over) get their own plans.

**Tech Stack:** Vite 6, React 18, TypeScript 5 (strict), react-router-dom 6 (HashRouter), Vitest 2 + @testing-library/react + jsdom, pnpm. Plain CSS with tokens. No UI kit, no chart library (inline SVG).

**Spec:** `docs/superpowers/specs/2026-12-03-desk-v2-design.md`

## Global Constraints

- Dark palette only; start from `dashboard/desk/assets/desk.css` `:root` tokens (`--bg #0b0f14`, `--panel #121820`, `--line #243040`, `--text #e4eaf1`, `--muted #8a97a8`, `--accent #6aa8ff`, `--bull #34c37a`, `--bear #f0606a`, `--warn #e7b04a`). Green/red only for direction, amber only for "look at this".
- Every data box shows the date of its newest data.
- Browser keys are shared with v1 and must not change: `desk.gh.token` (localStorage), `desk.store` (sessionStorage, `'local'` = local test mode), `desk.local.<name>` (localStorage, local-mode copies). `?store=local` / `?store=github` switch modes.
- GitHub target: owner `NathanVuillemin`, repo `my-trading-project`, branch `main`, dir `dashboard/desk/data`.
- Save in v2 only: schema changes are additive (new fields only, never rename or remove); v1 must still render every file.
- The desk never forms a view: no calls, scores only from Nathan's own conviction.
- A failed v2 build must not block the Pages deploy of the current desk; build output is never committed.
- Copy: plain, short, sentence case, currencies as codes (USD, AUDJPY). No jargon in labels.

## Review Focus

1. **A currency with no bias, or a bias written before sections existed** (entry has only `text`): page must render the text and open the checklist, never crash. Test in Task 6.
2. **Save conflict / failure** (HTTP 409/422 twice, 401/403, offline): message shown, typed text kept in the form, nothing lost. Test in Task 2 and Task 7.
3. **Navigating away with unsaved text** (other currency, other page, closing the tab): confirm first. Test in Task 7.
4. **A correlation link with no data** (`status: 'no data'`, `r20` missing, e.g. nzdusd-gdt, usdchf-spread_chf): row shows "no data yet", other rows still render. Test in Task 8.
5. **Phone width (360px)**: left list becomes a sideways strip, panes stack, no horizontal page scroll. Check in Task 11.

---

## File Structure

```
desk-app/
  package.json, tsconfig.json, vite.config.ts, index.html, .gitignore
  src/
    main.tsx                 HashRouter + App
    App.tsx                  routes
    theme.css                tokens + base styles
    lib/store.ts             GitHub/local save layer (port of desk.js 42-145)
    lib/dates.ts             ymd, fmtDate, ageDays, viewAge, mondayOf
    lib/bias.ts              Bias types, scoring, upsert, summaries, pair suggestions, drift
    lib/links.ts             correlation link types + status words
    lib/useData.ts           React hook: load a data file with loading/error state
    shell/nav.ts             sections and pages config
    shell/Shell.tsx          top bar + left nav + outlet
    shell/Placeholder.tsx    "not in v2 yet: open in the current desk"
    bias/BiasPage.tsx        loads files, picks item from route, lays out panes
    bias/BiasNavItems.tsx    currencies / pairs / other under Bias in the left nav
    bias/BiasView.tsx        reading pane (header, section lines, watch, history, This week)
    bias/BiasForm.tsx        writing pane with checklist beside sections
    bias/PairView.tsx        two currencies side by side + suggestions + confirm
    bias/LinkedMarkets.tsx   right pane: linked markets + latest prints
    bias/ConnectGitHub.tsx   token paste panel
  test/ (colocated *.test.ts(x) next to each file is also fine)
dashboard/desk/v2/            build output (git-ignored)
scripts/correlations.mjs      + latest value per series on each link
dashboard/desk/data/bias-checklist.json  + per-currency `links` list
dashboard/desk/assets/desk.js render.bias read-only
.github/workflows/whale-flow.yml  build step
```

Routes (hash): `#/today`, `#/book/bias`, `#/book/bias/:item` (item = `USD`, `AUDJPY`, or a bias id for equities/commodities), `#/book/:page`, `#/markets/:page`, `#/knowledge/:page`. Default route `#/book/bias/USD`.

---

### Task 1: App scaffold, build into `dashboard/desk/v2/`, CI step

**Files:**
- Create: `desk-app/package.json`, `desk-app/tsconfig.json`, `desk-app/vite.config.ts`, `desk-app/index.html`, `desk-app/src/main.tsx`, `desk-app/src/App.tsx`, `desk-app/src/theme.css`, `desk-app/src/App.test.tsx`
- Modify: `.gitignore` (add `dashboard/desk/v2/` and `desk-app/node_modules/`), `.github/workflows/whale-flow.yml` (step before "Upload dashboard for Pages")

**Interfaces:**
- Produces: `pnpm --dir desk-app test`, `pnpm --dir desk-app build` (writes `dashboard/desk/v2/index.html`); `vite.config.ts` `base: './'`, `build.outDir: '../dashboard/desk/v2'`, `emptyOutDir: true`.

- [ ] **Step 1: Write the failing test** `App.test.tsx`: renders `<App />` inside `HashRouter`; expects text `Today`, `My Book`, `Markets`, `Knowledge` (top bar placeholder for now).
- [ ] **Step 2: Run** `pnpm --dir desk-app test` → FAIL (no App).
- [ ] **Step 3: Implement** scaffold: `App` renders a `<header>` with the four section labels. `theme.css` holds the Global Constraints tokens on `:root`, `body{background:var(--bg);color:var(--text);font:15px/1.5 Inter,system-ui,sans-serif}`.
- [ ] **Step 4: Run** test → PASS. Run `pnpm --dir desk-app build` → `dashboard/desk/v2/index.html` exists and references `./assets/…` (relative).
- [ ] **Step 5: CI.** In `whale-flow.yml`, before "Upload dashboard for Pages", add step "Build desk v2" with `continue-on-error: true`: `corepack enable && pnpm --dir desk-app install --frozen-lockfile && pnpm --dir desk-app build`. It must run after "Commit snapshots" so the output is never staged (and `.gitignore` covers it anyway).
- [ ] **Step 6: Commit** (include `desk-app/pnpm-lock.yaml`; the repo has no pnpm workspace, so `desk-app` installs on its own) `feat(desk-v2): scaffold app, build into dashboard/desk/v2`.

### Task 2: Save layer `lib/store.ts`

**Files:** Create `desk-app/src/lib/store.ts`, `desk-app/src/lib/store.test.ts`

**Interfaces:**
- Produces:
  - `GH = { owner, repo, branch, dir }` (values from Global Constraints)
  - `isLocalMode(): boolean`, `applyStoreParam(search: string): void` (call once at startup)
  - `token: { get(): string; set(v: string): void }`
  - `canSave(): boolean`
  - `loadDeployed<T>(name: string, optional?: boolean): Promise<T | null>` fetches `../data/${name}.json` (v2 lives one folder below `dashboard/desk/`)
  - `loadLive<T>(name: string, optional?: boolean): Promise<T | null>` same order as v1: local copy in local mode; GitHub API with token; raw.githubusercontent `?t=`; deployed copy
  - `update<T>(name: string, change: (d: T | null) => T, message: string): Promise<{ data: T; commit: string }>` (`commit` = `'local'` in local mode, else 7-char sha); re-reads before each try, 2 tries on 409/422; error text for 401/403 `"GitHub save: HTTP 403 (token missing or lacks Contents write on this repo)"`; after two conflicts `"GitHub save: file kept changing, try again"`
  - module cache keyed `live:<name>`, updated after a save

- [ ] **Step 1: Write failing tests** (mock `fetch`, jsdom storage):
  - `local mode save writes desk.local.biases and returns commit 'local'`
  - `applyStoreParam('?store=local') sets sessionStorage desk.store = 'local'; '?store=github' removes it`
  - `update retries once on 409 then succeeds` (two GET+PUT pairs; second PUT 200 with `commit.sha 'abcdef123'` → `commit === 'abcdef1'`)
  - `update throws the 403 message`
  - `update throws 'file kept changing' after two 409s`
  - `loadLive without token falls back to raw then deployed` (raw 500 → deployed 200)
  - `UTF-8 round trip: text with "é" and "–" survives encode/decode`
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** as a typed port of `dashboard/desk/assets/desk.js` lines 42-145 (keep base64 helpers' TextEncoder approach).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(desk-v2): typed GitHub/local save layer`.

### Task 3: Bias model `lib/bias.ts` and `lib/dates.ts`

**Files:** Create `desk-app/src/lib/bias.ts`, `desk-app/src/lib/dates.ts`, tests beside them.

**Interfaces:**
- Produces (`bias.ts`):
  - `type Direction = 'bullish' | 'bearish' | 'neutral'`; `type Timeframe = 'days' | 'weeks' | 'months'`; `type Group = 'currency' | 'pair' | 'equity' | 'commodity'`
  - `type Econ = Partial<Record<'growth' | 'labour' | 'inflation' | 'other', string>>`
  - `type Sections = Partial<Record<'economy' | 'bank' | 'priced' | 'drivers' | 'positioning', string>>`
  - `type Leg = { ccy: string; direction?: Direction; conviction?: number; timeframe?: Timeframe; date?: string }`
  - `type BiasEntry = { date: string; direction: Direction; conviction: number | string; timeframe: Timeframe; text: string; watch: string; sections?: Sections; econ?: Econ; notes?: string; legs?: { base: Leg; quote: Leg } }`
  - `type Bias = { id: string; instrument: string; group: Group; history: BiasEntry[] }`; `type BiasFile = { biases: Bias[] }`
  - `CCYS = ['USD','EUR','GBP','JPY','CHF','CAD','AUD','NZD']`, `PAIR_ORDER = ['EUR','GBP','AUD','NZD','USD','CAD','CHF','JPY']`, `BIAS_SECTIONS`, `ECON_PARTS` (labels Growth, Labour, Inflation, Other), `BIAS_GAP = 4`
  - `convNum(c): number` (1-5; `low/medium/high` → 2/3/4; else 3), `entryScore(e?): number`, `ccyBias(biases, ccy)`, `ccyScore(biases, ccy)`
  - `econOf(e?): Econ` (falls back to `{ other: sections.economy }`), `econText(e: Econ): string` (`"Growth: …\nLabour: …"`, same as v1)
  - `summaryLine(text: string, max = 140): string`: first sentence (split on `. `, `! `, `? ` or newline), trimmed, cut at `max` with `…`
  - `upsertBias(file: BiasFile | null, instrument, group, entry): BiasFile`: same semantics as v1 `upsertBias` (desk.js 1376): same-day entry replaced, later day prepended, new item id `b-<base36 time>`; **preserves unknown fields** on the item and the file
  - `pairSuggestions(biases): { pair; base; quote; gap; dir: Direction; conviction: number }[]` and `pairDrift(biases, pairBias): string[]`: ports of desk.js 1357-1373
  - `pairOf(a, b): string` market-convention order by `PAIR_ORDER`
  - `type Checklist = { note: string; sentence: string; steps: { key: string; title: string; question: string; ask: string; where: string[]; link: string | null }[]; currencies: Record<string, Record<string, string[]>>; links?: Record<string, string[]> }` (shape of `dashboard/desk/data/bias-checklist.json`; `links` added in Task 8)
- Produces (`dates.ts`): `ymd(d?)`, `fmtDate(iso)` (as desk.js 293), `ageDays(iso)`, `viewAge(iso)` (`today` / `1 day old` / `N days old`), `mondayOf(iso): string`

- [ ] **Step 1: Write failing tests** with `dashboard/desk/data/biases.json` copied as fixture `test/fixtures/biases.json`:
  - `entryScore`: bullish 3 → 3; bearish 'high' → -4; neutral 5 → 0
  - `summaryLine('Growth still good. JOLTS flat.') === 'Growth still good.'`; 200-char sentence → 140 chars ending `…`
  - `econOf` on an entry with only `sections.economy` → `{ other: <that text> }`
  - `upsertBias` same day replaces, next day prepends, keeps `history.length` otherwise; keeps an unknown item field `x: 1`
  - `pairSuggestions` with USD +3 and CHF bearish 2 → includes `USDCHF`, gap 5, dir bullish
  - `pairOf('JPY','AUD') === 'AUDJPY'`
  - `viewAge(ymd())==='today'`, `mondayOf('2026-12-03')==='2026-11-30'`
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(desk-v2): bias model and date helpers`.

### Task 4: Shell: top bar, left nav, routes, placeholders

**Files:** Create `desk-app/src/shell/nav.ts`, `Shell.tsx`, `Placeholder.tsx`, `Shell.test.tsx`; modify `App.tsx`.

**Interfaces:**
- Produces: `SECTIONS: { id: 'today'|'book'|'markets'|'knowledge'; label: string; pages: { id: string; label: string; v1: string }[] }[]` with, in order:
  - today: Today (`index.html`)
  - book: Bias (`bias.html`), Trades (`trades.html`), Kill Switches (`kill-switches.html`), Key Levels (`levels.html`), Ideas (`ideas.html`), Review (`review.html`), Scorecard (`scorecard.html`)
  - markets: Regime, Drivers, Stress (`null`, new), Positioning, Countries, Holdings
  - knowledge: Playbook, Technical Setup (`technical.html`)
- `Shell` props: `{ navItems?: ReactNode }` rendered under the active page in the left nav. `Placeholder` shows "This page is not in v2 yet." and a link `../<v1>` "Open it in the current desk" (or "New page, coming in a later stage" when `v1` is null).
- Top-bar order: Today, My Book, Markets, Knowledge. Active section underlined in accent, active page in accent.

- [ ] **Step 1: Failing tests:** `#/book/trades` renders Placeholder with link `../trades.html`; clicking "Markets" goes to `#/markets/regime`; default `#/` redirects to `#/book/bias/USD`; left nav for book lists the 7 pages in order.
- [ ] **Step 2-4:** run fail, implement, run pass. Layout CSS: grid `200px minmax(0,1.5fr) minmax(0,1fr)` for three-pane pages; under 900px one column, nav as horizontal scroll strip.
- [ ] **Step 5: Commit** `feat(desk-v2): navigation shell and routes`.

### Task 5: Data hook and Bias page frame

**Files:** Create `desk-app/src/lib/useData.ts`, `desk-app/src/bias/BiasPage.tsx`, `BiasNavItems.tsx`, `BiasPage.test.tsx`.

**Interfaces:**
- Consumes: `loadLive` (Task 2), bias helpers (Task 3), `Shell` (Task 4).
- Produces: `useData<T>(names: string[]): { data: Record<string, T | null>; loading: boolean; error: string | null; reload(): void }`.
- `BiasPage` loads `biases`, `bias-checklist`, `correlations`, `country-reads`, `scorecard-index` and the current week's `scorecard-<monday>` (monday from `scorecard-index`'s newest week ≤ today; optional), then renders `Shell` with `BiasNavItems` and the middle/right panes for the route item.
- `BiasNavItems`: group "Currencies" (8 rows: code + signed score, green when > 0, red when < 0, `·` when no bias), "Pairs" (confirmed pair biases, then "suggested" rows from `pairSuggestions` with a muted tag), "Other" (equity/commodity biases, plus "+ New" row). Selected row has the accent inset bar.

- [ ] **Step 1: Failing tests** (fixtures for the five files): nav shows `USD +3`, `JPY +4`, `AUD +3`, `EUR ·`; route `#/book/bias/EUR` shows middle text "No bias yet"; loading state shows "Loading…"; a failed `correlations` load still renders the middle pane (right pane shows "Linked markets unavailable").
- [ ] **Step 2-4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(desk-v2): bias page frame and currency list`.

### Task 6: Reading pane `BiasView`

**Files:** Create `desk-app/src/bias/BiasView.tsx`, `BiasView.test.tsx`.

**Interfaces:**
- Consumes: `Bias`, `summaryLine`, `econOf`, `viewAge`, checklist steps (`bias-checklist.json` `steps[].key/title`).
- Props: `{ bias: Bias | null; ccy: string; checklist: Checklist; week: WeekStrip | null; onUpdate(): void; onChecklist(): void }` where `type WeekStrip = { monday: string; line: string; ifThens: { date: string; text: string }[] }` (built in `BiasPage` from the current scorecard: for a currency, its `currencies[ccy]` lean plus growth/inflation/labour levels and directions, and `events` whose `currency` is this one and whose date is in the week).
- Header: code, direction pill, `conviction N/5 · timeframe`, `written <fmtDate> · <viewAge>` pill (amber when > 7 days).
- Sections in `BIAS_SECTIONS` order with titles from the checklist; Economy shows Growth/Labour/Inflation/Other rows. Each row: title + `summaryLine`; click toggles full text (button, `aria-expanded`). Then "Also" (`notes`), Watch line, buttons Update / Checklist / History (n). History lists earlier entries (date, direction, conviction, summary of `text` or economy).
- "This week" strip under the view; click links to `#/book/scorecard`.
- Entry with only `text` (no `sections`): show the text as one block.

- [ ] **Step 1: Failing tests:** USD fixture shows `Bullish`, `conviction 3/5 · weeks`, the Economy "Other" summary line equal to `summaryLine(econ.other)`; clicking it reveals the full text; legacy entry `{text:'Old view.'}` renders "Old view."; date 10 days old → pill has class `warn`; History button reads `History (n)` with n = earlier entries.
- [ ] **Step 2-4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(desk-v2): bias reading pane`.

### Task 7: Writing pane `BiasForm` and GitHub connect

**Files:** Create `desk-app/src/bias/BiasForm.tsx`, `ConnectGitHub.tsx`, tests.

**Interfaces:**
- Consumes: `update` (Task 2), `upsertBias`, `econText`, `ymd`.
- `BiasForm` props: `{ instrument: string; group: Group; current: BiasEntry | null; checklist: Checklist; onSaved(file: BiasFile, commit: string): void; onCancel(): void }`.
- Fields: direction (bullish/bearish/neutral), conviction 1-5, timeframe; for a currency: Growth, Labour, Inflation, Other textareas, then Central bank, Priced, Drivers, Positioning textareas, Also, Watch. Beside each section (right column of the form, stacked under it on narrow screens): that step's `ask` and this currency's data points from `checklist.currencies[ccy][key]`, as a collapsible "What to put in". For equity/commodity: one text box + Watch.
- Textareas auto-grow (`field-sizing: content` with the v1 scrollHeight fallback); no scrollbars.
- Saved entry (must match v1 exactly so v1 still renders it): `{ date: ymd(), direction, conviction: Number, timeframe, sections: {economy: econText(econ), bank, priced, drivers, positioning}, econ, notes, text: '', watch }`. Commit message `Bias: <instrument> (desk v2)`.
- Unsaved-change guard: confirm on route change and `beforeunload` when any field differs from `current`.
- Errors from `update` shown above the buttons; fields keep their values.
- `ConnectGitHub`: shown above the form when `!canSave()`; paste token → `token.set`; text as v1 `connectPanel` (fine-grained token, only this repo, Contents read and write, stays in this browser) plus "or add ?store=local to try without saving".

- [ ] **Step 1: Failing tests** (mock `update`): saving USD with Growth "a" and Other "b" calls `update('biases', fn, 'Bias: USD (desk v2)')` and `fn(fixture)` yields history[0] `sections.economy === 'Growth: a\nOther: b'`, `econ = {growth:'a', other:'b'}`, `text === ''`; `update` rejecting with "GitHub save: HTTP 409" shows the message and keeps "a" in Growth; navigating to `#/book/bias/JPY` with edits asks `window.confirm` and stays on cancel; no token and not local → ConnectGitHub shown and Save disabled.
- [ ] **Step 2-4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(desk-v2): bias writing pane with checklist`.

### Task 8: Linked markets (right pane) + correlations latest values + per-currency link lists

**Files:**
- Modify: `scripts/correlations.mjs` (inside `LINKS.map`, after `buildLink`): add `lastT` and `lastD` = `{ value, chg1d, asOf }` from `daily[cfg.target]` / `daily[cfg.driver]` (last two observations; `chg1d` as % for prices, absolute for yields/spreads using the existing `kindOf`). Additive fields only.
- Modify: `dashboard/desk/data/bias-checklist.json`: add top-level `"links": { "USD": ["dxy-us2y","gold-dxy","gold-real10y"], "EUR": ["eurusd-spread_eur","eurusd-ttf"], "GBP": ["gbpusd-spread_gbp","gbpusd-spx"], "JPY": ["usdjpy-us10y","usdjpy-spread_jpy","usdjpy-wti","audjpy-spx"], "CHF": ["usdchf-vix","usdchf-spread_chf"], "CAD": ["usdcad-wti","usdcad-spread_cad","usdcad-spx"], "AUD": ["audusd-ironore","audusd-copper","audusd-usdcny","audusd-spread_aud"], "NZD": ["nzdusd-gdt","nzdusd-usdcny","nzdusd-spread_nzd","nzdusd-spx"] }` and update its `note`.
- Create: `desk-app/src/lib/links.ts`, `desk-app/src/bias/LinkedMarkets.tsx`, tests.

**Interfaces:**
- `links.ts`: `type Link` (fields of a `correlations.json` link used here: `id, target, driver, labelT, labelD, typical, story, r20?: {r, normal:{p10,p50,p90}}, state?: 'in'|'out', breaking?, wrongWay?, status?, lastT?, lastD?`); `linkStatus(l: Link): { word: 'holding'|'breaking now'|'not holding now'|'no data yet'; tone: 'ok'|'warn'|'muted' }` (in → holding; in and breaking → breaking now, warn; out → not holding now, warn; no `r20` or `status` set → no data yet, muted); `type Print = { series: string; period: string; released: string; actual: number; previous: number; consensus: number | null; also?: string }`; `type CountryReads = { updated: string; currencies: Record<string, Partial<Record<'inflation'|'growth'|'labour', Print>>> }` (shape of `country-reads.json`).
- `LinkedMarkets` props: `{ ccy: string; links: Link[]; ids: string[]; reads: CountryReads | null }`. One row per id: driver label and `lastD` value/change/date (target for DXY/gold rows where the currency is the driver's side: show both target and driver values on one line), `story`, a meter from -1 to 1 with the p10-p90 band shaded and the r20 dot (amber dot when tone warn), and the status word. Below: "This economy's latest prints" from `country-reads.json` `currencies[ccy]` (inflation, growth, labour: series, period, actual vs consensus, previous, released date). Pair view: union of both currencies' ids.
- Newest-data date shown in the pane corner (max `asOfT/asOfD`).

- [ ] **Step 1: Failing tests:** `linkStatus` for state in → holding; in+breaking → breaking now; out → not holding now; `{status:'no data'}` → no data yet. `LinkedMarkets` for USD with fixture renders 3 rows, the gold-dxy row says "not holding now"; nzdusd-gdt without r20 renders "no data yet" and the other NZD rows still render; prints block shows `PCE price index YoY` `3.8` vs `3.8`.
- [ ] **Step 2:** run `node scripts/correlations.mjs` locally, confirm each link has `lastT`/`lastD` (or null when no data) and file still parses; v1 Drivers page renders unchanged (open `dashboard/desk/drivers.html?store=local` via `npm run desk`).
- [ ] **Step 3-4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(desk-v2): linked markets pane; correlations emit latest values`.

### Task 9: Pairs and other markets

**Files:** Create `desk-app/src/bias/PairView.tsx`, test; modify `BiasPage.tsx`.

**Interfaces:**
- Consumes: `pairSuggestions`, `pairDrift`, `upsertBias`, `BiasView`, `BiasForm` (group pair/equity/commodity).
- `PairView` props: `{ pair: string; biases: Bias[]; pairBias: Bias | null; onConfirm(pair): Promise<void> }`. Shows base and quote currency views side by side (header + section summaries, read-only), the gap, drift warnings, and either the confirmed pair bias (BiasView without checklist) or a "Confirm as pair bias" button for a suggestion.
- Confirm writes exactly v1's entry (desk.js 1547-1554): `{ date, direction, conviction, timeframe: shorter of the two legs' timeframes, text: '<BASE> <dir> <n>/5 vs <QUOTE> <dir> <n>/5.', watch: '', legs: { base, quote } }`, message `Bias: confirm <PAIR> (desk v2)`.
- "Other" items route by bias id; "+ New" opens `BiasForm` with group picker (equity / commodity) and instrument field.

- [ ] **Step 1: Failing tests:** `#/book/bias/USDCHF` with USD +3 and CHF -2 shows both columns and "gap 5"; Confirm calls `update` and the new item has `group:'pair'`, `legs.base.ccy==='USD'`, timeframe the shorter leg's; a confirmed pair whose leg moved shows the drift text from `pairDrift`.
- [ ] **Step 2-4:** fail, implement, pass.
- [ ] **Step 5: Commit** `feat(desk-v2): pair view and other markets`.

### Task 10: Old Bias page read-only

**Files:** Modify `dashboard/desk/assets/desk.js` (`render.bias`, from line 1413), `dashboard/desk/README.md` (Bias row).

**Interfaces:** none new. Uses `V2_BIAS_URL = 'v2/#/book/bias'`.

- [ ] **Step 1:** In `render.bias`, add a top note: "Bias is now written in desk v2. This page is read-only." with link `v2/#/book/bias/<first currency>`; remove the `+ Add bias`, `Update`, `+ write`, `Confirm`, `new-from` buttons and never render `form(...)`. Click handler keeps only `check` (open checklist).
- [ ] **Step 2: Verify** with `npm run desk` and `bias.html?store=local`: page renders all biases, no edit controls, the link opens v2; console has no errors.
- [ ] **Step 3: Commit** `feat(desk): v1 Bias read-only, points to v2`.

### Task 11: End-to-end check, deploy

- [ ] **Step 1:** `pnpm --dir desk-app test` → all pass; `pnpm --dir desk-app build` → no type errors.
- [ ] **Step 2:** Serve `dashboard/` (`npm run desk`, root = `dashboard/`), open `/desk/v2/?store=local#/book/bias/USD` in the browser pane: USD reads, Update → change Growth → Save → "Saved in this browser (local test mode)"; v1 `bias.html?store=local` shows the same new entry (proves v1 still renders v2's entries). Clear `desk.local.*` and `desk.store` afterwards.
- [ ] **Step 3:** Resize to 360px: nav strip scrolls sideways, panes stack, `document.documentElement.scrollWidth <= innerWidth`.
- [ ] **Step 4:** Push; run the Daily desk workflow (`gh workflow run whale-flow.yml`); confirm the "Build desk v2" step passed and `https://nathanvuillemin.github.io/my-trading-project/desk/v2/` loads.
- [ ] **Step 5:** Update `STATUS.md` (desk v2 stage 1 live) and the `cockpit-architecture` memory. Commit `docs: desk v2 stage 1 live`.

---

## Later stages (separate plans, after Nathan uses stage 1)

2. Today (overnight bar from the TradingView morning task, my biases, pairs to look at, daily numbers, stress read).
3. My Book: Trades journal (Planned/Open/Closed/Skipped), Kill Switches, Key Levels, Ideas, Review, Scorecard with auto if/then and its view line from the Bias Economy summaries; each v1 page read-only as its v2 page ships.
4. Markets (Regime, Drivers, Stress, Positioning, Countries without My read, old My read texts shown in bias history, Holdings) and Knowledge.
5. Switch-over: v2 to `/desk/`, v1 to `/desk/v1/`.
