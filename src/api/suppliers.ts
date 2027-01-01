import { formatMoney } from '../domain/money';
import type { Minor, PaymentMethod } from '../domain/types';
import { apiRequest } from './http';
import { authHeaders } from './live-admin';

const BASE = '/restaurant/suppliers';

interface DeliveryStats {
  deliveries: number;
  /** Minor units, only the deliveries that had a price. */
  spent: Minor;
  /** Minor units of `spent` bought on credit. */
  credit: Minor;
  lastDeliveryAt: string | null;
}

/** `id` is null for a name that only appears on deliveries typed in before suppliers were saved. */
export interface SupplierListItem extends DeliveryStats {
  id: string | null;
  name: string;
  phone: string;
  note: string;
  /** Minor units still owed for credit deliveries. */
  owed: Minor;
  /** Signed minor units: positive is to pay, negative is to collect. */
  balance: Minor;
}

export interface SupplierDelivery {
  id: string;
  receivedAt: string;
  ingredientId: string;
  ingredientName: string;
  unit: string;
  quantity: number;
  cost: Minor | null;
  /** Minor units knocked off the price; `cost` is already net of it. */
  discount: Minor;
  onCredit: boolean;
  /** What is left of this delivery (the most that can go back), and what returns from it have already refunded. */
  remaining: number;
  refunded: Minor;
}

export interface IngredientPrice {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  /** Minor units per base unit (g, ml, pcs). */
  latestUnitCost: number;
  /** Per base unit of the delivery before the latest; null with only one priced delivery. */
  previousUnitCost: number | null;
  previousAt: string | null;
  /** The cheapest other supplier's latest price for this ingredient, when it beats this one. */
  cheaper: { supplier: string; unitCost: number } | null;
  /** Percent against the previous priced delivery; null with only one. */
  changePercent: number | null;
}

export interface SupplierPayment {
  id: string;
  /** What came off the balance: negative for an adjustment that moved it toward paying. */
  amount: Minor;
  method: PaymentMethod;
  kind: 'PAYMENT' | 'ADJUSTMENT';
  note: string;
  createdAt: string;
}

export interface SupplierReturn {
  id: string;
  ingredientName: string;
  unit: string;
  quantity: number;
  /** Minor units given back, and how much of that came off what is owed (the rest was money back). */
  amount: Minor;
  owedOffset: Minor;
  note: string;
  createdAt: string;
}

export type IssueKind = 'LATE' | 'SHORT' | 'QUALITY' | 'OTHER';

export interface SupplierIssue {
  id: string;
  kind: IssueKind;
  note: string;
  createdAt: string;
  createdByName: string | null;
}

export interface SupplierDetail extends SupplierListItem {
  /** The latest few; the rest come from `fetchSupplierDeliveries`. */
  deliveriesList: SupplierDelivery[];
  deliveriesTotal: number;
  prices: IngredientPrice[];
  pricesTotal: number;
  payments: SupplierPayment[];
  returns: SupplierReturn[];
  issues: SupplierIssue[];
  /** How many of each kind have ever been logged. */
  issueCounts: Record<IssueKind, number>;
}

export const fetchSuppliers = () => apiRequest<SupplierListItem[]>(BASE, { headers: authHeaders() });

export const fetchSupplier = (name: string) => apiRequest<SupplierDetail>(`${BASE}/detail?name=${encodeURIComponent(name)}`, { headers: authHeaders() });

export const addSupplier = (draft: { name: string; phone: string; note: string }) =>
  apiRequest<{ id: string }>(BASE, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });

/** A supplier's name stays as first saved, because deliveries refer to it. */
export const updateSupplier = (id: string, patch: { phone?: string; note?: string; isArchived?: boolean }) =>
  apiRequest<{ id: string }>(`${BASE}/${id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });

/** Pays down what is owed, and the daybook records the money going out. More than is owed is refused. */
export const paySupplier = (draft: { supplier: string; amount: Minor; method: PaymentMethod; accountId?: string; note?: string }) =>
  apiRequest<{ id: string }>(`${BASE}/payments`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });

/** Sets the balance by hand (signed: positive to pay, negative to collect, 0 resets), with its reason. No money moves, so the cash book is untouched. */
export const adjustSupplierBalance = (draft: { supplier: string; balance: Minor; note: string }) =>
  apiRequest<{ id: string }>(`${BASE}/adjustments`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });

export const logSupplierIssue = (draft: { supplier: string; kind: IssueKind; note?: string }) =>
  apiRequest<{ id: string }>(`${BASE}/issues`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });

export interface Page<T> {
  rows: T[];
  count: number;
}

const PAGE = 20;
const paged = (path: string, name: string, offset: number) => `${BASE}/${path}?name=${encodeURIComponent(name)}&offset=${offset}&limit=${PAGE}`;

export const fetchSupplierDeliveries = (name: string, offset: number) => apiRequest<Page<SupplierDelivery>>(paged('deliveries', name, offset), { headers: authHeaders() });

export const fetchSupplierPrices = (name: string, offset: number) => apiRequest<Page<IngredientPrice>>(paged('prices', name, offset), { headers: authHeaders() });

/** A price per kg / litre / piece, so "Rs 2,400 for 5 kg" reads as "Rs 480 per kg". `unitCost` is per base unit (g, ml, pcs). */
export function priceLabel(unitCost: number, unit: string, currency: string): string {
  const per = unit === 'g' ? { label: 'kg', factor: 1000 } : unit === 'ml' ? { label: 'L', factor: 1000 } : { label: unit, factor: 1 };
  return `${formatMoney(Math.round(unitCost * per.factor), currency)} per ${per.label}`;
}

async function pageAll<T>(load: (offset: number) => Promise<Page<T>>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const page = await load(out.length);
    out.push(...page.rows);
    if (page.rows.length === 0 || out.length >= page.count) return out;
  }
}

/** Every ingredient price from this supplier, paging through all of them. */
export const fetchAllSupplierPrices = (name: string) => pageAll((offset) => fetchSupplierPrices(name, offset));

/** Every delivery from this supplier, newest first. */
// ponytail: pages 20 at a time on the client so v2 can sum any date range; swap for a server summary (sums + series per range) once suppliers reach hundreds of deliveries.
export const fetchAllSupplierDeliveries = (name: string) =>
  // A delivery added mid-paging shifts the offsets and repeats a row; keep each id once.
  pageAll((offset) => fetchSupplierDeliveries(name, offset)).then((rows) => [...new Map(rows.map((d) => [d.id, d])).values()]);
