import { PRODUCTS } from './boosters.js';

// The RLS insert policy requires player_key to match the caller's profile key.
export async function addBoosters(client, playerKey, amount, reason) {
  const { error } = await client
    .from('booster_transactions')
    .insert({ player_key: playerKey, delta: amount, kind: 'topup', reason });
  if (error) throw error;
}

export async function buyProduct(client, playerKey, productId) {
  const product = PRODUCTS.find(p => p.id === productId);
  if (!product) throw new Error(`Unknown product: ${productId}`);
  const { error } = await client
    .from('booster_transactions')
    .insert({ player_key: playerKey, delta: -product.cost, kind: 'purchase', product: productId });
  if (error) throw error;
}
