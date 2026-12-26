import type { Dish } from './types';

const PAIR_DEPTH = 8; // the server sends each dish's top 8; earlier = stronger

const sold = (d: Dish) => !d.isAvailable || (d.variants.filter((v) => !v.isArchived).length > 0 && !d.variants.some((v) => !v.isArchived && v.isAvailable));

/**
 * "People also add": dishes that sell with what is in the cart, from the branch's co-order pairs.
 * Never a combo, a sold-out dish, something already carted, or a second helping of a category the diner
 * has covered (two dishes in it already). With fewer than two pair matches, tops up with featured dishes
 * from categories the cart is missing — the cold start for a restaurant with no order history yet.
 */
export function suggest(cartDishIds: string[], pairings: Record<string, string[]>, dishes: Dish[], max = 3): Dish[] {
  if (cartDishIds.length === 0) return [];
  const byId = new Map(dishes.map((d) => [d.id, d]));
  const inCart = new Set(cartDishIds);
  const perCategory = new Map<string, number>();
  for (const id of inCart) {
    const c = byId.get(id)?.categoryId;
    if (c) perCategory.set(c, (perCategory.get(c) ?? 0) + 1);
  }
  const ok = (d: Dish | undefined): d is Dish => Boolean(d) && d!.kind !== 'COMBO' && !sold(d!) && !inCart.has(d!.id) && (perCategory.get(d!.categoryId) ?? 0) < 2;

  const score = new Map<string, number>();
  for (const a of inCart) (pairings[a] ?? []).forEach((b, i) => score.set(b, (score.get(b) ?? 0) + PAIR_DEPTH - i));
  // At most two from one category in the strip itself, so a lone drink in the cart can't bring three more drinks.
  const inStrip = new Map<string, number>();
  const take = (d: Dish) => (inStrip.get(d.categoryId) ?? 0) < 2 && (inStrip.set(d.categoryId, (inStrip.get(d.categoryId) ?? 0) + 1), true);
  const picked = [...score.entries()]
    .sort((x, y) => y[1] - x[1])
    .map(([id]) => byId.get(id))
    .filter(ok)
    .filter(take)
    .slice(0, max);
  if (picked.length >= 2) return picked;

  const seen = new Set(picked.map((d) => d.id));
  const fallback = dishes.filter((d) => d.isFeatured && ok(d) && !seen.has(d.id) && !perCategory.has(d.categoryId)).filter(take);
  return [...picked, ...fallback].slice(0, max);
}
