import type { CreateOrderInput, DeliverySessionResult, StartDeliverySessionInput } from './client';
import type { ReviewDraft } from './client';
import type { AddOn, CartLine, Customer, DeliveryChannel, DietaryType, DiningSession, DiningTable, Dish, DishRail, DishStats, DishVariant, Floor, Menu, MenuCategory, Order, Payment, PaymentMethod, PublicBranch, PublicReview, Restaurant, Review, RunningOffer, ServiceKind, WeeklyHours, PublicReservation, ReservationCreated, ReservationRequest } from '../domain/types';
import { clearUpsell, upsellSources } from '../domain/upsellAttribution';
import { apiRequest } from './http';
import type { Paginated } from './http';
import { getSocket, joinRoom } from './socket';
import { ApiError } from './store';

/**
 * The diner-facing half of the real API (`/api/v1/public/*` plus `/orders`),
 * mapped onto the domain types the screens already speak.
 *
 * There is still no diner-facing whole-order cancel (only staff at
 * `/restaurant/orders/:id/cancel` can void an entire ticket) — but diners can
 * cancel a single not-yet-started item via `cancelOrderItem`, below.
 *
 * Two shapes differ from the wire and are reconciled in the mappers below:
 * currency lives on the restaurant rather than the dish, and the server also
 * computes merchandising badges, which the app currently derives itself in
 * `domain/metrics.ts`.
 */

export const SESSION_TOKEN_HEADER = 'x-session-token';

/* ── Wire shapes ───────────────────────────────────────────────── */

interface ApiRestaurant {
  id: string;
  name: string;
  legalName?: string | null;
  slug: string;
  tagline: string;
  description: string;
  coverImageUrl: string | null;
  logoUrl?: string | null;
  currency: string;
  timezone: string;
  serviceChargeRate: number;
  taxRate: number;
  deliveryFeeAmount?: number | null;
  deliveryEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryChannel?: DeliveryChannel;
  whatsappNumber?: string | null;
  vatPanNumber?: string | null;
  vatRegistered?: boolean;
  addressName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  googleUrl?: string | null;
  claimedAt?: string | null;
  avgRating?: number | null;
  ratingCount?: number;
  phone?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  tiktokUrl?: string | null;
  websiteUrl?: string | null;
  openingHours?: WeeklyHours | null;
  reservationsEnabled?: boolean;
}

interface ApiTable {
  id: string;
  restaurantId: string;
  currentSessionId: string | null;
  name: string;
  qrToken: string;
  capacity: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

interface ApiSession {
  id: string;
  restaurantId: string;
  branchId?: string;
  tableId: string | null;
  anonymousSessionToken: string;
  startedAt: string;
  expiresAt: string;
  endedAt: string | null;
  customerId?: string | null;
  floorId?: string | null;
  floorVisitorName?: string | null;
}

interface ApiCustomer {
  id: string;
  restaurantId: string;
  phone: string;
  name: string;
  defaultAddress?: string | null;
  defaultNote?: string | null;
}

function toCustomer(api: ApiCustomer): Customer {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    phone: api.phone,
    name: api.name,
    defaultAddress: api.defaultAddress ?? null,
    defaultNote: api.defaultNote ?? null,
  };
}

interface ApiFloor {
  id: string;
  restaurantId: string;
  name: string;
  qrToken: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

function toFloor(api: ApiFloor): Floor {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    name: api.name,
    qrToken: api.qrToken,
    isActive: api.isActive,
    sortOrder: api.sortOrder,
    createdAt: api.createdAt,
  };
}

interface ApiResolvedSession {
  session: ApiSession;
  table: ApiTable | null;
  customer?: ApiCustomer | null;
  floor?: ApiFloor | null;
}

/** Only ever called for a dine-in resolution (`resolveQr`/`joinTableSession`) — `table` is never null there. */
function toResolvedSession(api: ApiResolvedSession): ResolvedSession {
  if (!api.table) throw new ApiError(500, 'This table could not be resolved.');
  return {
    table: toTable(api.table),
    session: toSession(api.session),
  };
}

interface ApiCategory {
  id: string;
  restaurantId: string;
  name: string;
  emoji: string;
  sortOrder: number;
}

interface ApiDishVariant {
  id: string;
  name: string;
  price: number;
  /** Present while a scheduled offer applies: what the variant costs right now. */
  offerPrice?: number;
  isAvailable: boolean;
  isArchived: boolean;
  sortOrder: number;
  spiceLevel: number;
  dietaryType: DietaryType;
}

