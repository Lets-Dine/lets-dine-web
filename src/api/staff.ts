import type { BilledItem, BillLine, PaymentStatus, Reservation, ReservationStatus, ServiceKind, ServiceRequest, SplitLine } from '../domain/types';
import type { AnalyticsReport, DateRange, WaiterRow } from '../domain/analyticsReport';
import type { BranchPerformance, OrderComparison, Period, RevenueComparison, RevenueTrend, TopSellingDish, TrendPeriod } from '../domain/adminMetrics';
import type {
  AuditEntry,
  Branch,
  BranchHours,
  BranchRef,
  DiningTable,
  Floor,
  ItemStatus,
  Menu,
  MenuCategory,
  Order,
  OrderStatus,
  Payment,
  PaymentMethod,
  Restaurant,
  StaffMember,
  CustomRole,
} from '../domain/types';
import type { Permission } from '../domain/permissions';
import type { InsightsReport } from '../domain/insights';
import * as mock from './admin';
import type { AddOnDraft, DishDraft, ItemOptions, DishVariantDraft, SettingsPatch, StaffDraft, UploadSignature, UploadTarget } from './admin';
import { IS_LIVE_API } from './http';
import * as live from './live-admin';

export type { StaffDraft, UploadTarget } from './admin';
export type { BranchDraft, SignUpInput } from './live-admin';
export const signUp = live.signUp;
export const sendSignUpCode = live.sendSignUpCode;
export {
  SUBSCRIPTION_ENABLED,
  changePlan,
  confirmEsewa,
  fetchInvoices,
  fetchPaymentQr,
  renewPlan,
  fetchPlans,
  fetchReferrals,
  fetchSubscription,
  fetchUsage,
  isFeatureLocked,
  isPlanError,
  isSuspension,
  redirectToEsewa,
  startEsewa,
  submitPaymentProof,
} from './subscription';
export type { ChangePlanResult, Referral, Referrals, RenewResult } from './subscription';

/**
 * Branches exist only on the live backend. The offline demo is a single-location restaurant, so every
 * branch screen and switcher is gated on this rather than faking a second branch in the mock store.
 */
export const BRANCHES_ENABLED = IS_LIVE_API;

const NEEDS_LIVE = () => Promise.reject(new Error('Branches need the live backend.'));
const ROLES_NEED_LIVE = () => Promise.reject(new Error('Custom roles need the live backend.'));

/** Custom roles exist only on the live backend; the offline demo keeps its three fixed roles. */
export const ROLES_ENABLED = IS_LIVE_API;
export const listCustomRoles = (): Promise<CustomRole[]> => (IS_LIVE_API ? live.listCustomRoles() : ROLES_NEED_LIVE());
export const createCustomRole = (draft: { name: string; permissions: Permission[] }): Promise<CustomRole> =>
  IS_LIVE_API ? live.createCustomRole(draft) : ROLES_NEED_LIVE();
export const updateCustomRole = (id: string, patch: { name?: string; permissions?: Permission[] }): Promise<CustomRole> =>
  IS_LIVE_API ? live.updateCustomRole(id, patch) : ROLES_NEED_LIVE();
export const deleteCustomRole = (id: string): Promise<void> => (IS_LIVE_API ? live.deleteCustomRole(id) : ROLES_NEED_LIVE());

/**
 * The manager-facing reads/writes that have a real backend behind them so
 * far: signing in, and running the category list, the menu board and the
 * order pass. Screens import from here so neither the mock nor the live
 * implementation has to know about the other.
 *
 * Reviews and settings still come from `admin.ts` directly; they have not
 * been moved across yet. The live queue below deliberately reads only the
 * recent slice a pass needs; `allOrders` is the separate reporting history.
 */

/** Orders placed since `from` (ms), for the CSV export only: the live list endpoint, or the demo history without a backend. */
export function ordersSince(actor: StaffMember, from: number): Promise<Order[]> {
  return IS_LIVE_API ? live.listOrdersSince(new Date(from)) : mock.allOrders(actor);
}

