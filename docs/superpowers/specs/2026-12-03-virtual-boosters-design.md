# Virtual Boosters — Design

**Date:** 2026-12-03
**Status:** Draft — awaiting approval

## Intent & why

Give each signed-in league player a **personal** "virtual boosters" tracker: a
running balance they manage themselves, to reward showing up and add a light
game layer. It is a personal ledger (not a shared economy): the player can add
boosters to their own balance at will (with a note), earns 1 automatically for
attending a tournament, and can "spend" the balance on MTG product claims
(Booster, Draft, Collector booster, Sealed, Bundle) that are redeemed offline.

## Goals

- A per-player booster **balance**, stored in the DB (follows the player across
  devices), starting at **0** for everyone.
- **Automatic +1** per attended tournament, going forward (on ingest), logged.
- The player can **add** boosters themselves (amount + reason) and **spend**
  them on five products, each a logged claim.
- On the player's **own** profile, above Achievements: balance with a booster
  icon, and for each product an affordability indicator (`×N`, greyed when
  unaffordable). Buy via a confirm popup; "Add virtual booster" via a popup; a
  button opens the full transaction history.

## Non-goals

- No shared/competitive economy; balances are private to the owner.
- No admin role, approvals, or anti-cheat — self-minting is intended.
- No inventory/fulfilment; "buying" is just a ledger entry.
- No in-app booster display on *other* players' profiles.

## Anti-goals (would make this a failure)

- **Backfilling** boosters from past tournaments. Explicitly excluded; everyone
  starts at 0 and only earns from tournaments ingested after this ships.
- A player seeing or altering anyone else's balance/ledger.
- Double-crediting attendance when the bot re-reads the same tournament.

## Constraints

- Follow the existing stack: static front-end (vanilla ES modules, live Supabase
  reads via anon key + RLS), auth via Supabase OAuth linked to a player through
  `profiles(id = auth.uid, player_key)`, and the Python ingest bot.
- Reads that the browser does while signed in are authenticated; RLS is the
  security boundary.

## Approaches (writes)

How the browser records top-ups/purchases:

1. **Direct inserts under RLS (chosen).** A single append-only
   `booster_transactions` ledger with RLS policies that let a signed-in user
   read and insert **only** rows for their own linked `player_key`. The browser
   inserts top-up/purchase rows directly; the bot (service role) inserts
   attendance rows. Balance = sum of the player's own rows.
   - *Why:* the tracker is personal and self-mintable, so a server-side guard
     against "overspending" is pointless (the player can always top up). RLS
     already gives the only guarantee that matters — you can't touch anyone
     else's ledger. Fewest moving parts; nothing new to deploy.
2. **Edge Functions (`buy-product`, `add-boosters`), like `set-deck`** — rejected.
   Authoritative costs and non-negative-balance enforcement add real code and a
   deploy, but enforce nothing meaningful here (self-mint defeats both). Kept as
   the fallback if boosters ever become a shared currency.
3. **DB trigger for attendance + RLS for the rest** — rejected for attendance.
   A trigger on `round_results` would also fire on the (non-recurring) legacy
   loads and is harder to test than a step in `bot/ingest.py`; we already own the
   ingest path.

## Data model

```sql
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
create policy "own boosters read"  on booster_transactions for select to authenticated
  using (player_key = (select player_key from profiles where id = auth.uid()));
create policy "own boosters insert" on booster_transactions for insert to authenticated
  with check (player_key = (select player_key from profiles where id = auth.uid()));
-- no update/delete policies: the ledger is append-only.
```
- Balance is derived (`sum(delta)`), never stored, so it can't drift from the
  history.
- SELECT is own-only → balances are private; nothing public changes.

## Attendance credit (bot)