interface ApiDish {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string | null;
  price: number;
  isAvailable: boolean;
  isArchived: boolean;
  isFeatured: boolean;
  sortOrder: number;
  spiceLevel: number;
  dietaryType: DietaryType;
  stats: DishStats;
  addOnIds: string[];
  variants: ApiDishVariant[];
  kind?: 'SINGLE' | 'COMBO';
  components?: { slot?: number; dishId?: string; isAvailable?: boolean; name: string; quantity: number; variantName?: string | null; addOnNames?: string[] }[];
  /** Present while a scheduled offer applies. */
  offer?: { percentOff: number; price: number } | null;
}

interface ApiAddOn {
  id: string;
  restaurantId: string;
  name: string;
  price: number;
  isAvailable: boolean;
  isArchived: boolean;
  sortOrder: number;
}

interface ApiMenu {
  restaurant: ApiRestaurant;
  categories: ApiCategory[];
  dishes: ApiDish[];
  addOns: ApiAddOn[];
  offers?: RunningOffer[];
  offersChangeAt?: string | null;
}

interface ApiReview {
  id: string;
  dishId: string;
  /** The public reviews endpoint no longer sends it; nothing on the diner side reads it. */
  orderId?: string;
  overall: number;
  taste: number;
  portion: number;
  value: number;
  wouldOrderAgain: boolean;
  comment: string;
  tags: string[];
  createdAt: string;
}

interface ApiOrderItemAddOn {
  addOnId: string;
  nameSnapshot: string;
  price: number;
}

interface ApiOrderItem {
  id: string;
  dishId: string;
  dishNameSnapshot: string;
  imageUrlSnapshot: string | null;
  unitPrice: number;
  quantity: number;
  notes: string;
  status: Order['items'][number]['status'];
  statusUpdatedAt: string;
  preparingAt?: string | null;
  readyAt?: string | null;
  servedAt?: string | null;
  addOns?: ApiOrderItemAddOn[];
  comboSnapshot?: { name: string; quantity: number; variantName?: string | null; addOnNames?: string[] }[] | null;
  variantId?: string | null;
  variantNameSnapshot?: string | null;
  variantPriceSnapshot?: number | null;
}

interface ApiOrder {
  id: string;
  reference: string;
  restaurantId: string;
  orderType: Order['orderType'];
  tableId: string | null;
  tableName: string | null;
  sessionId: string;
  customerId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  status: Order['status'];
  acceptedAt: string | null;
  cancelledAt: string | null;
  paidAt?: string | null;
  items: ApiOrderItem[];
  subtotal: number;
  serviceCharge: number;
  tax: number;
  deliveryFee?: number | null;
  discount: number;
  total: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  reviewedDishIds: string[];
  deliveryAddress?: string | null;
  deliveryLatitude?: number | null;
  deliveryLongitude?: number | null;
  deliveryPhone?: string | null;
  deliveryCustomerName?: string | null;
  deliveryNote?: string | null;
  floorVisitorName?: string | null;
  floorName?: string | null;
  createdByName?: string | null;
}

/* ── Mappers ───────────────────────────────────────────────────── */

function toRestaurant(api: ApiRestaurant): Restaurant {
  return {
    id: api.id,
    name: api.name,
    legalName: api.legalName?.trim() || api.name,
    slug: api.slug,
    tagline: api.tagline,
    description: api.description,
    // The menu screen falls back to a plain surface when a restaurant has no cover.
    coverImageUrl: api.coverImageUrl ?? '',
    logoUrl: api.logoUrl ?? '',
    currency: api.currency,
    timezone: api.timezone,
    avgRating: api.avgRating ?? null,
    ratingCount: api.ratingCount ?? 0,
    serviceChargeRate: api.serviceChargeRate,
    taxRate: api.taxRate,
    deliveryFeeAmount: api.deliveryFeeAmount ?? null,
    deliveryEnabled: api.deliveryEnabled ?? true,
    pickupEnabled: api.pickupEnabled ?? false,
    deliveryChannel: api.deliveryChannel ?? 'APP',
    whatsappNumber: api.whatsappNumber ?? null,
    vatPanNumber: api.vatPanNumber ?? null,
    vatRegistered: api.vatRegistered ?? false,
    addressName: api.addressName ?? null,
    latitude: api.latitude ?? null,
    longitude: api.longitude ?? null,
    googleUrl: api.googleUrl ?? null,
    phone: api.phone ?? null,
    instagramUrl: api.instagramUrl ?? null,
    facebookUrl: api.facebookUrl ?? null,
    tiktokUrl: api.tiktokUrl ?? null,
    websiteUrl: api.websiteUrl ?? null,
    openingHours: api.openingHours ?? null,
    reservationsEnabled: api.reservationsEnabled ?? false,
    // `claimedAt` is absent from older payloads, which were all claimed.
    claimed: api.claimedAt !== null,
  };
}