export function signIn(email: string, pin: string, branchId?: string): Promise<StaffMember> {
  return IS_LIVE_API ? live.signIn(email, pin, branchId) : mock.signIn(email, pin);
}

/** Re-reads which branches this person may work in — the sign-in snapshot goes stale as branches change. */
export function fetchBranchAccess(): Promise<{ branchId: string; branches: BranchRef[] }> {
  return IS_LIVE_API ? live.fetchBranchAccess() : NEEDS_LIVE();
}

/** Moves the session to another branch the member may work in; the token is replaced as a side effect. */
export function switchBranch(branchId: string): Promise<{ branchId: string; branches: BranchRef[] }> {
  return IS_LIVE_API ? live.switchBranch(branchId) : NEEDS_LIVE();
}

const NEEDS_LIVE_PROFILE = () => Promise.reject(new Error('Editing people needs the live backend.'));

export function fetchOwnProfile(): Promise<{ name: string; email: string; phone: string | null; avatarUrl: string | null; hasApprovalPin: boolean; dayCloseEmail: boolean }> {
  return IS_LIVE_API ? live.fetchOwnProfile() : NEEDS_LIVE_PROFILE();
}

export function updateOwnProfile(patch: { name?: string; phone?: string | null; avatarUrl?: string | null; dayCloseEmail?: boolean }): Promise<{ name: string; phone: string | null; avatarUrl: string | null; dayCloseEmail?: boolean }> {
  return IS_LIVE_API ? live.updateOwnProfile(patch) : NEEDS_LIVE_PROFILE();
}

export function setApprovalPin(currentPin: string, approvalPin: string): Promise<void> {
  return IS_LIVE_API ? live.setApprovalPin(currentPin, approvalPin) : NEEDS_LIVE_PROFILE();
}

export function changeOwnPin(currentPin: string, newPin: string): Promise<void> {
  return IS_LIVE_API ? live.changeOwnPin(currentPin, newPin) : NEEDS_LIVE_PROFILE();
}

/** Clears whatever credential the active source holds. Safe to call from either mode. */
export function signOut(): void {
  live.signOut();
}

export function adminRestaurant(actor: StaffMember): Promise<Restaurant> {
  return IS_LIVE_API ? live.adminRestaurant() : mock.adminMenu(actor).then((m) => m.restaurant);
}

export function adminMenu(actor: StaffMember): Promise<Menu> {
  return IS_LIVE_API ? live.adminMenu() : mock.adminMenu(actor);
}

/** §41 — the restaurant's own fee configuration and profile copy, never hardcoded in the app. */
export function updateSettings(actor: StaffMember, patch: SettingsPatch): Promise<Restaurant> {
  return IS_LIVE_API ? live.updateSettings(patch) : mock.updateSettings(actor, patch);
}

export function createCategory(actor: StaffMember, name: string, emoji: string): Promise<MenuCategory> {
  return IS_LIVE_API ? live.createCategory(name, emoji) : mock.createCategory(actor, name, emoji);
}

/** A signed slip the UI trades for a direct-to-Cloudinary upload. Mock mode has no backend to sign one. */
export function getUploadSignature(target: UploadTarget): Promise<UploadSignature> {
  return IS_LIVE_API ? live.getUploadSignature(target) : mock.getUploadSignature();
}

export function renameCategory(actor: StaffMember, categoryId: string, name: string, emoji: string): Promise<MenuCategory> {
  return IS_LIVE_API ? live.renameCategory(categoryId, name, emoji) : mock.renameCategory(actor, categoryId, name, emoji);
}

export function deleteCategory(actor: StaffMember, categoryId: string): Promise<void> {
  return IS_LIVE_API ? live.deleteCategory(categoryId) : mock.deleteCategory(actor, categoryId);
}

export function moveCategory(actor: StaffMember, categoryId: string, overId: string): Promise<void> {
  return IS_LIVE_API ? live.moveCategory(categoryId, overId) : mock.moveCategory(actor, categoryId, overId);
}

export function createDish(actor: StaffMember, draft: DishDraft) {
  return IS_LIVE_API ? live.createDish(draft) : mock.createDish(actor, draft);
}

