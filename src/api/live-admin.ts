import type { InsightsReport } from '../domain/insights';
import { takeApproval } from './approval';
import { currentBuyer } from './buyer';
import type { BilledItem, BillLine, DeliveryChannel, PaymentRefund, PaymentStatus, PaymentTender, OrderTicket, Reservation, ReservationStatus, ServiceKind, ServiceRequest, SplitLine, WeeklyHours } from '../domain/types';
import type { AddOnDraft, DishDraft, ItemOptions, DishVariantDraft, SettingsPatch, StaffDraft, UploadSignature, UploadTarget } from './admin';
import type { AnalyticsReport, DateRange, WaiterRow } from '../domain/analyticsReport';
import type { BranchPerformance, OrderComparison, Period, RevenueComparison, RevenueTrend, TopSellingDish, TrendPeriod } from '../domain/adminMetrics';
import { STATUS_ORDER, nextItemStatus } from '../domain/orderStatus';
import type {
  AddOn,
  AuditAction,
  AuditEntry,
  Branch,
  BranchHours,
  BranchRef,
  DietaryType,
  KitchenStation,
  DiningTable,
  Dish,
  DishStats,
  DishVariant,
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
  StaffRole,
  CustomRole,
} from '../domain/types';
import type { Permission } from '../domain/permissions';
import { ApiError, randomId } from './store';
import { applyLiveOffers } from '../domain/dishPrice';
import type { LiveOffers } from './offers';
import { apiRequest } from './http';
import type { Paginated } from './http';
import { getSocket, joinRoom } from './socket';

/**
 * The manager-facing half of the real API, wired up so far: signing in, and
 * running the category list, the menu board, the order pass, the table
 * roster, billing and settings (`/auth/staff/*`, `/restaurant/categories`,
 * `/restaurant/dishes`, `/restaurant/orders`, `/restaurant/profile`,
 * `/restaurant/tables`, `/restaurant/payments`).
 * Reviews still come from
 * `admin.ts` — they have not been moved across yet.
 *
 * The mutation endpoints (create/update/archive/restore/reorder) return the
 * bare dish, without the stats block only `fetchAll`/`fetchById` compute — but
 * every screen that calls one of them reloads the whole menu afterward rather
 * than rendering the mutation's own response, so these resolve to `void`
 * rather than reconstructing a `Dish` with stats they don't have.
 */

const TOKEN_KEY = 'FeastoX.staff.token.v1';

function storeToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* a private-mode browser still gets to work this shift, just not past a reload */
  }
}

export function readToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Called from sign-out regardless of source, so a stale token never outlives its session. */
export function signOut(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* nothing to clean up */
  }
}

export function authHeaders(): Record<string, string> {
  const token = readToken();
  if (!token) throw new ApiError(401, 'Your session has ended. Please sign in again.');
  return { authorization: `Bearer ${token}` };
}

/* ── Wire shapes ───────────────────────────────────────────────── */

interface ApiAuthProfile {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  hasApprovalPin?: boolean;
  dayCloseEmail?: boolean;
  memberId: string;
  restaurantId: string;
  role: StaffRole;
  /** Resolved server-side; absent means the base role's list. */
  permissions?: Permission[];
  /** The branch the token is scoped to, and every branch this person may switch to. */
  branchId: string;
  branches: BranchRef[];
}

interface ApiBranch extends BranchRef {
  restaurantId: string;
  address: string;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  serviceChargeRate: number | null;
  taxRate: number | null;
  deliveryFeeAmount: number | null;
  autoConsumeStock?: boolean | null;
  ackStations?: KitchenStation[];
  isActive: boolean;
  hours?: BranchHours[];
}

interface ApiAuthSession {
  accessToken: string;
  profile: ApiAuthProfile;
}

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
  autoConsumeStock?: boolean;
  phone?: string | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  tiktokUrl?: string | null;
  websiteUrl?: string | null;
  openingHours?: WeeklyHours | null;
  reservationsEnabled?: boolean;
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
  autoConsumeStock?: boolean | null;
  isArchived: boolean;
  isFeatured: boolean;
  kind?: 'SINGLE' | 'COMBO';
  components?: { slot?: number; dishId?: string; isAvailable?: boolean; name: string; quantity: number; variantName?: string | null; addOnNames?: string[] }[];
  sortOrder: number;
  spiceLevel: number;
  dietaryType: DietaryType;
  station?: KitchenStation;
  stats: DishStats;
  addOnIds: string[];
  variants: ApiDishVariant[];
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
  status: ItemStatus;
  statusUpdatedAt: string;
  createdAt?: string | null;
  preparingAt?: string | null;
  readyAt?: string | null;
  servedAt?: string | null;
  addOns?: ApiOrderItemAddOn[];
  comboSnapshot?: { name: string; quantity: number; variantName?: string | null; addOnNames?: string[] }[] | null;
  variantId?: string | null;
  variantNameSnapshot?: string | null;
  variantPriceSnapshot?: number | null;
}