function toTable(api: ApiTable): DiningTable {
  return {
    id: api.id,
    currentSessionId: api.currentSessionId,
    currentSessionToken: null,
    restaurantId: api.restaurantId,
    name: api.name,
    qrToken: api.qrToken,
    capacity: api.capacity,
    isActive: api.isActive,
    sortOrder: api.sortOrder,
    createdAt: api.createdAt,
  };
}

function toSession(api: ApiSession): DiningSession {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    branchId: api.branchId,
    tableId: api.tableId ?? null,
    anonymousSessionToken: api.anonymousSessionToken,
    startedAt: api.startedAt,
    expiresAt: api.expiresAt,
    endedAt: api.endedAt,
    customerId: api.customerId ?? null,
    floorId: api.floorId ?? null,
    floorVisitorName: api.floorVisitorName ?? null,
  };
}

function toCategory(api: ApiCategory): MenuCategory {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    name: api.name,
    emoji: api.emoji,
    sortOrder: api.sortOrder,
  };
}

function toDishVariant(api: ApiDishVariant, currency: string): DishVariant {
  return {
    id: api.id,
    name: api.name,
    // Everything downstream (cart, forms, totals) reads `price`, so it carries what the order will charge.
    price: api.offerPrice ?? api.price,
    listPrice: api.offerPrice === undefined ? undefined : api.price,
    currency,
    isAvailable: api.isAvailable,
    isArchived: api.isArchived,
    sortOrder: api.sortOrder,
    spiceLevel: api.spiceLevel as DishVariant['spiceLevel'],
    dietaryType: api.dietaryType,
  };
}

function toDish(api: ApiDish, currency: string): Dish {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    categoryId: api.categoryId,
    name: api.name,
    slug: api.slug,
    description: api.description,
    imageUrl: api.imageUrl,
    price: api.offer?.price ?? api.price,
    listPrice: api.offer ? api.price : undefined,
    currency,
    isAvailable: api.isAvailable,
    isArchived: api.isArchived,
    isFeatured: api.isFeatured,
    kind: api.kind,
    components: api.components?.map((c) => ({ slot: c.slot, dishId: c.dishId, isAvailable: c.isAvailable, name: c.name, quantity: c.quantity, variantName: c.variantName, addOnNames: c.addOnNames })),
    sortOrder: api.sortOrder,
    spiceLevel: api.spiceLevel as Dish['spiceLevel'],
    dietaryType: api.dietaryType,
    stats: api.stats,
    addOnIds: api.addOnIds ?? [],
    variants: (api.variants ?? []).map((v) => toDishVariant(v, currency)),
  };
}

function toAddOn(api: ApiAddOn, currency: string): AddOn {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    name: api.name,
    price: api.price,
    currency,
    isAvailable: api.isAvailable,
    isArchived: api.isArchived,
    sortOrder: api.sortOrder,
  };
}

function toReview(api: ApiReview): Review {
  return {
    id: api.id,
    dishId: api.dishId,
    orderId: api.orderId ?? '',
    overall: api.overall,
    taste: api.taste,
    portion: api.portion,
    value: api.value,
    wouldOrderAgain: api.wouldOrderAgain,
    comment: api.comment,
    tags: api.tags,
    createdAt: api.createdAt,
    verified: true,
  };
}

