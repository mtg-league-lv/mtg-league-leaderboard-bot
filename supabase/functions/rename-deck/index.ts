// Renames one of the caller's decks across every tournament they played it in.
// Ownership is enforced here: the player is taken from the caller's profile,
// never from the body, and only rows where that player is the deck's pilot (or
// the opponent column mirroring it) are touched. No edit window: a deck name is
// the player's own label, unlike the per-event deck entry handled by set-deck.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const MAX_LEN = 60;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

// Mirrors cleanDeckName in web/lib/deck.js: trimmed, single-spaced, no control
// characters or angle brackets, 1..60 characters. Returns null when invalid.
function cleanDeckName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  // deno-lint-ignore no-control-regex
  const name = input.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name || name.length > MAX_LEN || /[<>]/.test(name)) return null;
  return name;
}

// Deck names are compared the way the stats compare them: trimmed, ignoring case.
const sameDeck = (a: unknown, b: string) =>
  typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';

  // Identify the caller from their JWT.
  const authed = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData } = await authed.auth.getUser();
  const user = userData?.user;
  if (!user) return json({ error: 'not signed in' }, 401);

  // Service-role client for the profile lookup and the write (bypasses RLS).
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data: profile } = await admin
    .from('profiles').select('player_key').eq('id', user.id).maybeSingle();
  if (!profile || !profile.player_key) return json({ error: 'account not linked' }, 403);
  const playerKey: string = profile.player_key;

  let body: { old_name?: unknown; new_name?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (typeof body.old_name !== 'string' || !body.old_name.trim()) {
    return json({ error: 'old_name required' }, 400);
  }
  const oldName = body.old_name;
  const newName = cleanDeckName(body.new_name);
  if (!newName) {
    return json({ error: `deck name must be 1-${MAX_LEN} characters, without < or >` }, 400);
  }

  // The caller's own rows carrying the old name. None → not their deck.
  const { data: own, error: ownErr } = await admin
    .from('round_results').select('id, player_deck').eq('player_key', playerKey)
    .not('player_deck', 'is', null);
  if (ownErr) return json({ error: ownErr.message }, 500);
  const ownIds = (own ?? []).filter((r) => sameDeck(r.player_deck, oldName)).map((r) => r.id);
  if (ownIds.length === 0) return json({ error: 'deck not found in your results' }, 404);

  // The same deck as seen from opponents' rows (denormalized copy).
  const { data: opp, error: oppErr } = await admin
    .from('round_results').select('id, opponent_deck').eq('opponent_key', playerKey)
    .not('opponent_deck', 'is', null);
  if (oppErr) return json({ error: oppErr.message }, 500);
  const oppIds = (opp ?? []).filter((r) => sameDeck(r.opponent_deck, oldName)).map((r) => r.id);

  const { error: upErr } = await admin
    .from('round_results').update({ player_deck: newName })
    .in('id', ownIds).eq('player_key', playerKey);
  if (upErr) return json({ error: upErr.message }, 500);
  if (oppIds.length) {
    const { error } = await admin
      .from('round_results').update({ opponent_deck: newName })
      .in('id', oppIds).eq('opponent_key', playerKey);
    if (error) return json({ error: error.message }, 500);
  }

  return json({ deck: newName, rows: ownIds.length });
});
