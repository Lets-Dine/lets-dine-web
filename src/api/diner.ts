import type { CreateOrderInput, DeliverySessionResult, FloorSessionResult, ReviewDraft, StartDeliverySessionInput } from './client';
import type { DiningSession, Dish, DishRail, PublicReservation, ReservationCreated, ReservationRequest, ServiceKind, Menu, Order, Payment, PublicBranch, PublicReview, Restaurant, Review } from '../domain/types';
import * as mock from './client';
import { IS_LIVE_API } from './http';
import * as live from './live';

export type { DeliverySessionResult, FloorSessionResult, StartDeliverySessionInput } from './client';

/**
 * The public diner reads and ordering, from whichever source is configured:
 * the real backend when `VITE_API_URL` is set, the in-browser stand-in
 * otherwise. Screens import from here so neither one has to know which is
 * answering.
 *
 * Whole-order cancel stays mock-only (`OrderStatus.tsx` hides that control
 * live — only staff can void an entire ticket, per the server). Per-item
 * cancel is live-aware, below: a diner can still cancel one not-yet-started
 * dish either way. Reviews go through here and hit `POST /reviews` live.
 *
 * `subscribeToOrder` is used by the visit-level watcher so a diner who leaves
 * the status screen still hears every status change. Mock mode has no server
 * to push from, so that watcher polls `getSessionOrders` instead.
 */

/**
 * Where the QR entry screen's "Open the menu" leads. Live, that is the table
 * named in `.env`; on the stand-in it is the seeded demo table — never a mix of
 * the two, which would hand one source the other's table token.
 */
export function demoEntry(): { slug: string; tableToken: string } | null {
  return IS_LIVE_API ? live.demoEntry() : mock.demoEntry();
}

export function getRestaurant(restaurantSlug: string): Promise<Restaurant> {
  return IS_LIVE_API ? live.getRestaurant(restaurantSlug) : mock.getRestaurant(restaurantSlug);
}

export function resolveQr(restaurantSlug: string, tableToken: string) {
  return IS_LIVE_API ? live.resolveQr(restaurantSlug, tableToken) : mock.resolveQr(restaurantSlug, tableToken);
}

export function joinTableSession(restaurantSlug: string, tableToken: string, joinToken: string) {
  return IS_LIVE_API
    ? live.joinTableSession(restaurantSlug, tableToken, joinToken)
    : mock.resolveQr(restaurantSlug, tableToken, joinToken);
}

/** A page reload has no name to re-ask for — resumes a session already stored on this device, or `null`. */
export function resumeFloorSession(restaurantSlug: string, floorToken: string): Promise<FloorSessionResult | null> {
  return IS_LIVE_API
    ? live.resumeFloorSession(restaurantSlug, floorToken)
    : mock.resumeFloorSession(restaurantSlug, floorToken);
}

/** §16b — one QR for a whole floor; every scan that isn't resumed opens its own fresh session. */
export function startFloorSession(restaurantSlug: string, floorToken: string): Promise<FloorSessionResult> {
  return IS_LIVE_API ? live.startFloorSession(restaurantSlug, floorToken) : mock.startFloorSession(restaurantSlug, floorToken);
}

/**
 * §16b — a floor QR has no identity question to ask up front any more
 * (that's captured at checkout instead): resume a session already open on
 * this device, or open a fresh one, with nothing in between to block on.
 */
export async function openFloorSession(restaurantSlug: string, floorToken: string): Promise<FloorSessionResult> {
  const resumed = await resumeFloorSession(restaurantSlug, floorToken);
  return resumed ?? startFloorSession(restaurantSlug, floorToken);
}

/** The delivery equivalent of `resolveQr` — phone number in, session (with `table: null`) and customer out. */
export function startDeliverySession(input: StartDeliverySessionInput): Promise<DeliverySessionResult> {
  return IS_LIVE_API ? live.startDeliverySession(input) : mock.startDeliverySession(input);
}

/** A page reload has no phone number to re-key on — resumes a session already stored in this browser, or `null`. */
export function resumeDeliverySession(restaurantSlug: string): Promise<DeliverySessionResult | null> {
  return IS_LIVE_API ? live.resumeDeliverySession(restaurantSlug) : mock.resumeDeliverySession(restaurantSlug);
}

/** `branchId` scopes the menu to a branch's own prices and availability (live backend only). */
export function getMenu(restaurantSlug: string, branchId?: string): Promise<Menu> {
  return IS_LIVE_API ? live.getMenu(restaurantSlug, branchId) : mock.getMenu(restaurantSlug);
}

/** The restaurant's active branches. The offline demo is a single location, so it reports none. */
export function getBranches(restaurantSlug: string): Promise<PublicBranch[]> {
  return IS_LIVE_API ? live.getBranches(restaurantSlug) : Promise.resolve([]);
}

/** The public page's "What to order here" rails. `currency` is only needed live, as for `getDish`. */
export function getHighlights(restaurantSlug: string, currency: string): Promise<DishRail[]> {
  return IS_LIVE_API ? live.getHighlights(restaurantSlug, currency) : mock.getHighlights(restaurantSlug);
}

