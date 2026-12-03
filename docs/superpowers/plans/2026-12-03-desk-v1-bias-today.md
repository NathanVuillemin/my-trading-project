# Current desk gets the new Bias and Today; desk v2 removed — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild desk v2's Bias page and Today parts inside the current desk (`dashboard/desk/`, plain JS), make Bias editable there again, then delete desk v2 (`desk-app/`, its CI build, `/desk/v2/`).

**Why:** Nathan changed his mind on 2026-12-03, after stages 1 and 2 of v2 shipped: one desk, updated in place, instead of a second app. The behaviour he approved stays the same (spec `docs/superpowers/specs/2026-12-03-desk-v2-design.md`, sections Bias, Today, Settled after the builder check). Only the method changes, from approach "A using C" to approach B.

**Architecture:** The current desk keeps its shape: thin HTML pages, `assets/desk.js` draws them, `assets/desk.css` styles them.
- Pure logic moves into a new `assets/desk-logic.js`. It follows the `assets/book-math.js` pattern: a UMD file that sets globals in the browser and is `require`d by Node tests in `scripts/lib/desk-logic.test.mjs`. That file runs with `npm run test:corr`.
- DOM code stays in `desk.js`.
- The v2 TypeScript in `desk-app/src/` is the reference implementation to port from, and its tests are the cases to port. `desk-app/` is deleted only in the last task.

**Tech Stack:** Vanilla JS (ES2020, no build), Node `node:test` for logic tests, GitHub Pages.

## Global Constraints

- Every data box shows the date of its newest data; stale data is never shown as current; a missing source shows "No data yet" and the rest of the page renders.
- Dark palette only (`desk.css :root` tokens). Green/red only for direction, amber only for "look at this".
- Saving goes through the existing `ghUpdate` / `loadLive` / `canSave` / `localMode` / `connectPanel` in `desk.js`. Same browser keys (`desk.gh.token`, `desk.store`, `desk.local.<name>`). `?store=local` keeps working.
- Saved bias entries keep the existing shape: `{ date, direction, conviction:Number, timeframe, text, sections?, econ?, notes?, watch?, legs? }`.
  - `text` is the section titles plus content, joined with blank lines, as v1 `desk.js` did before the stage-1 read-only change. That code is in git history: `git show 1ea757a~5:dashboard/desk/assets/desk.js`; check with `git log` for the commit before "read-only".
  - Schema changes are additive only.
- One rule for "holding": `linkStatus` (state in, breaking, out). No second rule.
- The desk never forms a view. Pairs to look at ranks Nathan's own scores only.
- Copy: plain, short, sentence case, currencies as codes.
- Repo is public: no personal data. Never `git add -A`. Never commit `Macro_Tracker_v5.xlsx`.

## Rulings (Claude's calls; each with its cost if wrong)

- **Today**:
  - The four new parts (overnight bar, my biases, pairs to look at, daily numbers) go at the top of the current Today.
  - The news panel moves inside the overnight detail.
  - The daily read (`DAILY_QUESTIONS` checklist and the three-line daily note) is removed, per the spec. `data/daily-notes.json` is left untouched, so nothing is deleted.
  - The other current panels stay below, unchanged: my pairs cards, my calls against price, kill switches, attribution, unusual moves.
  - Cost if wrong: the page is longer than one screen, though the first screen is the four parts. Restoring the note form is a revert.
- **Navigation**: the top bar order becomes Today · My Book · Markets · Knowledge, per the spec. The current subnav rows are kept. Only the Bias page gets the three panes (left list, middle view, right evidence). Cost if wrong: other pages keep their current layout until changed.
- **The selected Bias item lives in the hash**: `bias.html#USD`, `#EURUSD`, `#<bias id>`, `#new`. `bias.html?bias=<id>` (existing links from other pages) still works. No hash opens USD.
- **Drafts**: drafts use the key `desk.draft.<instrument>` in localStorage. Old `desk.v2.draft.*` keys are ignored.
- **Desk v2 removal**:
  - Delete `desk-app/`.
  - Delete the two CI steps "Build desk v2" and "Warn when desk v2 build failed".
  - Delete the `.gitignore` lines `dashboard/desk/v2/` and `desk-app/node_modules/`.
  - Delete the v2 links in `desk.js` (`V2_BIAS_URL`).
  - `/desk/v2/` disappears on the next deploy.
  - Cost if wrong: v2 can be restored from git, last v2 commit 9bfb32f.

## Review Focus

1. **A bias saved in the current desk must look the same as a v2 save.** The same file shape keeps old entries rendering: v2 wrote `sections`/`econ`/`legs`, and old entries have `text` only. Test: render the real `dashboard/desk/data/biases.json` entries.
2. **Unsaved text**: going to another item, another page, or closing the tab asks first. A draft restores with Resume or Discard.
3. **Save failure** (409/422 twice, 401/403, offline): the message is shown and the typed text is kept. On 401/403 the page offers reconnect and "Forget token on this device".
4. **A missing data file** (correlations, country-reads, news, positioning, drivers, scorecard): that box shows "No data yet" and the rest renders.
5. **Phone width (360px)**: the Bias left list becomes a sideways strip, the panes stack, and the page has no horizontal scroll.