interface ApiDiningTable {
  id: string;
  restaurantId: string;
  name: string;
  qrToken: string;
  capacity: number;
  currentSessionId: string | null;
  currentSession?: { anonymousSessionToken: string } | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface ApiStaffMember {
  id: string;
  restaurantId: string;
  role: StaffRole;
  isActive: boolean;
  name: string;
  email: string;
  phone?: string | null;
  avatarUrl?: string | null;
  branchIds?: string[];
  customRoleId?: string | null;
  customRoleName?: string | null;
  grantedPermissions?: Permission[];
  revokedPermissions?: Permission[];
  permissions?: Permission[];
  lastSignInAt?: string | null;
  recentDeviceCount?: number;
  likelyShared?: boolean;
}

interface ApiAuditLog {
  id: string;
  restaurantId: string;
  actorId: string;
  actorName: string;
  actorRole: StaffRole;
  action: AuditAction;
  subject: string;
  detail: string;
  createdAt: string;
}

interface ApiOrder {
  id: string;
  sessionEnded?: boolean;
  reference: string;
  restaurantId: string;
  orderType: Order['orderType'];
  tableId: string | null;
  tableName: string | null;
  sessionId: string;
  customerId?: string | null;
  status: OrderStatus;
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
  kitchenTickets?: OrderTicket[];
  deliveryAddress?: string | null;
  deliveryLatitude?: number | null;
  deliveryLongitude?: number | null;
  deliveryPhone?: string | null;
  deliveryCustomerName?: string | null;
  deliveryNote?: string | null;
  floorVisitorName?: string | null;
  createdByName?: string | null;
  floorName?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
}

interface ApiPaymentItem {
  id: string;
  dishId: string;
  dishNameSnapshot: string;
  unitPrice: number;
  quantity: number;
}

export interface ApiPayment {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string | null;
  subtotal: number;
  serviceCharge: number;
  tax: number;
  discount: number;
  total: number;
  paidAmount: number;
  refundedAmount: number;
  paymentStatus: PaymentStatus;
  dueDate: string | null;
  method: PaymentMethod;
  currency: string;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
  customerName?: string | null;
  customerId?: string | null;
  fiscalYear?: string | null;
  invoiceNumber?: number | null;
  taxRate?: number;
  buyerName?: string | null;
  buyerPan?: string | null;
  items: ApiPaymentItem[];
  tenders: PaymentTender[];
  refunds: PaymentRefund[];
}

/* ── Mappers ───────────────────────────────────────────────────── */

function toStaff(profile: ApiAuthProfile): StaffMember {
  return {
    id: profile.memberId,
    restaurantId: profile.restaurantId,
    name: profile.name,
    email: profile.email,
    avatarUrl: profile.avatarUrl ?? null,
    role: profile.role,
    ...(profile.permissions && { permissions: profile.permissions }),
    branchId: profile.branchId,
    branches: profile.branches,
  };
}

function toRestaurant(api: ApiRestaurant): Restaurant {
  return {
    id: api.id,
    name: api.name,
    legalName: api.legalName?.trim() || api.name,
    slug: api.slug,
    tagline: api.tagline,
    description: api.description,
    coverImageUrl: api.coverImageUrl ?? '',
    logoUrl: api.logoUrl ?? '',
    currency: api.currency,
    timezone: api.timezone,
    // The staff profile endpoint does not carry rating aggregates.
    avgRating: null,
    ratingCount: 0,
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
    autoConsumeStock: api.autoConsumeStock ?? true,
    phone: api.phone ?? null,
    instagramUrl: api.instagramUrl ?? null,
    facebookUrl: api.facebookUrl ?? null,
    tiktokUrl: api.tiktokUrl ?? null,
    websiteUrl: api.websiteUrl ?? null,
    openingHours: api.openingHours ?? null,
    reservationsEnabled: api.reservationsEnabled ?? false,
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
    price: api.price,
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
    price: api.price,
    currency,
    isAvailable: api.isAvailable,
    autoConsumeStock: api.autoConsumeStock ?? null,
    isArchived: api.isArchived,
    isFeatured: api.isFeatured,
    kind: api.kind,
    components: api.components?.map((c) => ({ slot: c.slot, dishId: c.dishId, isAvailable: c.isAvailable, name: c.name, quantity: c.quantity, variantName: c.variantName, addOnNames: c.addOnNames })),
    sortOrder: api.sortOrder,
    spiceLevel: api.spiceLevel as Dish['spiceLevel'],
    dietaryType: api.dietaryType,
    station: api.station,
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

function toStaffMember(api: ApiStaffMember): StaffMember {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    name: api.name,
    email: api.email,
    phone: api.phone ?? null,
    avatarUrl: api.avatarUrl ?? null,
    role: api.role,
    branchIds: api.branchIds ?? [],
    customRoleId: api.customRoleId ?? null,
    customRoleName: api.customRoleName ?? null,
    grantedPermissions: api.grantedPermissions ?? [],
    revokedPermissions: api.revokedPermissions ?? [],
    ...(api.permissions && { permissions: api.permissions }),
    lastSignInAt: api.lastSignInAt ?? null,
    recentDeviceCount: api.recentDeviceCount ?? 0,
    likelyShared: api.likelyShared ?? false,
  };
}

function toTable(api: ApiDiningTable): DiningTable {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    name: api.name,
    qrToken: api.qrToken,
    capacity: api.capacity,
    currentSessionId: api.currentSessionId,
    currentSessionToken: api.currentSession?.anonymousSessionToken ?? null,
    isActive: api.isActive,
    sortOrder: api.sortOrder,
    createdAt: api.createdAt,
  };
}

function toAuditEntry(api: ApiAuditLog): AuditEntry {
  return {
    id: api.id,
    restaurantId: api.restaurantId,
    actorId: api.actorId,
    actorName: api.actorName,
    actorRole: api.actorRole,
    action: api.action,
    subject: api.subject,
    detail: api.detail,
    at: api.createdAt,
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
    sessionEnded: api.sessionEnded ?? false,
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
      createdAt: item.createdAt ?? null,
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
    tickets: api.kitchenTickets,
    deliveryAddress: api.deliveryAddress ?? null,
    deliveryLatitude: api.deliveryLatitude ?? null,
    deliveryLongitude: api.deliveryLongitude ?? null,
    deliveryPhone: api.deliveryPhone ?? null,
    deliveryCustomerName: api.deliveryCustomerName ?? null,
    deliveryNote: api.deliveryNote ?? null,
    floorVisitorName: api.floorVisitorName ?? null,
    floorName: api.floorName ?? null,
    customerName: api.customerName ?? null,
    customerPhone: api.customerPhone ?? null,
    createdByName: api.createdByName ?? null,
  };
}

export function toPayment(api: ApiPayment): Payment {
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
    paidAmount: api.paidAmount,
    refundedAmount: api.refundedAmount,
    paymentStatus: api.paymentStatus,
    dueDate: api.dueDate,
    customerId: api.customerId ?? null,
    tenders: api.tenders,
    refunds: api.refunds,
    method: api.method,
    currency: api.currency,
    createdAt: api.createdAt,
    createdBy: api.createdBy,
    createdByName: api.createdByName,
    customerName: api.customerName ?? null,
    fiscalYear: api.fiscalYear ?? null,
    invoiceNumber: api.invoiceNumber ?? null,
    taxRate: api.taxRate ?? 0,
    buyerName: api.buyerName ?? null,
    buyerPan: api.buyerPan ?? null,
    items: api.items.map((item) => ({
      id: item.id,
      dishId: item.dishId,
      dishNameSnapshot: item.dishNameSnapshot,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
    })),
  };
}

/* ── Auth ──────────────────────────────────────────────────────── */

/** A random id this browser keeps, so the owner can see one login signed in on many devices. Omitted when storage is blocked. */
function deviceId(): string | undefined {
  try {
    const key = 'feastox.deviceId';
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

export async function signIn(email: string, pin: string, branchId?: string): Promise<StaffMember> {
  const device = deviceId();
  const session = await apiRequest<ApiAuthSession>('/auth/staff/sign-in', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), pin: pin.trim(), ...(branchId && { branchId }), ...(device && { deviceId: device }) }),
  });
  storeToken(session.accessToken);
  return toStaff(session.profile);
}

export interface SignUpInput {
  restaurantName: string;
  legalName: string;
  slug: string;
  ownerName: string;
  email: string;
  phone: string;
  pin: string;
  /** Another restaurant's slug, from /get-started?ref= */
  referralCode?: string;
  /** The 6 digit code mailed by `sendSignUpCode`. */
  emailCode: string;
}

/** Mails a verification code to the address; sign-up refuses to create anything without it. */
export async function sendSignUpCode(email: string): Promise<void> {
  await apiRequest('/auth/signup/code', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
}

/** Creates the restaurant, its owner and the trial. The caller signs in afterwards with the same email and PIN. */
export async function signUp(input: SignUpInput): Promise<void> {
  await apiRequest('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      name: input.restaurantName.trim(),
      legalName: input.legalName.trim(),
      slug: input.slug,
      owner: { name: input.ownerName.trim(), email: input.email.trim(), phone: input.phone, pin: input.pin.trim() },
      emailCode: input.emailCode.trim(),
      ...(input.referralCode ? { referralCode: input.referralCode } : {}),
    }),
  });
}

/**
 * Moves this session to another branch the member may work in. The server re-reads access from
 * the database and mints a fresh token, so the old one stops carrying that branch's scope.
 */
export async function switchBranch(branchId: string): Promise<{ branchId: string; branches: BranchRef[] }> {
  const result = await apiRequest<{ accessToken: string; branchId: string; branches: BranchRef[] }>('/auth/staff/switch-branch', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ branchId }),
  });
  storeToken(result.accessToken);
  return { branchId: result.branchId, branches: result.branches };
}

/**
 * The branches this person may work in, read fresh. The list captured at sign-in goes stale the moment
 * an owner adds, renames or disables a branch, and the switcher is built from it.
 */
export async function fetchBranchAccess(): Promise<{ branchId: string; branches: BranchRef[] }> {
  const profile = await apiRequest<ApiAuthProfile>('/auth/me', { headers: authHeaders() });
  return { branchId: profile.branchId, branches: profile.branches };
}

/** The signed-in person's own details. Phone is only on this read, not on the sign-in snapshot. */
export async function fetchOwnProfile(): Promise<{ name: string; email: string; phone: string | null; avatarUrl: string | null; hasApprovalPin: boolean; dayCloseEmail: boolean }> {
  const profile = await apiRequest<ApiAuthProfile>('/auth/me', { headers: authHeaders() });
  return { name: profile.name, email: profile.email, phone: profile.phone ?? null, avatarUrl: profile.avatarUrl ?? null, hasApprovalPin: profile.hasApprovalPin ?? false, dayCloseEmail: profile.dayCloseEmail ?? true };
}

export function updateOwnProfile(patch: { name?: string; phone?: string | null; avatarUrl?: string | null; dayCloseEmail?: boolean }): Promise<{ name: string; phone: string | null; avatarUrl: string | null; dayCloseEmail?: boolean }> {
  return apiRequest('/auth/me', { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });
}

/** The PIN a manager or owner approves discounts and changed bills with: a second one, so the sign-in PIN is never typed at a till. */
export async function setApprovalPin(currentPin: string, approvalPin: string): Promise<void> {
  await apiRequest('/auth/me/approval-pin', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ currentPin, approvalPin }) });
}

export async function changeOwnPin(currentPin: string, newPin: string): Promise<void> {
  await apiRequest('/auth/me/pin', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ currentPin, newPin }) });
}

