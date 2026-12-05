from datetime import date
from bot.parser import PlayerRound
from bot.store import Store


class Result:
    def __init__(self, data):
        self.data = data


class FakeQuery:
    def __init__(self, table):
        self.table = table
        self._filter = None
        self._is_insert = False
        self._is_upsert = False

    def select(self, *_cols):
        return self

    def in_(self, col, values):
        self._filter = (col, set(values))
        return self

    def gte(self, col, value):
        self.table.calls.append(("gte", col, value))
        return self

    def lte(self, col, value):
        self.table.calls.append(("lte", col, value))
        return self

    def order(self, col, *, desc=False, foreign_table=None):
        self.table.calls.append(("order", col, desc, foreign_table))
        return self

    def insert(self, payload):
        self._is_insert = True
        self.table.inserted.append(payload)
        return self

    def upsert(self, payload, *, on_conflict=None, ignore_duplicates=False):
        self._is_upsert = True
        self.table.upserted.append(payload)
        self.table.upsert_kwargs.append(
            {"on_conflict": on_conflict, "ignore_duplicates": ignore_duplicates}
        )
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def delete(self):
        self.table.deleted += 1
        return self

    def eq(self, col, value):
        self._filter = (col, {value})
        return self

    def execute(self):
        if self._is_upsert:
            return Result([])
        if self._is_insert:
            return Result(self.table.insert_returns)
        if getattr(self, "_range", None):
            start, end = self._range
            return Result(self.table.rows[start : end + 1])
        if self._filter:
            col, values = self._filter
            return Result([r for r in self.table.rows if r.get(col) in values])
        return Result(list(self.table.rows))


class FakeTable:
    def __init__(self, rows=None, insert_returns=None):
        self.rows = rows or []
        self.inserted = []
        self.upserted = []
        self.upsert_kwargs = []
        self.calls = []
        self.deleted = 0
        self.insert_returns = insert_returns or []

    def query(self):
        return FakeQuery(self)


class FakeSupabase:
    def __init__(self, tables):
        self._tables = tables

    def table(self, name):
        return self._tables[name].query()


def _pr(round, name, key, rw, rd, rl, opp=None, opp_key=None):
    return PlayerRound(
        round=round, pairing=1, player_name=name, player_key=key,
        game_wins=2, opponent_name=opp, opponent_key=opp_key, opponent_game_wins=0,
        record_wins=rw, record_draws=rd, record_losses=rl,
    )


def test_existing_message_ids_filters():
    tournaments = FakeTable(rows=[{"discord_message_id": "a"}, {"discord_message_id": "b"}])
    store = Store(FakeSupabase({"tournaments": tournaments}))
    assert store.existing_message_ids(["a", "c"]) == {"a"}


def test_insert_tournament_writes_tournament_then_round_results():
    tournaments = FakeTable(insert_returns=[{"id": 42}])
    round_results = FakeTable()
    boosters = FakeTable()
    store = Store(FakeSupabase({
        "tournaments": tournaments, "round_results": round_results,
        "booster_transactions": boosters,
    }))
    rounds = [
        _pr(1, "James Doe", "james doe", 1, 0, 0, "Alexey Doe", "alexey doe"),
        _pr(1, "Alexey Doe", "alexey doe", 0, 1, 0, "James Doe", "james doe"),
    ]
    store.insert_tournament("msg1", "chan1", "2026-07-31", date(2026, 7, 31), rounds)
    assert tournaments.inserted[0]["discord_message_id"] == "msg1"
    assert tournaments.inserted[0]["event_date"] == "2026-07-31"
    assert tournaments.inserted[0]["name"] == "2026-07-31"
    assert tournaments.inserted[0]["channel_id"] == "chan1"
    written = round_results.inserted[0]
    assert written[0]["tournament_id"] == 42
    assert written[0]["player_key"] == "james doe"
    assert written[0]["round"] == 1
    assert written[0]["opponent_key"] == "alexey doe"


