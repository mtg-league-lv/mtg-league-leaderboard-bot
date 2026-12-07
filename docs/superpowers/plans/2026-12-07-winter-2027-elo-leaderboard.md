# Winter 2027 eloScore Leaderboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the Winter 2027 season board only, rank by eloScore instead of total Points, defaulting to sort by eloScore then Pts/Event.

**Architecture:** Thread a `variant` (`'points'` default, `'elo'` for Winter 2027) through the pure leaderboard-view module; `web/app.js` picks the variant from the selected season key, joins `state.ratings` onto rows, and reconstructs pre-latest-tournament elo from `state.ratingHistory` for the ± arrows. No change to `web/lib/leaderboard.js` aggregation or to any data pipeline.

**Tech Stack:** Vanilla ES modules (no build step); tests via `node:test` + `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-07-winter-2027-elo-leaderboard-design.md`

## Global Constraints

- Winter 2027 season key is the string `'2027-0'` (from `web/lib/season.js`).
- Front-end only; no new dependencies; no build step.
- `variant === 'points'` output of `renderLeaderboard`/`sortLeaderboard` must be unchanged (all existing `tests/web/leaderboard-view.test.mjs` keep passing).
- A missing rating renders as the string `–` (en dash), never `0` or blank.

## Review Focus

- **Player with no eloScore on the elo board** (`row.elo == null`): must render `–` and sort to the bottom, not crash or show 0 — covered in Task 1 (sort) and Task 3 (render).
- **Switching season away from Winter 2027 and back**: the active sort must reset to each variant's default (`points`/`elo`) rather than carry an invalid column — covered in Task 4 (wiring) + browser verification.
- **A player who only played cross-league/bye matches in the latest event** (no rating-history entries dated that day): their pre-latest elo must equal their current elo (delta 0) — covered in Task 2 (`eloBefore`).
- **Brand-new player in the latest event** (absent from the previous board): still shows `NEW` — existing `computeMovements` behavior, exercised via Task 2 values.
- **Elo tie between two players**: broken by Pts/Event, then name — covered in Task 1.

---

### Task 1: `sortLeaderboard` learns the `elo` column

**Files:**
- Modify: `web/ui/leaderboard-view.js` (the `SORT_VALUE` map and `sortLeaderboard`)
- Test: `tests/web/leaderboard-view.test.mjs`

**Interfaces:**
- Consumes: nothing new.
- Produces: `sortLeaderboard(rows, { col, dir })` accepts `col === 'elo'`; `SORT_VALUE.elo` reads `row.elo`. When `col === 'elo'`, ties break by Pts/Event (same direction), then `name`. Rows with `elo == null` sort last on a descending sort.

- [ ] **Step 1: Write the failing tests**

```js
test('sortLeaderboard sorts by elo desc, breaking ties by pts/event then name', () => {
  const rows = [
    { name: 'Ann', points: 9, events: 3, elo: 650 }, // ppe 3.0
    { name: 'Bob', points: 8, events: 2, elo: 650 }, // ppe 4.0
    { name: 'Cy',  points: 6, events: 2, elo: 575 },
  ];
  assert.deepEqual(
    sortLeaderboard(rows, { col: 'elo', dir: 'desc' }).map(r => r.name),
    ['Bob', 'Ann', 'Cy'], // 650s first, Bob ahead by ppe; then Cy
  );
});

test('sortLeaderboard sinks null eloScores to the bottom on a desc sort', () => {
  const rows = [
    { name: 'Ann', points: 3, events: 1, elo: null },
    { name: 'Bob', points: 3, events: 1, elo: 500 },
  ];
  assert.deepEqual(
    sortLeaderboard(rows, { col: 'elo', dir: 'desc' }).map(r => r.name),
    ['Bob', 'Ann'],
  );
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test` (or `node --test tests/web/leaderboard-view.test.mjs`)
Expected: the two new tests FAIL (elo not ordered / null not sunk).