export function updateDish(actor: StaffMember, dishId: string, patch: Partial<DishDraft>) {
  return IS_LIVE_API ? live.updateDish(dishId, patch) : mock.updateDish(actor, dishId, patch);
}

export function setDishArchived(actor: StaffMember, dishId: string, archived: boolean) {
  return IS_LIVE_API ? live.setDishArchived(dishId, archived) : mock.setDishArchived(actor, dishId, archived);
}

export function moveDish(actor: StaffMember, dishId: string, overId: string) {
  return IS_LIVE_API ? live.moveDish(dishId, overId) : mock.moveDish(actor, dishId, overId);
}

export function createAddOn(actor: StaffMember, draft: AddOnDraft) {
  return IS_LIVE_API ? live.createAddOn(draft) : mock.createAddOn(actor, draft);
}

export function updateAddOn(actor: StaffMember, addOnId: string, patch: Partial<AddOnDraft>) {
  return IS_LIVE_API ? live.updateAddOn(addOnId, patch) : mock.updateAddOn(actor, addOnId, patch);
}

export function setAddOnArchived(actor: StaffMember, addOnId: string, archived: boolean) {
  return IS_LIVE_API ? live.setAddOnArchived(addOnId, archived) : mock.setAddOnArchived(actor, addOnId, archived);
}

export function setDishAddOns(actor: StaffMember, dishId: string, addOnIds: string[]) {
  return IS_LIVE_API ? live.setDishAddOns(dishId, addOnIds) : mock.setDishAddOns(actor, dishId, addOnIds);
}

export function createDishVariant(actor: StaffMember, dishId: string, draft: DishVariantDraft) {
  return IS_LIVE_API ? live.createDishVariant(dishId, draft) : mock.createDishVariant(actor, dishId, draft);
}

export function updateDishVariant(actor: StaffMember, dishId: string, variantId: string, patch: Partial<DishVariantDraft>) {
  return IS_LIVE_API
    ? live.updateDishVariant(dishId, variantId, patch)
    : mock.updateDishVariant(actor, dishId, variantId, patch);
}

export function setDishVariantArchived(actor: StaffMember, dishId: string, variantId: string, archived: boolean) {
  return IS_LIVE_API
    ? live.setDishVariantArchived(dishId, variantId, archived)
    : mock.setDishVariantArchived(actor, dishId, variantId, archived);
}

export function listTables(actor: StaffMember): Promise<DiningTable[]> {
  return IS_LIVE_API ? live.listTables() : mock.listTables(actor);
}

export function createTable(actor: StaffMember, name: string, capacity: number): Promise<DiningTable> {
  return IS_LIVE_API ? live.createTable(name, capacity) : mock.createTable(actor, name, capacity);
}

export function updateTable(actor: StaffMember, tableId: string, patch: { name?: string; capacity?: number }): Promise<DiningTable> {
  return IS_LIVE_API ? live.updateTable(tableId, patch) : mock.updateTable(actor, tableId, patch);
}

export function setTableActive(actor: StaffMember, tableId: string, active: boolean): Promise<DiningTable> {
  return IS_LIVE_API ? live.setTableActive(tableId, active) : mock.setTableActive(actor, tableId, active);
}

export function regenerateQr(actor: StaffMember, tableId: string): Promise<DiningTable> {
  return IS_LIVE_API ? live.regenerateQr(tableId) : mock.regenerateQr(actor, tableId);
}

export function listFloors(actor: StaffMember): Promise<Floor[]> {
  return IS_LIVE_API ? live.listFloors() : mock.listFloors(actor);
}

export function createFloor(actor: StaffMember, name: string): Promise<Floor> {
  return IS_LIVE_API ? live.createFloor(name) : mock.createFloor(actor, name);
}

export function updateFloor(actor: StaffMember, floorId: string, patch: { name?: string }): Promise<Floor> {
  return IS_LIVE_API ? live.updateFloor(floorId, patch) : mock.updateFloor(actor, floorId, patch);
}

