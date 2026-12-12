// Thin wrapper over the set-deck Edge Function. Browser-only I/O; the function
// enforces ownership + the 7-day window server-side.
export async function saveDeck(client, { tournamentId, deckName, deckColours }) {
  const { data, error } = await client.functions.invoke('set-deck', {
    body: { tournament_id: tournamentId, deck_name: deckName, deck_colours: deckColours },
  });
  if (error) throw error;
  return data; // { deck, deck_colours }
}

// Rename one of the signed-in player's decks everywhere it was played. The
// rename-deck function checks the deck belongs to the caller.
export async function renameDeck(client, { oldName, newName }) {
  const { data, error } = await client.functions.invoke('rename-deck', {
    body: { old_name: oldName, new_name: newName },
  });
  if (error) throw error;
  return data; // { deck, rows }
}
