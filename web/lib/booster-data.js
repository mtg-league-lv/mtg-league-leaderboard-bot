// Reads the signed-in user's own booster ledger rows (RLS scopes to the caller).
export async function loadBoosterTransactions(client) {
  const { data, error } = await client
    .from('booster_transactions')
    .select('delta,kind,reason,product,tournament_id,created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

const PAGE_SIZE = 1000;

// Another player's ledger, newest first, through the read-only database function.
// Paged: a response is capped (~1000 rows) and a short list means a wrong balance.
export async function loadPlayerBoosterHistory(client, playerKey) {
  const rows = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await client
      .rpc('player_booster_history', { p_player_key: playerKey })
      .range(start, start + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) return rows;
  }
}