- [ ] **Step 3: Implement**

Add `elo: row => row.elo ?? -Infinity` to `SORT_VALUE`. In `sortLeaderboard`, after the primary `sign * (value(a) - value(b))`, when `col === 'elo'` and the primary is 0, apply `sign * (SORT_VALUE.ppe(a) - SORT_VALUE.ppe(b))`; fall through to `a.name.localeCompare(b.name)`.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`
Expected: PASS, including the pre-existing points/ppe/events sort tests.

- [ ] **Step 5: Commit**

```bash
git add web/ui/leaderboard-view.js tests/web/leaderboard-view.test.mjs
git commit -m "feat(leaderboard): sort by elo with pts/event tiebreak"
```

---

### Task 2: `eloBefore` helper for the ± arrows

**Files:**
- Modify: `web/ui/leaderboard-view.js` (new exported function)
- Test: `tests/web/leaderboard-view.test.mjs`

**Interfaces:**
- Produces: `eloBefore(currentElo, historyEntries, latestDate) -> number | null`. Returns `null` when `currentElo == null`; otherwise `currentElo` minus the sum of `entry.change` for entries whose `entry.date === latestDate`. `historyEntries` is `state.ratingHistory.get(name)` (array of `{ date, change, ... }`) or `undefined`.

- [ ] **Step 1: Write the failing tests**

```js
test('eloBefore subtracts the latest-day changes from the current rating', () => {
  const history = [
    { date: '2026-12-07', change: 75 },
    { date: '2026-12-07', change: -25 },
    { date: '2026-11-30', change: 50 },
  ];
  assert.equal(eloBefore(650, history, '2026-12-07'), 600); // 650 - (75 - 25)
});

test('eloBefore returns current rating when there are no latest-day changes', () => {
  assert.equal(eloBefore(500, [{ date: '2026-11-30', change: 25 }], '2026-12-07'), 500);
  assert.equal(eloBefore(500, undefined, '2026-12-07'), 500);
});