/** `dishId -> dishIds ordered with it most` for the cart's "People also add". The offline demo has no order history, so none. */
export function getPairings(restaurantSlug: string, branchId?: string): Promise<Record<string, string[]>> {
  return IS_LIVE_API ? live.getPairings(restaurantSlug, branchId) : Promise.resolve({});
}

/** A reservation request from the public page. It stays pending until the restaurant confirms it. */
export function createReservation(restaurantSlug: string, input: ReservationRequest): Promise<ReservationCreated> {
  return IS_LIVE_API ? live.createReservation(restaurantSlug, input) : mock.createReservation(restaurantSlug, input);
}

/** The guest's status page, read by the token they were given when they asked. */
export function getReservationByToken(token: string): Promise<PublicReservation> {
  return IS_LIVE_API ? live.getReservationByToken(token) : mock.getReservationByToken(token);
}

/** The guest cancelling their own request, by the same token. */
export function cancelReservationByToken(token: string): Promise<PublicReservation> {
  return IS_LIVE_API ? live.cancelReservationByToken(token) : mock.cancelReservationByToken(token);
}

/** Nothing to store in the offline demo — the WhatsApp message is the request. */
export function requestClaim(restaurantSlug: string, name: string, phone: string): Promise<void> {
  return IS_LIVE_API ? live.requestClaim(restaurantSlug, name, phone) : Promise.resolve();
}

/** `currency` is only needed live, where it lives on the restaurant, not the dish. */
export function getDish(dishId: string, currency: string): Promise<Dish> {
  return IS_LIVE_API ? live.getDish(dishId, currency) : mock.getDish(dishId);
}

export function getDishReviews(dishId: string): Promise<Review[]> {
  return IS_LIVE_API ? live.getDishReviews(dishId) : mock.getDishReviews(dishId);
}

export function createOrder(input: CreateOrderInput): Promise<Order> {
  return IS_LIVE_API ? live.createOrder(input) : mock.createOrder(input);
}

/** `sessionToken` is only used live — the mock reads its own local store instead. */
export function getOrder(orderId: string, sessionToken: string): Promise<Order> {
  return IS_LIVE_API ? live.getOrder(orderId, sessionToken) : mock.getOrder(orderId);
}

/** Points the order's bill earned, for the status page. The offline demo has no points. */
export function getOrderLoyalty(orderId: string, sessionToken: string): Promise<live.OrderLoyalty | null> {
  return IS_LIVE_API ? live.getOrderLoyalty(orderId, sessionToken) : Promise.resolve(null);
}

/** The diner cancelling a single not-yet-started dish. `sessionToken` is only used live. */
export function cancelOrderItem(orderId: string, itemId: string, sessionToken: string): Promise<Order> {
  return IS_LIVE_API ? live.cancelOrderItem(orderId, itemId, sessionToken) : mock.cancelOrderItem(orderId, itemId);
}

/** §21 — every order placed during this dining session, newest first. */
export function getSessionOrders(session: DiningSession): Promise<Order[]> {
  return IS_LIVE_API ? live.getSessionOrders(session.anonymousSessionToken) : mock.getSessionOrders(session.id);
}

/** Once staff settle the table, this is the receipt — `null` while nothing has been charged yet. */
export function getSessionPayment(session: DiningSession): Promise<Payment | null> {
  return IS_LIVE_API ? live.getSessionPayment(session.anonymousSessionToken) : mock.getSessionPayment(session.id);
}

/** `sessionToken` is only used live — the mock reads its own local store instead. */
export function getRestaurantReviews(restaurantSlug: string, limit = 6): Promise<PublicReview[]> {
  return IS_LIVE_API ? live.getRestaurantReviews(restaurantSlug, limit) : mock.getRestaurantReviews(restaurantSlug, limit);
}

export function submitReviews(orderId: string, drafts: ReviewDraft[], sessionToken: string) {
  return IS_LIVE_API ? live.submitReviews(orderId, sessionToken, drafts) : mock.submitReviews(orderId, drafts);
}

/** No-op in mock mode — the visit-level watcher falls back to polling session orders. */
export function subscribeToOrder(
  orderId: string,
  sessionToken: string,
  onUpdate: (order: Order) => void,
  onResync: () => void,
): () => void {
  if (!IS_LIVE_API) return () => {};
  return live.subscribeToOrder(orderId, sessionToken, onUpdate, onResync);
}

/** Read-only recheck of a session already in hand. Never opens a new one — see `RestaurantLayout.tsx`. */
export function isSessionOpen(session: DiningSession): Promise<boolean> {
  return IS_LIVE_API ? live.isSessionOpen(session) : mock.isSessionOpen(session);
}

/** No-op in mock mode — `RestaurantLayout.tsx` falls back to polling `isSessionOpen` when this does nothing. */
export function subscribeToSessionEnd(session: DiningSession, onEnded: () => void): () => void {
  if (!IS_LIVE_API) return () => {};
  return live.subscribeToSessionEnd(session, onEnded);
}

/** Live backend only — the offline demo has no staff to call, so the buttons are hidden there (`IS_LIVE_API`). */
export function requestService(session: DiningSession, kind: ServiceKind): Promise<void> {
  return live.requestService(session.anonymousSessionToken, kind);
}
