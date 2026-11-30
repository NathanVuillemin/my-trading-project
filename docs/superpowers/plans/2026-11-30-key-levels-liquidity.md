# Key Levels liquidity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Liquidity level type with its own Role / Status / Pool wording, optional Catalyst on every level, and a
correct instrument when a level starts from a currency bias.
**Architecture:** `render.levels` in `dashboard/desk/assets/desk.js`; vocab lives in `dashboard/desk/data/levels.json`
(families, types, statuses) with liquidity wording in a JS constant beside the renderer.
**Spec:** `docs/superpowers/specs/2026-11-30-key-levels-liquidity-design.md`

## Global Constraints
- Stored keys unchanged for old levels: side cap / floor / pivot; status untested / defended / broken / reference / historical.
- Liquidity: side `bsl` / `ssl`; status labels resting / swept / run on the untested / defended / broken keys.
- Every typed value escaped with `esc`.

## Review Focus
- Switching type on the form keeps everything typed and swaps Role, Status, Pool choices.
- A level saved before this change (no pool / catalyst) renders as before.
- Liquidity with an old side (cap) after a type switch: Role falls back to the first liquidity option.
- "+ level" from a currency bias: instrument empty, list = that currency's pairs; from a pair bias: pre-filled.
- Catalyst date within 2 days: amber pill; past date: faint.

### Task 1: levels.json vocab
- [ ] Add family `liquidity: "Liquidity (technical)"` and type `liquidity` with the spec's description.

### Task 2: Type-aware form, Role, Pool, Catalyst
- [ ] Constants `LV_ROLES`, `LV_LIQ_ROLES`, `LV_LIQ_STATUS`, `LV_POOLS`; form reads type and renders the right set.
- [ ] Change on `type` re-renders only `#lv-form` from the current values.
- [ ] Save `pool` (liquidity only), `catalyst`, `catalystDate`; row shows role label, pool, catalyst pill.

### Task 3: Currency-bias instrument
- [ ] Preset and bias-select change: currency bias = empty instrument, datalist filtered to its pairs.

### Task 4: Verify, README, commit.