- In `bot/ingest.py`, after a tournament is inserted, if its `event_date` is on
  or after the start of the Winter 2026 season (`2025-12-01`), insert a `+1`
  `attendance` row for each attending `player_key`, `on conflict do nothing`
  (idempotent via the unique index). Written with the bot's service-role client
  (bypasses RLS). No backfill of pre-existing tournaments.
- Each row carries `tournament_id`, so history can name the event and date.

## Products

| Product id | Label | Cost | Icon |
|---|---|---|---|
| `booster` | Booster | 1 | image 1 (play booster) |
| `draft` | Draft | 3 | image 2 |
| `collector` | Collector booster | 5 | image 5 |
| `sealed` | Sealed | 6 | image 3 |
| `bundle` | Bundle | 9 | image 4 (labelled "Bundle") |

- The five attached Nautics images become product icons under `web/` (e.g.
  `web/icons/boosters/`). **The image→product mapping above is my best guess from
  the thumbnails — please correct any that are wrong.** The balance's booster
  icon reuses the `booster` image.

## Front-end

All booster UI appears **only on the signed-in player's own profile** (their
Account embed and their own profile view — detected via the already-tracked
`associatedName`). Pieces, each small and testable:

- `web/lib/boosters.js` (pure): the `PRODUCTS` table (id/label/cost/icon),
  `balanceOf(transactions)`, and `affordability(balance)` →
  per-product `{ count: floor(balance/cost), affordable }`.
- `web/lib/booster-data.js`: fetch the signed-in user's own
  `booster_transactions` (RLS-scoped). Loaded on sign-in, not part of the public
  `loadSiteData`.
- `web/lib/booster-actions.js`: `addBoosters(client, amount, reason)` and
  `buyProduct(client, productId)` — insert the right ledger row(s) via
  `client.from('booster_transactions').insert(...)`.
- `web/ui/boosters-view.js` (pure render): the balance line (icon + number), the
  product affordability row (`×N`, greyed when unaffordable), the "Add virtual
  booster" button, and the history list (hidden until toggled). Rendered as a
  section placed **above Achievements** in the profile.
- `web/app.js`: inject the boosters section for the own profile, then wire the
  interactions after render — buy (confirm popup → `buyProduct` → reload →
  re-render), top-up (popup with an amount picker + reason → `addBoosters`), and
  the history toggle. Reuse the existing popup/confirm pattern if one exists,
  else a minimal modal.
- `web/styles.css`: booster balance, product tiles, greyed state, popups, history.

### What the player sees (sketch)

```
🅑 12 boosters                               [ + Add virtual booster ]
Spend:
 [img]Booster ×12   [img]Draft ×4   [img]Collector ×2   [img]Sealed ×2   [img]Bundle ×1
                                              [ Transaction history ▾ ]
— history (toggled) —
 Dec 1  Attended 2026-12-01            +1
 Nov 20 Top up: birthday               +10
 Nov 20 Bought Draft                   −3
```
Unaffordable products show the icon greyed with no usable `×N`.

## Testing

- `boosters.js`: balance sum; affordability counts and the affordable flag at
  boundaries (exact cost, one short).
- `boosters-view.js`: product row renders counts, greys unaffordable, history
  entries read correctly, section omitted when not the own profile.
- `booster-actions.js`: insert payload shapes (topup/purchase) via a fake client.
- Bot: attendance credit inserts one `+1` per attendee, respects the season
  cutoff, and is idempotent on re-ingest.
- RLS is exercised in Supabase directly (a user reads/inserts only their own).

## What's left to the builder

- Exact markup/classes and the popup/modal mechanics (reuse existing patterns).
- The amount-picker range for top-ups (a sensible cap, e.g. 1–99) — builder's call.
- History entry wording and date formatting (match existing profile style).
- Final icon filenames/sizes once the image→product mapping is confirmed.

## Delivery

A PR from `feat/virtual-boosters` (schema migration applied to the live DB,
front-end, bot change, tests). The live `booster_transactions` table + RLS are
an approval-gated DB action, as with past DB changes.