/* ── Branches ──────────────────────────────────────────────────── */

export interface BranchDraft {
  name: string;
  address: string;
  phone: string;
  latitude?: number | null;
  longitude?: number | null;
  timezone: string;
  /** Ratios, or null to inherit the restaurant's. */
  serviceChargeRate: number | null;
  taxRate: number | null;
  /** Minor units, or null to inherit. */
  deliveryFeeAmount: number | null;
  /** `null` follows the restaurant. */
  autoConsumeStock?: boolean | null;
  ackStations?: KitchenStation[];
  /** On create only: start this branch's menu as a copy of another branch's. Without it the menu starts empty. */
  copyMenuFrom?: string;
}

function toBranch(api: ApiBranch): Branch {
  return { ...api };
}

function branchBody(draft: Partial<BranchDraft>): Record<string, unknown> {
  return {
    ...(draft.name !== undefined && { name: draft.name.trim() }),
    ...(draft.address !== undefined && { address: draft.address.trim() }),
    ...(draft.phone !== undefined && { phone: draft.phone.trim() || null }),
    ...(draft.latitude !== undefined && { latitude: draft.latitude }),
    ...(draft.longitude !== undefined && { longitude: draft.longitude }),
    ...(draft.timezone !== undefined && { timezone: draft.timezone.trim() }),
    ...(draft.serviceChargeRate !== undefined && { serviceChargeRate: draft.serviceChargeRate }),
    ...(draft.taxRate !== undefined && { taxRate: draft.taxRate }),
    ...(draft.deliveryFeeAmount !== undefined && { deliveryFeeAmount: draft.deliveryFeeAmount }),
    ...(draft.autoConsumeStock !== undefined && { autoConsumeStock: draft.autoConsumeStock }),
    ...(draft.ackStations !== undefined && { ackStations: draft.ackStations }),
    ...(draft.copyMenuFrom && { copyMenuFrom: draft.copyMenuFrom }),
  };
}

export async function listBranches(): Promise<Branch[]> {
  const page = await apiRequest<Paginated<ApiBranch>>('/restaurant/branches?limit=0', { headers: authHeaders() });
  return page.rows.map(toBranch);
}

/** One branch with its weekly schedule. */
export async function fetchBranch(id: string): Promise<Branch> {
  return toBranch(await apiRequest<ApiBranch>(`/restaurant/branches/${id}`, { headers: authHeaders() }));
}

export async function createBranch(draft: BranchDraft): Promise<Branch> {
  return toBranch(
    await apiRequest<ApiBranch>('/restaurant/branches', { method: 'POST', headers: authHeaders(), body: JSON.stringify(branchBody(draft)) }),
  );
}

export async function updateBranch(id: string, patch: Partial<BranchDraft> & { isActive?: boolean }): Promise<Branch> {
  const { isActive, ...rest } = patch;
  return toBranch(
    await apiRequest<ApiBranch>(`/restaurant/branches/${id}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ ...branchBody(rest), ...(isActive !== undefined && { isActive }) }),
    }),
  );
}

/** Replaces the whole weekly schedule. An empty list means "always open". */
export async function setBranchHours(id: string, hours: BranchHours[]): Promise<BranchHours[]> {
  return apiRequest<BranchHours[]>(`/restaurant/branches/${id}/hours`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({ hours }),
  });
}

/* ── Branch menus ──────────────────────────────────────────────── */

/** What a copy moved across, for the confirmation message. */
export interface MenuCopyResult {
  categories: number;
  dishes: number;
  variants: number;
  addOns: number;
}

/**
 * Starts a branch's menu as a copy of another's. Only into an empty menu, and a one-off: the two menus are
 * independent afterwards, so a later change at one never reaches the other.
 */
export async function copyBranchMenu(toBranchId: string, fromBranchId: string): Promise<MenuCopyResult> {
  return apiRequest<MenuCopyResult>(`/restaurant/branches/${toBranchId}/copy-menu`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ fromBranchId }),
  });
}

/* ── Staff ─────────────────────────────────────────────────────── */

export async function listStaff(): Promise<StaffMember[]> {
  const page = await apiRequest<Paginated<ApiStaffMember>>('/restaurant/staff?limit=0', {
    headers: authHeaders(),
  });
  return page.rows.filter((row) => row.isActive).map(toStaffMember);
}

export async function createStaffMember(draft: StaffDraft): Promise<StaffMember> {
  const member = await apiRequest<ApiStaffMember>('/restaurant/staff', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      name: draft.name.trim(),
      email: draft.email.trim(),
      pin: draft.pin.trim(),
      role: draft.role,
      ...(draft.phone && { phone: draft.phone }),
      ...(draft.avatarUrl && { avatarUrl: draft.avatarUrl }),
      // An owner reaches every branch; anyone else is pinned. Omitted, the server uses the creator's branch.
      ...(draft.role !== 'OWNER' && draft.branchIds?.length && { branchIds: draft.branchIds }),
    }),
  });
  return toStaffMember(member);
}

/**
 * Changes someone else's name, phone or photo, and/or their branches, in one call. Details live on the person's
 * account, so the server refuses them for anybody who also works at another restaurant. `null` clears a field.
 */
export async function updateStaffDetails(
  id: string,
  patch: {
    name?: string;
    phone?: string | null;
    avatarUrl?: string | null;
    role?: StaffRole;
    isActive?: boolean;
    branchIds?: string[];
    /** null puts them back on their base role. */
    customRoleId?: string | null;
    /** Replace the whole list. Revoke beats grant. */
    grantedPermissions?: Permission[];
    revokedPermissions?: Permission[];
  },
): Promise<StaffMember> {
  return toStaffMember(await apiRequest<ApiStaffMember>(`/restaurant/staff/${id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) }));
}

export async function listCustomRoles(): Promise<CustomRole[]> {
  return apiRequest<CustomRole[]>('/restaurant/roles', { headers: authHeaders() });
}

export async function createCustomRole(draft: { name: string; permissions: Permission[] }): Promise<CustomRole> {
  return apiRequest<CustomRole>('/restaurant/roles', { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });
}

export async function updateCustomRole(id: string, patch: { name?: string; permissions?: Permission[] }): Promise<CustomRole> {
  return apiRequest<CustomRole>(`/restaurant/roles/${id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });
}

/** Everyone holding it drops back to their base role. */
export async function deleteCustomRole(id: string): Promise<void> {
  await apiRequest<null>(`/restaurant/roles/${id}`, { method: 'DELETE', headers: authHeaders() });
}

/** Sends an order's kitchen tickets to the printers again. Resolves to how many print jobs were queued. */
export async function reprintKitchenTickets(orderId: string): Promise<{ jobs: number }> {
  return apiRequest<{ jobs: number }>(`/restaurant/orders/${orderId}/reprint-ticket`, { method: 'POST', headers: authHeaders() });
}

/** Puts an order's failed kitchen slips back in the print queue. Resolves to how many tickets were requeued. */
export async function retryFailedPrints(orderId: string): Promise<{ jobs: number; held: number }> {
  return apiRequest<{ jobs: number; held: number }>(`/restaurant/orders/${orderId}/retry-failed-prints`, { method: 'POST', headers: authHeaders() });
}

/** Takes somebody off the team. Their history stays; they can no longer sign in to this restaurant. */
export const removeStaffMember = (id: string) => updateStaffDetails(id, { isActive: false });

/** A signed slip for uploading a profile photo: open to any signed-in member, unlike the menu and branding ones. */
export async function getAvatarSignature(): Promise<UploadSignature> {
  return apiRequest<UploadSignature>('/restaurant/uploads/avatar-signature', { method: 'POST', headers: authHeaders() });
}

/** Replaces which branches a manager/staff member works at. */
export async function updateStaffBranches(id: string, branchIds: string[]): Promise<StaffMember> {
  return toStaffMember(
    await apiRequest<ApiStaffMember>(`/restaurant/staff/${id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ branchIds }) }),
  );
}

/* ── Menu ──────────────────────────────────────────────────────── */

const CATEGORY_ERROR = 'That category no longer exists.';
const DISH_ERROR = 'That dish is not on the menu.';

