# Conventions & reference

Everything here reflects how data already lives in the `league-binder` Supabase
project (`shtatdxrwmiyzzvrfaai`). Read the relevant section when you hit that step.

## Table of contents
- [Supabase access](#supabase-access)
- [Player keys & anonymization](#player-keys--anonymization)
- [Deck colours](#deck-colours)
- [round_results shape](#round_results-shape)
- [Booster rule](#booster-rule)
- [eloScore rule](#eloscore-rule)
- [Useful queries](#useful-queries)
- [Deploy](#deploy)

## Supabase access
Use the Supabase MCP tools (`execute_sql` for reads/DML, `apply_migration` for DDL).
Project id: `shtatdxrwmiyzzvrfaai`. There is no local service-role key, so the
rating recompute is done via `replay_ratings.py` fed from an `execute_sql` fetch
rather than `python -m bot ratings` (identical result).

`execute_sql` returns only the **last** statement's rows. To inspect several
things at once, wrap them in one `select json_build_object(...)`.

## Player keys & anonymization
`player_key` is the identity. **Always reuse the existing key from the DB — never
invent one.** Derivation (for recognising/той matching, not for minting new ones):
Firstname + space + lowercased last initial, **diacritics preserved**, all
lowercased. `display_name` is `Firstname LastInitial` (both capitalised).

- `Mārtiņš Arbidāns` → `mārtiņš a` / `Mārtiņš A`
- Disambiguation matters: `Mārtiņš Arbidāns` = `mārtiņš a`, `Mārtiņš Bariss` = `mārtiņš b`;
  `Artūrs Masļenkovs` = `artūrs m`, `Artūrs Tamisārs` = `artūrs t`.

`players.is_league` marks who counts for the leaderboard and ratings. Some regulars
are intentionally non-league (e.g. `demirs s`, `jevgenijs k`). Fetch the real keys
and `is_league` for every attendee before building the spec — if a name isn't in
`players`, stop and ask (a new player needs a deliberate `players` row with the
right `is_league`).

## Deck colours
`player_deck_colours` is the WUBRG letters for the deck. Infer from the guild/shard
and confirm against existing rows (see the query below). Examples already in use:
Golgari `BG`, Dimir `UB`, Orzhov `WB`, Rakdos `BR`, Selesnya `WG`, Azorius `WU`,
Izzet `UR`, mono white `W`, mono green `G`, Mardu `WBR`, Sultai `UBG`.
Only the player's own rows carry `player_deck`/`player_deck_colours`; leave
`opponent_deck*` null (a deck shows via its owner's rows).

## round_results shape
- Two rows per pairing (one from each player's perspective) sharing `(round, pairing)`.
- A bye is a single row: `opponent_key`/`opponent_name`/`opponent_game_wins` null,
  `game_wins = 2`. Give it a pairing number past the real tables (e.g. 7 when there
  were 6 tables). Byes count as a win in the player's record.
- `record_wins/losses/draws` is that player's **cumulative** record *after* that
  round (the generator computes this).
- `final_rank` = the official standings rank; it's the same on every row for a
  player, byes included.
- A draw is `game_wins = opponent_game_wins = 1` with `record_draws` incremented.
- Legacy (non-Discord) imports: `tournaments.discord_message_id = 'legacy-YYYY-MM-DD'`,
  `channel_id = 'legacy'`, `name` usually `'Monday Standard'`.

## Booster rule
There is a weekly pool of **2** League Boosters per attendee. The profile slider
"How many boosters do you open each Monday?" (`profiles.monday_boosters`, 0–2,
default 1) is how many they *open*, so the amount banked is:

    minted = weekly_pool (2) − monday_boosters

Players with **no profile** have no slider → use the default `monday = 1` → mint 1.
A result of 0 mints nothing (skip the row). One `attendance` row per player per
tournament; the unique index `(player_key, tournament_id) where kind='attendance'`
makes re-runs idempotent (`ON CONFLICT ... DO NOTHING`). Fetch the live
`monday_boosters` per attendee (query below) and put it in the spec's `monday`
fields before minting — do not assume 1 for everyone.

## eloScore rule
Formula lives in `bot/rating.py` (start 500; per BO3 match
`games_won*25*multiplier ± 25` match bonus; underdog multiplier
`clamp(diff/100, 1.0, 2.0)`; rounded half-up). It is a **full-season replay**
seeded at 500 from `RATING_SEASON_START` (currently `2026-12-01`), and **only
matches where both players are league members count** — a round against a
non-league player does not move either rating. `replay_ratings.py` calls this
engine directly, so the result matches a real `python -m bot ratings` run. Always
replay the whole season (all rated tournaments), not just the new one, because a
later game changes `rating_before` chains.

## Useful queries
Event absent + attendee keys/league/monday, in one shot (edit the key list and date):
```sql
select json_build_object(
  'event_exists', (select json_agg(id) from tournaments where event_date = DATE '2026-12-14'),
  'players', (select json_agg(json_build_object('k',player_key,'disp',display_name,'league',is_league) order by player_key)
     from players where player_key in ('olegs t','demirs s', /* ... */ )),
  'monday', (select json_agg(json_build_object('k',player_key,'m',monday_boosters) order by player_key)
     from profiles where player_key is not null)
);
```
Insert the tournament and capture its id:
```sql
INSERT INTO tournaments (discord_message_id, name, event_date, channel_id)
VALUES ('legacy-2026-12-14', 'Monday Standard', '2026-12-14', 'legacy')
RETURNING id;
```
Fetch the season's rows for the rating replay (scope to the season to stay small):
```sql
select json_build_object(
  'rows', (select coalesce(json_agg(json_build_object(
              'tournament_id', rr.tournament_id, 'round', rr.round, 'pairing', rr.pairing,
              'player_key', rr.player_key, 'game_wins', rr.game_wins,
              'opponent_key', rr.opponent_key, 'opponent_game_wins', rr.opponent_game_wins,
              'event_date', t.event_date) order by rr.tournament_id, rr.round, rr.pairing, rr.id), '[]'::json)
           from round_results rr join tournaments t on t.id = rr.tournament_id
           where t.event_date >= DATE '2026-12-01'),
  'league_keys', (select coalesce(json_agg(player_key order by player_key), '[]'::json)
                  from players where is_league = true)
);
```
Save the `info` object (the value, not the wrapper) to `season_rows.json`.

Deck-colour sanity check:
```sql
select distinct player_deck, player_deck_colours from round_results
where player_deck is not null order by player_deck;
```

## Deploy
The site reads the DB live via a build step; a DB change needs a redeploy:
```bash
gh workflow run pages.yml --repo mtg-league-lv/mtg-league-leaderboard-bot
```
(The `gh` remote must be given explicitly — local `origin` points at the old URL.)
