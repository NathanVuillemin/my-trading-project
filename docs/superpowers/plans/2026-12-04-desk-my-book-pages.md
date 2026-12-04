# My Book pages in three panes, trade journal, linked week — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the rest of My Book (Trades, Kill Switches, Key Levels, Ideas, Review, Scorecard) up to the spec inside the current desk (approach B). That means:
- three panes;
- a real trade journal (Planned → Open → Closed, Skipped / Expired);
- "used by" on every item;
- a Scorecard week that pulls in its levels, kill switches and planned trades;
- a Bias-fed view line on the Scorecard;
- Review broken down by setup, session, bias side and plan followed;
- planned trades on Today.

**Why:** Nathan's next stage after Bias and Today (spec build order). Spec `docs/superpowers/specs/2026-12-03-desk-v2-design.md`: Goals 1, 4, 5; sections Pages per section, Scorecard, Links across My Book, Trades (journal), Today ("planned trades with distance to entry"), Settled after the builder check.

**Architecture:** Same as the Bias + Today stage (`docs/superpowers/plans/2026-12-03-desk-v1-bias-today.md`).
- Pure logic goes in `dashboard/desk/assets/desk-logic.js` (UMD, node tests in `scripts/lib/desk-logic.test.mjs`).
- Trade maths stays in `dashboard/desk/assets/book-math.js` (tests in `scripts/lib/book-math.test.mjs`).
- DOM code goes in `dashboard/desk/assets/desk.js`, styles in `desk.css`.
- One shared three-pane shell is used by every My Book page except Bias. Bias keeps its own; the CSS grid is shared.

**Tech Stack:** Vanilla JS (ES2020, no build), `node:test`, GitHub Pages.

## Global Constraints

- Every data box shows the date of its newest data. Stale data is never shown as current. A missing source shows "No data yet" and the rest of the page renders.
- Dark palette only (`desk.css :root` tokens). Green/red only for direction, amber only for "look at this".
- Saving goes through the existing `ghUpdate` / `loadLive` / `canSave` / `localMode` / `connectPanel`. `?store=local` keeps working.
- **Schema changes are additive only.** No field is renamed or removed. Existing entries (one level, two ideas, all scorecards) render unchanged. A trade without `status` keeps its current meaning: open unless `exit` or `closed` is set.
- Existing links into these pages keep working: `?bias=`, `?idea=`, `?new=1` (trades), `?ccy=` (kill switches), `?week=` (scorecard), and the level family hash filter.
- One rule for "holding": `linkStatus`. The desk never forms a view.
- Copy: plain, short, sentence case, currencies as codes. `esc()` on all data text.
- Repo is public: no personal data, no account size (risk is a %). Never `git add -A`. Never commit `Macro_Tracker_v5.xlsx`.

## Decisions

**Nathan's answers (2026-12-04):**
- **Setup types:** a list (Liquidity entry A, Liquidity entry B, AAA liquidity), plus Other, which opens a text box. Whatever he types is saved as the setup. The list is editable in `trades.json` `setups`.
- **Expiry:** a planned trade stays Planned until Nathan marks it Skipped or Expired. Once its planned week has passed, the desk shows an amber "past its week" flag.

**Claude's calls, each with its cost if wrong:**
- **Shared shell.**
  - What: one `bookPanesHtml({ nav, mid, side })` plus `.book-page` CSS (the same grid and breakpoints as `.bias-page`, through a shared selector). The selected item lives in the hash: `<page>.html#<id>` and `#new`. With no hash, the first item opens, or the empty state with a "New" button.
  - Cost if wrong: Bias stays bespoke, so its markup is not shared (the CSS is).
- **Trade fields** (all additive):
  - Lifecycle and plan: `status` (planned|open|closed|skipped|expired), `reason`, `levelIds[]`, `killSwitchId`, `setup`, `risk` (% of account, number), `session` (asia|london|ny), `plannedWeek` (Monday ymd).
  - Fill: `fillPrice`, `fillTime` (ISO datetime).
  - While open: `manage[] {date, text}`.
  - Closing: `exitTime` (ISO datetime; `closed` = its date, kept for old readers), `followedPlan` (bool), `wentRight`, `change`, `tag`, `afterChart`.
  - Kept: `entry`, `stop` and `target` are the planned values. R uses `fillPrice` when set, else `entry`.
  - Cost if wrong: more fields to fill; all are optional except instrument, direction and planned entry/stop.
- **Default `tags`** in `trades.json`: Good loss, Early entry, Late entry, Moved stop, No confirmation, Against bias, Oversized, Chased, Exited early. Editable in the file. Cost if wrong: he edits the list.
- **Scorecard view line.**
  - What: it uses the Bias Economy summary lines (Growth, Labour, Inflation joined, spec). With no bias for that currency, it shows the old line (`views.json` "My read" or `row.sentence`) labelled with its date, plus "Write a bias →".
  - Cost if wrong: one extra fallback line on old weeks.
