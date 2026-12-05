-- Access rules for the League Booster ledger. Run from the repo root against an
-- EMPTY throwaway database:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/booster_access.sql
\i supabase/tests/stub_supabase.sql
\i supabase/schema.sql
-- Both must be re-runnable on an up-to-date database.
\i supabase/schema.sql
\i supabase/migrations/20261205_view_other_boosters.sql

create schema t;
grant usage on schema t to anon, authenticated;

create function t.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', what; end if;
  raise notice 'ok - %', what;
end $$;

-- Passes only when the statement is refused (missing privilege or RLS check).
create function t.denied(stmt text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when insufficient_privilege then
    raise notice 'ok - %', what;
    return;
  end;
  raise exception 'FAILED (statement was allowed): %', what;
end $$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),   -- Alice, linked
  ('00000000-0000-0000-0000-00000000000b'),   -- Bob, linked
  ('00000000-0000-0000-0000-00000000000c');   -- signed in, not linked
insert into players (player_key, display_name) values ('alice', 'Alice'), ('bob', 'Bob');
insert into profiles (id, player_key) values
  ('00000000-0000-0000-0000-00000000000a', 'alice'),
  ('00000000-0000-0000-0000-00000000000b', 'bob'),
  ('00000000-0000-0000-0000-00000000000c', null);
insert into booster_transactions (player_key, delta, kind, reason, product, created_at) values
  ('bob', 10, 'topup', 'birthday', null, '2026-01-01'),
  ('bob', -3, 'purchase', null, 'draft', '2026-01-02');

-- ---------- Alice, a linked player ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

insert into booster_transactions (player_key, delta, kind, reason)
  values ('alice', 5, 'topup', 'mine');
insert into booster_transactions (player_key, delta, kind, product)
  values ('alice', -1, 'purchase', 'booster');
select t.ok(count(*) = 2 and sum(delta) = 4, 'own rows: can add, spend and read')
  from booster_transactions where player_key = 'alice';
select t.ok(count(*) = 2, 'an unfiltered table read still returns only own rows')
  from booster_transactions;

select t.ok(count(*) = 2 and sum(delta) = 7, 'can read another player''s history')
  from player_booster_history('bob');
select t.ok((array_agg(kind))[1] = 'purchase', 'history is newest first')
  from player_booster_history('bob');

select t.denied($q$insert into booster_transactions (player_key, delta, kind, reason)
  values ('bob', 100, 'topup', 'gift')$q$, 'cannot add boosters to another player');
select t.denied($q$insert into booster_transactions (player_key, delta, kind, product)
  values ('bob', -1, 'purchase', 'booster')$q$, 'cannot spend another player''s balance');
select t.denied($q$insert into booster_transactions (player_key, delta, kind)
  values ('bob', 1, 'attendance')$q$, 'cannot credit attendance to another player');
select t.denied($q$insert into booster_transactions (player_key, delta, kind, reason)
  values ('alice', 1, 'topup', 'x'), ('bob', 1, 'topup', 'x')$q$,
  'cannot slip another player''s row into a batch insert');
select t.denied($q$insert into booster_transactions (id, player_key, delta, kind)
  overriding system value values (1, 'alice', 99, 'topup')
  on conflict (id) do update set delta = excluded.delta$q$,
  'cannot overwrite another player''s row through an upsert');
select t.denied($q$update booster_transactions set delta = 0 where player_key = 'bob'$q$,
  'cannot update another player''s rows');
select t.denied($q$update booster_transactions set player_key = 'bob' where player_key = 'alice'$q$,
  'cannot move own rows onto another player');
select t.denied($q$delete from booster_transactions where player_key = 'bob'$q$,
  'cannot delete another player''s rows');
select t.denied($q$truncate booster_transactions$q$, 'cannot truncate the ledger');
select t.denied($q$update profiles set player_key = 'bob' where id = auth.uid()$q$,
  'cannot relink own account to another player');
select t.denied($q$insert into profiles (id, player_key)
  values ('00000000-0000-0000-0000-00000000000d', 'bob')$q$, 'cannot create a profile link');
delete from profiles;  -- no DELETE policy: matches nothing

-- ---------- signed in but not linked to a player ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
select t.ok(count(*) = 0, 'unlinked account cannot read a history')
  from player_booster_history('bob');
select t.ok(count(*) = 0, 'unlinked account cannot read the table')
  from booster_transactions;
select t.denied($q$insert into booster_transactions (player_key, delta, kind, reason)
  values ('bob', 1, 'topup', 'x')$q$, 'unlinked account cannot add boosters');

-- ---------- anonymous visitor ----------
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select t.denied($q$select * from player_booster_history('bob')$q$,
  'anonymous cannot call the history function');
select t.ok(count(*) = 0, 'anonymous cannot read the table') from booster_transactions;
select t.denied($q$insert into booster_transactions (player_key, delta, kind, reason)
  values ('bob', 1, 'topup', 'x')$q$, 'anonymous cannot add boosters');
select t.denied($q$delete from booster_transactions$q$, 'anonymous cannot delete');

-- ---------- nothing above changed Bob's ledger or the links ----------
reset role;
select t.ok(count(*) = 2 and sum(delta) = 7, 'other player''s ledger is untouched')
  from booster_transactions where player_key = 'bob';
select t.ok(count(*) = 3, 'profile links are untouched') from profiles;
