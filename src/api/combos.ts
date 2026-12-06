import type { KitchenStation } from '../domain/types';
import { apiRequest } from './http';
import { authHeaders } from './live-admin';

/** One bundled dish of a combo. */
export interface ComboPart {
  /** Parts sharing a slot are alternatives the diner picks between. */
  slot: number;
  dishId: string;
  name: string;
  quantity: number;
  station: KitchenStation;
  variantId: string | null;
  variantName: string | null;
  addOnIds: string[];
  addOnNames: string[];
  /** One of this part on the menu — chosen variant's price plus its add-ons, minor units. What "sold separately" adds up. */
  price: number;
  /** False while the part is unavailable or archived: the combo can't be sold then. */
  isAvailable: boolean;
}

/** A combo is a dish that bundles others; to the till, the kitchen and the books it is one dish at `price`. */
export interface Combo {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  imageUrl: string | null;
  price: number;
  /** Already false when any part is unavailable. */
  isAvailable: boolean;
  isArchived: boolean;
  components: ComboPart[];
}

export interface ComboDraft {
  name: string;
  description: string;
  /** Empty = filed under "Uncategorized". */
  categoryId: string;
  price: number;
  imageUrl: string | null;
  isAvailable: boolean;
  components: { slot: number; dishId: string; quantity: number; variantId: string | null; addOnIds: string[] }[];
}

/** What the server accepts: an empty category is left out so it files under "Uncategorized". */
const body = <T extends Partial<ComboDraft>>(draft: T) => JSON.stringify({ ...draft, categoryId: draft.categoryId || undefined });

const COMBOS = '/restaurant/combos';

export const fetchCombos = () => apiRequest<Combo[]>(COMBOS, { headers: authHeaders() });

export const addCombo = (draft: ComboDraft) => apiRequest<Combo>(COMBOS, { method: 'POST', headers: authHeaders(), body: body(draft) });

export const updateCombo = (id: string, patch: Partial<ComboDraft>) =>
  apiRequest<Combo>(`${COMBOS}/${id}`, { method: 'PATCH', headers: authHeaders(), body: body(patch) });

/** What the parts cost bought separately, minor units. A slot of alternatives counts at its cheapest option. */
export const partsTotal = (parts: { slot?: number; price: number; quantity: number }[]) => {
  const cheapest = new Map<number, number>();
  parts.forEach((p, i) => {
    const slot = p.slot ?? -1 - i;
    cheapest.set(slot, Math.min(cheapest.get(slot) ?? Infinity, p.price * p.quantity));
  });
  return [...cheapest.values()].reduce((sum, v) => sum + v, 0);
};