---

### Task 1: `assets/desk-logic.js` — pure logic, with Node tests

**Files:**
- Create `dashboard/desk/assets/desk-logic.js` and `scripts/lib/desk-logic.test.mjs`.
- Modify `dashboard/desk/assets/desk.js`: delete the definitions that move, keep every call site. Modify all `dashboard/desk/*.html`: add `<script src="assets/desk-logic.js" defer></script>` before `desk.js`, as `book-math.js` is loaded.

**Produces (globals):**
- **Moved from desk.js, same names and behaviour:** `convNum`, `entryScore`, `ccyBias`, `ccyScore`, `isMajorPair`, `pairSuggestions`, `pairDrift`. Constants `CCYS`, `PAIR_ORDER`, `BIAS_SECTIONS`, `ECON_PARTS`, `BIAS_GAP` are moved only if `desk.js` can read them from the logic file without load-order problems; otherwise they are duplicated as a single source in desk-logic and removed from desk.js.
- **Ported from `desk-app/src/lib/bias.ts`:** `summaryLine`, `econOf`, `econText`, `pairOf`, `upsertBias`, `legOf`, `shorterTimeframe`, `confirmEntry`, and `biasEntryText`. `biasEntryText` builds `text` from sections, econ and notes, matching the v1 save.
- **Ported from `links.ts`:** `linkStatus`, `newestDate`.
- **Ported from `week.ts`:** `weekStrip`.
- **Ported from `today.ts`:** `lastSession`, `overnight`, `biasRows`, `pairsToLook`, `cotLine`, `stressRead`, `pricedRows`. Keep their final behaviour after the stage-2 review fixes:
  - "new data" only for a print with `released > bias date`;
  - `touchesBias` = the currency has a bias at all.

Tests: port the cases from `desk-app/src/lib/{bias,links,week,today}.test.ts` into `node:test`, using the fixtures in `desk-app/test/fixtures/`. Copy the fixtures needed to `scripts/lib/fixtures/desk/`, because `desk-app/` will be deleted.

- [ ] Write the tests first. Run `npm run test:corr` and see them fail. Implement. Run it again and see every test pass, including the existing ones.
- [ ] Load any current desk page locally and check the console is clean and the Bias, Scorecard and Review pages still render.
- [ ] Commit `feat(desk): shared desk-logic.js with tests`.

### Task 2: Bias page, reading: three panes

**Files:** `dashboard/desk/assets/desk.js` (`render.bias`) and `dashboard/desk/assets/desk.css`. The reference is `desk-app/src/bias/{BiasPage,BiasNavItems,BiasView,LinkedMarkets,PairView}.tsx` and `desk-app/src/theme.css`.

- **Left pane:**
  - The 8 currencies with signed score, then pairs (confirmed pairs, and suggestions marked "suggested"), then other markets, then "+ New".
  - The selected item is highlighted. The selection lives in the hash, per the ruling.
  - At 360px the left pane becomes a sideways strip.
- **Middle pane, reading:**
  - Header: direction, conviction, timeframe, and the written date with its age (amber over 7 days).
  - One summary line per section (`summaryLine`), each opening to its full text.
  - Watch line.
  - Buttons: Update, Checklist, History. History lists earlier entries.
  - Old entries with only `text` render that text.
  - A currency's "This week" strip comes from `weekStrip`.
- **Right pane:**
  - "Markets that test this view", from `bias-checklist.json` `links[CCY]` and `correlations.json` links. Each row has the name, last value and change, a 20-day meter against its usual band, and the `linkStatus` word. The box date is `newestDate`.
  - Then "This economy's latest prints", from `country-reads.json`.
- **Pair view:** both currencies' views side by side, `pairDrift` warnings, both week strips, and the linked markets for both legs. A suggested pair gets "Confirm", which is wired in Task 3.
- **Checklist mode:** per step, the title, question, `ask`, the `where` list and `checklist.currencies[CCY][step]`.
- Remove the read-only note and `V2_BIAS_URL`.
- [ ] Check in the browser with `node scripts/serve-desk.mjs`, opening `/desk/bias.html?store=local`:
  - USD, EUR, a pair, a suggested pair, an old text-only entry, and an unknown hash all render;
  - the console is clean;
  - at 360px there is no horizontal scroll.
- [ ] Commit `feat(desk): bias page in three panes`.

### Task 3: Bias page, writing: form, drafts, confirm, new, delete

**Files:** `dashboard/desk/assets/desk.js`, `dashboard/desk/assets/desk.css`. The reference is `desk-app/src/bias/{BiasForm,NewBias,ConnectGitHub}.tsx`, `desk-app/src/lib/draft.ts` and the `confirmPair`/delete code in `BiasPage.tsx`.