async function fetchCategories(): Promise<MenuCategory[]> {
  const page = await apiRequest<Paginated<ApiCategory>>('/restaurant/categories?limit=0', {
    headers: authHeaders(),
  });
  return page.rows.map(toCategory).sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Archived dishes included — unlike the diner menu, the dashboard needs to see them too. */
async function fetchDishes(): Promise<ApiDish[]> {
  const page = await apiRequest<Paginated<ApiDish>>('/restaurant/dishes?limit=0', {
    headers: authHeaders(),
  });
  return page.rows;
}

/** Archived add-ons included, same reason as `fetchDishes`. */
async function fetchAddOns(): Promise<ApiAddOn[]> {
  const page = await apiRequest<Paginated<ApiAddOn>>('/restaurant/add-ons?limit=0', {
    headers: authHeaders(),
  });
  return page.rows;
}

/** Just the restaurant — what the dashboard frame needs on pages that never touch the menu. */
export async function adminRestaurant(): Promise<Restaurant> {
  return toRestaurant(await apiRequest<ApiRestaurant>('/restaurant/profile', { headers: authHeaders() }));
}

export async function adminMenu(): Promise<Menu> {
  const [restaurant, categories, dishes, addOns, offers] = await Promise.all([
    apiRequest<ApiRestaurant>('/restaurant/profile', { headers: authHeaders() }),
    fetchCategories(),
    fetchDishes(),
    fetchAddOns(),
    // What the till charges is the offer price, so the menu is read with the running offers applied. A failed read (a lapsed
    // plan refuses it) just means list prices, never a dashboard that won't open.
    apiRequest<LiveOffers>('/restaurant/offers/live', { headers: authHeaders() }).catch((): LiveOffers => ({ rules: [], changeAt: null })),
  ]);
  const mapped = toRestaurant(restaurant);
  return {
    restaurant: mapped,
    categories,
    // The dish editor works from `listPrice` (see `atListPrice`), so an offer's price is never saved as the dish's price.
    dishes: applyLiveOffers(
      dishes.map((dish) => toDish(dish, mapped.currency)),
      offers.rules,
    ).sort((a, b) => a.sortOrder - b.sortOrder),
    addOns: addOns.map((addOn) => toAddOn(addOn, mapped.currency)).sort((a, b) => a.sortOrder - b.sortOrder),
    offersChangeAt: offers.changeAt,
  };
}

export async function updateSettings(patch: SettingsPatch): Promise<Restaurant> {
  const restaurant = await apiRequest<ApiRestaurant>('/restaurant/profile', {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  return toRestaurant(restaurant);
}

/* ── Reservations ──────────────────────────────────────────────── */

interface ApiReservation {
  id: string;
  name: string;
  phone: string;
  partySize: number;
  startsAt: string;
  note?: string | null;
  status: ReservationStatus;
  createdAt: string;
}

function toReservation(api: ApiReservation): Reservation {
  return { ...api, note: api.note ?? null };
}

/** Upcoming requests in the window, every status unless one is named. Times are ISO. */
export async function listReservations(filter: { status?: ReservationStatus; from?: string; to?: string } = {}): Promise<Reservation[]> {
  const query = new URLSearchParams({ limit: '200' });
  if (filter.status) query.set('status', filter.status);
  if (filter.from) query.set('from', filter.from);
  if (filter.to) query.set('to', filter.to);
  const page = await apiRequest<Paginated<ApiReservation>>(`/reservations?${query}`, { headers: authHeaders() });
  return page.rows.map(toReservation);
}

export async function setReservationStatus(id: string, status: Exclude<ReservationStatus, 'PENDING'>): Promise<Reservation> {
  const row = await apiRequest<ApiReservation>(`/reservations/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ status }),
  });
  return toReservation(row);
}

/** A signed, time-boxed permission slip for the UI to upload straight to Cloudinary — no file ever touches our server. */
export async function getUploadSignature(target: UploadTarget): Promise<UploadSignature> {
  return apiRequest<UploadSignature>('/restaurant/uploads/signature', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ target }),
  });
}

export async function createCategory(name: string, emoji: string): Promise<MenuCategory> {
  // The backend defaults a bare sortOrder to 0, which would land a new category
  // at the front rather than the end — computed and sent explicitly instead.
  const existing = await fetchCategories();
  const sortOrder = Math.max(-1, ...existing.map((c) => c.sortOrder)) + 1;

  const category = await apiRequest<ApiCategory>('/restaurant/categories', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name: name.trim(), emoji: emoji.trim() || '🍽️', sortOrder }),
  });
  return toCategory(category);
}

export async function renameCategory(categoryId: string, name: string, emoji: string): Promise<MenuCategory> {
  const category = await apiRequest<ApiCategory>(`/restaurant/categories/${encodeURIComponent(categoryId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ name: name.trim(), ...(emoji.trim() ? { emoji: emoji.trim() } : null) }),
  });
  return toCategory(category);
}

export async function deleteCategory(categoryId: string): Promise<void> {
  await apiRequest<null>(`/restaurant/categories/${encodeURIComponent(categoryId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}

/** Moves a category to where `overId` sits, shifting the ones between. */
export async function moveCategory(categoryId: string, overId: string): Promise<void> {
  const ordered = await fetchCategories();
  const from = ordered.findIndex((c) => c.id === categoryId);
  const to = ordered.findIndex((c) => c.id === overId);
  if (from < 0 || to < 0) throw new ApiError(404, CATEGORY_ERROR);
  if (from === to) return;

  ordered.splice(to, 0, ...ordered.splice(from, 1));
  await apiRequest<ApiCategory[]>('/restaurant/categories/reorder', {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ items: ordered.map((c, i) => ({ id: c.id, sortOrder: i })) }),
  });
}

/* ── Dishes ────────────────────────────────────────────────────── */

function dishBody(draft: Partial<DishDraft>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (draft.categoryId) body.categoryId = draft.categoryId; // empty = no category; the backend files a new dish under "Uncategorized"
  if (draft.name !== undefined) body.name = draft.name.trim();
  if (draft.description !== undefined) body.description = draft.description.trim();
  if (draft.imageUrl !== undefined) body.imageUrl = draft.imageUrl;
  if (draft.price !== undefined) body.price = draft.price;
  if (draft.dietaryType !== undefined) body.dietaryType = draft.dietaryType;
  if (draft.station !== undefined) body.station = draft.station;
  if (draft.spiceLevel !== undefined) body.spiceLevel = draft.spiceLevel;
  if (draft.isAvailable !== undefined) body.isAvailable = draft.isAvailable;
  if (draft.isFeatured !== undefined) body.isFeatured = draft.isFeatured;
  if (draft.autoConsumeStock !== undefined) body.autoConsumeStock = draft.autoConsumeStock;
  return body;
}

export async function createDish(draft: DishDraft): Promise<{ id: string }> {
  // Without an explicit sortOrder every dish is 0 and the list falls back to A-Z; append to the category instead.
  const siblings = (await fetchDishes()).filter((d) => d.categoryId === draft.categoryId);
  const sortOrder = Math.max(-1, ...siblings.map((d) => d.sortOrder)) + 1;
  const created = await apiRequest<ApiDish>('/restaurant/dishes', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ ...dishBody(draft), sortOrder }),
  });
  return { id: created.id };
}

export async function updateDish(dishId: string, patch: Partial<DishDraft>): Promise<void> {
  await apiRequest<ApiDish>(`/restaurant/dishes/${encodeURIComponent(dishId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(dishBody(patch)),
  });
}

export async function setDishArchived(dishId: string, archived: boolean): Promise<void> {
  await apiRequest<ApiDish>(`/restaurant/dishes/${encodeURIComponent(dishId)}/${archived ? 'archive' : 'restore'}`, {
    method: 'POST',
    headers: authHeaders(),
  });
}

/** Moves a dish to where `overId` sits within its own category, mirroring the mock's rule. */
export async function moveDish(dishId: string, overId: string): Promise<void> {
  const dishes = await fetchDishes();
  const dish = dishes.find((d) => d.id === dishId);
  if (!dish) throw new ApiError(404, DISH_ERROR);

  const siblings = dishes
    .filter((d) => d.categoryId === dish.categoryId && !d.isArchived)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const from = siblings.findIndex((d) => d.id === dishId);
  const to = siblings.findIndex((d) => d.id === overId);
  if (to < 0) throw new ApiError(404, DISH_ERROR);
  if (from === to) return;

  // Renumber the whole category: legacy dishes share sortOrder 0, so swapping two values would be a no-op.
  siblings.splice(to, 0, ...siblings.splice(from, 1));
  await apiRequest<ApiDish[]>('/restaurant/dishes/reorder', {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ items: siblings.map((d, i) => ({ id: d.id, sortOrder: i })) }),
  });
}

/* ── Add-ons ───────────────────────────────────────────────────── */

function addOnBody(draft: Partial<AddOnDraft>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (draft.name !== undefined) body.name = draft.name.trim();
  if (draft.price !== undefined) body.price = draft.price;
  if (draft.isAvailable !== undefined) body.isAvailable = draft.isAvailable;
  return body;
}

export async function createAddOn(draft: AddOnDraft): Promise<void> {
  await apiRequest<ApiAddOn>('/restaurant/add-ons', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(addOnBody(draft)),
  });
}

