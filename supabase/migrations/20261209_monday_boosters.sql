-- Per-profile setting: "How many boosters do you open each Monday?" (0–2).
-- Default 1 for everyone (existing rows included). Additive and re-runnable.
-- Apply by running this whole file in the Supabase SQL editor. The same
-- statements are mirrored in supabase/schema.sql.
begin;

alter table profiles add column if not exists monday_boosters int not null default 1;

-- Keep the value in range (the UI also clamps to 0–2).
alter table profiles drop constraint if exists profiles_monday_boosters_range;
alter table profiles add constraint profiles_monday_boosters_range
  check (monday_boosters between 0 and 2);

-- Let owners update this column too (player_key stays admin-only). The existing
-- "own profile update notes" row policy (auth.uid() = id) already governs the row.
grant update (monday_boosters) on profiles to authenticated;

commit;
