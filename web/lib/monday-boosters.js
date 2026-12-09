// "How many boosters do you open each Monday?" — an integer 0–2 the player
// stores on their own profile. Default 1 for everyone. The clamp here is the
// app-side guard; the DB has a CHECK constraint and a column-restricted RLS
// grant (see supabase/schema.sql) as the real boundary.
export const MONDAY_BOOSTERS_DEFAULT = 1;
export const MONDAY_BOOSTERS_MIN = 0;
export const MONDAY_BOOSTERS_MAX = 2;

// Coerce any input to a valid integer in [0, 2]; invalid values fall back to 1.
export function clampMondayBoosters(value) {
  if (value === null || value === undefined || value === '') return MONDAY_BOOSTERS_DEFAULT;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return MONDAY_BOOSTERS_DEFAULT;
  return Math.min(MONDAY_BOOSTERS_MAX, Math.max(MONDAY_BOOSTERS_MIN, n));
}

// Thin I/O over the viewer's own profiles row (RLS scopes to the caller). A
// missing row/column or read error degrades to the default so the UI still works
// before the migration is applied.
export async function loadMondayBoosters(client) {
  const { data, error } = await client.from('profiles').select('monday_boosters').maybeSingle();
  if (error || !data || data.monday_boosters == null) return MONDAY_BOOSTERS_DEFAULT;
  return clampMondayBoosters(data.monday_boosters);
}

export async function saveMondayBoosters(client, userId, value) {
  const { error } = await client
    .from('profiles')
    .update({ monday_boosters: clampMondayBoosters(value) })
    .eq('id', userId);
  if (error) throw error;
}