function toOrder(api: ApiOrder): Order {
  return {
    id: api.id,
    reference: api.reference,
    restaurantId: api.restaurantId,
    orderType: api.orderType,
    tableId: api.tableId,
    tableName: api.tableName,
    sessionId: api.sessionId,
    customerId: api.customerId ?? null,
    status: api.status,
    acceptedAt: api.acceptedAt,
    cancelledAt: api.cancelledAt,
    paidAt: api.paidAt ?? null,
    items: api.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      dishNameSnapshot: item.dishNameSnapshot,
      imageUrlSnapshot: item.imageUrlSnapshot,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      notes: item.notes,
      status: item.status,
      statusUpdatedAt: item.statusUpdatedAt,
      preparingAt: item.preparingAt ?? null,
      readyAt: item.readyAt ?? null,
      servedAt: item.servedAt ?? null,
      addOns: (item.addOns ?? []).map((a) => ({ addOnId: a.addOnId, nameSnapshot: a.nameSnapshot, price: a.price })),
      comboSnapshot: item.comboSnapshot?.map((c) => ({ name: c.name, quantity: c.quantity, variantName: c.variantName, addOnNames: c.addOnNames })),
      variantId: item.variantId ?? null,
      variantNameSnapshot: item.variantNameSnapshot ?? null,
      variantPriceSnapshot: item.variantPriceSnapshot ?? null,
    })),
    subtotal: api.subtotal,
    serviceCharge: api.serviceCharge,
    tax: api.tax,
    deliveryFee: api.deliveryFee ?? 0,
    discount: api.discount,
    total: api.total,
    currency: api.currency,
    createdAt: api.createdAt,
    updatedAt: api.updatedAt,
    completedAt: api.completedAt,
    reviewedDishIds: api.reviewedDishIds,
    deliveryAddress: api.deliveryAddress ?? null,
    deliveryLatitude: api.deliveryLatitude ?? null,
    deliveryLongitude: api.deliveryLongitude ?? null,
    deliveryPhone: api.deliveryPhone ?? null,
    customerName: api.customerName ?? null,
    customerPhone: api.customerPhone ?? null,
    deliveryCustomerName: api.deliveryCustomerName ?? null,
    deliveryNote: api.deliveryNote ?? null,
    floorVisitorName: api.floorVisitorName ?? null,
    floorName: api.floorName ?? null,
    createdByName: api.createdByName ?? null,
  };
}

interface ApiPaymentItem {
  id: string;
  dishId: string;
  dishNameSnapshot: string;
  unitPrice: number;
  quantity: number;
}

interface ApiPayment {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string | null;
  subtotal: number;
  serviceCharge: number;
  tax: number;
  discount: number;
  total: number;
  method: PaymentMethod;
  currency: string;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
  customerName?: string | null;
  items: ApiPaymentItem[];
}

function toPayment(api: ApiPayment): Payment {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    sessionId: api.sessionId,
    tableId: api.tableId,
    subtotal: api.subtotal,
    serviceCharge: api.serviceCharge,
    tax: api.tax,
    discount: api.discount,
    total: api.total,
    paidAmount: api.total,
    refundedAmount: 0,
    paymentStatus: 'PAID',
    dueDate: null,
    tenders: [],
    refunds: [],
    method: api.method,
    currency: api.currency,
    createdAt: api.createdAt,
    createdBy: api.createdBy,
    createdByName: api.createdByName,
    customerName: api.customerName ?? null,
    items: api.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      dishNameSnapshot: item.dishNameSnapshot,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
  };
}

/* ── Table session ─────────────────────────────────────────────
   The session token is the diner's whole identity, so it is kept per
   restaurant+table: reopening the tab mid-meal resumes the same visit
   instead of opening a second one.                                    */

const sessionKey = (slug: string, tableToken: string) => `FeastoX.session.${slug}.${tableToken}`;

interface StoredSession {
  token: string;
  expiresAt: string;
}

function readStoredToken(slug: string, tableToken: string): string | null {
  try {
    const raw = localStorage.getItem(sessionKey(slug, tableToken));
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredSession;
    return new Date(stored.expiresAt).getTime() > Date.now() ? stored.token : null;
  } catch {
    return null;
  }
}

function storeToken(slug: string, tableToken: string, session: ApiSession): void {
  try {
    const stored: StoredSession = { token: session.anonymousSessionToken, expiresAt: session.expiresAt };
    localStorage.setItem(sessionKey(slug, tableToken), JSON.stringify(stored));
  } catch {
    /* storage full or blocked — the session then lasts only this page load */
  }
}

function forgetToken(slug: string, tableToken: string): void {
  try {
    localStorage.removeItem(sessionKey(slug, tableToken));
  } catch {
    /* nothing to clean up */
  }
}

/** The header ordering and reviewing will need once they are wired up too. */
export function sessionToken(slug: string, tableToken: string): string | null {
  return readStoredToken(slug, tableToken);
}

/* ── Endpoints ─────────────────────────────────────────────────── */

interface ResolvedSession {
  table: DiningTable;
  session: DiningSession;
}

/**
 * Two callers racing here (React StrictMode's dev double-effect is the usual
 * culprit, two tabs opened at once is the real-world one) must not each open
 * their own session — both would call `resolveQr` finding no stored token yet,
 * `POST` a session of their own, and only one of those tokens survives in
 * `localStorage`. Whichever caller's component state ends up holding the
 * orphaned one would then place an order the other session's token can never
 * fetch back. Keyed on the pending session itself, not the request, so both
 * callers share the one in-flight resolution instead of racing.
 */
const pendingSessions = new Map<string, Promise<ResolvedSession>>();

