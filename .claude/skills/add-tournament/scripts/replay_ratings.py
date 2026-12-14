#!/usr/bin/env python3
"""Full-season eloScore replay from a DB fetch, emitting SQL.

Reuses the real rating engine in bot/rating.py so the numbers written are exactly
what `python -m bot ratings` would produce — same formula, same season cutoff
(RATING_SEASON_START), same "both players must be league" rule. It is a full
replay, not an increment: it rewrites the whole rating_changes audit trail and
every rated player's elo_score. Run it after the new tournament's round_results
are in the database.

Why a separate fetch + script instead of `python -m bot ratings`? The bot needs a
service-role key; here we read through the Supabase MCP (execute_sql) and feed the
rows in, so no extra credentials are needed and the result is identical.

Usage:
    python replay_ratings.py season_rows.json > ratings.sql

Input JSON (fetch it with the query in references/conventions.md):
{
  "rows": [ { "tournament_id", "round", "pairing", "player_key",
              "game_wins", "opponent_key", "opponent_game_wins", "event_date" }, ... ],
  "league_keys": ["alexey b", ...]        # players.is_league = true
}
Fetch only rows on/after RATING_SEASON_START — those are the only ones that move
ratings, and it keeps the payload small. Players not in these rows keep their
current elo_score (already 500 after the season reset), which matches the engine.
"""
import io
import json
import sys
from pathlib import Path


def find_repo_root():
    # Walk up from this file until we find bot/rating.py.
    for base in [Path(__file__).resolve()] + list(Path(__file__).resolve().parents):
        root = base if base.is_dir() else base.parent
        for cand in [root] + list(root.parents):
            if (cand / "bot" / "rating.py").exists():
                return cand
    sys.exit("Could not locate bot/rating.py (run from inside the repo).")


sys.path.insert(0, str(find_repo_root()))
from bot.rating import RATING_SEASON_START, compute_ratings, matches_from_rows  # noqa: E402

out = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", newline="\n")


def s(x):
    return "NULL" if x is None else "'" + str(x).replace("'", "''") + "'"


def main():
    data = json.load(open(sys.argv[1], encoding="utf-8"))
    rows = data["rows"]
    league_keys = set(data["league_keys"])

    matches = matches_from_rows(rows, RATING_SEASON_START, league_keys)
    all_keys = {r["player_key"] for r in rows} | {r["opponent_key"] for r in rows if r.get("opponent_key")}
    ratings, history = compute_ratings(matches, players=all_keys)

    print("-- rows: %d, matches rated (both league): %d, rating_changes: %d, players: %d"
          % (len(rows), len(matches), len(history), len(ratings)), file=sys.stderr)

    out.write("-- Full-season rating replay (league-vs-league only). Replaces all rating_changes.\n")
    out.write("DELETE FROM rating_changes WHERE id >= 0;\n\n")
    rc_cols = ("tournament_id, round, pairing, player_key, opponent_key, games_won, "
               "opponent_games_won, multiplier, rating_before, rating_change, rating_after")
    vals = []
    for h in history:
        vals.append("(%d, %d, %d, %s, %s, %d, %d, %s, %d, %d, %d)" % (
            h.tournament_id, h.round, h.pairing, s(h.player_key), s(h.opponent_key),
            h.games_won, h.opponent_games_won, repr(h.multiplier),
            h.rating_before, h.rating_change, h.rating_after))
    out.write("INSERT INTO rating_changes (%s) VALUES\n" % rc_cols)
    out.write(",\n".join(vals) + ";\n\n")

    out.write("-- elo_score for every rated player\n")
    for k in sorted(ratings):
        out.write("UPDATE players SET elo_score=%d WHERE player_key='%s';\n" % (ratings[k], k.replace("'", "''")))

    print("\n-- FINAL RATINGS:", file=sys.stderr)
    for k in sorted(ratings, key=lambda x: (-ratings[x], x)):
        print(f"--   {k}: {ratings[k]}{'' if k in league_keys else '  (non-league)'}", file=sys.stderr)
    out.flush()


if __name__ == "__main__":
    main()