- **Scorecard layout.**
  - What: left = weeks, newest first. Middle = the existing week editor, unchanged in behaviour. Right = "This week's if/then from the book" (auto list) and "Used by".
  - Cost if wrong: the long editor stays long; splitting it is a later change.
- **Review.**
  - What: it adds breakdowns by setup, session, bias side (with / against / none, from `againstBias`) and plan followed (yes / no / not set). Skipped and Expired trades are listed, without R. The existing panels stay.
  - Cost if wrong: a longer page.

## Review Focus

- An old trade with no `status`, and the existing level and ideas, render exactly as before, with R unchanged.
- Links from other pages (`bookRef` hrefs, Today rows, Bias "+ trade" with `?bias=`) open the right item or a prefilled new form.
- At 360px the left list is a sideways strip and nothing scrolls horizontally.
- With a missing file (`trades.json`, `levels.json`, `killswitches.json`, `ideas.json`, `scorecard-index.json`), that box shows "No data yet" and the page still renders.
- Leaving a half-filled form: these pages had no draft guard before. Add the same unsaved-text prompt as Bias (confirm on hash or link change, `beforeunload`). No drafts.

---

### Task 1: Logic for the journal, the week and "used by"

**Files:** `dashboard/desk/assets/desk-logic.js`, `scripts/lib/desk-logic.test.mjs`, `dashboard/desk/assets/book-math.js`, `scripts/lib/book-math.test.mjs`.

**Produces** (globals in the browser and exports in Node):
- `tradeStatus(t)`:
  - returns `t.status` if set;
  - else `'closed'` if `exit` or `closed` is set;
  - else `'open'`.
- `weekMonday(ymd)` gives the Monday of that date's week.
- `inWeek(ymd, monday)` is true for Monday to Sunday.
- `pastWeek(t, today)` is true when the status is planned and `plannedWeek` is before this week's Monday.
- `distToEntry(t, price)` returns `{ diff, pct }` from the planned entry, or null when the price or entry is missing.
- `weekIfThens(week, { levels, killSwitches, trades })`. `week` is `{ monday, pairs: [{pair, dir}] }`. It returns rows `{ kind: 'level'|'killswitch'|'trade', id, date?, label, text }`, sorted by date:
  - levels whose `catalystDate` falls in the week;
  - armed kill switches (`status` not `'fired'`) whose `currency` is base or quote of a week pair;
  - trades with `plannedWeek === monday` and status planned or open.
- `usedBy(kind, id, book)`. `book` is `{ trades, levels, killSwitches, ideas, weeks }`. It returns `[{ kind, id, label }]` for:
  - trades that link this bias, idea, level (`levelIds`) or kill switch;
  - levels and kill switches that link this bias or idea;
  - scorecard weeks whose `weekIfThens` include this level, kill switch or trade.
- `econLine(biases, ccy)`: the latest currency bias's Economy summary lines (Growth, Labour, Inflation via `econOf` and `summaryLine`) joined with " · ". Returns `{ text, date }` or null.
- In `book-math.js`:
  - `rOf` uses `fillPrice ?? entry`.
  - `tradeStats` adds `bySetup`, `bySession`, `byBiasSide` (with / against / none) and `byPlan` (followed / not / unset), all over closed trades only.
  - It also returns `skipped`: skipped and expired trades, newest first.

- [ ] Write the tests first, one per function. Include:
  - an old trade without `status`;
  - `fillPrice` changing R;
  - a kill switch that is fired versus armed;
  - a level dated on the Sunday of the week;
  - a pair whose quote currency matches;
  - `usedBy` for a level linked by a trade and by a week.

  Run `npm run test:corr`; the new tests fail.
- [ ] Implement until all pass. Commit `feat(desk): journal, week and used-by logic`.

### Task 2: Shared three-pane shell, and Kill Switches in it

**Files:** `desk.js` (new `bookPanesHtml`, a `hashItem`/`goTo` pattern shared by the page renderers, an unsaved-form guard helper reusable by Tasks 3–6, `render.killswitches`), `desk.css` (`.book-page` added to the `.bias-page` selectors).

- **Left list:** kill switches grouped Fired, Near, Armed. Each row shows currency, kind and a status pill. The `?ccy=` filter becomes a chip row above the list.
- **Middle:**
  - the switch (condition, now, effect, linked bias and idea via `bookRef`), with Edit, which opens the existing form in the same pane;
  - `#new` opens the form;
  - Delete with a confirm.
- **Right:** "Used by" (`usedBy`), plus the kinds and effects reference lists that used to sit below the table.
- **Connect:** use the shared `connectPanel` instead of the page's own `connect()`.
- [ ] Check in the browser (`?store=local`): add, edit, fire and delete a switch; check the hash, 360px and a clean console. Commit `feat(desk): kill switches in three panes`.

### Task 3: Key Levels in three panes

**Files:** `desk.js` (`render.levels`), `desk.css`.

