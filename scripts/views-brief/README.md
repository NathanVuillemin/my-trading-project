# Alfie and Ozkar morning brief

A private Claude artifact ("Alfie and Ozkar Brief", slug `8b375f6f-3cc6-404b-a05a-a9b598d555a1`) that sums up what
Alfie Kerswell and Ozkar Meyssen are saying: the last seven days and anything older that still stands.

- `index.html` - fixed page template (in this repo). It loads `brief.json` from the artifact and renders it.
- `brief.json` - the day's content. Written to the git-ignored `inbox/substack/brief.json`, never committed.
- `check.mjs` - validates the data before publishing: `node scripts/views-brief/check.mjs inbox/substack/brief.json`.

It refreshes every morning as the last step of the `substack-digest-daily` scheduled task, after the digest has
updated the brain notes. Only `brief.json` is republished; `index.html` changes only when the layout changes.

## Changing the layout

The artifact is not tied to one chat: any Claude Code session with the claude-artifacts tools can edit it by slug.
Edit `index.html` here first, commit it, then publish it (`publish_files`, `as: index.html`, LF line endings).
Never change the live page only: a later republish from this file would silently undo it.
Check first that this file matches the live one (`list_files` sha256 vs `tr -d '\r' < index.html | sha256sum`).

## Sources, in order

1. `Trading/Sources/Substack/Alfie Kerswell Views.md` and `Ozkar Meyssen Views.md` (current stance per market).
2. Per-post notes under `Trading/Sources/Substack/<Author>/` published in the last 7 days (calls, scenarios, what to watch).
3. Ozkar coaching-session notes from the last 7 days (brain search "Ozkar coaching session"): take only Ozkar's
   market views. Never Nathan's own trades, positions or capital.
4. `Substack Tracker.md` agree/split section.

Older views stay in the brief while the Views note still lists them as current. Drop a view the author has
dropped. Every line is the author's view, paraphrased; never add Nathan's bias or a buy/sell call.

## brief.json shape

```json
{
  "date": "YYYY-MM-DD (today, local)",
  "updated": "Thu 3 Dec 2026, morning",
  "window": "26 Nov - 3 Dec",
  "headline": "One or two sentences: where they agree, where they split, what decides it next.",
  "takeaways": ["3-5 short paragraphs, each one theme"],
  "map": [
    {"market": "USD", "scale": ["Bearish", "Bullish"], "verdict": "agree | split | partly | one",
     "alfie": {"lean": 2, "say": "under ~12 words"},
     "ozkar": {"lean": 1, "say": "under ~12 words"}}
  ],
  "authors": [
    {"key": "alfie | ozkar", "name": "...", "pub": "...", "last": "YYYY-MM-DD of newest source",
     "lastWhat": "title of newest source", "read": "3-4 sentence summary of their current thinking",
     "calls": [{"market": "...", "view": "...", "horizon": "days | weeks | ...", "said": "02 Dec", "tag": "new | changed | held"}],
     "flips": [{"date": "02 Dec", "market": "...", "from": "...", "to": "..."}],
     "posts": [{"date": "02 Dec", "title": "...", "url": "https://... or empty"}]}
  ],
  "watch": [{"when": "Fri 4 Dec", "event": "...", "alfie": "his if-then, or empty", "ozkar": "his if-then, or empty"}],
  "gaps": "What the brief cannot see (paid previews, viewer-only material)."
}
```

Rules for the fields:

- `map`: one row per market either author has a current view on; FX majors, Fed path, US 2Y, stocks, credit,
  gold, oil first. `lean` is an integer from -2 to 2 along `scale` (low end = -2). Set an author to `null` when
  they have no view, and then `verdict` is `one`. `split` = leans on opposite sides or 2+ apart; `partly` =
  1 apart with different emphasis; `agree` = same side.
- `calls[].tag`: compare with the previous `brief.json` before overwriting it. `new` = first said in the window,
  `changed` = the stance flipped in the window, `held` = same as before.
- `flips`: from the Views notes' "Flips and changes", last 7 days only.
- `watch`: upcoming events only (drop any whose time has passed), each with what the author said would happen.
  Times as the author gave them (say "UK" for Alfie's).
- `posts`: newest first, last 7 days, with the post or chat URL from the note's frontmatter.