def test_fetch_results_in_window_derives_points_from_final_record():
    rows = [
        {"tournament_id": 7, "round": 1, "player_key": "james doe",
         "player_name": "James Doe", "record_wins": 1, "record_draws": 0},
        {"tournament_id": 7, "round": 2, "player_key": "james doe",
         "player_name": "James Doe", "record_wins": 2, "record_draws": 0},
        {"tournament_id": 7, "round": 1, "player_key": "alexey doe",
         "player_name": "Alexey Doe", "record_wins": 0, "record_draws": 0},
        {"tournament_id": 7, "round": 2, "player_key": "alexey doe",
         "player_name": "Alexey Doe", "record_wins": 0, "record_draws": 0},
    ]
    rr = FakeTable(rows=rows)
    store = Store(FakeSupabase({"round_results": rr}))
    out = store.fetch_results_in_window(date(2026, 7, 1), date(2026, 7, 31))
    by_key = {r["player_key"]: r for r in out}
    assert by_key["james doe"]["points"] == 6
    assert by_key["james doe"]["player_name"] == "James Doe"
    assert by_key["alexey doe"]["points"] == 0
    assert len(out) == 2
    assert ("gte", "tournaments.event_date", "2026-07-01") in rr.calls
    assert ("lte", "tournaments.event_date", "2026-07-31") in rr.calls


def test_fetch_results_separates_same_player_across_tournaments():
    rows = [
        {"tournament_id": 1, "round": 1, "player_key": "james doe",
         "player_name": "James Doe", "record_wins": 3, "record_draws": 0},
        {"tournament_id": 2, "round": 1, "player_key": "james doe",
         "player_name": "James Doe", "record_wins": 1, "record_draws": 0},
    ]
    rr = FakeTable(rows=rows)
    store = Store(FakeSupabase({"round_results": rr}))
    out = store.fetch_results_in_window(date(2026, 7, 1), date(2026, 7, 31))
    james_rows = [r for r in out if r["player_key"] == "james doe"]
    assert len(james_rows) == 2
    assert sorted(r["points"] for r in james_rows) == [3, 9]


def test_upsert_players_records_rows():
    players = FakeTable()
    store = Store(FakeSupabase({"players": players}))
    store.upsert_players([{"player_key": "ann", "display_name": "Ann"}])
    assert players.upserted[0][0]["player_key"] == "ann"
    assert players.upserted[0][0]["display_name"] == "Ann"


def test_upsert_players_empty_is_noop():
    players = FakeTable()
    store = Store(FakeSupabase({"players": players}))
    store.upsert_players([])
    assert players.upserted == []


def test_fetch_league_keys_returns_only_league():
    players = FakeTable(rows=[
        {"player_key": "ann", "is_league": True},
        {"player_key": "guest", "is_league": False},
    ])
    store = Store(FakeSupabase({"players": players}))
    assert store.fetch_league_keys() == {"ann"}


def test_fetch_tournament_stats_reduces_final_record_and_sums_game_wins():
    rows = [
        {"tournament_id": 7, "round": 1, "player_key": "ann", "player_name": "Ann",
         "game_wins": 2, "record_wins": 1, "record_draws": 0, "tournaments": {"event_date": "2026-07-06"}},
        {"tournament_id": 7, "round": 2, "player_key": "ann", "player_name": "Ann",
         "game_wins": 1, "record_wins": 2, "record_draws": 0, "tournaments": {"event_date": "2026-07-06"}},
        {"tournament_id": 7, "round": 1, "player_key": "bob", "player_name": "Bob",
         "game_wins": 1, "record_wins": 0, "record_draws": 0, "tournaments": {"event_date": "2026-07-06"}},
    ]
    rr = FakeTable(rows=rows)
    store = Store(FakeSupabase({"round_results": rr}))
    out = store.fetch_tournament_stats(date(2026, 7, 1), date(2026, 7, 31))
    by_key = {r["player_key"]: r for r in out}
    assert by_key["ann"]["record_wins"] == 2
    assert by_key["ann"]["record_draws"] == 0
    assert by_key["ann"]["game_wins"] == 3
    assert by_key["ann"]["event_date"] == "2026-07-06"
    assert by_key["ann"]["tournament_id"] == 7
    assert by_key["bob"]["game_wins"] == 1
    assert ("gte", "tournaments.event_date", "2026-07-01") in rr.calls


