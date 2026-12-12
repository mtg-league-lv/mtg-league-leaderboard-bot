# Deck rename from the profile

A signed-in player sees a pen (✎) after each deck in **their own** profile (the
Account page, or their public profile while signed in). Clicking it opens a popup
prefilled with the deck's displayed name; **Save** renames that deck in every
tournament the player used it in.

## Edge Function `rename-deck` (the only writer)

`POST { old_name, new_name }` via `client.functions.invoke('rename-deck')`.

- Caller from the JWT (`auth.getUser`); 401 if signed out.
- Player from `profiles.player_key` for that user; 403 if not linked. The body
  never names the player, so a caller can only touch their own rows.
- `new_name`: control characters and whitespace runs collapsed, trimmed,
  1–60 characters, no `<` or `>` (400 otherwise).
- `old_name` must match (trimmed, case-insensitive) at least one of the
  caller's `round_results.player_deck` values (404 otherwise).
- Updates `player_deck` on the caller's matching rows and the mirrored
  `opponent_deck` on rows where the caller is the opponent. Colours untouched.
- No 7-day window (unlike `set-deck`, which edits one event's deck entry).

`web/lib/deck.js#cleanDeckName` mirrors the validation client-side for instant
feedback; the server re-validates.
