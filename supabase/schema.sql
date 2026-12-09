-- One row per parsed tournament message
create table if not exists tournaments (
  id                  bigint generated always as identity primary key,
  discord_message_id  text not null unique,
  name                text,
  event_date          date not null,
  channel_id          text not null,
  ingested_at         timestamptz not null default now()
);

-- One row per player per pairing (two rows per full pairing, one per bye)
create table if not exists round_results (
  id                 bigint generated always as identity primary key,
  tournament_id      bigint not null references tournaments(id) on delete cascade,
  round              int  not null,
  pairing            int  not null,
  player_name        text not null,
  player_key         text not null,
  opponent_name      text,
  opponent_key       text,
  game_wins          int,
  opponent_game_wins int,
  record_wins        int  not null,
  record_draws       int  not null,
  record_losses      int  not null,
  unique (tournament_id, round, player_key)
);

create index if not exists round_results_player_key_idx on round_results (player_key);
create index if not exists round_results_tournament_idx on round_results (tournament_id, player_key);
create index if not exists tournaments_event_date_idx on tournaments (event_date);

-- League roster: which players appear on the leaderboards.
create table if not exists players (
  player_key   text primary key,
  display_name text,
  is_league    boolean not null default false,
  created_at   timestamptz not null default now()
);

-- Optional per-player deck info (filled manually in Supabase).
alter table round_results add column if not exists player_deck            text;
alter table round_results add column if not exists opponent_deck          text;
alter table round_results add column if not exists player_deck_colours     text;
alter table round_results add column if not exists opponent_deck_colours   text;
-- Official final standing (1 = winner) from an authoritative standings source;
-- null when placement should be computed from records.
alter table round_results add column if not exists final_rank             smallint;

-- Public read access for the browser (anon key). RLS is the security boundary;
-- these SELECT policies expose exactly the data already published in the static
-- site. The Discord bot/export uses service_role, which bypasses RLS. Writes
-- remain closed (no INSERT/UPDATE/DELETE policies) — added in a later phase.
alter table tournaments   enable row level security;
alter table round_results enable row level security;
alter table players       enable row level security;

drop policy if exists "public read tournaments"   on tournaments;
drop policy if exists "public read round_results"  on round_results;
drop policy if exists "public read players"        on players;

create policy "public read tournaments"  on tournaments
  for select to anon, authenticated using (true);
create policy "public read round_results" on round_results
  for select to anon, authenticated using (true);
create policy "public read players"       on players
  for select to anon, authenticated using (true);

-- Links a signed-in auth user to a league player. The admin sets player_key
-- manually in the Supabase dashboard (service_role bypasses RLS). Users may read
-- ONLY their own row; there are no user write policies.
create table if not exists profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  player_key text references players(player_key),
  created_at timestamptz not null default now()
);

-- Free-text personal notes, editable by the owner only.
alter table profiles add column if not exists notes text;

-- "How many boosters do you open each Monday?" — an integer 0–2, default 1.
alter table profiles add column if not exists monday_boosters int not null default 1;
alter table profiles drop constraint if exists profiles_monday_boosters_range;
alter table profiles add constraint profiles_monday_boosters_range
  check (monday_boosters between 0 and 2);

alter table profiles enable row level security;
drop policy if exists "own profile read" on profiles;
create policy "own profile read" on profiles
  for select to authenticated using (auth.uid() = id);

-- Owners may update ONLY their own notes and monday_boosters. Column-restricted
-- so player_key stays admin-only (no self-linking); service_role is unaffected.
revoke update on profiles from authenticated;
grant update (notes, monday_boosters) on profiles to authenticated;
drop policy if exists "own profile update notes" on profiles;
create policy "own profile update notes" on profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- Player achievements: short badge labels (emoji + text) shown on the profile.
-- Linked by player_key (no FK, so legacy players off the is_league roster qualify).
create table if not exists achievements (
  id         bigint generated always as identity primary key,
  player_key text not null,
  label      text not null,
  created_at timestamptz not null default now(),
  unique (player_key, label)
);
create index if not exists achievements_player_key_idx on achievements (player_key);

alter table achievements enable row level security;
drop policy if exists "public read achievements" on achievements;
create policy "public read achievements" on achievements
  for select to anon, authenticated using (true);

-- League rating (eloScore). Every player starts at 500; `python -m bot ratings`
-- (also run after each ingest that adds a tournament) replays all matches and
-- rewrites these values. See bot/rating.py for the formula.
alter table players add column if not exists elo_score int not null default 500;

-- Audit trail: one row per player per rated match, rewritten on each recompute.
create table if not exists rating_changes (
  id                 bigint generated always as identity primary key,
  tournament_id      bigint not null references tournaments(id) on delete cascade,
  round              int  not null,
  pairing            int  not null,
  player_key         text not null,
  opponent_key       text not null,
  games_won          int  not null,
  opponent_games_won int  not null,
  multiplier         numeric(3, 2) not null,
  rating_before      int  not null,
  rating_change      int  not null,
  rating_after       int  not null
);
create index if not exists rating_changes_player_key_idx on rating_changes (player_key);

alter table rating_changes enable row level security;
drop policy if exists "public read rating_changes" on rating_changes;
create policy "public read rating_changes" on rating_changes
  for select to anon, authenticated using (true);

-- Per-player virtual-booster ledger (append-only). Balance = sum(delta).
create table if not exists booster_transactions (
  id            bigint generated always as identity primary key,
  player_key    text not null,
  delta         int  not null,          -- +credit / -spend
  kind          text not null,          -- 'attendance' | 'topup' | 'purchase'
  reason        text,                   -- topup note
  product       text,                   -- purchase product id
  tournament_id bigint references tournaments(id) on delete cascade,
  created_at    timestamptz not null default now()
);
create index if not exists booster_tx_player_idx
  on booster_transactions (player_key, created_at);
-- at most one attendance credit per player per tournament (idempotent re-ingest)
create unique index if not exists booster_tx_attendance_unique
  on booster_transactions (player_key, tournament_id) where kind = 'attendance';

alter table booster_transactions enable row level security;
drop policy if exists "own boosters read"  on booster_transactions;
create policy "own boosters read" on booster_transactions for select to authenticated
  using (player_key = (select player_key from profiles where id = auth.uid()));
drop policy if exists "own boosters insert" on booster_transactions;
create policy "own boosters insert" on booster_transactions for insert to authenticated
  with check (player_key = (select player_key from profiles where id = auth.uid()));

-- Another player's balance and history, read-only. A function rather than a
-- wider SELECT policy: the own view reads the table unfiltered and relies on the
-- own-rows policy above. Only accounts linked to a player get rows back.
create or replace function player_booster_history(p_player_key text)
returns table (delta int, kind text, reason text, product text,
               tournament_id bigint, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select b.delta, b.kind, b.reason, b.product, b.tournament_id, b.created_at
  from public.booster_transactions b
  where b.player_key = p_player_key
    and exists (select 1 from public.profiles p
                where p.id = auth.uid() and p.player_key is not null)
  order by b.created_at desc, b.id desc
$$;
revoke all on function player_booster_history(text) from public, anon;
grant execute on function player_booster_history(text) to authenticated;

-- The ledger is append-only and only signed-in users write to it. RLS already
-- has no UPDATE/DELETE policy; revoking the privileges makes that refusal
-- explicit (and covers TRUNCATE, which RLS does not).
revoke update, delete, truncate on booster_transactions from anon, authenticated;
revoke insert on booster_transactions from anon;