export async function updateAddOn(addOnId: string, patch: Partial<AddOnDraft>): Promise<void> {
  await apiRequest<ApiAddOn>(`/restaurant/add-ons/${encodeURIComponent(addOnId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(addOnBody(patch)),
  });
}

export async function setAddOnArchived(addOnId: string, archived: boolean): Promise<void> {
  await apiRequest<ApiAddOn>(`/restaurant/add-ons/${encodeURIComponent(addOnId)}/${archived ? 'archive' : 'restore'}`, {
    method: 'POST',
    headers: authHeaders(),
  });
}

export async function setDishAddOns(dishId: string, addOnIds: string[]): Promise<void> {
  await apiRequest<ApiDish>(`/restaurant/dishes/${encodeURIComponent(dishId)}/add-ons`, {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({ addOnIds }),
  });
}

/* ── Dish variants ─────────────────────────────────────────────── */

function dishVariantBody(draft: Partial<DishVariantDraft>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (draft.name !== undefined) body.name = draft.name.trim();
  if (draft.price !== undefined) body.price = draft.price;
  if (draft.isAvailable !== undefined) body.isAvailable = draft.isAvailable;
  if (draft.dietaryType !== undefined) body.dietaryType = draft.dietaryType;
  if (draft.spiceLevel !== undefined) body.spiceLevel = draft.spiceLevel;
  return body;
}

export async function createDishVariant(dishId: string, draft: DishVariantDraft): Promise<void> {
  await apiRequest<ApiDishVariant>(`/restaurant/dishes/${encodeURIComponent(dishId)}/variants`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(dishVariantBody(draft)),
  });
}

export async function updateDishVariant(dishId: string, variantId: string, patch: Partial<DishVariantDraft>): Promise<void> {
  await apiRequest<ApiDishVariant>(
    `/restaurant/dishes/${encodeURIComponent(dishId)}/variants/${encodeURIComponent(variantId)}`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(dishVariantBody(patch)),
    },
  );
}

export async function setDishVariantArchived(dishId: string, variantId: string, archived: boolean): Promise<void> {
  await apiRequest<ApiDishVariant>(
    `/restaurant/dishes/${encodeURIComponent(dishId)}/variants/${encodeURIComponent(variantId)}/${archived ? 'archive' : 'restore'}`,
    { method: 'POST', headers: authHeaders() },
  );
}

/* ── Tables ────────────────────────────────────────────────────── */

export async function listTables(): Promise<DiningTable[]> {
  const page = await apiRequest<Paginated<ApiDiningTable>>('/restaurant/tables?limit=0', {
    headers: authHeaders(),
  });
  return page.rows.map(toTable).sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function createTable(name: string, capacity: number): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>('/restaurant/tables', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name: name.trim(), capacity }),
  });
  return toTable(table);
}

export async function updateTable(tableId: string, patch: { name?: string; capacity?: number }): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(tableId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  return toTable(table);
}

export async function setTableActive(tableId: string, active: boolean): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(tableId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ isActive: active }),
  });
  return toTable(table);
}

export async function regenerateQr(tableId: string): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(tableId)}/qr`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return toTable(table);
}

/** Seats a table on the diner's behalf — the same visit a QR scan would have opened. */
export async function startTableSession(tableId: string): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(tableId)}/start-session`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return toTable(table);
}

/** Clears the table's active visit so the next QR scan starts a fresh one. */
export async function endTableSession(tableId: string): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(tableId)}/end-session`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return toTable(table);
}

/** Moves a table's visit onto another table; if that one already has a visit, the two bills become one. */
export async function mergeTableSession(sourceTableId: string, targetTableId: string): Promise<DiningTable> {
  const table = await apiRequest<ApiDiningTable>(`/restaurant/tables/${encodeURIComponent(sourceTableId)}/merge-session`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ targetTableId }),
  });
  return toTable(table);
}

/** Moves a single order line (or part of a PENDING line) to another table. */
export async function moveOrderItem(
  orderId: string,
  itemId: string,
  targetTableId: string,
  quantity?: number,
): Promise<{ sourceOrder: Order; targetOrder: Order; targetTable: DiningTable }> {
  const res = await apiRequest<{ sourceOrder: ApiOrder; targetOrder: ApiOrder; targetTable: ApiDiningTable }>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/move`,
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ targetTableId, ...(quantity !== undefined && { quantity }) }),
    },
  );
  return {
    sourceOrder: toOrder(res.sourceOrder),
    targetOrder: toOrder(res.targetOrder),
    targetTable: toTable(res.targetTable),
  };
}

/* ── Floors ────────────────────────────────────────────────────── */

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

export async function listFloors(): Promise<Floor[]> {
  const page = await apiRequest<Paginated<ApiFloor>>('/restaurant/floors?limit=0', {
    headers: authHeaders(),
  });
  return page.rows.map(toFloor).sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function createFloor(name: string): Promise<Floor> {
  const floor = await apiRequest<ApiFloor>('/restaurant/floors', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ name: name.trim() }),
  });
  return toFloor(floor);
}

export async function updateFloor(floorId: string, patch: { name?: string }): Promise<Floor> {
  const floor = await apiRequest<ApiFloor>(`/restaurant/floors/${encodeURIComponent(floorId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  return toFloor(floor);
}

export async function setFloorActive(floorId: string, active: boolean): Promise<Floor> {
  const floor = await apiRequest<ApiFloor>(`/restaurant/floors/${encodeURIComponent(floorId)}`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ isActive: active }),
  });
  return toFloor(floor);
}

