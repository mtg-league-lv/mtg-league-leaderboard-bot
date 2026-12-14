---
name: add-tournament
description: >-
  Import a new MTG league tournament into the league-binder Supabase DB and
  bring everything downstream up to date. Use this whenever the user pastes
  tournament results (final standings and/or round-by-round pairings) or says
  anything like "add a new tournament", "new Monday Standard", "import this
  event", "record last night's results", or asks to recalculate eloScore /
  ratings or mint/award League Boosters for an event — even if they only paste
  the data with no instructions. Covers the whole pipeline: parse + validate the
  results, insert the tournament and round_results, mint weekly boosters per
  profile, replay the eloScore ladder (league-vs-league only), and redeploy the
  site.
---

# Add a league tournament

This skill imports one tournament end to end and keeps the three downstream
things consistent: the **standings/pairings** (`tournaments` + `round_results`),
the **League Booster** ledger (`booster_transactions`), and the **eloScore**
ladder (`rating_changes` + `players.elo_score`). It writes to the **live**
Supabase project, so work carefully and verify before and after each write.

Read `references/conventions.md` — it holds the exact keys, rules, schema, and
copy-paste SQL for every step below. The two scripts in `scripts/` do the
error-prone arithmetic; prefer them over hand-writing SQL.

## When the data has a conflict, stop and ask
The single most important habit: **the round-by-round records must reconcile with
the final standings.** If a player's wins/losses/draws computed from the rounds
don't match their standings line, do not guess which is right — surface the
specific discrepancy to the user and ask. (This has happened before; standings
were mis-transcribed while the pairings were correct.) The generator prints each
player's computed record so you can compare against the standings the user pasted.

## Inputs you'll get
Usually two pasted blocks: **final standings** (rank, name, points, W/L/D, and
sometimes a deck in parentheses) and **round-by-round** pairings. Watch the
header dates — the standings and pairings headers have disagreed before; trust
the actual event date and confirm if they differ. Round-by-round game scores show
up in a few layouts (a two-digit token like `20`, or two separate numbers `2`
then `0`): the first number is player 1's game wins, the second is player 2's.
Odd player counts mean one bye per round.

## Workflow

1. **Map the players.** For every attendee, fetch the real `player_key`,
   `display_name`, and `is_league` from the DB (query in conventions). Reuse
   existing keys exactly — diacritics included — and never invent one. If a name
   isn't in `players`, stop and ask. Note who is non-league; their games are
   excluded from ratings.

2. **Parse + validate.** Build the per-round pairings with game scores, and the
   final rank + deck per player from the standings. You'll feed these into the
   generator, which reconciles the running records; make sure they match the
   standings (see the "stop and ask" rule).

3. **Fetch the live Monday-slider values.** Query `profiles.monday_boosters` for
   anyone who has a profile. Everyone else defaults to 1. These drive booster
   minting — don't assume.

4. **Insert the tournament** and capture its new `id`
   (`INSERT ... RETURNING id`). Use the legacy conventions (see reference).

5. **Build the spec JSON** (shape documented at the top of
   `scripts/build_tournament_sql.py`) with the tournament id, event date,
   players (key/display/is_league/final_rank/deck/colours/monday), rounds, byes,
   and — recommended — `expected_records` from the standings so the generator
   hard-fails on any mismatch. Then:
   ```bash
   python .claude/skills/add-tournament/scripts/build_tournament_sql.py spec.json > import.sql 2> records.txt
   ```
   Read `records.txt` (stderr): confirm the record/rank list matches the
   standings and the booster mint list looks right. Then run `import.sql` via
   `execute_sql` (round_results + boosters in one go).

6. **Replay eloScore.** Fetch the season's `round_results` + `league_keys` as
   JSON (query in reference), save it to `season_rows.json`, then:
   ```bash
   python .claude/skills/add-tournament/scripts/replay_ratings.py season_rows.json > ratings.sql 2> ratings.txt
   ```
   This reuses `bot/rating.py`, so it equals what `python -m bot ratings` would
   write: it rebuilds the whole `rating_changes` trail and updates every rated
   player's `elo_score` (league-vs-league only, from the season start). Sanity-
   check `ratings.txt`, then run `ratings.sql` via `execute_sql`.

7. **Verify.** One `json_build_object` query is enough: row count, distinct
   players, standings (rank + record) vs the source, booster deltas per player,
   `rating_changes` count, and `count(*)` of any rating row involving a non-league
   key (**must be 0**).

8. **Deploy.** `gh workflow run pages.yml --repo mtg-league-lv/mtg-league-leaderboard-bot`
   to refresh the live site from the DB. No code PR is needed for a data import —
   the rating engine and booster schema already live in `main`.

## Notes
- Scratch files (`spec.json`, `*.sql`, `season_rows.json`) belong in the scratchpad
  directory, not the repo.
- Writes are idempotent where it matters (booster attendance unique index; the
  rating replay fully rewrites its tables), but the tournament/round_results insert
  is not — check the event doesn't already exist before step 4.
- If a brand-new player needs adding to `players`, that's a deliberate decision
  (what's their key? are they league?) — confirm with the user rather than
  auto-creating.
