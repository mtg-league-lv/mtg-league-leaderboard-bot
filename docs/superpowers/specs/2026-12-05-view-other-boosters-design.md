# View another player's League Boosters — Design

**Date:** 2026-12-05
**Builds on:** `2026-12-03-virtual-boosters-design.md` (replaces its "balances are
private to the owner" non-goal for reads only).

## Intent

A linked league player can open another player's profile and see that player's
League Booster balance and Transaction history. Viewing is read-only: nobody can
spend from, add to, edit or delete another player's ledger, and the database
enforces it.

## Approaches

1. **Read function, table rules unchanged (chosen).** A `security definer`
   function `player_booster_history(p_player_key)` returns one player's rows to
   linked players. The table's own-rows SELECT policy stays, so the existing own
   view (which selects without a player filter) keeps working, and the migration
   is purely additive for already-loaded pages.
2. **Widen the SELECT policy** to every linked player — rejected. The own view
   relies on RLS to scope its query, so any page still running the old code would
   add everybody's rows into "your" balance.

## Decisions

- Viewers: signed-in accounts linked to a player. Anonymous visitors and
  unlinked accounts get nothing (anyone can sign in with Google or Discord).
- The history includes top-up reasons, which become visible to linked players.
- Writes: the existing own-key INSERT policy is the only write rule. UPDATE,
  DELETE and TRUNCATE are additionally revoked from `anon` and `authenticated`.
- UI: another player's profile shows balance and history, no product tiles and no
  add button.

## Testing

- `supabase/tests/booster_access.sql` runs the schema and migration on a real
  Postgres (workflow `db-ci`) and asserts the access rules per role.
- Node tests cover the target selection, the read call and the read-only markup.