export async function regenerateFloorQr(floorId: string): Promise<Floor> {
  const floor = await apiRequest<ApiFloor>(`/restaurant/floors/${encodeURIComponent(floorId)}/qr`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return toFloor(floor);
}

/* ── Orders ────────────────────────────────────────────────────── */

/**
 * The pass reads a slice of orders by status rather than the whole history —
 * `allOrders` (still `admin.ts`, reporting only) is the one that needs every order there has ever been.
 */
const QUEUE_LIMIT = 100;
const OPEN_STATUSES = STATUS_ORDER.filter((s) => s !== 'COMPLETED');

export async function listOrdersByStatus(statuses: OrderStatus[]): Promise<Order[]> {
  const query = new URLSearchParams([['limit', String(QUEUE_LIMIT)], ...statuses.map((s) => ['status', s])]);
  const page = await apiRequest<Paginated<ApiOrder>>(`/restaurant/orders?${query}`, {
    headers: authHeaders(),
  });
  return page.rows.map(toOrder);
}

const HISTORY_PAGE = 500;
const HISTORY_MAX_PAGES = 20;

/**
 * Every order placed since `from`, for the CSV export only (the Analytics page reads `fetchAnalyticsReport`). The
 * list endpoint filters by `from` and pages, so this walks the pages. ponytail: capped at 10,000 orders — past that the figures undercount; a server-side
 * aggregate endpoint is the upgrade.
 */
export async function listOrdersSince(from: Date): Promise<Order[]> {
  const rows: Order[] = [];
  for (let page = 0; page < HISTORY_MAX_PAGES; page++) {
    const query = new URLSearchParams({ from: from.toISOString(), limit: String(HISTORY_PAGE), offset: String(page * HISTORY_PAGE) });
    const batch = await apiRequest<Paginated<ApiOrder>>(`/restaurant/orders?${query}`, { headers: authHeaders() });
    rows.push(...batch.rows.map(toOrder));
    if (batch.rows.length < HISTORY_PAGE) break;
  }
  return rows;
}

/** One page of a customer's orders, newest first — their order history. */
export async function listOrdersByCustomer(customerId: string, offset: number, limit: number): Promise<Paginated<Order>> {
  const query = new URLSearchParams({ customerId, offset: String(offset), limit: String(limit) });
  const page = await apiRequest<Paginated<ApiOrder>>(`/restaurant/orders?${query}`, { headers: authHeaders() });
  return { rows: page.rows.map(toOrder), count: page.count };
}

/** What the dashboard keeps live: everything still in play, so completed and cancelled orders are not loaded up front. */
export function listQueue(): Promise<Order[]> {
  return listOrdersByStatus(OPEN_STATUSES);
}

/** One order by id — the order page opens on a link, so it cannot rely on the queue holding it. */
export async function fetchOrder(orderId: string): Promise<Order> {
  return toOrder(await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}`, { headers: authHeaders() }));
}

/** Every order a table's current visit has placed, settled or not — what the payment sheet bills against. */
export async function fetchOrdersBySession(sessionId: string): Promise<Order[]> {
  const orders = await apiRequest<ApiOrder[]>(`/restaurant/orders/session/${encodeURIComponent(sessionId)}`, {
    headers: authHeaders(),
  });
  return orders.map(toOrder);
}

export interface StaffOrderInput {
  type: 'TABLE' | 'FLOOR' | 'DELIVERY' | 'PICKUP' | 'QUICK';
  tableId?: string;
  floorId?: string;
  lines: { dishId: string; quantity: number; variantId?: string; addOnIds: string[]; comboChoices?: { slot: number; dishId: string }[]; note?: string; upsellSource?: 'waiter_chip' }[];
  customer?: { phone: string; name: string };
  /** Floor only — the cabin/room/spot to bring it to. */
  floorVisitorName?: string;
  deliveryAddress?: string;
  deliveryNote?: string;
}

/** What this branch's diners order together (`dishId -> dishIds`, strongest first). A failure just means no suggestions. */
export async function fetchPairings(): Promise<Record<string, string[]>> {
  return apiRequest<Record<string, string[]>>('/restaurant/menu/pairings', { headers: authHeaders() }).catch(() => ({}));
}

/** Staff placing an order at the till. A free table is seated on the way; the order goes straight to the kitchen. */
export async function createStaffOrder(input: StaffOrderInput, idempotencyKey: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>('/restaurant/orders', {
    method: 'POST',
    headers: { ...authHeaders(), 'idempotency-key': idempotencyKey },
    body: JSON.stringify(input),
  });
  return toOrder(order);
}

/** Always lands on the table's most recent order, whatever its status — a correction after settling works the same as one mid-service. */
export async function addOrderItem(tableId: string, dishId: string, options: ItemOptions = {}): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/table/${encodeURIComponent(tableId)}/items`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ dishId, variantId: options.variantId ?? undefined, addOnIds: options.addOnIds ?? [], comboChoices: options.comboChoices, customerId: options.customerId, note: options.note || undefined }),
  });
  return toOrder(order);
}

/** Dishes onto a table's open order (opening it if needed), all in one send so the kitchen gets one KOT. */
export async function addItemsToTable(tableId: string, lines: { dishId: string; quantity: number; options: ItemOptions }[]): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/table/${encodeURIComponent(tableId)}/items/batch`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      lines: lines.map(({ dishId, quantity, options }) => ({
        dishId,
        quantity,
        variantId: options.variantId ?? undefined,
        addOnIds: options.addOnIds ?? [],
        comboChoices: options.comboChoices,
        customerId: options.customerId,
        note: options.note || undefined,
      })),
    }),
  });
  return toOrder(order);
}

/** Pickup and delivery orders have no table, so dishes go onto the order itself, all in one send (one KOT). */
export async function addItemsToOrder(
  orderId: string,
  lines: { dishId: string; quantity: number; options: ItemOptions }[],
): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/items`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      lines: lines.map(({ dishId, quantity, options }) => ({
        dishId,
        quantity,
        variantId: options.variantId ?? undefined,
        addOnIds: options.addOnIds ?? [],
        comboChoices: options.comboChoices,
        note: options.note || undefined,
      })),
    }),
  });
  return toOrder(order);
}

export async function removeOrderItem(orderId: string, itemId: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE', headers: authHeaders() },
  );
  return toOrder(order);
}

export async function settleTable(tableId: string): Promise<Order[]> {
  const orders = await apiRequest<ApiOrder[]>(`/restaurant/orders/table/${encodeURIComponent(tableId)}/settle`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return orders.map(toOrder);
}

/** Retry keys for bills not yet confirmed, by what the bill is — see `completePayment`. */
const pendingBillKeys = new Map<string, string>();

/**
 * The till. Snapshots what's still open on this table into a payment record
 * and closes those orders out — optionally ending the visit in the same
 * motion, which also cancels anything on the session that never made it into
 * this charge.
 *
 * `orderId` scopes the charge to one floor order's own bill (§16b) instead of the whole
 * session's tab — only that order is marked paid, and `endSession` is ignored server-side
 * when it's set (see the backend's `CompletePaymentUsecase`).
 */
export interface TenderInput {
  method: PaymentMethod;
  paymentMethodConfigId?: string;
  accountId?: string;
  amount: number;
}

export async function completePayment(
  sessionId: string,
  items: BillLine[],
  method: PaymentMethod,
  discount: number,
  endSession: boolean,
  orderId?: string,
  redeemPoints?: number,
  /** Omitted keeps whoever the orders were placed under; an id picks another customer; null takes the bill off its customer. */
  customerId?: string | null,
  /** Leaves the bill unpaid as a receivable on the customer — needs one. No method is sent, so nothing is collected. */
  credit = false,
  /** With `credit`: money taken now by `method`, the rest left owed. Held to the bill's total server-side. */
  paidNow = 0,
  /** With `credit`: days until the rest is due. Omitted, the bill counts as due the day it was made. */
  dueInDays?: number,
  /** A split-by-item share (manager only): sent instead of `items`. */
  split?: SplitLine[],
  /** Tells two identical shares apart (same lines, same method) so a retry of one never answers for the other. */
  shareId?: string,
  /** The configured payment method the guest chose. The server routes the money by it, and `method` stays for the daybook. */
  paymentMethodConfigId?: string,
  /** Override destination account when the chosen method allows it. */
  accountId?: string,
  /** Split tenders across multiple payment methods. When set, replaces single-method settlement. */
  tenders?: TenderInput[],
): Promise<Payment> {
  // One key per distinct bill, kept until it lands: a retry after a dropped response (or a double-tap) sends the same key and
  // gets the first bill back, where a fresh key per call would bill again.
  const fingerprint = JSON.stringify([sessionId, orderId, items, credit ? 'CREDIT' : method, paymentMethodConfigId, accountId, paidNow, discount, endSession, redeemPoints, customerId, split, shareId, tenders]);
  const idempotencyKey = pendingBillKeys.get(fingerprint) ?? randomId();
  pendingBillKeys.set(fingerprint, idempotencyKey);
  const payment = await apiRequest<ApiPayment>('/restaurant/payments', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      sessionId,
      orderId,
      items: split ? undefined : items,
      split,
      method: credit || tenders?.length ? undefined : method,
      paymentMethodConfigId: credit || tenders?.length ? undefined : paymentMethodConfigId,
      accountId: credit || tenders?.length ? undefined : accountId,
      credit: credit || undefined,
      dueDate: credit && dueInDays ? new Date(Date.now() + dueInDays * 86_400_000).toISOString() : undefined,
      tenders: tenders?.length
        ? tenders
        : credit && paidNow > 0
          ? [{ method, paymentMethodConfigId, accountId, amount: paidNow }]
          : undefined,
      discount,
      endSession,
      redeemPoints: redeemPoints || undefined,
      customerId,
      idempotencyKey,
      approval: takeApproval() ?? undefined,
      ...currentBuyer(),
    }),
  });
  pendingBillKeys.delete(fingerprint);
  lastSettled = toPayment(payment);
  return lastSettled;
}

let lastSettled: Payment | null = null;
/**
 * The bill this till just settled, so the "Payment successful" screen can print its invoice number without every caller
 * of the payment sheet handing the payment back. One cashier settles one bill at a time in a browser, so one slot is enough.
 */
