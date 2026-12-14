#!/usr/bin/env python3
"""Emit round_results + booster SQL for one tournament from a JSON spec.

The spec is the parsed, player-key-mapped tournament (see references/conventions.md
for how to build it). This script does the mechanical parts that are easy to get
wrong by hand: it accumulates each player's running W/L/D across rounds, writes two
round_results rows per pairing (one per player) plus one per bye, and computes each
booster mint as (weekly_pool - monday_boosters). It also prints the final record and
rank per player to stderr so you can eyeball them against the official standings
before running anything.

Usage:
    python build_tournament_sql.py spec.json > import.sql
    # records + mint summary go to stderr; SQL to stdout

Spec shape (JSON):
{
  "tournament_id": 30,                 # from the INSERT ... RETURNING id
  "event_date": "2026-12-14",
  "weekly_pool": 2,                    # booster pool per player per week
  "players": {
    "Olegs Trundajevs": {              # source name -> attributes
      "key": "olegs t", "display": "Olegs T", "is_league": true,
      "final_rank": 1, "deck": "Golgari Landfall", "colours": "BG",
      "monday": 1                      # live profiles.monday_boosters (default 1)
    }, ...
  },
  "rounds": {                          # pairing, p1 name, p1 games, p2 games, p2 name
    "1": [[1, "Tomass Ronis", 1, 2, "Artūrs Tamisārs"], ...], ...
  },
  "byes": { "1": "Mārtiņš Arbidāns" }, # round -> player on a bye (optional)
  "bye_pairing": 7,                    # pairing number to give byes (optional; default: max table + 1)
  "expected_records": {                # optional W/L/D to assert against standings
    "Olegs Trundajevs": [3, 0, 0], ...
  }
}
"""
import io
import json
import sys

out = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", newline="\n")


def sql_str(s):
    return "NULL" if s is None else "'" + str(s).replace("'", "''") + "'"


def main():
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    tid = spec["tournament_id"]
    event_date = spec["event_date"]
    pool = spec.get("weekly_pool", 2)
    P = spec["players"]
    rounds = {int(k): v for k, v in spec["rounds"].items()}
    byes = {int(k): v for k, v in spec.get("byes", {}).items()}
    round_nums = sorted(rounds)
    default_bye_pairing = max((p[0] for rws in rounds.values() for p in rws), default=0) + 1
    bye_pairing = spec.get("bye_pairing", default_bye_pairing)

    # running W/L/D after each round (byes count as a win)
    cum = {n: [0, 0, 0] for n in P}  # w, l, d
    after = {}
    for rnd in round_nums:
        for (_pair, p1, g1, g2, p2) in rounds[rnd]:
            if g1 > g2:
                cum[p1][0] += 1; cum[p2][1] += 1
            elif g1 < g2:
                cum[p1][1] += 1; cum[p2][0] += 1
            else:
                cum[p1][2] += 1; cum[p2][2] += 1
        if rnd in byes:
            cum[byes[rnd]][0] += 1
        for n in P:
            after[(n, rnd)] = tuple(cum[n])

    last = round_nums[-1]
    expected = spec.get("expected_records")
    if expected:
        bad = {n: (after[(n, last)], tuple(exp)) for n, exp in expected.items()
               if after[(n, last)] != tuple(exp)}
        if bad:
            for n, (got, exp) in bad.items():
                print(f"-- RECORD MISMATCH {n}: got {got} expected {exp}", file=sys.stderr)
            sys.exit("Records do not match expected standings; fix the data before importing.")
        print("-- record check OK (all match expected standings)", file=sys.stderr)

    print("-- final record / rank per player (compare to the official standings):", file=sys.stderr)
    for n in sorted(P, key=lambda x: P[x]["final_rank"]):
        w, l, d = after[(n, last)]
        print(f"--   #{P[n]['final_rank']:>2}  {n}: {w}-{l}-{d}", file=sys.stderr)

    # round_results rows
    rows = []

    def add(rnd, pairing, name, gw, oname, ogw):
        a = P[name]
        okey = P[oname]["key"] if oname else None
        odisp = P[oname]["display"] if oname else None
        w, l, d = after[(name, rnd)]
        rows.append((tid, rnd, pairing, a["display"], a["key"], odisp, okey, gw, ogw,
                     w, l, d, a.get("deck"), a.get("colours"), a["final_rank"]))

    for rnd in round_nums:
        for (pair, p1, g1, g2, p2) in rounds[rnd]:
            add(rnd, pair, p1, g1, p2, g2)
            add(rnd, pair, p2, g2, p1, g1)
        if rnd in byes:
            add(rnd, bye_pairing, byes[rnd], 2, None, None)

    cols = ("tournament_id, round, pairing, player_name, player_key, opponent_name, opponent_key, "
            "game_wins, opponent_game_wins, record_wins, record_losses, record_draws, "
            "player_deck, player_deck_colours, final_rank")
    vals = []
    for r in rows:
        vals.append("(" + ", ".join([
            str(r[0]), str(r[1]), str(r[2]), sql_str(r[3]), sql_str(r[4]), sql_str(r[5]), sql_str(r[6]),
            str(r[7]), ("NULL" if r[8] is None else str(r[8])), str(r[9]), str(r[10]), str(r[11]),
            sql_str(r[12]), sql_str(r[13]), str(r[14]),
        ]) + ")")
    out.write("-- ===== round_results (%d rows) =====\n" % len(rows))
    out.write("INSERT INTO round_results (%s) VALUES\n" % cols)
    out.write(",\n".join(vals) + ";\n\n")

    # boosters: mint = weekly_pool - monday_boosters (default monday=1). Skip <= 0.
    note = "Weekly boosters (%d minus opened): Monday Standard %s" % (pool, event_date)
    bvals, skipped = [], []
    for n, a in P.items():
        delta = pool - a.get("monday", 1)
        if delta <= 0:
            skipped.append(a["key"]); continue
        bvals.append("('%s', %d, 'attendance', %s, %d)" % (a["key"], delta, sql_str(note), tid))
    out.write("-- ===== booster_transactions (%d minted; %d skipped for 0) =====\n"
              % (len(bvals), len(skipped)))
    if bvals:
        out.write("INSERT INTO booster_transactions (player_key, delta, kind, reason, tournament_id) VALUES\n")
        out.write(",\n".join(bvals) + "\nON CONFLICT (player_key, tournament_id) WHERE kind='attendance' DO NOTHING;\n")
    print("-- boosters minted (pool %d - opened):" % pool, file=sys.stderr)
    for n in sorted(P, key=lambda x: P[x]["key"]):
        a = P[n]
        delta = pool - a.get("monday", 1)
        tag = "SKIP (opens %d)" % a.get("monday", 1) if delta <= 0 else "+%d (opens %d)" % (delta, a.get("monday", 1))
        print(f"--   {a['key']}: {tag}", file=sys.stderr)
    out.flush()


if __name__ == "__main__":
    main()
