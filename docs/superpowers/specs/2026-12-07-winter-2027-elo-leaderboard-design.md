# Winter 2027 leaderboard: rank by eloScore — Design

**Date:** 2026-12-07
**Status:** Draft — awaiting approval
**Size:** Small change (front-end only)

## Intent & why

For the **Winter 2027** season the league ladder should be the player's
**eloScore**, not accumulated Points. Points still exist (they drive the
per-event average), but the headline ranking and the default ordering become
rating-based. Scoped to Winter 2027 only; every other season is untouched.

"Winter 2027" is the season key `2027-0` — the winter spanning Dec 2026–Feb
2027 (see `web/lib/season.js`, December rolls into the next year).

## Goals

- On the Winter 2027 board, show **eloScore** as the headline column in place
  of total Points.
- **Default sort: eloScore (desc), then Pts/Event (desc)**, then name.
- Columns: **# · Player · Events · eloScore · Pts/Event · ±**.
- eloScore is a sortable column (clicking toggles asc/desc like the others).
- Keep the per-event points breakdown reachable (the "?" moves to Pts/Event).
- Keep the ± movement arrows meaningful for the rating board.

## Non-goals

- No change to any other season (Summer 2026 etc. stay Points-based and keep
  their current columns and default sort).
- No change to how eloScore is computed or stored, or to the data pipeline.
- No new column for raw total Points on the Winter 2027 board (it is dropped;
  Pts/Event remains).

## Anti-goals

- Leaking the elo variant into other seasons' boards.
- Showing a blank/0 elo as if it were a real rating when a player has none
  (render it as "–").

## Constraints

- Front-end only: static ES modules, no build step. Data already loaded —
  `state.ratings` (name→elo_score) and `state.ratingHistory` (name→entries with
  `before`/`change`/`date` per tournament) are populated in `web/app.js`.
- Must stay within the existing leaderboard-view/leaderboard modules and their
  test suites (`tests/web/leaderboard-view.test.mjs`, `leaderboard.test.mjs`).

## Approach (one sensible way)

Thread a **`variant`** (`'points'` default, `'elo'` for Winter 2027) through the
leaderboard view; the aggregation in `web/lib/leaderboard.js` is unchanged.

1. **Rows gain elo in `app.js`.** `setupLeaderboard` already knows the selected
   season key. When it is `2027-0`, set `variant='elo'` and the default sort to
   `{col:'elo', dir:'desc'}`; attach `elo = state.ratings.get(name) ?? null`
   onto each current row.
2. **`sortLeaderboard` learns `elo`.** `SORT_VALUE.elo = row => row.elo ?? -Infinity`
   (so missing ratings sink). When sorting by `elo`, the tiebreak is **Pts/Event**
   then name — this is what makes the default "eloScore then Pts/Event".
3. **`renderLeaderboard(rows, sort, moves, highlight, { variant })`.** For
   `variant==='elo'`: header shows Events · **eloScore** · Pts/Event · ±; the
   eloScore cell is the `strong` headline (renders "–" when null); the "?"
   points-breakdown button moves onto the Pts/Event cell. `variant==='points'`
   is byte-for-byte the current output.
4. **Movement (±).** For the elo board, the "before last tournament" ordering is
   computed from rating history: a player's pre-latest elo = current elo − sum of
   `change` for their rating-history entries dated on the season's latest
   tournament date (0 if none). `app.js` attaches that `elo` to the
   `seasonLeaderboardBefore` rows and sorts them by the same elo→ppe key before
   `computeMovements`. Players new this event still show **NEW**.

### Why not the alternatives

- *Keep Points column too (6 data columns):* rejected in brainstorming — "elo
  instead of Points", and 6 numeric columns are too tight on phones.
- *Hide ± for the elo board:* simpler, but the arrows are a nice signal and the
  history already carries the needed `before` values, so we keep them.

## Testing

- `leaderboard-view.test.mjs`: `sortLeaderboard` by `elo` (incl. ppe tiebreak and
  null-rating sink); `renderLeaderboard` elo variant (headline cell, "–" for
  null, "?" on Pts/Event, column set); points variant output unchanged.
- A movement unit test: elo-before derived from history yields correct ▲/▼/NEW.
- Full `npm test` (JS) + `pytest` green.

## Left to the builder

- Exact DOM/class details of the elo header/cell (mirror existing `num`/`strong`
  classes); where precisely the "?" sits within the Pts/Event cell.
- Whether elo-before helper lives in `app.js` or a tiny exported helper in
  `leaderboard-view.js` (prefer exported + unit-tested).
