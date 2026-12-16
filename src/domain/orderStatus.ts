import type { ItemStatus, Order, OrderItem, OrderStatus, OrderType } from './types';

/**
 * The single home for order/item status logic — lookup tables, transition
 * rules and the order-status derivation — shared by the mock transport
 * (`api/admin.ts`, `api/client.ts`), the live transport (`api/live-admin.ts`,
 * `api/live.ts`) and every UI that needs to render or act on status,
 * regardless of which transport is active.
 */

/* ── Order-level (whole-order actions only — accept and cancel) ────── */

export const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: 'New',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  SETTLE: 'Settle',
  UNPAID: 'Unpaid',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/** Delivery-only manual transitions — `READY → OUT_FOR_DELIVERY → SETTLE → COMPLETED` — kept separate from
 *  `NEXT_STATUS`/`ADVANCE_LABEL` below (dine-in's one remaining manual step) so neither order type's
 *  buttons can leak onto the other's ticket. */
export const DELIVERY_ADVANCE_LABEL: Record<'READY' | 'OUT_FOR_DELIVERY' | 'SETTLE', string> = {
  READY: 'Out for delivery',
  OUT_FOR_DELIVERY: 'Mark delivered',
  SETTLE: 'Settle',
};

/** The one remaining manual order-level transition — everything else now follows the items. */
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  PENDING: 'ACCEPTED',
};

export const ADVANCE_LABEL: Partial<Record<OrderStatus, string>> = {
  PENDING: 'Accept',
};

export function nextStatus(status: OrderStatus): OrderStatus | null {
  return NEXT_STATUS[status] ?? null;
}

/**
 * Whole-order cancel is only available before the kitchen has touched
 * anything — once a single item has left PENDING, cancelling the rest of the
 * ticket would waste food/work already in progress on that item. Staff still
 * has per-item cancel for whatever is left PENDING (`canCancelItem`).
 */
export function canCancelOrder(order: Pick<Order, 'status' | 'items'>): boolean {
  if (order.status !== 'PENDING' && order.status !== 'ACCEPTED') return false;
  return order.items.every((i) => i.status === 'PENDING' || i.status === 'CANCELLED');
}

export const STATUS_ORDER: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY', 'SETTLE', 'UNPAID', 'COMPLETED'];

export function statusIndex(status: OrderStatus): number {
  return STATUS_ORDER.indexOf(status);
}

/* ── Item-level (what actually moves through the kitchen) ──────────── */

export const ITEM_STATUS_LABEL: Record<ItemStatus, string> = {
  PENDING: 'Pending',
  PREPARING: 'Preparing',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

const ITEM_NEXT_STATUS: Partial<Record<ItemStatus, ItemStatus>> = {
  PENDING: 'PREPARING',
  PREPARING: 'READY',
  READY: 'SERVED',
};

export const ITEM_ADVANCE_LABEL: Partial<Record<ItemStatus, string>> = {
  PENDING: 'Start Preparing',
  PREPARING: 'Mark Ready',
  READY: 'Mark Served',
};

/**
 * A delivery order has no server to hand a plated dish to — the driver takes
 * every line at once, so no single item goes SERVED on its own (mirrors the
 * backend's `OrderItemEntity`). `deliverOrder` moves every READY item
 * to SERVED together once the order itself is marked delivered.
 */
export function nextItemStatus(status: ItemStatus, orderType: OrderType = 'DINE_IN'): ItemStatus | null {
  if (orderType === 'DELIVERY' && status === 'READY') return null;
  return ITEM_NEXT_STATUS[status] ?? null;
}

/** Diner-cancellable only before the kitchen has started it. */
export function canCancelItem(item: Pick<OrderItem, 'status'>): boolean {
  return item.status === 'PENDING';
}

/** Items actually on the bill — an individually-cancelled line is never charged. */
export function billableItems(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => i.status !== 'CANCELLED');
}

/**
 * A floor order's own `PaymentSheet` subject (§16b) — just enough for the sheet's bill header and
 * its (non-real) payment QR, since wherever a ticket shows up (dashboard hero, full pass, floor
 * detail) rarely has the floor record itself loaded alongside it. The order's own id stands in for
 * a `qrToken`: that field only ever seeds a demo reference string, never a real charge link.
 */
