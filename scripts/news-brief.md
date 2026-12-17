# Desk news brief: daily procedure

Run by the scheduled task `desk-news-brief` every morning. Rewrites the two briefs in
`dashboard/desk/data/news.json`, which the Today page's News panel shows ("Today" and "Week of ..."). The desk reads
the file from GitHub, so a push is enough; no deploy is needed.

Since 2026-12-17 the work is split to save Claude usage: a script gathers the facts (no model), a free model drafts
(`news-brief-free`, Omni AI system), a script checks the draft, Claude checks the meaning and publishes. Claude no
longer searches the web for this task.

## Rules (for whoever writes a bullet)
- **Facts only.** What happened and what is scheduled. Never a call, a bias, a forecast or a trade idea: those are
  Nathan's (Trading Routine Backbone, principle 5). A calendar forecast is fine, labelled "forecast".
- **Only the inputs file.** Every fact comes from a line of `inbox/news/inputs-<date>.md` and every bullet ends with
  the ids it used, e.g. `[F1, E12]`. Prices only from `F` lines (from `scripts/news-facts.mjs`), copied exactly. Data
  and times only from `E` lines (already UK time). News only from `H` headlines, attributed, never more than the
  headline says.
- Short, plain sentences. 3 to 5 bullets per list. Currencies and pairs as codes (AUD, AUDJPY).
- Keep `links` and `note` in news.json as they are.

## Steps
1. `git pull --rebase --autostash origin main` in the trading repo.
2. `node scripts/news-inputs.mjs` prints the inputs path. If it exits non-zero, stop and report the error. If the
   file ends with a `## Problems` section, carry on with what is there and mention it in the report.
3. **Free draft.** Call the omniroute MCP tool `omni_agent` (load with ToolSearch
   `select:mcp__omniroute__omni_agent` if deferred) with agent `news-brief-free`, cwd the trading repo, prompt:
   ```
   Inputs: <inputs path>
   Draft: <repo>\inbox\news\draft-<date>.json
   Today: <YYYY-MM-DD> (<weekday>)
   ```
4. **Script check.** `node scripts/news-check.mjs <inputs> <draft>`. It checks shape, bullet counts, that every id
   exists, that every number appears in a cited line, and bias words.
   - On `RESULT: FAILED`, call `omni_agent` once more with the same three lines, then
     `The draft file already exists. A check failed. Read the draft, fix these, keep everything else, write the file again:`
     and one `Fix: ...` line per FAIL line. Check again.
5. **Fallback.** If `omni_agent` errors, times out, writes no draft, or the draft still fails after the one repair:
   write the draft yourself from the inputs file, same JSON shape and rules (the agent file
   `agents/trading-opencode/news-brief-free.md` in the Omni AI system repo has the shape), then run the check until
   it passes. Say "fallback: Claude wrote the draft (<reason>)" in the report.
6. **Claude meaning check** (the script cannot see these). Read each bullet next to the lines it cites and fix the
   draft in place:
   - labels stay with their own numbers (deposit vs refi rate, MoM vs YoY, core vs headline, which country);
   - one time per bullet, and it is the time of every item in that bullet (split or drop otherwise);
   - `watch` is today and tomorrow only; `ahead` is only what is still to come; `happened` only what is out;
   - nothing the cited headline does not say; nothing that reads as a view;
   - the most market-moving items are in (central-bank decisions, CPI, GDP, jobs for the eight majors).
   Run the check again after any edit.
7. `node scripts/news-check.mjs <inputs> <draft> --apply` writes `brief` and `week` into news.json without the ids.
   Then `node -e "JSON.parse(require('fs').readFileSync('dashboard/desk/data/news.json','utf8'))"`.
8. Commit only `dashboard/desk/data/news.json` with message `News brief YYYY-MM-DD (desk)` and push. If the push is
   rejected, `git pull --rebase --autostash origin main` and push again (up to 3 times).
9. Report in three lines: the brief's date and first summary bullet; who drafted (free model first try / after repair
   / Claude fallback); how many bullets you changed in step 6.