def test_fetch_tournament_stats_carries_final_round_pairing():
    """The leaderboard needs `pairing` to honour a standings event's own ranking."""
    rows = [
        {"tournament_id": 7, "round": 1, "pairing": 5, "player_key": "ann", "player_name": "Ann",
         "game_wins": 2, "record_wins": 1, "record_draws": 0, "tournaments": {"event_date": "2026-07-06"}},
        {"tournament_id": 7, "round": 2, "pairing": 2, "player_key": "ann", "player_name": "Ann",
         "game_wins": 1, "record_wins": 2, "record_draws": 0, "tournaments": {"event_date": "2026-07-06"}},
    ]
    rr = FakeTable(rows=rows)
    store = Store(FakeSupabase({"round_results": rr}))
    out = store.fetch_tournament_stats(date(2026, 7, 1), date(2026, 7, 31))
    assert out[0]["pairing"] == 2


def test_fetch_all_round_results_pages_and_flattens_event_date():
    rows = [{"tournament_id": 1, "round": 1, "pairing": i, "player_key": f"p{i}",
             "tournaments": {"event_date": "2026-08-01"}} for i in range(1500)]
    store = Store(FakeSupabase({"round_results": FakeTable(rows=rows)}))
    out = store.fetch_all_round_results()
    assert len(out) == 1500
    assert out[1499]["event_date"] == "2026-08-01"


def test_save_ratings_upserts_scores_and_rewrites_history():
    from bot.rating import RatingChange
    players, changes = FakeTable(), FakeTable()
    store = Store(FakeSupabase({"players": players, "rating_changes": changes}))
    history = [RatingChange(1, 1, 1, "a", "b", 2, 1, 1.42, 500, 96, 596)]
    store.save_ratings({"b": 642, "a": 596}, history)
    assert players.upserted == [[{"player_key": "a", "elo_score": 596},
                                 {"player_key": "b", "elo_score": 642}]]
    assert changes.deleted == 1
    assert changes.inserted[0][0]["multiplier"] == 1.42
    assert changes.inserted[0][0]["rating_after"] == 596


def test_award_attendance_inserts_one_row_per_player_after_cutoff():
    boosters = FakeTable()
    store = Store(FakeSupabase({"booster_transactions": boosters}))
    store.award_attendance(7, date(2026, 1, 5), ["a", "b"])
    assert boosters.upserted == [[
        {"player_key": "a", "delta": 1, "kind": "attendance", "tournament_id": 7},
        {"player_key": "b", "delta": 1, "kind": "attendance", "tournament_id": 7},
    ]]


def test_award_attendance_is_idempotent_upsert_ignoring_duplicates():
    boosters = FakeTable()
    store = Store(FakeSupabase({"booster_transactions": boosters}))
    store.award_attendance(7, date(2026, 1, 5), ["a"])
    store.award_attendance(7, date(2026, 1, 5), ["a"])
    assert boosters.inserted == []
    assert boosters.upsert_kwargs == [
        {"on_conflict": "player_key,tournament_id", "ignore_duplicates": True}
    ] * 2


def test_award_attendance_skips_events_before_cutoff():
    boosters = FakeTable()
    store = Store(FakeSupabase({"booster_transactions": boosters}))
    store.award_attendance(7, date(2025, 11, 30), ["a", "b"])
    assert boosters.upserted == []


def test_insert_tournament_awards_attendance_per_distinct_player():
    tournaments = FakeTable(insert_returns=[{"id": 42}])
    boosters = FakeTable()
    store = Store(FakeSupabase({
        "tournaments": tournaments, "round_results": FakeTable(),
        "booster_transactions": boosters,
    }))
    rounds = [
        _pr(1, "James Doe", "james doe", 1, 0, 0, "Alexey Doe", "alexey doe"),
        _pr(1, "Alexey Doe", "alexey doe", 0, 1, 0, "James Doe", "james doe"),
        _pr(2, "James Doe", "james doe", 2, 0, 0, "Alexey Doe", "alexey doe"),
    ]
    store.insert_tournament("msg1", "chan1", "2026-07-31", date(2026, 7, 31), rounds)
    assert len(boosters.upserted) == 1
    assert [r["player_key"] for r in boosters.upserted[0]] == ["alexey doe", "james doe"]
    assert all(r["tournament_id"] == 42 and r["kind"] == "attendance" for r in boosters.upserted[0])