export const lastSettledPayment = (): Payment | null => lastSettled;

export interface RegisterRow {
  number: string;
  against: string | null;
  issuedAt: string;
  buyerName: string | null;
  buyerPan: string | null;
  total: number;
  exempt: number;
  taxable: number;
  vat: number;
}

/** A fiscal year's invoices and credit notes, restaurant-wide, for the books. Omit the year for the current one. */
export function fetchPaymentRegister(fiscalYear?: string): Promise<{ sales: RegisterRow[]; returns: RegisterRow[] }> {
  const query = fiscalYear ? `?fiscalYear=${encodeURIComponent(fiscalYear)}` : '';
  return apiRequest(`/restaurant/payments/register${query}`, { headers: authHeaders() });
}

/** Logs a print of an invoice and returns how many there have been; the first is the original, later ones read "Copy of Original". */
export async function recordPrint(paymentId: string): Promise<number> {
  const { printCount } = await apiRequest<{ printCount: number }>(`/restaurant/payments/${encodeURIComponent(paymentId)}/prints`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return printCount;
}

export interface PaymentApprover {
  memberId: string;
  name: string;
  role: StaffRole;
  avatarUrl: string | null;
}

/** Who a cashier can ask to approve a discount or a changed bill: managers and owners who work at this branch. */
export function fetchPaymentApprovers(): Promise<PaymentApprover[]> {
  return apiRequest<PaymentApprover[]>('/restaurant/payments/approvers', { headers: authHeaders() });
}

/** What a table's split bills already cover, per order line. */
export function fetchBilledItems(sessionId: string): Promise<BilledItem[]> {
  return apiRequest<BilledItem[]>(`/restaurant/payments/billed?sessionId=${encodeURIComponent(sessionId)}`, { headers: authHeaders() });
}

/** One page of payments, most recent first — what the Payments screen lists, 20 at a time as it scrolls. */
export async function listPayments(
  offset = 0,
  limit = 20,
  query: { tableId?: string; from?: string; to?: string; paymentStatus?: PaymentStatus; method?: PaymentMethod; customerId?: string; sessionId?: string } = {},
): Promise<{ rows: Payment[]; count: number }> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });
  if (query.tableId) params.set('tableId', query.tableId);
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  if (query.paymentStatus) params.set('paymentStatus', query.paymentStatus);
  if (query.method) params.set('method', query.method);
  if (query.customerId) params.set('customerId', query.customerId);
  if (query.sessionId) params.set('sessionId', query.sessionId);
  const page = await apiRequest<Paginated<ApiPayment>>(`/restaurant/payments?${params.toString()}`, {
    headers: authHeaders(),
  });
  return { rows: page.rows.map(toPayment), count: page.count };
}

export async function getPayment(paymentId: string): Promise<Payment> {
  const payment = await apiRequest<ApiPayment>(`/restaurant/payments/${encodeURIComponent(paymentId)}`, {
    headers: authHeaders(),
  });
  return toPayment(payment);
}

/** The one remaining whole-order transition: accept. Everything after that follows the items. */
export async function acceptOrder(orderId: string, expected: 'PENDING'): Promise<Order> {
  if (expected !== 'PENDING') throw new ApiError(409, 'This order has already been accepted.');

  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ status: 'ACCEPTED' }),
  });
  return toOrder(order);
}

/** Adds, replaces or (`null`) clears an open order's customer. At a table the server moves the whole visit, so other cards follow by push. */
export async function setOrderCustomer(orderId: string, customer: { name: string; phone: string } | null): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/customer`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ customer }),
  });
  return toOrder(order);
}

/** `expected` is the item's status the UI last saw; the actual next step is read off the same table the server enforces. */
export async function advanceOrderItem(orderId: string, itemId: string, expected: ItemStatus): Promise<Order> {
  const to = nextItemStatus(expected);
  if (!to) throw new ApiError(409, 'This item is already finished.');

  const order = await apiRequest<ApiOrder>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: to }),
    },
  );
  return toOrder(order);
}

/** Undoes a start tapped by mistake: `PREPARING -> PENDING`. The server puts the stock the start took back. */
export async function undoOrderItemStart(orderId: string, itemId: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'PENDING' }),
    },
  );
  return toOrder(order);
}

/** Undoes a ready tap by mistake: `READY -> PREPARING`. */
export async function undoOrderItemReady(orderId: string, itemId: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'PREPARING' }),
    },
  );
  return toOrder(order);
}

/** Undoes a served tap by mistake: `SERVED -> READY`. */
export async function undoOrderItemServed(orderId: string, itemId: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(
    `/restaurant/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/status`,
    {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ status: 'READY' }),
    },
  );
  return toOrder(order);
}

/** Delivery-only: `READY -> OUT_FOR_DELIVERY`, the same one-shot manual override `acceptOrder` uses for `PENDING -> ACCEPTED`. */
export async function advanceDeliveryOrder(orderId: string, expected: 'READY'): Promise<Order> {
  if (expected !== 'READY') throw new ApiError(409, 'This order is not ready to go out yet.');

  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ status: 'OUT_FOR_DELIVERY' }),
  });
  return toOrder(order);
}

/** Delivery hand-over: `OUT_FOR_DELIVERY -> SETTLE`. The courier has delivered; the money is settled next. */
export async function deliverOrder(orderId: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/deliver`, {
    method: 'POST',
    headers: authHeaders(),
  });
  return toOrder(order);
}

/**
 * Settles a delivered order, in one step on the server: books the payment, takes the courier's cash, pays their fee
 * now or leaves it owed, posts it all to the daybook and completes the order.
 */
export async function settleDeliveryOrder(orderId: string, input: { payFee: boolean; feeMethod: 'CASH' | 'BANK'; payFromAccountId?: string; credit?: boolean }): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/delivery/orders/${encodeURIComponent(orderId)}/settle`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(input),
  });
  return toOrder(order);
}

/**
 * Sets a flat discount on a delivery before it goes out; 0 removes it. The server recomputes the order's totals, and asks for a
 * manager's PIN (picked up here from `takeApproval`) when the caller may not give a discount alone.
 */
export async function setDeliveryDiscount(orderId: string, discount: number): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/delivery/orders/${encodeURIComponent(orderId)}/discount`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ discount, approval: takeApproval() ?? undefined }),
  });
  return toOrder(order);
}

/** One step back for a delivery not yet settled: delivered → out for delivery, out for delivery → ready. */
export async function stepBackDelivery(orderId: string): Promise<Order> {
  return toOrder(await apiRequest<ApiOrder>(`/restaurant/delivery/orders/${encodeURIComponent(orderId)}/back`, { method: 'POST', headers: authHeaders() }));
}

/**
 * Manager only: undoes a settled delivery (the collected cash is refunded in full, a credit note each) and returns it to settle, so
 * it can be corrected (a missed discount, a bill that should have stayed on credit) and settled again.
 */