- **Update opens the form in the middle pane.** The form fields are:
  - direction, conviction 1–5 and timeframe;
  - Economy split into Growth, Labour, Inflation and Other;
  - Central bank, Priced, Drivers, Positioning, Also and Watch.
- **Each section shows its checklist beside it:** the `ask` plus that currency's items.
- **Save** calls `ghUpdate('biases', d => upsertBias(d, instrument, group, entry), 'Bias: update <INSTRUMENT> (desk)')`. The entry gets today's date, `text` from `biasEntryText`, `sections`/`notes` only when filled, `econ` only when non-empty, and `conviction` as a Number.
- **No-bias currency:** a currency with no bias opens straight on the form when `canSave()`, and on checklist mode otherwise.
- **Drafts:**
  - Every keystroke saves to `desk.draft.<instrument>`.
  - Reopening an item with a draft shows Resume / Discard.
  - Leaving with unsaved text asks first: hash change, link click, and `beforeunload`.
  - A successful save clears the draft.
- **Errors:**
  - On failure, show the message and keep the form.
  - On 401/403, show `connectPanel` plus "Forget token on this device".
- **Confirm a suggested pair:** `confirmEntry`, commit message `Bias: confirm <PAIR> (desk)`.
- **"+ New":** instrument name and group (equity/commodity) first, then the form.
- **Delete:** confirm first, commit message `Bias: delete <INSTRUMENT> (desk)`.
- [ ] Check in the browser in `?store=local`:
  - write and save USD;
  - reload;
  - check the saved entry renders, with the text joined;
  - type, change hash, and see the prompt;
  - close the tab with a draft, reopen, Resume;
  - confirm a suggested pair;
  - add an equity and delete it.
  
  Afterwards, clear the local test storage.
- [ ] Commit `feat(desk): write, confirm, add and delete biases on the bias page`.

### Task 4: Today: the four parts on the current Today

**Files:** `dashboard/desk/assets/desk.js` (`render.hub`, `SECTIONS` order) and `dashboard/desk/assets/desk.css`. The reference is `desk-app/src/today/*.tsx`. Prices come from the existing `loadPrices`/`prices`, which already has `refStale`, `closed` and `quoteTime`, plus `priceAge()`.

- **Top of Today, in order:**
  1. **Overnight bar.** One line: "N releases since <weekday>, M touch my biases · reads <date>". The reads date is amber when older than today. The line is a button that opens the detail: releases, then the existing news panel content (brief today and week, links out).
  2. **My biases.** `biasRows`, one row per currency: score, age, flag and detail. Each row links to `bias.html#<CCY>`. The header shows "links <date> · prints <date>", amber when older than today.
  3. **Pairs to look at.** `pairsToLook`: pair, LONG/SHORT, `gap N` and its source, plus live last and day change. Each row links to `bias.html#<PAIR>`.
  4. **Daily numbers.** Each cell carries its date:
     - DXY (`dxy-us2y` `lastT`);
     - US 2Y and 10Y (`rates.nominal`);
     - VIX and VIX/VIX3M;
     - gold (`gold-dxy` `lastT`) and oil (`usdcad-wti` `lastD`);
     - priced per bank (`pricedRows`);
     - COT (`cotLine`);
     - stress (`stressRead`: word, ratio, HY % and 4-week change, both dates). Until Markets → Stress exists, stress links to `regime.html`.
- **Remove** `DAILY_QUESTIONS`, the daily read panel and its save handler, and the standalone news panel, which now lives in the overnight detail. Keep every other panel below.
- **Navigation:** the top bar order becomes Today · My Book · Markets · Knowledge.
- [ ] Check in the browser with `/desk/index.html?store=local`: all four parts show real data; the overnight detail opens; a bias row opens Bias on that currency; 360px has no horizontal scroll; the console is clean.
- [ ] Commit `feat(desk): Today summary at the top`.

### Task 5: Remove desk v2, docs

- Delete `desk-app/` (`git rm -r`), the two CI steps in `.github/workflows/whale-flow.yml`, the two `.gitignore` lines, and the local `dashboard/desk/v2/` build output, which is not tracked.
- Update:
  - `docs/superpowers/specs/2026-12-03-desk-v2-design.md`: add a dated note at the top saying approach changed to B on 2026-12-03 and v2 was removed;
  - `STATUS.md`: top note;
  - `dashboard/desk/README.md`: Today and Bias rows, and remove the v2 mentions;
  - memory `cockpit-architecture.md`.
- [ ] Run `npm run test:corr`; all tests pass. The workflow file still parses: `gh workflow view whale-flow.yml` or a YAML lint.
- [ ] Commit `chore: remove desk v2; current desk has Bias and Today`.
- [ ] **Stop and ask Nathan** before pushing and deploying.
