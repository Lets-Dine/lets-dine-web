/** Dishes the diner added from a suggestion, and which one (`cart_strip` or `order_nudge`). Kept for the visit, cleared once an order carrying them is placed. */
const KEY = 'FeastoX.upsell.v2';

export type UpsellSource = 'cart_strip' | 'order_nudge';

function read(): Record<string, UpsellSource> {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') as Record<string, UpsellSource>;
  } catch {
    return {};
  }
}

export function markUpsell(dishId: string, source: UpsellSource): void {
  try {
    const all = read();
    if (!all[dishId]) sessionStorage.setItem(KEY, JSON.stringify({ ...all, [dishId]: source }));
  } catch {
    /* attribution is best-effort */
  }
}

export const upsellSources = (): Record<string, UpsellSource> => read();

export function clearUpsell(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