export async function reopenDeliveryOrder(orderId: string, reason: string): Promise<Order> {
  return toOrder(
    await apiRequest<ApiOrder>(`/restaurant/delivery/orders/${encodeURIComponent(orderId)}/reopen`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function rejectOrder(orderId: string, reason: string): Promise<Order> {
  const order = await apiRequest<ApiOrder>(`/restaurant/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ reason }),
  });
  return toOrder(order);
}

/**
 * §38 — the pass's realtime feed, replacing its 8-second poll. `onCreated`
 * fires for a brand-new ticket, `onUpdated` for a status change or
 * cancellation; `onResync` fires on every (re)join so the caller can refetch
 * the whole queue once over HTTP, covering the initial load and anything
 * missed while disconnected. A signed-out tab has no token to authenticate
 * with, so this is a no-op until the next sign-in.
 */
export function subscribeToQueue(onCreated: (order: Order) => void, onUpdated: (order: Order) => void, onResync: () => void): () => void {
  const token = readToken();
  if (!token) return () => {};

  const socket = getSocket();
  const handleCreated = (api: ApiOrder) => onCreated(toOrder(api));
  const handleUpdated = (api: ApiOrder) => onUpdated(toOrder(api));
  socket.on('order.created', handleCreated);
  socket.on('order.updated', handleUpdated);

  const leaveRoom = joinRoom('subscribe:queue', { token }, onResync);

  return () => {
    socket.off('order.created', handleCreated);
    socket.off('order.updated', handleUpdated);
    leaveRoom();
  };
}

/**
 * The floor's realtime feed — a table flips between free and occupied the
 * moment a diner's QR scan opens a session or a session ends (staff ending
 * it, or a payment settling with `endSession`), on whichever device notices
 * first. `onResync` fires on every (re)join, including the first, so the
 * caller can refetch the whole table list once over HTTP, covering the
 * initial load and anything missed while disconnected. A signed-out tab has
 * no token to authenticate with, so this is a no-op until the next sign-in.
 */
export function subscribeToTables(onUpdated: (table: DiningTable) => void, onResync: () => void): () => void {
  const token = readToken();
  if (!token) return () => {};

  const socket = getSocket();
  const handleUpdated = (api: ApiDiningTable) => onUpdated(toTable(api));
  socket.on('table.updated', handleUpdated);

  const leaveRoom = joinRoom('subscribe:tables', { token }, onResync);

  return () => {
    socket.off('table.updated', handleUpdated);
    leaveRoom();
  };
}

/* ── Waiter / bill requests ──────────────────────────────────── */

/** Every open visit on this branch that is waiting on a waiter or the bill. */
export function listServiceRequests(): Promise<ServiceRequest[]> {
  return apiRequest<ServiceRequest[]>('/restaurant/service-requests', { headers: authHeaders() });
}

/** "On my way" / "bill brought" — drops that one ask; the visit stays listed if it still has the other. */
export async function clearServiceRequest(sessionId: string, kind: ServiceKind): Promise<ServiceRequest> {
  return apiRequest<ServiceRequest>(`/restaurant/service-requests/${encodeURIComponent(sessionId)}/${kind}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
}

/** Rides the pass's own room (`subscribe:queue`), so it needs no join of its own — only the listener. */
export function subscribeToServiceRequests(onChange: (request: ServiceRequest) => void, onResync: () => void): () => void {
  const socket = getSocket();
  // The queue room's own ack fires on every (re)join, so a reconnect refetches what it missed.
  const handleOk = (ack: { scope?: string }) => ack?.scope === 'queue' && onResync();
  socket.on('service.requested', onChange);
  socket.on('subscribe:ok', handleOk);
  return () => {
    socket.off('service.requested', onChange);
    socket.off('subscribe:ok', handleOk);
  };
}

/**
 * A bill was taken on a table's visit (here or on another device): `onBilled` with that visit's session. Rides the
 * pass's room like the above; `onResync` on every fresh (re)join, when such events may have been missed.
 */
export function subscribeToBilled(onBilled: (sessionId: string) => void, onResync: () => void): () => void {
  const socket = getSocket();
  const handleBilled = ({ sessionId }: { sessionId: string }) => onBilled(sessionId);
  const handleOk = (ack: { scope?: string }) => ack?.scope === 'queue' && onResync();
  socket.on('session.billed', handleBilled);
  socket.on('subscribe:ok', handleOk);
  return () => {
    socket.off('session.billed', handleBilled);
    socket.off('subscribe:ok', handleOk);
  };
}

/* ── Audit log ─────────────────────────────────────────────────── */

/** §51 — every management action, most recent first, 80 at a time (or 20 as the audit log page scrolls). */
export async function listAudit(limit = 80, offset = 0, subjects?: string[]): Promise<{ rows: AuditEntry[]; count: number }> {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
    sortBy: 'createdAt',
    sortOrder: 'desc',
  });
  // Exact subjects, e.g. one order's history: its own entries plus its visit's and its bills'.
  for (const subject of subjects ?? []) params.append('subject', subject);
  const page = await apiRequest<Paginated<ApiAuditLog>>(`/restaurant/audit-logs?${params.toString()}`, {
    headers: authHeaders(),
  });
  return { rows: page.rows.map(toAuditEntry), count: page.count };
}

/* ── Analytics ─────────────────────────────────────────────────── */

/** `&branchId=…` when narrowing to one branch. Without it an owner reads the whole restaurant; anyone else, the branches they are assigned to. */
function branchParam(branchId?: string): string {
  return branchId ? `&branchId=${encodeURIComponent(branchId)}` : '';
}

/** §31 — settled-payment revenue for the period against the whole of the one before it. */
export async function fetchRevenueComparison(period: Period, branchId?: string): Promise<RevenueComparison> {
  return apiRequest<RevenueComparison>(`/restaurant/analytics/revenue?period=${period}${branchParam(branchId)}`, {
    headers: authHeaders(),
  });
}

/** §31 — revenue slot by slot (day for a week or month, month for a year) against the period before it. */
export async function fetchRevenueTrend(period: TrendPeriod, branchId?: string): Promise<RevenueTrend> {
  return apiRequest<RevenueTrend>(`/restaurant/analytics/revenue/trend?period=${period}${branchParam(branchId)}`, {
    headers: authHeaders(),
  });
}

/** Everything the Analytics page shows, summed in the database — no orders cross the wire. */
export async function fetchAnalyticsReport(period: Period, branchId?: string, range?: DateRange): Promise<AnalyticsReport> {
  const custom = range ? `&from=${range.from}&to=${range.to}` : '';
  // trend=range: the daily revenue chart covers the same window as the figures above it.
  return apiRequest<AnalyticsReport>(`/restaurant/analytics/report?period=${period}${custom}&trend=range${branchParam(branchId)}`, {
    headers: authHeaders(),
  });
}

/** Staff leaderboard for the same window the Analytics page is showing. */
export async function fetchWaiterLeaderboard(period: Period, branchId?: string, range?: DateRange): Promise<WaiterRow[]> {
  const custom = range ? `&from=${range.from}&to=${range.to}` : '';
  return apiRequest<WaiterRow[]>(`/restaurant/analytics/waiters?period=${period}${custom}${branchParam(branchId)}`, { headers: authHeaders() });
}

/** Setup gaps and demand signals for the month so far — fixed to the month, whatever period the page is showing. */
export async function fetchInsights(branchId?: string): Promise<InsightsReport> {
  return apiRequest<InsightsReport>(`/restaurant/analytics/insights${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`, {
    headers: authHeaders(),
  });
}

/** §31 — order count for the period against the whole of the one before it. */
export async function fetchOrderComparison(period: Period, branchId?: string): Promise<OrderComparison> {
  return apiRequest<OrderComparison>(`/restaurant/analytics/orders?period=${period}${branchParam(branchId)}`, {
    headers: authHeaders(),
  });
}

/** §31 — dishes served, ranked by units. Counted when handed over, not when paid. No dates: everything to date. */
export async function fetchTopSellingDishes(startDate?: string, endDate?: string, branchId?: string): Promise<TopSellingDish[]> {
  const params = new URLSearchParams();
  if (branchId) params.set('branchId', branchId);
  if (startDate) params.set('startDate', startDate);
  if (endDate) params.set('endDate', endDate);
  const qs = params.toString();
  return apiRequest<TopSellingDish[]>(`/restaurant/analytics/top-dishes${qs ? `?${qs}` : ''}`, {
    headers: authHeaders(),
  });
}

export type StaffBoardPeriod = 'today' | 'week';
export interface StaffBoard {
  top: { memberId: string; name: string; rank: number; value: number }[];
  /** `rank` null until the viewer is on the board; `behindBy` is the gap to the next place up, null at #1. */
  me: { rank: number | null; value: number; behindBy: number | null };
}
export interface StaffBoards {
  period: StaffBoardPeriod;
  orders: StaffBoard;
  suggestions: StaffBoard;
}

/** The team's own leaderboard for the branch being worked in — open to every staff member, no revenue. */
export async function fetchStaffBoard(period: StaffBoardPeriod): Promise<StaffBoards> {
  return apiRequest<StaffBoards>(`/restaurant/analytics/staff-board?period=${period}`, { headers: authHeaders() });
}

/** One row per branch the caller may see, highest revenue first — the cross-branch comparison. */
export async function fetchBranchPerformance(from?: string, to?: string): Promise<BranchPerformance[]> {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();
  return apiRequest<BranchPerformance[]>(`/restaurant/analytics/branches${qs ? `?${qs}` : ''}`, { headers: authHeaders() });
}