export function resolveQr(restaurantSlug: string, tableToken: string): Promise<ResolvedSession> {
  const key = `${restaurantSlug}:${tableToken}`;
  const pending = pendingSessions.get(key);
  if (pending) return pending;

  const resolved = resolveQrUncached(restaurantSlug, tableToken).finally(() => pendingSessions.delete(key));
  pendingSessions.set(key, resolved);
  return resolved;
}

async function resolveQrUncached(restaurantSlug: string, tableToken: string): Promise<ResolvedSession> {
  const existing = readStoredToken(restaurantSlug, tableToken);

  if (existing) {
    try {
      const resumed = await apiRequest<ApiResolvedSession>('/public/sessions/current', {
        headers: { [SESSION_TOKEN_HEADER]: existing },
      });
      return toResolvedSession(resumed);
    } catch {
      // Ended, expired or wiped server-side: open a fresh one below.
      forgetToken(restaurantSlug, tableToken);
    }
  }

  const opened = await apiRequest<ApiResolvedSession>('/public/sessions', {
    method: 'POST',
    body: JSON.stringify({ restaurantSlug, tableToken }),
  });

  storeToken(restaurantSlug, tableToken, opened.session);

  return toResolvedSession(opened);
}

export async function joinTableSession(
  restaurantSlug: string,
  tableToken: string,
  joinToken: string,
): Promise<ResolvedSession> {
  const joined = await apiRequest<ApiResolvedSession>('/public/sessions', {
    method: 'POST',
    body: JSON.stringify({ restaurantSlug, tableToken, joinSessionId: joinToken }),
  });
  storeToken(restaurantSlug, tableToken, joined.session);
  return toResolvedSession(joined);
}

/* ── Floor session ─────────────────────────────────────────────────
   §16b — no table to identify a visit by, so instead of a table-style
   auto-resolve this splits into a resume (quiet, read-only) and a start
   (asks for a name first) — the same shape as the delivery session below,
   just keyed by the floor token already in the URL rather than the slug alone. */

export interface FloorSessionResult {
  table: null;
  floor: Floor;
  session: DiningSession;
}

function toFloorSession(api: ApiResolvedSession): FloorSessionResult {
  if (!api.floor) throw new ApiError(500, 'This floor could not be resolved.');
  return {
    table: null,
    floor: toFloor(api.floor),
    session: toSession(api.session),
  };
}

/**
 * A page reload has no name to re-ask for, only whatever token this device
 * already stored — resumes silently, or returns `null` so the landing screen
 * falls back to asking for a name again.
 */
export async function resumeFloorSession(restaurantSlug: string, floorToken: string): Promise<FloorSessionResult | null> {
  const existing = readStoredToken(restaurantSlug, floorToken);
  if (!existing) return null;
  try {
    const resumed = await apiRequest<ApiResolvedSession>('/public/sessions/current', {
      headers: { [SESSION_TOKEN_HEADER]: existing },
    });
    return toFloorSession(resumed);
  } catch {
    forgetToken(restaurantSlug, floorToken);
    return null;
  }
}

export async function startFloorSession(restaurantSlug: string, floorToken: string): Promise<FloorSessionResult> {
  const opened = await apiRequest<ApiResolvedSession>('/public/sessions/floor', {
    method: 'POST',
    body: JSON.stringify({ restaurantSlug, floorToken }),
  });

  storeToken(restaurantSlug, floorToken, opened.session);

  return toFloorSession(opened);
}

/* ── Delivery session ──────────────────────────────────────────────
   No table token in the URL, so the resume key is the slug alone —
   one open delivery session per restaurant per browser at a time. */

const deliverySessionKey = (slug: string) => `FeastoX.session.delivery.${slug}`;

function readStoredDeliveryToken(slug: string): string | null {
  try {
    const raw = localStorage.getItem(deliverySessionKey(slug));
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredSession;
    return new Date(stored.expiresAt).getTime() > Date.now() ? stored.token : null;
  } catch {
    return null;
  }
}

function storeDeliveryToken(slug: string, session: ApiSession): void {
  try {
    const stored: StoredSession = { token: session.anonymousSessionToken, expiresAt: session.expiresAt };
    localStorage.setItem(deliverySessionKey(slug), JSON.stringify(stored));
  } catch {
    /* storage full or blocked — the session then lasts only this page load */
  }
}