export function floorBillSubject(order: Pick<Order, 'id' | 'floorName' | 'floorVisitorName'> & Partial<Pick<Order, 'orderType' | 'customerName' | 'tableName'>>): {
  id: string;
  name: string;
  qrToken: string;
} {
  const pickup = order.orderType === 'PICKUP' ? `Pick up${order.customerName ? ` · ${order.customerName}` : ''}` : null;
  return { id: order.id, name: pickup || order.floorVisitorName || order.floorName || order.tableName || 'Quick sale', qrToken: order.id };
}

/**
 * `Order.status` is computed from its items (plus `acceptedAt`/`cancelledAt`/`paidAt`),
 * never assigned directly — every mutation that touches an order or one of
 * its items must finish by calling this and persisting the result. Mirrors
 * the server-side derivation exactly (`lets-dine-backend`'s
 * `order-status.util.ts`) so the two never drift.
 *
 * A dine-in order doesn't jump straight to `COMPLETED` once every item is served — it sits
 * at `UNPAID` until `paidAt` is set, so staff always has a moment where that order can still be
 * paid, instead of the bill window closing itself the instant the last dish goes out. A table's
 * tab is settled as a whole (`PaymentSheet`), which stamps `paidAt` on every order it covers.
 */
export function deriveOrderStatus(
  order: Pick<Order, 'acceptedAt' | 'cancelledAt' | 'paidAt' | 'floorName' | 'items'>,
): OrderStatus {
  if (order.cancelledAt) return 'CANCELLED';
  if (!order.acceptedAt) return 'PENDING';

  const live = billableItems(order.items);
  if (live.length === 0) return 'CANCELLED';
  if (live.every((i) => i.status === 'SERVED')) {
    return order.paidAt ? 'COMPLETED' : 'UNPAID';
  }
  if (live.every((i) => i.status === 'READY' || i.status === 'SERVED')) return 'READY';
  if (live.some((i) => i.status !== 'PENDING')) return 'PREPARING';
  return 'ACCEPTED';
}

/**
 * Same derivation, capped at `READY` for a delivery order — `OUT_FOR_DELIVERY` and `COMPLETED`
 * only ever apply to dine-in; a delivery order's own `READY → OUT_FOR_DELIVERY → COMPLETED` is
 * entirely manual (mirrors the server's `deriveOrderStatus` cap in `order-status.util.ts`, so the
 * mock kitchen never auto-completes a delivery ticket just because every dish got plated). `UNPAID`
 * never reaches this cap in the first place — it's floor-only (§16b), and a delivery order never
 * has a `floorName` to begin with.
 */
export function deriveOrderStatusForType(
  order: Pick<Order, 'acceptedAt' | 'cancelledAt' | 'paidAt' | 'floorName' | 'items'>,
  orderType: OrderType,
): OrderStatus {
  const derived = deriveOrderStatus(order);
  return orderType === 'DELIVERY' && derived === 'COMPLETED' ? 'READY' : derived;
}

/** How many of an order's live items have reached each side of "ready", for a one-line summary. */
export function itemStatusSummary(order: Order): { total: number; ready: number } {
  const live = billableItems(order.items);
  const ready = live.filter((i) => i.status === 'READY' || i.status === 'SERVED').length;
  return { total: live.length, ready };
}

/* ── Diner-facing copy ──────────────────────────────────────────────── */

/** Still moving through the kitchen — the diner should be able to find these. */
export const OPEN_STATUSES: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY', 'OUT_FOR_DELIVERY'];

export function isOpenOrder(status: OrderStatus): boolean {
  return OPEN_STATUSES.includes(status);
}

/**
 * Whether staff can still add, replace or clear who an order is for: dine-in and pick-up only (a delivery's customer is
 * its session's), and only while nothing is billed — after payment the old customer already holds the points and credit.
 */
export function canChangeCustomer(order: Pick<Order, 'orderType' | 'status' | 'paidAt'>): boolean {
  return order.orderType !== 'DELIVERY' && !order.paidAt && order.status !== 'COMPLETED' && order.status !== 'CANCELLED';
}