export function setFloorActive(actor: StaffMember, floorId: string, active: boolean): Promise<Floor> {
  return IS_LIVE_API ? live.setFloorActive(floorId, active) : mock.setFloorActive(actor, floorId, active);
}

export function regenerateFloorQr(actor: StaffMember, floorId: string): Promise<Floor> {
  return IS_LIVE_API ? live.regenerateFloorQr(floorId) : mock.regenerateFloorQr(actor, floorId);
}

/** Seats a table on a diner's behalf — for a guest who can't or won't scan the QR themselves. */
export function startTableSession(actor: StaffMember, tableId: string): Promise<DiningTable> {
  return IS_LIVE_API ? live.startTableSession(tableId) : mock.startTableSession(actor, tableId);
}

export function endTableSession(actor: StaffMember, tableId: string): Promise<DiningTable> {
  return IS_LIVE_API ? live.endTableSession(tableId) : mock.endTableSession(actor, tableId);
}

/** Live only — the demo has no merge, so its screens don't offer one. */
export function mergeTableSession(sourceTableId: string, targetTableId: string): Promise<DiningTable> {
  return live.mergeTableSession(sourceTableId, targetTableId);
}

export function listQueue(actor: StaffMember): Promise<Order[]> {
  return IS_LIVE_API ? live.listQueue() : mock.listQueue(actor);
}

/** One stage's orders — the Orders page asks for each lane's own. */
export function listOrdersByStatus(actor: StaffMember, statuses: OrderStatus[]): Promise<Order[]> {
  return IS_LIVE_API ? live.listOrdersByStatus(statuses) : mock.listQueue(actor).then((orders) => orders.filter((o) => statuses.includes(o.status)));
}

export function fetchOrder(actor: StaffMember, orderId: string): Promise<Order | null> {
  return IS_LIVE_API ? live.fetchOrder(orderId) : mock.fetchOrder(actor, orderId);
}