export async function startDeliverySession(input: StartDeliverySessionInput): Promise<DeliverySessionResult> {
  const opened = await apiRequest<ApiResolvedSession>('/public/sessions/delivery', {
    method: 'POST',
    body: JSON.stringify({
      restaurantSlug: input.restaurantSlug,
      branchSlug: input.branchSlug || undefined,
      phone: input.phone,
      name: input.name || undefined,
      address: input.address || undefined,
      note: input.note || undefined,
    }),
  });
  storeDeliveryToken(input.restaurantSlug, opened.session);
  if (!opened.customer) throw new ApiError(500, 'The restaurant did not return customer details.');
  return { table: null, session: toSession(opened.session), customer: toCustomer(opened.customer) };
}

/**
 * A page reload has no phone number to re-key on, only whatever token this
 * browser already stored — resumes silently, or returns `null` so the
 * landing screen falls back to asking for the phone number again.
 */
export async function resumeDeliverySession(restaurantSlug: string): Promise<DeliverySessionResult | null> {
  const existing = readStoredDeliveryToken(restaurantSlug);
  if (!existing) return null;
  try {
    const resumed = await apiRequest<ApiResolvedSession>('/public/sessions/current', {
      headers: { [SESSION_TOKEN_HEADER]: existing },
    });
    if (!resumed.customer) return null;
    return { table: null, session: toSession(resumed.session), customer: toCustomer(resumed.customer) };
  } catch {
    return null;
  }
}

/**
 * The QR entry screen's target. There is deliberately no public endpoint that
 * hands out table tokens — the token is what makes a printed code a credential
 * (§53) — so against a real backend it comes from the environment. Null when it
 * has not been configured, which the screen says out loud rather than sending
 * the diner to a dead table.
 */
export function demoEntry(): { slug: string; tableToken: string } | null {
  const slug = import.meta.env?.VITE_DEMO_SLUG;
  const tableToken = import.meta.env?.VITE_DEMO_TABLE_TOKEN;
  return slug && tableToken ? { slug, tableToken } : null;
}

/** Rating aggregates only come with the menu, so this one reports none. */
export async function getRestaurant(restaurantSlug: string): Promise<Restaurant> {
  return toRestaurant(await apiRequest<ApiRestaurant>(`/public/restaurants/${encodeURIComponent(restaurantSlug)}`));
}

/** An owner asks to take over a restaurant we set up. */
export async function requestClaim(restaurantSlug: string, name: string, phone: string): Promise<void> {
  await apiRequest(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/claim`, { method: 'POST', body: JSON.stringify({ name, phone }) });
}

/** The restaurant's active branches with their hours and whether each is open right now. */
export async function getBranches(restaurantSlug: string): Promise<PublicBranch[]> {
  return apiRequest<PublicBranch[]>(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/branches`);
}

/** The public page's "What to order here" rails. Same dish shape as the menu, so it maps the same way. */
export async function getHighlights(restaurantSlug: string, currency: string): Promise<DishRail[]> {
  const rails = await apiRequest<{ key: string; title: string; subtitle: string; emoji: string; dishes: ApiDish[] }[]>(
    `/public/restaurants/${encodeURIComponent(restaurantSlug)}/highlights`,
  );
  return rails.map((rail) => ({ ...rail, dishes: rail.dishes.map((d) => toDish(d, currency)) }));
}

/** What this branch's diners order together, for the cart's upsell strip. A failure just means no suggestions. */
export async function getPairings(restaurantSlug: string, branchId?: string): Promise<Record<string, string[]>> {
  const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  return apiRequest<Record<string, string[]>>(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/pairings${query}`).catch(() => ({}));
}

/** A reservation request. It waits for the restaurant to confirm it; nothing is booked yet. */
export async function createReservation(restaurantSlug: string, input: ReservationRequest): Promise<ReservationCreated> {
  return apiRequest(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/reservations`, { method: 'POST', body: JSON.stringify(input) });
}

interface ApiPublicReservation extends Omit<PublicReservation, 'note' | 'restaurant'> {
  note?: string | null;
  restaurant: Omit<PublicReservation['restaurant'], 'phone'> & { phone?: string | null };
}

/** The guest's status page. The token is the only key; an unknown one is a 404. */
function toPublicReservation(api: ApiPublicReservation): PublicReservation {
  return { ...api, note: api.note || null, restaurant: { ...api.restaurant, phone: api.restaurant.phone || null } };
}

export async function getReservationByToken(token: string): Promise<PublicReservation> {
  return toPublicReservation(await apiRequest<ApiPublicReservation>(`/public/reservations/${encodeURIComponent(token)}`));
}

/** The guest cancelling their own request. The server answers 409 once it can no longer be cancelled. */
export async function cancelReservationByToken(token: string): Promise<PublicReservation> {
  return toPublicReservation(await apiRequest<ApiPublicReservation>(`/public/reservations/${encodeURIComponent(token)}/cancel`, { method: 'POST' }));
}