test('eloBefore is null when the current rating is null', () => {
  assert.equal(eloBefore(null, [], '2026-12-07'), null);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: new tests FAIL (`eloBefore` is not exported).

- [ ] **Step 3: Implement** `eloBefore(currentElo, historyEntries, latestDate)` per the Interfaces block.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/ui/leaderboard-view.js tests/web/leaderboard-view.test.mjs
git commit -m "feat(leaderboard): add eloBefore helper for movement arrows"
```

---

### Task 3: `renderLeaderboard` elo variant

**Files:**
- Modify: `web/ui/leaderboard-view.js` (`renderLeaderboard` signature + body)
- Test: `tests/web/leaderboard-view.test.mjs`

**Interfaces:**
- Consumes: `sortLeaderboard` (Task 1) for callers; no direct dependency.
- Produces: `renderLeaderboard(rows, sort, moves, highlightName, { variant } = {})`. `variant` defaults to `'points'` (current output byte-for-byte). For `variant === 'elo'`: the metric header is `sortHead('elo', 'eloScore', 'Elo', sort)` in place of the Points header; the metric cell is `<div class="num strong">${row.elo ?? '–'}</div>`; the `.why` breakdown button moves into the Pts/Event cell. Row has `row.elo` set by the caller.

- [ ] **Step 1: Write the failing tests**

```js
const eloRows = [
  { name: 'Ann', points: 27, events: 3, elo: 650, breakdown: [] },
  { name: 'Bob', points: 9,  events: 3, elo: null, breakdown: [] },
];

test('elo variant shows an eloScore column instead of Points', () => {
  const html = renderLeaderboard(eloRows, { col: 'elo', dir: 'desc' }, new Map(), null, { variant: 'elo' });
  assert.match(html, /data-sort="elo"/);
  assert.match(html, /eloScore/);
  assert.ok(!html.includes('data-sort="points"'));
  assert.match(html, /Pts\/Event/);
  assert.match(html, />650</);        // rating shown
  assert.match(html, />–</);          // null rating as en dash
});

test('elo variant keeps one breakdown button per row, on the pts/event cell', () => {
  const html = renderLeaderboard(eloRows, { col: 'elo', dir: 'desc' }, new Map(), null, { variant: 'elo' });
  assert.equal((html.match(/class="why"/g) || []).length, 2);
});

test('points variant is unchanged when no options are passed', () => {
  const html = renderLeaderboard([{ name: 'Ann', points: 9, events: 2, breakdown: [] }]);
  assert.match(html, /data-sort="points"/);
  assert.ok(!html.includes('data-sort="elo"'));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: elo-variant tests FAIL; the points-variant test passes.

- [ ] **Step 3: Implement** the `options = {}` parameter and `variant` branch in `renderLeaderboard` per the Interfaces block. Keep the `variant === 'points'` path identical to today (metric = Points cell with the `.why` button; header = Points).

- [ ] **Step 4: Run to verify pass**

Run: `npm test`
Expected: PASS, all pre-existing render tests included.

- [ ] **Step 5: Commit**

```bash
git add web/ui/leaderboard-view.js tests/web/leaderboard-view.test.mjs
git commit -m "feat(leaderboard): eloScore render variant for the board"
```

---

### Task 4: Wire the elo variant into `web/app.js`

**Files:**
- Modify: `web/app.js` (`setupLeaderboard`)
- Verify: full `npm test` + `pytest`, then the app in a browser.

**Interfaces:**
- Consumes: `sortLeaderboard`, `renderLeaderboard` ({ variant }), `eloBefore` (Tasks 1–3); `state.ratings`, `state.ratingHistory`.
- Produces: no new exports (DOM wiring only).

- [ ] **Step 1: Implement** in `setupLeaderboard`:
  - Add `const WINTER_2027 = '2027-0';` and track `let lastVariant = null;`.
  - In `render()`: `const variant = select.value === WINTER_2027 ? 'elo' : 'points';` When `variant !== lastVariant`, set `sort.col = variant === 'elo' ? 'elo' : 'points'; sort.dir = 'desc'; lastVariant = variant;`.
  - Build `latestDate` = max `t.date` among tournaments in the selected season (or `null` if none).
  - Join elo onto current rows: `.map(r => ({ ...r, elo: state.ratings.get(r.name) ?? null }))` before `sortLeaderboard`.
  - Join `eloBefore(state.ratings.get(r.name) ?? null, state.ratingHistory.get(r.name), latestDate)` as `elo` onto the `seasonLeaderboardBefore` rows before sorting them.
  - Pass `{ variant }` as the 5th arg to `renderLeaderboard`.
  - Leave the `variant === 'points'` path producing today's behavior.

- [ ] **Step 2: Run the JS + Python suites**

Run: `npm test` then `python -m pytest -q`
Expected: all green (no regressions).

- [ ] **Step 3: Verify in the browser** (use the `run` skill / preview): load the site, select **Winter 2027** — confirm the board shows the eloScore column, is ordered by eloScore then Pts/Event, the `?` on Pts/Event opens the points breakdown, and ± arrows render. Switch to another season and back — confirm it reverts to Points and the sort resets correctly.

- [ ] **Step 4: Commit**

```bash
git add web/app.js
git commit -m "feat(leaderboard): use eloScore board for Winter 2027"
```

---

## Self-Review notes

- **Spec coverage:** headline eloScore column (Task 3), default sort elo→ppe (Tasks 1+4), sortable elo column (Task 1), `–` for null (Tasks 1/3), ± via history (Tasks 2+4), other seasons unchanged (points-variant tests in Tasks 1/3 + Task 4 reset logic). ✓
- **Type consistency:** `eloBefore(currentElo, historyEntries, latestDate)` and `renderLeaderboard(..., { variant })` are used with the same shapes in Task 4. ✓
- **Proportion:** plan is mostly test names/assertions and signatures; no implementation bodies transcribed. ✓