/** A page of one customer's orders, newest first. */
export async function listOrdersByCustomer(actor: StaffMember, customerId: string, offset: number, limit: number): Promise<{ rows: Order[]; count: number }> {
  if (IS_LIVE_API) return live.listOrdersByCustomer(customerId, offset, limit);
  const mine = (await mock.allOrders(actor)).filter((o) => o.customerId === customerId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { rows: mine.slice(offset, offset + limit), count: mine.length };
}

export function fetchOrdersBySession(actor: StaffMember, sessionId: string): Promise<Order[]> {
  return IS_LIVE_API ? live.fetchOrdersBySession(sessionId) : mock.fetchOrdersBySession(actor, sessionId);
}

/** Live only — the offline demo has no staff order path, so the "New order" button hides there. */
export const STAFF_ORDERS_ENABLED = IS_LIVE_API;
export function createStaffOrder(input: live.StaffOrderInput, idempotencyKey: string): Promise<Order> {
  return IS_LIVE_API ? live.createStaffOrder(input, idempotencyKey) : Promise.reject(new Error('Placing orders needs the live backend.'));
}

export function fetchPairings(): Promise<Record<string, string[]>> {
  return IS_LIVE_API ? live.fetchPairings() : Promise.resolve({});
}

export function addOrderItem(actor: StaffMember, tableId: string, dishId: string, options?: ItemOptions): Promise<Order> {
  return IS_LIVE_API ? live.addOrderItem(tableId, dishId, options) : mock.addOrderItem(actor, tableId, dishId, options);
}

/** A whole round for a table in one send (one KOT live); the offline demo adds the units one by one. */
export async function addItemsToTable(actor: StaffMember, tableId: string, lines: { dishId: string; quantity: number; options: ItemOptions }[]): Promise<Order> {
  if (IS_LIVE_API) return live.addItemsToTable(tableId, lines);
  let last!: Order;
  for (const { dishId, quantity, options } of lines) for (let i = 0; i < quantity; i++) last = await mock.addOrderItem(actor, tableId, dishId, options);
  return last;
}

/** Live only: the offline demo has no pick-up or delivery orders to add to. */
export function addItemsToOrder(orderId: string, lines: { dishId: string; quantity: number; options: ItemOptions }[]): Promise<Order> {
  return IS_LIVE_API ? live.addItemsToOrder(orderId, lines) : Promise.reject(new Error('Adding to this order needs the live backend.'));
}

export function removeOrderItem(actor: StaffMember, orderId: string, itemId: string): Promise<Order> {
  return IS_LIVE_API ? live.removeOrderItem(orderId, itemId) : mock.removeOrderItem(actor, orderId, itemId);
}

/** Live only — moves a single dine-in order line (or part of a PENDING line) to another table. */
export function moveOrderItem(
  orderId: string,
  itemId: string,
  targetTableId: string,
  quantity?: number,
): Promise<{ sourceOrder: Order; targetOrder: Order; targetTable: DiningTable }> {
  return live.moveOrderItem(orderId, itemId, targetTableId, quantity);
}

export function settleTable(actor: StaffMember, tableId: string): Promise<Order[]> {
  return IS_LIVE_API ? live.settleTable(tableId) : mock.settleTable(actor, tableId);
}

export type { TenderInput } from './live-admin';

export function completePayment(
  actor: StaffMember,
  sessionId: string,
  items: BillLine[],
  method: PaymentMethod,
  discount: number,
  endSession: boolean,
  redeemPoints = 0,
  customerId?: string | null,
  credit = false,
  paidNow = 0,
  dueInDays?: number,
  split?: SplitLine[],
  shareId?: string,
  paymentMethodConfigId?: string,
  accountId?: string,
  tenders?: live.TenderInput[],
): Promise<Payment> {
  return IS_LIVE_API
    ? live.completePayment(sessionId, items, method, discount, endSession, undefined, redeemPoints, customerId, credit, paidNow, dueInDays, split, shareId, paymentMethodConfigId, accountId, tenders)
    : mock.completePayment(actor, sessionId, items, method, discount, endSession);
}

/** What a table's split bills already cover. `null` in the demo, which has no split billing — the sheet then hides it. */
export function fetchBilledItems(sessionId: string): Promise<BilledItem[] | null> {
  return IS_LIVE_API ? live.fetchBilledItems(sessionId) : Promise.resolve(null);
}

/**
 * A floor order's own bill — paid on its own, never as part of a shared tab (§16b, see
 * `FloorDetail`). Same cashier-editable bill a table's tab gets (add/remove lines, discount),
 * just scoped to one order instead of a session's worth of them — `endSession` is never passed
 * through, live or mock, so settling one round can never fast-forward another on the same session.
 */
export function completeOrderPayment(
  actor: StaffMember,
  order: Order,
  items: BillLine[],
  method: PaymentMethod,
  discount: number,
  redeemPoints = 0,
  customerId?: string | null,
  credit = false,
  paidNow = 0,
  dueInDays?: number,
  paymentMethodConfigId?: string,
  accountId?: string,
  tenders?: live.TenderInput[],
): Promise<Payment> {
  return IS_LIVE_API
    ? live.completePayment(order.sessionId, items, method, discount, false, order.id, redeemPoints, customerId, credit, paidNow, dueInDays, undefined, undefined, paymentMethodConfigId, accountId, tenders)
    : mock.completeOrderPayment(actor, order.id, items, method, discount);
}

export function listPayments(
  actor: StaffMember,
  offset?: number,
  limit?: number,
  query: { tableId?: string; from?: string; to?: string; paymentStatus?: PaymentStatus; method?: PaymentMethod; customerId?: string; sessionId?: string } = {},
): Promise<{ rows: Payment[]; count: number }> {
  return IS_LIVE_API ? live.listPayments(offset, limit, query) : mock.listPayments(actor, offset, limit, query);
}

export function getPayment(actor: StaffMember, paymentId: string): Promise<Payment> {
  return IS_LIVE_API ? live.getPayment(paymentId) : mock.getPayment(actor, paymentId);
}

/** Logs a print of an invoice and says which one it is (1 = the original). The demo has no invoices, so it is always the original. */
export function recordPrint(paymentId: string): Promise<number> {
  return IS_LIVE_API ? live.recordPrint(paymentId) : Promise.resolve(1);
}

/** A fiscal year's sales and sales-return registers. `null` in the demo, which issues no numbered invoices. */
export function fetchPaymentRegister(fiscalYear?: string): Promise<{ sales: live.RegisterRow[]; returns: live.RegisterRow[] } | null> {
  return IS_LIVE_API ? live.fetchPaymentRegister(fiscalYear) : Promise.resolve(null);
}

/** The bill this till just settled, for the success screen's invoice. Null in the demo. */
export function lastSettledPayment(): Payment | null {
  return IS_LIVE_API ? live.lastSettledPayment() : null;
}

export function acceptOrder(actor: StaffMember, orderId: string, expected: 'PENDING'): Promise<Order> {
  return IS_LIVE_API ? live.acceptOrder(orderId, expected) : mock.acceptOrder(actor, orderId, expected);
}

export function setOrderCustomer(actor: StaffMember, orderId: string, customer: { name: string; phone: string } | null): Promise<Order> {
  return IS_LIVE_API ? live.setOrderCustomer(orderId, customer) : mock.setOrderCustomer(actor, orderId, customer);
}

export function advanceOrderItem(actor: StaffMember, orderId: string, itemId: string, expected: ItemStatus): Promise<Order> {
  return IS_LIVE_API
    ? live.advanceOrderItem(orderId, itemId, expected)
    : mock.advanceOrderItem(actor, orderId, itemId, expected);
}

export function undoOrderItemStart(actor: StaffMember, orderId: string, itemId: string): Promise<Order> {
  return IS_LIVE_API ? live.undoOrderItemStart(orderId, itemId) : mock.undoOrderItemStart(actor, orderId, itemId);
}

export function undoOrderItemReady(actor: StaffMember, orderId: string, itemId: string): Promise<Order> {
  return IS_LIVE_API ? live.undoOrderItemReady(orderId, itemId) : mock.undoOrderItemReady(actor, orderId, itemId);
}

export function undoOrderItemServed(actor: StaffMember, orderId: string, itemId: string): Promise<Order> {
  return IS_LIVE_API ? live.undoOrderItemServed(orderId, itemId) : mock.undoOrderItemServed(actor, orderId, itemId);
}

export function rejectOrder(actor: StaffMember, orderId: string, reason: string): Promise<Order> {
  return IS_LIVE_API ? live.rejectOrder(orderId, reason) : mock.rejectOrder(actor, orderId, reason);
}

/** Delivery-only: `READY -> OUT_FOR_DELIVERY`, the one manual hand-off between the kitchen and the door. */
export function advanceDeliveryOrder(actor: StaffMember, orderId: string, expected: 'READY'): Promise<Order> {
  return IS_LIVE_API ? live.advanceDeliveryOrder(orderId, expected) : mock.advanceDeliveryOrder(actor, orderId, expected);
}

/** Delivery hand-over: `OUT_FOR_DELIVERY -> SETTLE`. Settling the money is `settleDelivery` in `api/delivery.ts`. */
export function deliverOrder(actor: StaffMember, orderId: string): Promise<Order> {
  return IS_LIVE_API ? live.deliverOrder(orderId) : mock.deliverOrder(actor, orderId);
}

/** No-op in mock mode — `AdminLayout.tsx` falls back to its own polling interval when this does nothing. */
export function subscribeToQueue(onCreated: (order: Order) => void, onUpdated: (order: Order) => void, onResync: () => void): () => void {
  if (!IS_LIVE_API) return () => {};
  return live.subscribeToQueue(onCreated, onUpdated, onResync);
}

/** Live only — the offline demo has no diner-side buttons to raise these. */
export const listServiceRequests = (): Promise<ServiceRequest[]> => (IS_LIVE_API ? live.listServiceRequests() : Promise.resolve([]));
export const clearServiceRequest = (sessionId: string, kind: ServiceKind) => live.clearServiceRequest(sessionId, kind);
export function subscribeToBilled(onBilled: (sessionId: string) => void, onResync: () => void): () => void {
  return IS_LIVE_API ? live.subscribeToBilled(onBilled, onResync) : () => {};
}
export function subscribeToServiceRequests(onChange: (request: ServiceRequest) => void, onResync: () => void): () => void {
  return IS_LIVE_API ? live.subscribeToServiceRequests(onChange, onResync) : () => {};
}

/** No-op in mock mode — `Tables.tsx` falls back to its own polling interval when this does nothing. */
export function subscribeToTables(onUpdated: (table: DiningTable) => void, onResync: () => void): () => void {
  if (!IS_LIVE_API) return () => {};
  return live.subscribeToTables(onUpdated, onResync);
}

/** Upcoming reservation requests for the Reservations page. Every staff role can see them. */
export function listReservations(actor: StaffMember, filter: { status?: ReservationStatus; from?: string; to?: string } = {}): Promise<Reservation[]> {
  return IS_LIVE_API ? live.listReservations(filter) : mock.listReservations(actor, filter);
}

/** Confirm, decline or cancel a request. The server re-checks the move from the status it holds. */
export function setReservationStatus(actor: StaffMember, id: string, status: Exclude<ReservationStatus, 'PENDING'>): Promise<Reservation> {
  return IS_LIVE_API ? live.setReservationStatus(id, status) : mock.setReservationStatus(actor, id, status);
}

/** §51 — every management action, most recent first. */
export function listAudit(actor: StaffMember, limit = 80, offset = 0, subjects?: string[]): Promise<{ rows: AuditEntry[]; count: number }> {
  return IS_LIVE_API ? live.listAudit(limit, offset, subjects) : mock.listAudit(actor, limit, offset, subjects);
}

/** Top staff by orders taken and suggestions sold. Demo mode has no per-person attribution, so it shows an empty board. */
export function fetchStaffBoard(period: live.StaffBoardPeriod): Promise<live.StaffBoards> {
  const empty = { top: [], me: { rank: null, value: 0, behindBy: null } };
  return IS_LIVE_API ? live.fetchStaffBoard(period) : Promise.resolve({ period, orders: empty, suggestions: empty });
}

/** §31 — settled-payment revenue for the period against the whole of the one before it. */
/** Every figure the Analytics page shows, already summed — by the database when live, by the local store in demo mode. */
/** Live only: the offline demo does not record who added which line. */
export function fetchWaiterLeaderboard(period: Period, branchId?: string, range?: DateRange): Promise<WaiterRow[]> {
  return IS_LIVE_API ? live.fetchWaiterLeaderboard(period, branchId, range) : Promise.resolve([]);
}

/** Live only: the offline demo has no order history to draw conclusions from. Null means "nothing to show". */
export function fetchInsights(branchId?: string): Promise<InsightsReport | null> {
  return IS_LIVE_API ? live.fetchInsights(branchId) : Promise.resolve(null);
}

export function fetchAnalyticsReport(actor: StaffMember, period: Period, branchId?: string, range?: DateRange): Promise<AnalyticsReport> {
  return IS_LIVE_API ? live.fetchAnalyticsReport(period, branchId, range) : mock.fetchAnalyticsReport(actor, period, range);
}

export function fetchRevenueComparison(actor: StaffMember, period: Period, branchId?: string): Promise<RevenueComparison> {
  return IS_LIVE_API ? live.fetchRevenueComparison(period, branchId) : mock.fetchRevenueComparison(actor, period);
}

/** §31 — revenue slot by slot (day for a week or month, month for a year) against the period before it. */
export function fetchRevenueTrend(actor: StaffMember, period: TrendPeriod, branchId?: string): Promise<RevenueTrend> {
  return IS_LIVE_API ? live.fetchRevenueTrend(period, branchId) : mock.fetchRevenueTrend(actor, period);
}

/** §31 — order count for the period against the whole of the one before it. */
export function fetchOrderComparison(actor: StaffMember, period: Period, branchId?: string): Promise<OrderComparison> {
  return IS_LIVE_API ? live.fetchOrderComparison(period, branchId) : mock.fetchOrderComparison(actor, period);
}

/** §31 — dishes served, ranked by units. Counted when handed over, not when paid. No dates: everything to date. */
export function fetchTopSellingDishes(actor: StaffMember, startDate?: string, endDate?: string, branchId?: string): Promise<TopSellingDish[]> {
  return IS_LIVE_API
    ? live.fetchTopSellingDishes(startDate, endDate, branchId)
    : mock.fetchTopSellingDishes(actor, startDate, endDate);
}

/** §50 — the team roster, owner and manager down to whoever works the pass. */
export function listStaff(actor: StaffMember): Promise<StaffMember[]> {
  return IS_LIVE_API ? live.listStaff() : mock.listStaff(actor);
}

export function createStaffMember(actor: StaffMember, draft: StaffDraft): Promise<StaffMember> {
  return IS_LIVE_API ? live.createStaffMember(draft) : mock.createStaffMember(actor, draft);
}

/** The cross-branch comparison an owner reads — one row per branch the caller may see. */
export function fetchBranchPerformance(from?: string, to?: string): Promise<BranchPerformance[]> {
  return IS_LIVE_API ? live.fetchBranchPerformance(from, to) : Promise.resolve([]);
}

/** Replaces which branches a manager/staff member is pinned to. */
export const reprintKitchenTickets = (orderId: string): Promise<{ jobs: number }> =>
  IS_LIVE_API ? live.reprintKitchenTickets(orderId) : Promise.reject(new Error('Printing needs the live backend.'));

export const retryFailedPrints = (orderId: string): Promise<{ jobs: number; held: number }> =>
  IS_LIVE_API ? live.retryFailedPrints(orderId) : Promise.reject(new Error('Printing needs the live backend.'));

export const fetchPaymentApprovers = (): Promise<live.PaymentApprover[]> => (IS_LIVE_API ? live.fetchPaymentApprovers() : Promise.resolve([]));

export function updateStaffDetails(
  id: string,
  patch: Parameters<typeof live.updateStaffDetails>[1],
): Promise<StaffMember> {
  return IS_LIVE_API ? live.updateStaffDetails(id, patch) : NEEDS_LIVE_PROFILE();
}

export const removeStaffMember = (id: string) => updateStaffDetails(id, { isActive: false });

/** The signature a profile-photo upload is signed with; pass it to `ImageUpload` as `signer`. */
export const getAvatarSignature = (): Promise<UploadSignature> => (IS_LIVE_API ? live.getAvatarSignature() : Promise.reject(new Error('Photos need the live backend.')));

export function updateStaffBranches(id: string, branchIds: string[]): Promise<StaffMember> {
  return IS_LIVE_API ? live.updateStaffBranches(id, branchIds) : NEEDS_LIVE();
}

/* ── Branches (live backend only) ──────────────────────────────────── */

export const listBranches = (): Promise<Branch[]> => (IS_LIVE_API ? live.listBranches() : Promise.resolve([]));
export const fetchBranch = (id: string): Promise<Branch> => (IS_LIVE_API ? live.fetchBranch(id) : NEEDS_LIVE());
export const createBranch = (draft: live.BranchDraft): Promise<Branch> => (IS_LIVE_API ? live.createBranch(draft) : NEEDS_LIVE());
export const updateBranch = (id: string, patch: Partial<live.BranchDraft> & { isActive?: boolean }): Promise<Branch> =>
  IS_LIVE_API ? live.updateBranch(id, patch) : NEEDS_LIVE();
export const setBranchHours = (id: string, hours: BranchHours[]): Promise<BranchHours[]> =>
  IS_LIVE_API ? live.setBranchHours(id, hours) : NEEDS_LIVE();

/** Starts a branch's menu as a copy of another's — only into an empty menu, and independent afterwards. */
export const copyBranchMenu = (toBranchId: string, fromBranchId: string): Promise<live.MenuCopyResult> =>
  IS_LIVE_API ? live.copyBranchMenu(toBranchId, fromBranchId) : NEEDS_LIVE();