/**
 * `branchId` is the session's own branch: the menu then shows that branch's prices and sold-out
 * dishes instead of the shared ones. Without it the shared menu is returned, as before.
 */
export async function getMenu(restaurantSlug: string, branchId?: string): Promise<Menu> {
  const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : '';
  const menu = await apiRequest<ApiMenu>(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/menu${query}`);
  const restaurant = toRestaurant(menu.restaurant);

  return {
    restaurant,
    categories: [...menu.categories].sort((a, b) => a.sortOrder - b.sortOrder).map(toCategory),
    // Archived dishes never reach this endpoint; unavailable ones do, because
    // "sold out" is information a diner wants.
    dishes: menu.dishes.map((dish) => toDish(dish, restaurant.currency)),
    addOns: menu.addOns.map((addOn) => toAddOn(addOn, restaurant.currency)),
    offers: menu.offers ?? [],
    offersChangeAt: menu.offersChangeAt ?? null,
  };
}

/** Currency comes from the menu the diner is already looking at. */
export async function getDish(dishId: string, currency: string): Promise<Dish> {
  const dish = await apiRequest<ApiDish>(`/public/dishes/${encodeURIComponent(dishId)}`);
  return toDish(dish, currency);
}

const REVIEW_PAGE_SIZE = 50;

export async function getDishReviews(dishId: string): Promise<Review[]> {
  const page = await apiRequest<Paginated<ApiReview>>(
    `/public/dishes/${encodeURIComponent(dishId)}/reviews?limit=${REVIEW_PAGE_SIZE}&sortBy=createdAt&sortOrder=desc`,
  );
  return page.rows.map(toReview);
}

export async function getRestaurantReviews(restaurantSlug: string, limit: number): Promise<PublicReview[]> {
  const page = await apiRequest<Paginated<PublicReview>>(`/public/restaurants/${encodeURIComponent(restaurantSlug)}/reviews?limit=${limit}`);
  return page.rows.map(({ id, dishId, dishName, overall, wouldOrderAgain, comment, tags, createdAt }) => ({ id, dishId, dishName, overall, wouldOrderAgain, comment, tags, createdAt }));
}

export async function submitReviews(orderId: string, sessionToken: string, drafts: ReviewDraft[]): Promise<Order> {
  for (const draft of drafts) {
    await apiRequest('/reviews', {
      method: 'POST',
      headers: { [SESSION_TOKEN_HEADER]: sessionToken },
      body: JSON.stringify({
        orderId,
        dishId: draft.dishId,
        overall: draft.overall,
        taste: draft.taste,
        portion: draft.portion,
        value: draft.value,
        wouldOrderAgain: draft.wouldOrderAgain,
        comment: draft.comment.trim() || undefined,
        tags: draft.tags.length ? draft.tags : undefined,
      }),
    });
  }
  return getOrder(orderId, sessionToken);
}

/* ── Orders ────────────────────────────────────────────────────── */

export async function createOrder({
  session,
  lines,
  idempotencyKey,
  deliveryAddress,
  deliveryLocation,
  deliveryNote,
  fulfilment,
  customer,
  floorVisitorName,
}: CreateOrderInput): Promise<Order> {
  const upsold = upsellSources();
  const order = await apiRequest<ApiOrder>('/orders', {
    method: 'POST',
    headers: {
      [SESSION_TOKEN_HEADER]: session.anonymousSessionToken,
      'idempotency-key': idempotencyKey,
    },
    body: JSON.stringify({
      lines: lines.map((line: CartLine) => ({
        dishId: line.dishId,
        quantity: line.quantity,
        note: line.note,
        variantId: line.variantId ?? undefined,
        addOnIds: line.addOnIds,
        comboChoices: line.comboChoices,
        upsellSource: upsold[line.dishId],
      })),
      deliveryAddress: deliveryAddress || undefined,
      deliveryLatitude: deliveryLocation?.lat,
      deliveryLongitude: deliveryLocation?.lng,
      deliveryNote: deliveryNote || undefined,
      fulfilment,
      customer: customer ? { phone: customer.phone.trim(), name: customer.name.trim() } : undefined,
      floorVisitorName: floorVisitorName?.trim() || undefined,
    }),
  });
  clearUpsell();
  return toOrder(order);
}

/** The diner's own session token authorises this — never an account. */
export async function getOrder(orderId: string, sessionToken: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/orders/${encodeURIComponent(orderId)}`, {
    headers: { [SESSION_TOKEN_HEADER]: sessionToken },
  });
  return toOrder(order);
}

