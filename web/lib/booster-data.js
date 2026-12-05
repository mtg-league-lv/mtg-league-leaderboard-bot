// Reads the signed-in user's own booster ledger rows (RLS scopes to the caller).
export async function loadBoosterTransactions(client) {
  const { data, error } = await client
    .from('booster_transactions')
    .select('delta,kind,reason,product,tournament_id,created_at')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}