- **Left list:** levels sorted by distance to live price, as now. The family tabs stay as a chip row above the list. Each row shows instrument, level, distance and the catalyst pill.
- **Middle:** the level with its evidence and links, and Edit and Delete. `#new` opens the form.
- **Right:**
  - "Used by" (trades, scorecard weeks);
  - the live price with its age;
  - the reference panels.
- **Refresh:** the 60s price refresh updates the left distances and the right price only.
- [ ] Browser check, including the existing DXY 104.7 level and its catalyst date. Commit `feat(desk): key levels in three panes`.

### Task 4: Ideas in three panes

**Files:** `desk.js` (`render.ideas`), `desk.css`.

- **Left list:** ideas grouped Open, Kept, Dropped (the old filter chips become the groups).
- **Middle:** title, date, source, text, status buttons, Edit. `#new` opens the form.
- **Right:**
  - "Used by", with names instead of counts (biases, trades, levels, kill switches);
  - the positioning cards (`posIdeaCards`);
  - the research block (read-only, collapsible as now).
- [ ] Browser check with both existing ideas, including one with `research`. Commit `feat(desk): ideas in three panes`.

### Task 5: Trades journal in three panes

**Files:** `desk.js` (`render.trades`), `desk.css`, `dashboard/desk/data/trades.json` (add the `setups` and `tags` defaults, additive).

- **Left list:**
  - groups Planned, Open, Closed, then Skipped/Expired;
  - each row shows instrument, direction pill, and either the planned entry with distance (Planned) or live R (Open) or final R (Closed);
  - "past its week" is shown as an amber pill.
- **Middle by status:**
  - **Planned:**
    - the plan;
    - a "Filled" button that asks for fill price and time and sets `open`;
    - Skipped and Expired buttons.
  - **Open:**
    - fill, live R, and a dated management notes list with an add box;
    - a "Close" form: exit price and time, followed plan yes/no, what went right, what I'd change, tag, after-chart link.
  - **Closed:** everything read-only, R worked out (never typed), and Edit.
- **Form:**
  - instrument (from bias, as now), direction, reason;
  - links: bias (snapshot `biasDirection`/`biasDate` via `biasViewAt`, as now), levels (multi-select, same instrument first), kill switch, idea;
  - setup (list plus Other text), planned entry, stop, target, risk %, session, planned week (defaults to this week), chart link.
  - Only instrument, direction, entry and stop are required.
  - Existing `?bias=`, `?idea=` and `?new=1` presets open `#new` prefilled.
- **Right:**
  - "Used by" / links (bias view at the time, levels with distance, kill switch status, idea);
  - the live price with its age.
- [ ] Browser check (`?store=local`):
  - plan a trade;
  - fill it;
  - add a management note;
  - close it, and check R uses the fill;
  - plan and skip another;
  - check a planned trade dated last week shows "past its week";
  - 360px.

  Commit `feat(desk): trade journal with planned, open, closed`.

### Task 6: Review breakdowns

**Files:** `desk.js` (`tradesReviewPanel`, `render.review`), `desk.css`.

- Add panels: by setup, by session, with/against bias, plan followed. Each shows count, win rate and total R, from Task 1's `tradeStats`.
- A "Skipped and expired" list: date, instrument, setup, reason.
- Keep the existing panels.
- Empty states read "No closed trades yet".
- [ ] Browser check with the trades from Task 5's check. Commit `feat(desk): review by setup, session, bias side and plan`.

### Task 7: Scorecard in three panes, Bias view line, the week's if/then from the book

**Files:** `desk.js` (`render.scorecard`), `desk.css`.

- **Left:** weeks from `scorecard-index.json`, newest first, with the pair count. The selected week is the hash (`#2026-11-30`). `?week=` still works, and no hash opens this week.
- **Middle:**
  - the existing week editor, whose behaviour is unchanged (save, Ctrl+S, events, pairs);
  - per currency, the view line from `econLine` (dated), with the fallback per Decisions.
- **Right:**
  - "From the book this week": `weekIfThens` rows, each linking to its item;
  - "Used by": trades planned this week.
- [ ] Browser check: this week, an older week, a currency with no bias, a level dated this week showing in the right pane, 360px. Commit `feat(desk): scorecard in three panes with the week from the book`.

### Task 8: Planned trades on Today, docs

**Files:** `desk.js` (`render.hub`: load `trades`, add the planned rows to Pairs to look at), `STATUS.md`, `dashboard/desk/README.md`, memory `cockpit-architecture.md` (done by the controller).

- **Pairs to look at:** after the score-gap rows, add one row per planned trade. It shows instrument, direction, "planned", planned entry and `distToEntry` against the live price, with the quote age, and links to `trades.html#<id>`.
- **Past its week:** a planned trade past its week shows the amber pill.
- [ ] Browser check. Update `STATUS.md` (top note dated 2026-12-04) and the README rows. Commit `feat(desk): planned trades on Today; docs`.