/** What an order's bill earned in points, and what rating a dish would add. Never a balance or an identity. */
export interface OrderLoyalty {
  earned: number;
  /** Points on offer for rating a dish; 0 when there is none or it was already given. */
  reviewBonus: number;
  reviewBonusGiven: boolean;
  /** Points the bill should earn once it is paid; 0 when it already has, or would earn none. An estimate. */
  expected: number;
}

/** Null when there is nothing to say (the program is off, or no customer is on the order). */
export async function getOrderLoyalty(orderId: string, sessionToken: string): Promise<OrderLoyalty | null> {
  return apiRequest<OrderLoyalty | null>(`/orders/${encodeURIComponent(orderId)}/loyalty`, {
    headers: { [SESSION_TOKEN_HEADER]: sessionToken },
  });
}

/** The diner cancelling one not-yet-started dish — the diner's own session token authorises this, never an account. */
export async function cancelOrderItem(orderId: string, itemId: string, sessionToken: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(
    `/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/cancel`,
    {
      method: 'POST',
      headers: { [SESSION_TOKEN_HEADER]: sessionToken },
    },
  );
  return toOrder(order);
}

/** §21 — every order this table has placed this visit. Scoped server-side to the session behind the token. */
export async function getSessionOrders(sessionToken: string): Promise<Order[]> {
  const page = await apiRequest<Paginated<ApiOrder>>('/orders?limit=0', {
    headers: { [SESSION_TOKEN_HEADER]: sessionToken },
  });
  return page.rows.map(toOrder);
}

/** Once staff settle the table, this is the receipt — `null` while nothing has been charged yet. */
export async function getSessionPayment(sessionToken: string): Promise<Payment | null> {
  const payment = await apiRequest<ApiPayment | null>('/public/sessions/payment', {
    headers: { [SESSION_TOKEN_HEADER]: sessionToken },
  });
  return payment ? toPayment(payment) : null;
}

/** A seated diner asking for a waiter or the bill. Staff see it on the pass at once; asking again just re-stamps it. */
export async function requestService(sessionToken: string, kind: ServiceKind): Promise<void> {
  await apiRequest(`/public/sessions/current/${kind === 'waiter' ? 'call-waiter' : 'request-bill'}`, {
    method: 'POST',
    headers: { [SESSION_TOKEN_HEADER]: sessionToken },
  });
}

/**
 * §38 — visit-level realtime feed, replacing the status-screen poll. The
 * server only pushes changes, so `onResync` (fired on every join, including
 * the first) is the caller's cue to fetch the current state once over HTTP —
 * covering both the initial load and anything missed while disconnected.
 */
export function subscribeToOrder(orderId: string, sessionToken: string, onUpdate: (order: Order) => void, onResync: () => void): () => void {
  const socket = getSocket();
  const handleUpdate = (api: ApiOrder) => {
    if (api.id === orderId) onUpdate(toOrder(api));
  };
  socket.on('order.updated', handleUpdate);

  const leaveRoom = joinRoom('subscribe:order', { orderId, sessionToken }, onResync);

  return () => {
    socket.off('order.updated', handleUpdate);
    leaveRoom();
  };
}

/**
 * Read-only recheck of a session already in hand — never opens a new one.
 * `/public/sessions/current` throws once a session has ended or expired, so
 * that alone is the signal; used both for `subscribeToSessionEnd`'s own
 * reconnect catch-up below and, in mock mode, the plain poll that stands in
 * for it (see `RestaurantLayout.tsx`).
 */
export async function isSessionOpen(session: DiningSession): Promise<boolean> {
  try {
    await apiRequest<ApiResolvedSession>('/public/sessions/current', {
      headers: { [SESSION_TOKEN_HEADER]: session.anonymousSessionToken },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * §22/§38 — the one channel that reaches a diner whether or not they have an
 * order open yet: staff can close a table out from under someone who is
 * still just browsing the menu. `onResync` re-checks over HTTP on every
 * (re)join, covering anything missed while disconnected — the same
 * discipline `subscribeToOrder` follows above.
 */
export function subscribeToSessionEnd(session: DiningSession, onEnded: () => void): () => void {
  const socket = getSocket();
  const handleEnded = () => onEnded();
  socket.on('session.ended', handleEnded);

  const leaveRoom = joinRoom('subscribe:session', { sessionToken: session.anonymousSessionToken }, () => {
    void isSessionOpen(session).then((open) => {
      if (!open) onEnded();
    });
  });

  return () => {
    socket.off('session.ended', handleEnded);
    leaveRoom();
  };
}
