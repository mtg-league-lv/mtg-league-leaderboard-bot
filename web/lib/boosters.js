// League Booster products and balance maths. Pure: no DOM, no network.
export const PRODUCTS = [
  { id: 'booster', label: 'Booster', cost: 1, icon: 'icons/boosters/booster.png' },
  { id: 'draft', label: 'Draft', cost: 3, icon: 'icons/boosters/draft.png' },
  { id: 'collector', label: 'Collector booster', cost: 5, icon: 'icons/boosters/collector.png' },
  { id: 'sealed', label: 'Sealed', cost: 6, icon: 'icons/boosters/sealed.png' },
  { id: 'bundle', label: 'Bundle', cost: 9, icon: 'icons/boosters/bundle.png' },
  { id: 'boosterBox', label: 'Booster Box', cost: 30, icon: 'icons/boosters/booster-box.png' },
];

export function balanceOf(transactions) {
  return transactions.reduce((sum, t) => sum + t.delta, 0);
}

export function affordability(balance) {
  return PRODUCTS.map(p => ({
    ...p,
    count: Math.floor(balance / p.cost),
    affordable: balance >= p.cost,
    // 0..1 share of the cost the balance covers (1 once affordable); the UI
    // greys the icon by the remaining 1 - progress.
    progress: p.cost > 0 ? Math.min(balance / p.cost, 1) : 1,
  }));
}

// Which booster section a player's profile gets for this viewer: their own
// (with controls), another player's (view only) or none. Only linked viewers see
// anything. An alias of the viewer's own key shows nothing, as before.
export function boosterTarget(name, { associatedName, playerKey, playerKeys }) {
  if (associatedName && name === associatedName) return { mode: 'own', key: playerKey };
  const key = playerKeys.get(name);
  if (!associatedName || !key || key === playerKey) return { mode: 'none', key: null };
  return { mode: 'other', key };
}
