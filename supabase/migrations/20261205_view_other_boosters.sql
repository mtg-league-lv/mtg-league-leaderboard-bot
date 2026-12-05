-- View another player's League Boosters (read-only). Additive and re-runnable.
-- Apply by running this whole file in the Supabase SQL editor. The same
-- statements are at the end of supabase/schema.sql.
begin;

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

commit;