export const DINER_STATUS_LABEL: Record<OrderStatus, string> = {
  PENDING: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  // Settling the courier's money is the restaurant's business; the diner's order has arrived.
  SETTLE: 'Delivered',
  // Whether the bill has actually been paid is a staff/till concern — a diner who was served
  // every dish has nothing left to track, so this reads identically to `COMPLETED`.
  UNPAID: 'Completed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

export const DINER_STATUS_HINT: Record<OrderStatus, string> = {
  PENDING: 'Sent to the kitchen',
  ACCEPTED: 'They have your order',
  PREPARING: 'On the grill',
  READY: 'Coming to your table',
  OUT_FOR_DELIVERY: 'On its way to you',
  SETTLE: 'Enjoy your meal',
  UNPAID: 'Enjoy your meal',
  COMPLETED: 'Enjoy your meal',
  CANCELLED: 'Nothing was sent to the kitchen',
};

export function dinerStatusToast(status: OrderStatus): { message: string; icon: string } {
  switch (status) {
    case 'ACCEPTED':
      return { message: 'Restaurant accepted your order', icon: '✓' };
    case 'PREPARING':
      return { message: 'Kitchen is preparing your order', icon: '🔥' };
    case 'READY':
      return { message: 'Your order is ready', icon: '🔔' };
    case 'OUT_FOR_DELIVERY':
      return { message: 'Your order is on its way', icon: '🛵' };
    case 'SETTLE':
      return { message: 'Your order has arrived — enjoy!', icon: '🍽️' };
    case 'UNPAID':
      return { message: 'All served — enjoy!', icon: '🍽️' };
    case 'COMPLETED':
      return { message: 'Enjoy your meal', icon: '✓' };
    case 'CANCELLED':
      return { message: 'Your order was cancelled', icon: '✕' };
    default:
      return { message: `Order ${DINER_STATUS_LABEL[status].toLowerCase()}`, icon: '✓' };
  }
}

/** A lighter nudge for one dish, so a multi-item order doesn't go quiet until every last item converges. */
export function dinerItemStatusToast(item: OrderItem): { message: string; icon: string } | null {
  switch (item.status) {
    case 'PREPARING':
      return { message: `${item.dishNameSnapshot} is on the grill`, icon: '🔥' };
    case 'READY':
      return { message: `${item.dishNameSnapshot} is ready`, icon: '🔔' };
    case 'SERVED':
      return { message: `${item.dishNameSnapshot} is out`, icon: '✓' };
    default:
      return null;
  }
}

/**
 * §10, diner-facing — mirrors the server rule behind `POST /reviews`
 * (the backend's `Order.isReviewable`, enforced in `CreateDishReviewUsecase`).
 * A dish earns the right to be rated the moment it is actually served, not
 * once the rest of the table's order finishes — a starter that arrived
 * twenty minutes ago shouldn't wait on dessert. A whole-order cancel takes
 * that right away outright, whatever any surviving item says.
 */
export function reviewEligibility(order: Order, dishId: string): { ok: boolean; reason?: string } {
  if (order.status === 'CANCELLED') return { ok: false, reason: 'This order was cancelled.' };
  if (!order.items.some((i) => i.dishId === dishId)) return { ok: false, reason: 'That dish was not in this order.' };
  if (order.reviewedDishIds.includes(dishId)) return { ok: false, reason: 'You have already rated this dish.' };
  if (!order.items.some((i) => i.dishId === dishId && i.status === 'SERVED')) {
    return { ok: false, reason: 'You can rate a dish once it has been served.' };
  }
  return { ok: true };
}

/** Every item a diner can rate right now: served, and not yet rated on this order. */
export function reviewableItems(order: Order): OrderItem[] {
  return order.items.filter((item) => reviewEligibility(order, item.dishId).ok);
}

export function needsReview(order: Order): boolean {
  return reviewableItems(order).length > 0;
}

/**
 * Newest open ticket, with food that's actually ready jumping the line;
 * next, an open order that already has something served and waiting on a
 * rating — that's an action item even while the rest of the table's order
 * keeps cooking. After that, any other open ticket, then a finished order
 * still owed a rating.
 */
export function followOrder(orders: Order[]): Order | null {
  const open = orders.filter((o) => isOpenOrder(o.status));
  return open.find((o) => o.status === 'READY') ?? open.find(needsReview) ?? open[0] ?? orders.find(needsReview) ?? null;
}

/* ── What needs a human right now ───────────────────────────────────
   A pass at seven on a Friday is twenty tickets deep and nobody has time
   to read them. These rules turn "read every card" into "look at the ones
   that are lit": each is a clock that has run too long somewhere a human
   was supposed to act. Thresholds are minutes, and every one of them is a
   moment where food or a diner is already waiting.                      */

export const FOCUS_MINUTES = {
  /** A new ticket nobody has accepted. */
  accept: 5,
  /** Accepted, but not one item has been started. */
  start: 4,
  /** A single dish that has been on the grill this long. */
  prep: 18,
  /** Plated food sitting on the pass, going cold. */
  serve: 5,
} as const;

/** `warn` is "look at this next"; `critical` is "look at this now" — twice the patience spent. */
export type FocusLevel = 'warn' | 'critical';

export interface Focus {
  level: FocusLevel;
  /** One line, already phrased for a person standing at the pass. */
  reason: string;
  /** Higher sorts first. Lets a lane put the loudest ticket at the top without re-deriving why. */
  rank: number;
}

export function minutesSince(iso: string, now: number = Date.now()): number {
  return Math.floor((now - Date.parse(iso)) / 60_000);
}

/** Past the threshold is a warning; past twice it, nobody is coming — escalate. */
function level(minutes: number, threshold: number): FocusLevel | null {
  if (minutes >= threshold * 2) return 'critical';
  if (minutes >= threshold) return 'warn';
  return null;
}

function focus(minutes: number, threshold: number, reason: (m: number) => string): Focus | null {
  const found = level(minutes, threshold);
  return found ? { level: found, reason: reason(minutes), rank: minutes / threshold } : null;
}

/**
 * Why one dish is asking for attention, independent of its ticket — the row
 * is where the fix actually happens, so the row carries its own flag.
 */
export function itemFocus(item: OrderItem, order: Pick<Order, 'acceptedAt'>, now: number = Date.now()): Focus | null {
  if (item.status === 'CANCELLED' || item.status === 'SERVED') return null;
  const waited = minutesSince(item.statusUpdatedAt, now);

  if (item.status === 'READY') return focus(waited, FOCUS_MINUTES.serve, (m) => `plated ${m}m ago`);
  if (item.status === 'PREPARING') return focus(waited, FOCUS_MINUTES.prep, (m) => `${m}m on the grill`);
  // A PENDING item is only late once the ticket itself has been accepted — and its clock starts when the kitchen could first see it,
  // which for a dish added to a running tab is when it was added, not when the tab was accepted.
  if (!order.acceptedAt) return null;
  const since = Math.max(Date.parse(order.acceptedAt), Date.parse(item.statusUpdatedAt));
  return focus(Math.floor((now - since) / 60_000), FOCUS_MINUTES.start, (m) => `not started, ${m}m in`);
}

/**
 * The ticket's own flag: the single most urgent thing true about it. Food
 * already cooked outranks food not yet started, because the first is
 * spoiling and the second is only late.
 */
export function orderFocus(order: Order, now: number = Date.now()): Focus | null {
  // A delivered order awaiting settlement is a money task, not a kitchen one — nothing on the pass to nag about.
  if (order.status === 'COMPLETED' || order.status === 'CANCELLED' || order.status === 'UNPAID' || order.status === 'SETTLE') return null;

  const live = billableItems(order.items);
  const candidates: (Focus | null)[] = [];

  // 1. Cooked food sitting on the pass.
  const plated = live.filter((i) => i.status === 'READY');
  if (plated.length > 0) {
    const waited = Math.max(...plated.map((i) => minutesSince(i.statusUpdatedAt, now)));
    candidates.push(
      focus(waited, FOCUS_MINUTES.serve, (m) =>
        plated.length === live.length ? `Ready ${m}m ago — not served` : `${plated.length} plated ${m}m ago`,
      ),
    );
  }

  // 2. A ticket nobody has accepted.
  if (!order.acceptedAt) {
    candidates.push(focus(minutesSince(order.createdAt, now), FOCUS_MINUTES.accept, (m) => `Waiting ${m}m to be accepted`));
  } else if (live.every((i) => i.status === 'PENDING')) {
    // 3. Accepted, but the kitchen has not picked up a single dish.
    const since = Math.max(Date.parse(order.acceptedAt), ...live.map((i) => Date.parse(i.statusUpdatedAt)));
    candidates.push(focus(Math.floor((now - since) / 60_000), FOCUS_MINUTES.start, (m) => `Accepted ${m}m ago, nothing started`));
  }

  // 4. One dish holding the whole table up.
  const cooking = live.filter((i) => i.status === 'PREPARING');
  if (cooking.length > 0) {
    const slowest = cooking.reduce((a, b) => (Date.parse(a.statusUpdatedAt) <= Date.parse(b.statusUpdatedAt) ? a : b));
    candidates.push(
      focus(minutesSince(slowest.statusUpdatedAt, now), FOCUS_MINUTES.prep, (m) => `${slowest.dishNameSnapshot} — ${m}m on the grill`),
    );
  }

  const found = candidates.filter((c): c is Focus => c !== null);
  if (found.length === 0) return null;
  // Order of the list above is the tie-break: the earlier reason is the worse one.
  return found.reduce((worst, next) => (next.level === 'critical' && worst.level === 'warn' ? next : worst));
}

/** Where each live item has got to, for a one-glance progress bar. */
export function itemTally(order: Order): Record<ItemStatus, number> {
  const tally: Record<ItemStatus, number> = { PENDING: 0, PREPARING: 0, READY: 0, SERVED: 0, CANCELLED: 0 };
  for (const item of order.items) tally[item.status] += 1;
  return tally;
}

/**
 * Adding a dish always lands on the table's most recent order — that is what
 * the API does, and pretending otherwise would put food on the wrong ticket.
 * So only the newest ticket per table may offer it.
 */
export function newestOrderPerTable(orders: Order[]): Map<string, string> {
  const newest = new Map<string, Order>();
  for (const order of orders) {
    if (!order.tableId) continue; // delivery orders have no table to group by
    const held = newest.get(order.tableId);
    if (!held || Date.parse(order.createdAt) > Date.parse(held.createdAt)) newest.set(order.tableId, order);
  }
  return new Map([...newest].map(([tableId, order]) => [tableId, order.id]));
}

/**
 * Oldest first, except that anything overdue jumps the queue — a ticket that
 * is already late *is* the queue, whatever its age.
 */
export function byUrgencyThenAge(flags: Map<string, Focus>): (a: Order, b: Order) => number {
  // An order nobody has accepted yet goes first: it is the one that gets lost once the pass fills up.
  const weight = (o: Order) => (o.status === 'PENDING' ? 3 : flags.get(o.id)?.level === 'critical' ? 2 : flags.has(o.id) ? 1 : 0);
  return (a, b) => weight(b) - weight(a) || Date.parse(a.createdAt) - Date.parse(b.createdAt);
}

/** Every ticket that is asking for a human, keyed by order id. */
export function focusMap(orders: Order[], now: number = Date.now()): Map<string, Focus> {
  const map = new Map<string, Focus>();
  for (const order of orders) {
    const found = orderFocus(order, now);
    if (found) map.set(order.id, found);
  }
  return map;
}

/**
 * What is still owed on an order once split shares have paid some of its lines: the order's total (tax, service and discount
 * included) scaled by the share of its dish value that no share has covered yet. `paid` maps an order-line id to units paid.
 */
export function unpaidTotal(order: Order, paid: Map<string, number>): number {
  const lines = billableItems(order.items);
  const all = lines.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  const left = lines.reduce((sum, i) => sum + i.unitPrice * Math.max(0, i.quantity - (paid.get(i.id) ?? 0)), 0);
  return all > 0 ? Math.round((order.total * left) / all) : order.total;
}

/**
 * Consolidates dish-level stage timestamps into order-level milestones across live (non-cancelled) items:
 * - `preparingAt`: earliest time any dish started preparing
 * - `readyAt`: latest time a dish became ready, once every live dish is at least READY
 * - `servedAt`: latest time a dish was served, once every live dish is SERVED
 */
export function orderStageTimes(order: Pick<Order, 'items'>): {
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
} {
  const live = order.items.filter((i) => i.status !== 'CANCELLED');
  if (live.length === 0) return { preparingAt: null, readyAt: null, servedAt: null };
  const earliest = (vals: (string | null | undefined)[]) =>
    vals.filter((v): v is string => Boolean(v)).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  const latest = (vals: (string | null | undefined)[]) =>
    vals.filter((v): v is string => Boolean(v)).sort((a, b) => Date.parse(b) - Date.parse(a))[0] ?? null;
  const allReady = live.every((i) => i.status === 'READY' || i.status === 'SERVED');
  const allServed = live.every((i) => i.status === 'SERVED');
  return {
    preparingAt: earliest(live.map((i) => i.preparingAt)),
    readyAt: allReady ? latest(live.map((i) => i.readyAt)) : null,
    servedAt: allServed ? latest(live.map((i) => i.servedAt)) : null,
  };
}
