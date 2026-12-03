# Virtual Boosters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A personal, DB-backed "virtual boosters" tracker per signed-in player: earn +1 per attended tournament (going forward), add boosters by hand, spend them on five products, all shown on the player's own profile above Achievements.

**Architecture:** An append-only `booster_transactions` ledger with RLS so a signed-in user reads/inserts only their own rows; the bot writes attendance credits with its service key on ingest. Pure JS computes balance/affordability; a profile section renders balance + product tiles + history; app.js wires the buy/top-up/history interactions (own profile only).

**Tech Stack:** Supabase (Postgres + RLS), Python ingest bot (pytest), vanilla ES-module front-end (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-03-virtual-boosters-design.md`

## Global Constraints

- Front-end is vanilla ES modules, no build; UTF-8 files; web tests run via `node --test tests/web/*.test.mjs`.
- Node is NOT on PATH; before any node command: `export PATH="$PATH:/c/Users/Aleksejs/AppData/Local/Microsoft/WinGet/Packages/OpenJS.NodeJS.LTS_Microsoft.Winget.Source_8wekyb3d8bbwe/node-v24.18.1-win-x64"`.
- Bot is Python 3.11 with pytest; create `.venv` once (`python -m venv .venv && .venv/Scripts/python.exe -m pip install -e ".[dev]"`) and run `.venv/Scripts/python.exe -m pytest`.
- Product costs (exact): Booster 1, Draft 3, Collector booster 5, Sealed 6, Bundle 9.
- Attendance credit: only when `event_date >= 2025-12-01` (start of Winter 2026); +1 per attendee; NO backfill of existing tournaments.
- Writes: browser inserts only its own ledger rows (RLS); the bot inserts attendance with the service role. Ledger is append-only (no update/delete).
- Booster UI shows ONLY on the signed-in user's own profile/account (detected via `state.associatedName`).
- Git identity is configured; end each commit message with a line `Co-Authored-By: Claude Opus 4.8 <noreply@anthropic.com>`. LF→CRLF warnings are harmless.
- Product icons already exist at `web/icons/boosters/{booster,draft,collector,sealed,bundle}.png` (commit them with the task that references them).

## Review Focus

- **Overspend at the boundary:** a product costing exactly the balance is affordable (`×1`), one booster short is greyed — pinned in Task 3.
- **Empty ledger / zero balance:** `balanceOf([]) === 0`; every product greyed; section still renders — pinned in Tasks 3 and 5.
- **Attendance before the cutoff:** a tournament dated before `2025-12-01` awards nothing — pinned in Task 2.
- **Signed in but unlinked (no `player_key`):** no booster section, no crash — pinned in Task 6 (section only rendered when `name === state.associatedName`, which is null for unlinked users).
- **History ordering:** newest entry first — pinned in Task 4 (query `.order('created_at', { ascending: false })`) and Task 5 (render preserves input order).

---

## Task 1: `booster_transactions` schema

**Files:** Modify `supabase/schema.sql`

**Interfaces:**
- Produces: table `booster_transactions (id, player_key, delta, kind, reason, product, tournament_id, created_at)` with own-row RLS select/insert for `authenticated`.

- [ ] **Step 1: Append to `supabase/schema.sql`** the exact DDL from the spec's "Data model" section (table, `booster_tx_player_idx`, the partial unique index `booster_tx_attendance_unique`, `enable row level security`, and the two policies `own boosters read` / `own boosters insert`). No update/delete policies.

- [ ] **Step 2: Commit**
```bash
git add supabase/schema.sql
git commit -m "feat(db): add booster_transactions ledger with own-row RLS"
```
(Applying this to the live DB is a controller action, not part of this task.)

---

## Task 2: Bot awards attendance on ingest

**Files:** Modify `bot/store.py`; Modify `bot/ingest.py` (only if the award is not fully inside `insert_tournament`); Test `tests/test_store.py`

**Interfaces:**
- Consumes: `bot/store.py` `Store` with `self._db` (supabase client; `.table(name).insert(rows).execute()`), and `insert_tournament(message_id, channel_id, name, event_date: date, rounds: list[PlayerRound])` which already computes `tournament_id` and has `rounds`.
- Produces: `Store.award_attendance(tournament_id: int, event_date: date, player_keys: list[str]) -> None`, called at the end of `insert_tournament` with the distinct `player_key`s from `rounds`.

- [ ] **Step 1: Write failing tests** in `tests/test_store.py` using the existing fake-db pattern in that file. Cover:
  - `award_attendance` with `event_date = date(2026, 1, 5)` and two keys inserts two rows into `booster_transactions`, each `{player_key, delta: 1, kind: 'attendance', tournament_id}`.
  - `award_attendance` with `event_date = date(2025, 11, 30)` (before cutoff) inserts nothing.
  - `insert_tournament` for a post-cutoff event awards one attendance row per distinct `player_key` in `rounds` (assert the `booster_transactions` insert happened with the right count).

- [ ] **Step 2: Run to verify they fail**
Run: `.venv/Scripts/python.exe -m pytest tests/test_store.py -k attendance -v`
Expected: FAIL (`award_attendance` undefined).

- [ ] **Step 3: Implement `award_attendance` and call it from `insert_tournament`.** Add a module constant `ATTENDANCE_SEASON_START = date(2025, 12, 1)`. `award_attendance` returns early when `event_date < ATTENDANCE_SEASON_START`; otherwise inserts one `{"player_key": k, "delta": 1, "kind": "attendance", "tournament_id": tournament_id}` per key via `self._db.table("booster_transactions").insert(rows).execute()` (skip when `rows` is empty). At the end of `insert_tournament`, call `self.award_attendance(tournament_id, event_date, sorted({r.player_key for r in rounds}))`. (Idempotency: ingest only processes a tournament once; the partial unique index from Task 1 is the DB safety net.)

- [ ] **Step 4: Run to verify they pass**
Run: `.venv/Scripts/python.exe -m pytest tests/test_store.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add bot/store.py tests/test_store.py
git commit -m "feat(bot): credit +1 booster per attendee on ingest (post Winter 2026)"
```

---

## Task 3: Pure booster logic (`web/lib/boosters.js`)

**Files:** Create `web/lib/boosters.js`; Test `tests/web/boosters.test.mjs`

**Interfaces:**
- Produces:
  - `PRODUCTS`: ordered array of `{ id, label, cost, icon }` for `booster`(1), `draft`(3), `collector`(5), `sealed`(6), `bundle`(9); `icon` is the path `icons/boosters/<id>.png` (`collector`→`collector.png`).
  - `balanceOf(transactions: {delta:number}[]) : number` — sum of `delta`.
  - `affordability(balance: number) : { id, label, cost, icon, count, affordable }[]` — for each product, `count = Math.floor(balance / cost)`, `affordable = balance >= cost`.

- [ ] **Step 1: Write failing tests** in `tests/web/boosters.test.mjs`:
  - `balanceOf([])` → `0`; `balanceOf([{delta:1},{delta:10},{delta:-3}])` → `8`.
  - `PRODUCTS` has the five ids in order with costs `[1,3,5,6,9]`.
  - `affordability(5)` → booster `{count:5, affordable:true}`, draft `{count:1, affordable:true}`, collector `{count:1, affordable:true}`, sealed `{count:0, affordable:false}`, bundle `{count:0, affordable:false}` (boundary: cost==balance is affordable; cost>balance is not).
  - `affordability(0)` → every product `affordable:false`, `count:0`.

- [ ] **Step 2: Run (red)** — `node --test tests/web/boosters.test.mjs` → FAIL (module missing).

- [ ] **Step 3: Implement** `PRODUCTS`, `balanceOf`, `affordability` in `web/lib/boosters.js` to satisfy the signatures above.

- [ ] **Step 4: Run (green)** — `node --test tests/web/boosters.test.mjs` → PASS.

- [ ] **Step 5: Commit**
```bash
git add web/lib/boosters.js tests/web/boosters.test.mjs
git commit -m "feat(web): booster products, balance and affordability"
```

---

## Task 4: Booster data + actions (`web/lib/booster-data.js`, `web/lib/booster-actions.js`)

**Files:** Create `web/lib/booster-data.js`, `web/lib/booster-actions.js`; Test `tests/web/booster-data.test.mjs`

**Interfaces:**
- Consumes: a supabase-js-like `client` with `client.from(table).select(cols).order(col,{ascending}).then(...)` resolving `{data,error}`, and `client.from(table).insert(rows)` resolving `{data,error}`; `PRODUCTS` from `boosters.js`.
- Produces:
  - `loadBoosterTransactions(client) : Promise<Array<{delta,kind,reason,product,tournament_id,created_at}>>` — selects own rows ordered `created_at` descending; returns `data` (RLS scopes to the caller); returns `[]` when `data` is nullish.
  - `addBoosters(client, amount: number, reason: string) : Promise<void>` — inserts `{delta: amount, kind: 'topup', reason}`; throws on `error`.
  - `buyProduct(client, productId: string) : Promise<void>` — looks up the product in `PRODUCTS` (throws if unknown), inserts `{delta: -cost, kind: 'purchase', product: productId}`; throws on `error`.
  - (Inserts omit `player_key`; a DB default/trigger is NOT used — instead the browser includes `player_key` from the caller's linked key. The RLS `with check` requires it, so these functions take the key: see note.) **Decision:** pass the linked `player_key` in: signatures are `addBoosters(client, playerKey, amount, reason)` and `buyProduct(client, playerKey, productId)`, and each inserts with `player_key: playerKey`. `loadBoosterTransactions(client)` needs no key (RLS filters).

- [ ] **Step 1: Write failing tests** in `tests/web/booster-data.test.mjs` with a fake client (mirror `tests/web/supabase-data.test.mjs`'s fake-chain style, extended with `.order()` returning the builder and `.insert()` capturing rows):
  - `loadBoosterTransactions` returns the rows the fake yields and requests `created_at` descending (assert the recorded `order` args).
  - `loadBoosterTransactions` returns `[]` when the fake yields `data: null`.
  - `addBoosters(client, 'ann', 10, 'birthday')` inserts exactly `{player_key:'ann', delta:10, kind:'topup', reason:'birthday'}`.
  - `buyProduct(client, 'ann', 'draft')` inserts `{player_key:'ann', delta:-3, kind:'purchase', product:'draft'}`.
  - `buyProduct(client, 'ann', 'nope')` rejects (unknown product).
  - an insert `error` makes `addBoosters` reject.

- [ ] **Step 2: Run (red)** — `node --test tests/web/booster-data.test.mjs` → FAIL.

- [ ] **Step 3: Implement** both modules per the signatures. `booster-actions.js` imports `PRODUCTS` from `boosters.js` for the cost lookup.

- [ ] **Step 4: Run (green)** — `node --test tests/web/booster-data.test.mjs` → PASS.

- [ ] **Step 5: Commit**
```bash
git add web/lib/booster-data.js web/lib/booster-actions.js tests/web/booster-data.test.mjs
git commit -m "feat(web): load and write booster transactions"
```

---

## Task 5: Booster section render (`web/ui/boosters-view.js`)

**Files:** Create `web/ui/boosters-view.js`; Test `tests/web/boosters-view.test.mjs`

**Interfaces:**
- Consumes: `affordability`, `balanceOf`, `PRODUCTS` from `boosters.js`.
- Produces:
  - `renderBoosters(transactions) : string` — the section HTML: a balance line (`icons/boosters/booster.png` + the number), a product row (one tile per product: icon, label, `×N`; the tile carries `data-product="<id>"` and class `booster-buy`; unaffordable tiles get an extra class `disabled` and NO `×N` usable action), an `Add virtual booster` button (`id="booster-add"`), a `Transaction history` toggle button (`id="booster-history-toggle"`), and a history list (`id="booster-history"`, initially hidden) with one row per transaction: a label (attendance→`Attended`, topup→`Top up: <reason>`, purchase→`Bought <product label>`) and the signed delta; newest first (render in input order — Task 4 already orders them).
  - `renderBuyConfirm(product) : string` and `renderTopUpForm() : string` — the modal bodies (confirm text with product label+cost; a number input `id="topup-amount"` min 1 and a text input `id="topup-reason"`, plus confirm/cancel buttons). Markup/classes are the builder's call; keep ids stable for Task 6.

- [ ] **Step 1: Write failing tests** in `tests/web/boosters-view.test.mjs`:
  - `renderBoosters([])` shows `0`, renders five `.booster-buy` tiles, all with class `disabled`, and the `#booster-add` button.
  - `renderBoosters([{delta:5,kind:'topup',reason:'x',created_at:'...'}])` shows balance `5`; the `booster`/`draft`/`collector` tiles are not `disabled` and show `×5`/`×1`/`×1`; `sealed`/`bundle` are `disabled`.
  - history rows: an attendance row renders `Attended` and `+1`; a purchase row renders `Bought Draft` and `−3`; order matches input.
  - `renderBuyConfirm` for `draft` names `Draft` and `3`; `renderTopUpForm` contains `#topup-amount` and `#topup-reason`.

- [ ] **Step 2: Run (red)** — `node --test tests/web/boosters-view.test.mjs` → FAIL.

- [ ] **Step 3: Implement** `renderBoosters`, `renderBuyConfirm`, `renderTopUpForm`.

- [ ] **Step 4: Run (green)** — `node --test tests/web/boosters-view.test.mjs` → PASS.

- [ ] **Step 5: Commit**
```bash
git add web/ui/boosters-view.js tests/web/boosters-view.test.mjs
git commit -m "feat(web): render booster balance, products and history"
```

---

## Task 6: Wire into the profile + account, interactions, styles

**Files:** Modify `web/app.js`, `web/ui/profile-view.js`, `web/ui/account-view.js`, `web/styles.css`; add `web/icons/boosters/*.png` (already present)

**Interfaces:**
- Consumes: `renderBoosters`, `renderBuyConfirm`, `renderTopUpForm` (Task 5); `loadBoosterTransactions`, `addBoosters`, `buyProduct` (Task 4); `state.associatedName`, `state.user`, the `client`, and the `refreshViewer`/`renderProfileFor`/`linkedFor`/`showAccount` flow in `app.js`.
- Produces: the booster section visible and interactive on the signed-in user's own profile and Account embed.

- [ ] **Step 1: Thread boosters into state + load.** In `web/app.js`: add `boosters: []` to the initial `state`; in `refreshViewer`, after setting `state.associatedName`, set `state.boosters = (state.user && state.associatedName) ? await loadBoosterTransactions(client) : [];` and store the linked key `state.playerKey = key` (from the existing `associatedPlayerKey` call) for writes.

- [ ] **Step 2: Render the section above Achievements for the own profile.** In `web/ui/profile-view.js`, add `boostersHtml = ''` to the options destructure and insert it immediately BEFORE the Achievements section in the returned string. In `web/app.js` `renderProfileFor`, pass `boostersHtml: name === state.associatedName ? renderBoosters(state.boosters) : ''` in the options; in `linkedFor`, add `boostersHtml: renderBoosters(state.boosters)`; and in `web/ui/account-view.js`, pass `boostersHtml: linked.boostersHtml` into the embedded `renderProfile` options. (Unlinked/other profiles get `''` → nothing renders; Review Focus: unlinked safety.)

- [ ] **Step 3: Wire interactions (app.js).** After the profile/account HTML is set, attach handlers to the rendered section (delegate from the profile/account container):
  - clicking a non-`disabled` `.booster-buy` tile → show a modal with `renderBuyConfirm(product)`; on confirm → `await buyProduct(client, state.playerKey, id)` → `state.boosters = await loadBoosterTransactions(client)` → re-render the current profile/account view.
  - `#booster-add` → show a modal with `renderTopUpForm()`; on confirm with a valid amount (≥1) and reason → `await addBoosters(client, state.playerKey, amount, reason)` → reload + re-render.
  - `#booster-history-toggle` → toggle the `#booster-history` list's visibility.
  Implement a minimal modal helper (an overlay element appended to `document.body`, closed on cancel/backdrop click) — no existing modal pattern to reuse; keep it small and local to app.js.

- [ ] **Step 4: Styles.** In `web/styles.css`, add rules for the booster balance line, the product tiles (and `.disabled` greyed state), the history list, and the modal overlay/dialog. Match existing profile/section styling; reuse tokens (`--surface`, `--border`, `--text-secondary`, etc.).

- [ ] **Step 5: Verify**
```bash
export PATH="$PATH:/c/Users/Aleksejs/AppData/Local/Microsoft/WinGet/Packages/OpenJS.NodeJS.LTS_Microsoft.Winget.Source_8wekyb3d8bbwe/node-v24.18.1-win-x64"
node --check web/app.js && node --check web/ui/account-view.js && node --check web/ui/profile-view.js
node --test tests/web/*.test.mjs
```
Expected: `node --check` clean; full web suite passes (no regressions).

- [ ] **Step 6: Commit**
```bash
git add web/app.js web/ui/profile-view.js web/ui/account-view.js web/styles.css web/icons/boosters
git commit -m "feat(web): show interactive booster tracker on own profile"
```

---

## Controller actions (outside this plan, approval-gated)

1. Apply the `booster_transactions` table + indexes + RLS to the live Supabase DB (same DDL as Task 1).
2. Open the PR.

---

## Self-Review Notes

- **Spec coverage:** ledger + RLS (Task 1); attendance credit, future-only, cutoff, idempotent (Task 2); balance + affordability (Task 3); load + top-up + buy writes (Task 4); render balance/products/history + modals (Task 5); own-profile placement above Achievements, interactions, styles, icons (Task 6). Start-at-0 and no-backfill follow from Task 1 (empty ledger) + Task 2 (no backfill step). All spec sections map.
- **Review Focus:** boundary affordability (T3), empty ledger (T3/T5), pre-cutoff attendance (T2), unlinked safety (T6), history ordering (T4/T5) — each pinned to a task's tests.
- **Type consistency:** `balanceOf`/`affordability`/`PRODUCTS` (T3) are consumed by T4 (`buyProduct` cost lookup) and T5 (render); `loadBoosterTransactions`/`addBoosters(client, playerKey, amount, reason)`/`buyProduct(client, playerKey, productId)` (T4) are called in T6 with `state.playerKey`; `renderBoosters`/`renderBuyConfirm`/`renderTopUpForm` (T5) are consumed in T6; `options.boostersHtml` added in T2-step-2 matches the account-view pass-through.
- **Open to the builder:** modal markup/mechanics, top-up amount cap, history wording/date format, exact tile/section CSS — all stated as the builder's call.
