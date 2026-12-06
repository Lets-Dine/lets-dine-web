import { apiRequest } from './http';
import { authHeaders } from './live-admin';

/** A scheduled percentage off one dish or a whole category. The price falls by itself inside the window; nothing to switch on or off. */
export interface DishOffer {
  id: string;
  name: string;
  dishId: string | null;
  categoryId: string | null;
  percentOff: number;
  /** 0 Sunday – 6 Saturday; empty = every day. */
  days: number[];
  /** Minutes after local midnight; start inclusive, end exclusive. */
  startMinute: number;
  endMinute: number;
  /** ISO timestamps at UTC midnight of the date entered; null = open-ended. */
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
}

export interface OfferDraft {
  name: string;
  dishId: string | null;
  categoryId: string | null;
  percentOff: number;
  days: number[];
  startMinute: number;
  endMinute: number;
  /** `YYYY-MM-DD`. */
  startsOn: string | null;
  endsOn: string | null;
}

const OFFERS = '/restaurant/offers';

export const fetchOffers = () => apiRequest<DishOffer[]>(OFFERS, { headers: authHeaders() });

export const addOffer = (draft: OfferDraft) => apiRequest<DishOffer>(OFFERS, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });

/** What an offer is for can't change once made: delete it and add another. */
export const updateOffer = (id: string, patch: Partial<Omit<OfferDraft, 'dishId' | 'categoryId'>> & { isActive?: boolean }) =>
  apiRequest<DishOffer>(`${OFFERS}/${id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });

export const deleteOffer = (id: string) => apiRequest<null>(`${OFFERS}/${id}`, { method: 'DELETE', headers: authHeaders() });

/** The offers running right now, as bare rules, and when that next changes. For screens that keep their own copy of the menu. */
export interface LiveOffers {
  rules: { dishId: string | null; categoryId: string | null; percentOff: number }[];
  changeAt: string | null;
}
