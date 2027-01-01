import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import { SupplierModalHost } from './SupplierDetailV2';
import type { ComponentType, ReactNode } from 'react';
import { BRANCHES_ENABLED, STAFF_ORDERS_ENABLED, adminMenu, adminRestaurant, isSuspension, listQueue, subscribeToQueue, subscribeToTables } from '../../api/staff';
import { IS_LIVE_API } from '../../api/http';
import { resyncAfterFirst } from '../../api/socket';
import { prefetchSessionLists, watchBilled } from '../../state/queries';
import { ROLE_LABEL } from '../../domain/permissions';
import type { Permission } from '../../domain/permissions';
import type { Menu, Order } from '../../domain/types';
import { needsAttention } from '../../domain/subscription';
import { useAuth, useStaff } from '../../state/AuthContext';
import { useRefreshAt } from '../../state/useRefreshAt';import { SetupGuide } from '../../components/admin/SetupGuide';
import { SubscriptionProvider, useSubscription } from '../../state/SubscriptionContext';
import { AdminThemeToggle } from '../../state/AdminTheme';
import { usePageTitle } from '../../state/usePageTitle';
import { useUnseenAlert } from '../../state/useUnseenAlert';
import { BranchSwitcher } from '../../components/admin/BranchSwitcher';
import { FEEDBACK_ENABLED } from '../../api/feedback';
import { UserMenu } from '../../components/admin/UserMenu';
import { FeedbackDialog }from '../../components/admin/FeedbackDialog';
import { Loading } from '../../components/admin/kit';
import { Sheet } from '../../components/admin/Sheet';
import { NewOrderComposer } from '../../components/admin/NewOrder';
import { ApprovalHost } from '../../components/admin/ApprovalHost';
import { PrintAgent } from '../../components/admin/PrintAgent';
import { KitchenWatch } from '../../components/admin/KitchenWatch';
import { ServiceRequests } from '../../components/admin/ServiceRequests';
import { BrandName } from '../../components/BrandName';
import { AppNudge } from '../../components/admin/AppNudge';
import { RestaurantCard } from '../../components/admin/RestaurantCard';
import { LockedScreen, PlanChip, SubscriptionBanner } from '../../components/admin/SubscriptionBits';
import { DISPLAY, GLASS, cx } from '../../components/ui';
import { Alert, Bike, Building, Cash, CalendarDays, ChevronLeft, ChevronRight, Contact, Eye, Folder, Grid, Handshake, History, Layers, MapPin, Steak, Megaphone, Notes, OpenBook, Plate, Plus, Qr, Receipt, Sliders, Sparkle, Table, Ticket, TrendUp, Users } from '../../components/icons';
import { playNewOrderSound, primeSoundOnFirstTouch } from '../../platform/sound';
import { haptic } from '../../platform/haptics';

/**
 * The dashboard frame. Navigation is filtered by role rather than disabled by
 * it — a server has no use for a Settings tab they cannot open (§50).
 *
 * The order queue lives here rather than on the Orders screen, because two
 * screens need it: the queue itself, and the count of tickets waiting, which
 * has to stay visible from wherever in the dashboard someone happens to be.
 */

interface DashboardValue {
  menu: Menu;
  orders: Order[];
  reloadOrders: () => void;
  reloadMenu: () => void;
  /** Swaps in a restaurant the server just returned (after a settings save) without re-reading the whole menu. */
  applyRestaurant: (restaurant: Menu['restaurant']) => void;
  /**
   * Drops a server's own copy of one order straight into the queue. Every
   * order mutation already answers with the updated ticket, so a screen that
   * just changed something has no reason to re-read the whole pass and wait
   * a round trip to see its own press land.
   */
  applyOrder: (order: Order) => void;
  /** Bumps whenever the floor changes (live only) — screens showing tables refetch on it. */
  tablesTick: number;
}

const DashboardContext = createContext<DashboardValue | null>(null);

export function useDashboard(): DashboardValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside AdminLayout');
  return ctx;
}

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  permission: Permission;
  end?: boolean;
  /** Needs the live backend — the offline demo is a single location with no branches to manage, and no plan to show. */
  liveOnly?: boolean;
  /** Sidebar section it sits under; the tab strip on small screens stays one flat row. */
  group: string;
}

const NAV: NavItem[] = [
  { to: '/admin', label: 'Dashboard', icon: Grid, permission: 'orders:view', end: true, group: '' },
  { to: '/admin/orders', label: 'Orders', icon: Receipt, permission: 'orders:view', group: '' },
  { to: '/admin/reservations', label: 'Reservations', icon: CalendarDays, permission: 'orders:view', group: '' },
  { to: '/admin/menu', label: 'Dish', icon: Plate, permission: 'menu:view', group: 'Menu' },
  { to: '/admin/dish-performance', label: 'Performance', icon: TrendUp, permission: 'analytics:view', liveOnly: true, group: 'Menu' },
  { to: '/admin/combos', label: 'Combo offers', icon: Layers, permission: 'menu:edit', liveOnly: true, group: 'Menu' },
  { to: '/admin/offers', label: 'Offers', icon: Ticket, permission: 'menu:edit', liveOnly: true, group: 'Menu' },
  { to: '/admin/add-ons', label: 'Add-ons', icon: Sparkle, permission: 'menu:edit', group: 'Menu' },
  { to: '/admin/categories', label: 'Category', icon: Folder, permission: 'menu:edit', group: 'Menu' },
  { to: '/admin/tables', label: 'Table', icon: Table, permission: 'tables:view', group: 'Table & spaces' },
  { to: '/admin/floors', label: 'Floor', icon: Layers, permission: 'tables:view', group: 'Table & spaces' },
  { to: '/admin/inventory', label: 'Stock', icon: Steak, permission: 'inventory:view', end: true, liveOnly: true, group: 'Inventory' },
  { to: '/admin/inventory/consumption', label: 'Consumption', icon: History, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/inventory/buy-list', label: 'Buy list', icon: Receipt, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/waste', label: 'Waste', icon: Alert, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/dish-margins', label: 'Dish margins', icon: Cash, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/suppliers', label: 'Suppliers', icon: Handshake, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/inventory/watchlist', label: 'Watchlist', icon: Eye, permission: 'inventory:view', liveOnly: true, group: 'Inventory' },
  { to: '/admin/delivery', label: 'Delivery', icon: Bike, permission: 'settings:view', group: '' },
  { to: '/admin/ledger', label: 'Daybook', icon: OpenBook, permission: 'finance:view', end: true, liveOnly: true, group: 'Finance' },
  { to: '/admin/sales', label: 'Sales', icon: Receipt, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/receivables', label: 'Receivables', icon: Contact, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/payments', label: 'Payments', icon: Cash, permission: 'finance:view', group: 'Finance' },
  { to: '/admin/transactions', label: 'Transactions', icon: History, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/ledger/transactions', label: 'Statement', icon: History, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/recurring', label: 'Recurring', icon: History, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/profit-loss', label: 'Profit & loss', icon: TrendUp, permission: 'finance:view', liveOnly: true, group: 'Finance' },
  { to: '/admin/customers', label: 'Customers', icon: Contact, permission: 'customers:view', group: '' },
  { to: '/admin/referrals', label: 'Referrals', icon: Megaphone, permission: 'billing:manage', liveOnly: true, group: '' },
  // { to: '/admin/reviews', label: 'Reviews', icon: Star, permission: 'reviews:view', group: 'Insights' },
  { to: '/admin/analytics', label: 'Analytics', icon: TrendUp, permission: 'analytics:view', group: 'Insights' },
  { to: '/admin/insights', label: 'Insights', icon: Sparkle, permission: 'analytics:view', liveOnly: true, group: 'Insights' },
  { to: '/admin/branches', label: 'Branches', icon: MapPin, permission: 'settings:view', liveOnly: true, group: 'Business' },
  { to: '/admin/staff', label: 'Staff', icon: Users, permission: 'settings:view', group: 'Business' },
  { to: '/admin/audit', label: 'Audit log', icon: History, permission: 'audit:view', group: 'Business' },
  { to: '/admin/plan', label: 'Plan', icon: Ticket, permission: 'billing:view', liveOnly: true, group: 'Business' },
  { to: '/admin/payment-modes', label: 'Payment modes', icon: Qr, permission: 'settings:view', liveOnly: true, group: 'Business' },
  { to: '/admin/settings', label: 'Settings', icon: Sliders, permission: 'settings:view', group: 'Business' },
];

/** Every section is a top-level entry with an icon of its own; its pages sit beneath it. */
const GROUP_ICON: Record<string, NavItem['icon']> = { Menu: Plate, 'Table & spaces': Table, Inventory: Steak, Finance: Notes, Insights: TrendUp, Business: Building };

/** How often the queue re-reads itself. A pass cannot wait a minute for a ticket. */
const POLL_MS = 8000;
/** A page change this soon after a queue read shows that read: at worst half a minute behind, should a push have gone astray. */
const ORDERS_FRESH_MS = 30_000;

/** Lays one order over the queue: replaced where it is, else added if the queue would list it (every status but these two). */
function upsertQueue(list: Order[], order: Order): Order[] {
  if (list.some((o) => o.id === order.id)) return list.map((o) => (o.id === order.id ? order : o));
  return order.status === 'COMPLETED' || order.status === 'CANCELLED' ? list : [order, ...list];
}

/**
 * Pages that read nothing from the menu but the restaurant itself (name, currency, logo). Everything else gets the
 * dishes, categories and add-ons too, so a page missing from this list is merely a little slower, never wrong.
 * Matched as a prefix, so an entry also covers its detail pages — /admin/customers stays off because its detail page reads dishes.
 */
const RESTAURANT_ONLY = [
  '/admin/payments',
  '/admin/sales',
  '/admin/delivery',
  '/admin/dish-margins',
  '/admin/inventory/watchlist',
  '/admin/settings',
  '/admin/ledger',
  '/admin/profit-loss',
  '/admin/receivables',
  '/admin/recurring',
  '/admin/suppliers',
  '/admin/transactions',
  '/admin/waste',
  '/admin/inventory/consumption',
  '/admin/inventory/count',
  '/admin/inventory/buy-list',
  '/admin/staff',
  '/admin/audit',
  '/admin/plan',
  '/admin/referrals',
  '/admin/payment-modes',
  '/admin/branches',
];
function routeNeedsCatalog(pathname: string): boolean {
  return !RESTAURANT_ONLY.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Only Dashboard, Orders, Tables and Floors (including one table's or floor's own detail page) render anything from the queue — no reason for the rest to poll or hold a socket open for it. */
function routeNeedsOrders(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/orders') ||
    pathname === '/admin/pos' ||
    pathname.startsWith('/admin/tables') ||
    pathname.startsWith('/admin/floors')
  );
}

export function AdminLayout() {
  const { staff, allows, signOut } = useAuth();
  const location = useLocation();

  if (!staff) return <Navigate to="/admin/signin" replace state={{ from: location.pathname + location.search }} />;
  // Keyed on the branch too: switching remounts the shell, which drops the old branch's menu, queue,
  // known-order ids and sockets in one go rather than patching each of them.
  return (
    <SubscriptionProvider key={`${staff.id}:${staff.branchId ?? ''}`}>
      <SignedIn allows={allows} signOut={signOut} />
    </SubscriptionProvider>
  );
}

function SignedIn({ allows, signOut }: { allows: (p: Permission) => boolean; signOut: () => void }) {
  const staff = useStaff();
  const { refreshBranches } = useAuth();
  const subscription = useSubscription();
  const location = useLocation();
  const needsOrders = routeNeedsOrders(location.pathname);
  const [menu, setMenu] = useState<Menu | null>(null);
  // The catalog (dishes, categories, add-ons) is read the first time a page wants it, then kept for the session.
  const needsCatalog = routeNeedsCatalog(location.pathname);
  const [catalogSeen, setCatalogSeen] = useState(false);
  const catalogWanted = catalogSeen || needsCatalog;
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogFailed, setCatalogFailed] = useState(false);
  useEffect(() => {
    if (needsCatalog) setCatalogSeen(true);
  }, [needsCatalog]);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // Accordion: undefined = follow the group holding the current page, null = all closed, string = the group the user picked.
  const [pickedGroup, setPickedGroup] = useState<string | null | undefined>(undefined);
  // The laptop sidebar shrinks to an icon rail; the choice is remembered per browser.
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('adminSidebarCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        localStorage.setItem('adminSidebarCollapsed', c ? '0' : '1');
      } catch {
        /* private window: the choice just won't stick */
      }
      return !c;
    });
  const alive = useRef(true);
  // Unlocks the new-order chime on the first tap anywhere, silently — see `primeSoundOnFirstTouch`.
  useEffect(() => primeSoundOnFirstTouch(), []);
  /** `null` until the queue has loaded once — the first load seeds this silently, it never sounds the alert. */
  const knownOrderIds = useRef<Set<string> | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const { markLocked } = subscription;

  /** A suspended restaurant refuses everything; that closes the dashboard rather than printing an error over it. */
  const fail = useCallback(
    (e: unknown) => {
      if (!alive.current) return;
      if (isSuspension(e)) markLocked();
      else setError(e instanceof Error ? e.message : String(e));
    },
    [markLocked],
  );

  // Latest request wins: a restaurant-only read still in flight when a catalog page opens must not land over the full menu.
  const menuReq = useRef(0);
  const reloadMenu = useCallback(() => {
    const full = catalogWanted;
    const id = ++menuReq.current;
    (full ? adminMenu(staff) : adminRestaurant(staff).then((restaurant): Menu => ({ restaurant, categories: [], dishes: [], addOns: [] })))
      .then((next) => {
        if (!alive.current || id !== menuReq.current) return;
        setMenu(next);
        setCatalogReady(full);
        setCatalogFailed(false);
        setError(null);
      })
      .catch((e: unknown) => {
        if (id !== menuReq.current) return;
        if (full) setCatalogFailed(true);
        fail(e);
      });
  }, [staff, fail, catalogWanted]);
  // Offers start and stop on their own; the till's prices follow them, so refetch the menu at that moment.
  useRefreshAt(menu?.offersChangeAt, reloadMenu);

  const applyRestaurant = useCallback((restaurant: Menu['restaurant']) => {
    if (alive.current) setMenu((prev) => (prev ? { ...prev, restaurant } : prev));
  }, []);

  /** Sounds the alert for any id this poll turned up that wasn't there last time — silent on the very first load. */
  const noteOrders = useCallback((next: Order[]) => {
    const seen = knownOrderIds.current;
    if (seen) {
      if (next.some((o) => !seen.has(o.id))) playNewOrderSound();
      for (const o of next) seen.add(o.id);
    } else {
      knownOrderIds.current = new Set(next.map((o) => o.id));
    }
  }, []);

  const ordersReadAt = useRef(0);
  // Orders this device changed itself since a read began: that read, landing later, must not wipe them out.
  const localApplies = useRef<{ at: number; order: Order }[]>([]);
  const ordersAskedAt = useRef(0);
  const reloadOrders = useCallback(() => {
    const startedAt = Date.now();
    ordersAskedAt.current = startedAt;
    listQueue(staff)
      .then((next) => {
        if (!alive.current) return;
        ordersReadAt.current = Date.now();
        const late = localApplies.current.filter((a) => a.at >= startedAt);
        localApplies.current = late;
        const merged = late.reduce((list, a) => upsertQueue(list, a.order), next);
        noteOrders(merged);
        setOrders(merged);
      })
      .catch(fail);
  }, [staff, noteOrders, fail]);

  /** A brand-new ticket the queue hasn't seen yet — appended rather than replacing the list. */
  const applyCreated = useCallback((created: Order) => {
    if (!alive.current) return;
    playNewOrderSound();
    knownOrderIds.current?.add(created.id);
    setOrders((prev) => {
      if (!prev) return [created];
      return prev.some((o) => o.id === created.id) ? prev.map((o) => (o.id === created.id ? created : o)) : [created, ...prev];
    });
  }, []);

  const applyUpdated = useCallback((updated: Order) => {
    if (!alive.current) return;
    setOrders((prev) => (prev ? prev.map((o) => (o.id === updated.id ? updated : o)) : prev));
  }, []);

  /** An order this device just changed or made, from the mutation's own response — so the caller needn't read the whole queue again. */
  const applyOrder = useCallback((order: Order) => {
    if (!alive.current) return;
    knownOrderIds.current?.add(order.id);
    localApplies.current.push({ at: Date.now(), order });
    setOrders((prev) => (prev ? upsertQueue(prev, order) : prev));
  }, []);

  // Also re-runs when a closed restaurant is reopened (the owner paid): the menu was never loaded while it was locked.
  useEffect(() => {
    if (subscription.locked) return;
    reloadMenu();
  }, [reloadMenu, subscription.locked]);

  // A catalog read that failed is tried again the next time a page that needs it is opened.
  useEffect(() => {
    if (needsCatalog && catalogFailed && !subscription.locked) reloadMenu();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsCatalog]);

  // The branch list captured at sign-in can be days old; re-read it whenever the dashboard opens.
  useEffect(() => {
    void refreshBranches();
  }, [refreshBranches]);

  // Accounts and payment methods: read once here, then served from the cache for the rest of the session (no-op when already cached).
  useEffect(() => {
    if (!subscription.locked) prefetchSessionLists(staff);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscription.locked]);

  // §38 — live, the layout holds the queue and floor rooms for the whole
  // dashboard session, whichever page is open, so the waiting badge and every
  // screen stay current. The mock has no server to push from, so it polls, and
  // only on pages that show the queue.
  useEffect(() => {
    if (!IS_LIVE_API || subscription.locked) return;
    // Every rejoin re-reads the queue to catch what was missed offline, except a first join right behind the page's own read.
    return subscribeToQueue(applyCreated, applyUpdated, resyncAfterFirst(() => ordersAskedAt.current, reloadOrders));
  }, [subscription.locked, reloadOrders, applyCreated, applyUpdated]);
  useEffect(() => {
    if (!IS_LIVE_API || subscription.locked) return;
    return watchBilled();
  }, [subscription.locked]);
  useEffect(() => {
    if (IS_LIVE_API || subscription.locked || !needsOrders) return;
    reloadOrders();
    const timer = setInterval(reloadOrders, POLL_MS);
    return () => clearInterval(timer);
  }, [needsOrders, subscription.locked, reloadOrders]);

  // Live: navigating onto an orders page must show current data, so refetch there too, unless the queue was read moments ago.
  useEffect(() => {
    if (IS_LIVE_API && needsOrders && !subscription.locked && Date.now() - ordersReadAt.current >= ORDERS_FRESH_MS) reloadOrders();
  }, [needsOrders, subscription.locked, reloadOrders]);

  // Floor changes: the layout owns the room, pages re-read when the tick moves.
  const [tablesTick, setTablesTick] = useState(0);
  useEffect(() => {
    if (!IS_LIVE_API || subscription.locked) return;
    const bump = () => setTablesTick((n) => n + 1);
    return subscribeToTables(bump, bump);
  }, [subscription.locked]);

  const activeLabel = NAV.find((item) => (item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)))?.label;
  usePageTitle(`${activeLabel ?? 'Dashboard'} · ${menu?.restaurant.name ?? "FeastoX"} admin`);

  const waiting = useMemo(() => (orders ?? []).filter((o) => o.status === 'PENDING').length, [orders]);
  useUnseenAlert(waiting);

  const dashboard = useMemo<DashboardValue | null>(
    () =>
      menu && (!needsCatalog || catalogReady) && (!needsOrders || orders)
        ? { menu, orders: orders ?? [], reloadOrders, reloadMenu, applyRestaurant, applyOrder, tablesTick }
        : null,
    [menu, orders, needsOrders, needsCatalog, catalogReady, reloadOrders, reloadMenu, applyRestaurant, applyOrder, tablesTick],
  );

  const locked = subscription.locked;
  const canManagePlan = allows('billing:manage');
  const onPlanPage = location.pathname === '/admin/plan' || location.pathname === '/admin/plan/checkout';
  const onBillingPage = onPlanPage || location.pathname === '/admin/referrals';
  // A closed restaurant has one door left, and only the owner has the key: the plan, to put it right.
  const items = NAV.filter((item) =>
    locked ? (item.to === '/admin/plan' || item.to === '/admin/referrals') && canManagePlan : allows(item.permission) && (!item.liveOnly || BRANCHES_ENABLED),
  );
  const groups: [string, NavItem[]][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.[0] === item.group) last[1].push(item);
    else groups.push([item.group, [item]]);
  }
  const attention = needsAttention(subscription.notice);
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const canOrder = STAFF_ORDERS_ENABLED && allows('orders:advance') && !locked && Boolean(dashboard);
  const activeGroup = groups.find(([group, links]) => group && links.some((item) => location.pathname.startsWith(item.to)))?.[0] ?? null;
  const openGroup = pickedGroup === undefined ? activeGroup : pickedGroup;

  // POS mode swaps the sidebar for a full-screen frame; the queue, kitchen alerts and ticket printing stay mounted beneath it.
  if (location.pathname === '/admin/pos' && !locked) {
    return (
      <div className="fixed inset-0 flex flex-col bg-bg text-ink">
        <ApprovalHost />
        {dashboard ? (
          <DashboardContext.Provider value={dashboard}>
            <PrintAgent />
            <Outlet />
            {/* Alerts float over the screen: in the flow they would shove the header down and shrink the terminal mid-service. */}
            <div className="pointer-events-none absolute top-[calc(88px+var(--safe-t))] right-4 z-30 w-[min(440px,calc(100vw-2rem))] *:pointer-events-auto">
              <KitchenWatch />
              <ServiceRequests />
            </div>
          </DashboardContext.Provider>
        ) : error ? (
          <p className="m-6 rounded-2xl bg-berry/10 px-4 py-3 text-[14px] text-berry ring-1 ring-berry/25 ring-inset">{error}</p>
        ) : (
          <Loading label="Opening POS…" />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-bg lg:bg-room">
      <div className={cx('lg:grid lg:transition-[grid-template-columns] lg:duration-200 lg:ease-out-quart', collapsed ? 'lg:grid-cols-[68px_1fr]' : 'lg:grid-cols-[244px_1fr]')}>
        {/* ── Sidebar, laptops and up ─────────────────────────────── */}
        <aside className="sticky top-0 z-30 hidden h-dvh flex-col border-r border-hairline bg-surface/40 px-2 py-4 lg:flex">
          {/* On the edge it controls, level with the brand: the one spot every collapsible sidebar trains the eye to. */}
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="absolute top-6 -right-3 z-40 grid size-6 place-items-center rounded-full bg-surface-2 text-ink-3 shadow-md shadow-black/25 ring-1 ring-hairline-strong ring-inset transition-[color,transform] duration-150 hover:text-flame-3 active:scale-90"
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
          <div className="mb-4">
            <div className={cx('mb-3 flex items-center gap-2 px-2', collapsed && 'justify-center px-0')}>
              {/* The artwork has wide transparent margins, so it is drawn larger and pulled back in. */}
              <img src="/feastox-transparent-icon-2048.png" alt="" width={48} height={48} className={cx('-my-3 size-12', collapsed ? 'mx-0' : '-mx-2')} />
              {!collapsed && (
                <span className={cx(DISPLAY, 'text-[23px] leading-none tracking-tight text-ink-2')}>
                  <BrandName />
                </span>
              )}
            </div>
            {/* The restaurant's own corner, set apart from the product brand above. */}
            <div className="rounded-xl bg-surface-2/50 p-1 ring-1 ring-hairline ring-inset">
              <RestaurantCard
                tile
                compact={collapsed}
                restaurant={menu?.restaurant}
                fallbackName={subscription.locked ? 'Dashboard' : 'Loading…'}
                nameClassName="text-[15px] font-semibold tracking-tight"
              />
              {!collapsed && <BranchSwitcher flat />}
              {!collapsed && subscription.subscription && <PlanChip flat subscription={subscription.subscription} notice={subscription.notice} />}
            </div>
          </div>

          <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto no-scrollbar">
            {groups.map(([group, links]) =>
              group ? (
                <NavGroup
                  key={group}
                  label={group}
                  links={links}
                  open={openGroup === group}
                  active={activeGroup === group}
                  compact={collapsed}
                  onToggle={() => setPickedGroup(openGroup === group ? null : group)}
                  waiting={waiting}
                />
              ) : (
                links.map((item) => <SideLink key={item.to} item={item} compact={collapsed} badge={item.to === '/admin/orders' ? waiting : 0} />)
              ),
            )}
          </nav>

          <UserMenu compact={collapsed} name={staff.name} role={ROLE_LABEL[staff.role]} avatarUrl={staff.avatarUrl} onFeedback={() => setFeedbackOpen(true)} onSignOut={signOut} />
        </aside>

        {/* ── Phone and tablet chrome ─────────────────────────────── */}
        <div className="min-w-0">
          <header className={cx('relative z-40 border-b border-hairline lg:hidden', GLASS)}>
            <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-[calc(10px+var(--safe-t))]">
              <div className="min-w-0">
                <RestaurantCard
                  restaurant={menu?.restaurant}
                  fallbackName="Dashboard"
                  nameClassName="text-[15px] font-semibold tracking-tight"
                  className="max-w-55"
                />

                <div className="text-[12px] text-ink-4">
                  {staff.name} · {ROLE_LABEL[staff.role]}
                </div>
                <BranchSwitcher className="mt-1.5 max-w-55" />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <AdminThemeToggle />
                {FEEDBACK_ENABLED && (
                  <button type="button" onClick={() => setFeedbackOpen(true)} className="text-[13px] font-semibold text-ink-3">
                    Feedback
                  </button>
                )}
                <button type="button" onClick={signOut} className="text-[13px] font-semibold text-ink-3">
                  Sign out
                </button>
              </div>
            </div>
          </header>

          <main className="mx-auto w-full px-5 pb-[calc(6rem+var(--safe-b))] pt-6 sm:px-8 lg:max-w-[80%] lg:px-12 lg:py-9">
            <AppNudge />
            {!locked && !onPlanPage && subscription.notice &&<SubscriptionBanner notice={subscription.notice} onDismiss={subscription.dismissNotice} />}
            {locked ? (
              canManagePlan ? (
                onBillingPage ? (
                  <Outlet />
                ) : (
                  <Navigate to="/admin/plan" replace />
                )
              ) : (
                <LockedScreen onSignOut={signOut} />
              )
            ) : error && !dashboard ? (
              <p className="rounded-2xl bg-berry/10 px-4 py-3 text-[14px] text-berry ring-1 ring-berry/25 ring-inset">
                {error}
              </p>
            ) : dashboard ? (
              <DashboardContext.Provider value={dashboard}>
                <KitchenWatch />
                <PrintAgent />
                <ServiceRequests />
                <Outlet />
                <SupplierModalHost />
              </DashboardContext.Provider>
            ) : (
              <Loading label="Opening the dashboard…" />
            )}
          </main>
        </div>
      </div>
      <BottomDock items={items} groups={groups} waiting={waiting} attention={attention} onNewOrder={canOrder ? () => setNewOrderOpen(true) : undefined} />
      {newOrderOpen && dashboard && (
        <DashboardContext.Provider value={dashboard}>
          <NewOrderComposer onClose={() => setNewOrderOpen(false)} />
        </DashboardContext.Provider>
      )}
      <ApprovalHost />
      {feedbackOpen && <FeedbackDialog onClose={() => setFeedbackOpen(false)} />}
      {!locked && <SetupGuide />}
    </div>
  );
}

/** A label beside a rail icon on hover or focus. Fixed-positioned, because the nav scrolls and would clip a tooltip drawn inside it. */
function RailTip({ label, enabled, children }: { label: string; enabled: boolean; children: ReactNode }) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!enabled) return <>{children}</>;
  const show = (e: React.SyntheticEvent<HTMLElement>) => {
    clearTimeout(timer.current);
    const r = e.currentTarget.getBoundingClientRect();
    setLeaving(false);
    setPos({ top: r.top + r.height / 2, left: r.right + 10 });
  };
  // Stays mounted for the exit animation, then goes.
  const hide = () => {
    setLeaving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPos(null), 140);
  };
  return (
    <div onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClickCapture={hide}>
      {children}
      {pos && (
        <span
          role="tooltip"
          style={{ top: pos.top, left: pos.left }}
          className={cx('pointer-events-none fixed z-60 origin-left -translate-y-1/2 whitespace-nowrap rounded-md bg-surface-2 px-2.5 py-1.5 text-[12.5px] font-semibold text-ink shadow-lg ring-1 ring-hairline-strong ring-inset', leaving ? 'animate-flyout-out' : 'animate-flyout-in')}
        >
          {label}
        </span>
      )}
    </div>
  );
}

function Badge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-flame px-1.5 text-[11px] font-bold text-white tnum">
      {count}
    </span>
  );
}

/** A collapsible sidebar section; the parent owns open state so only one group is open at a time. */
function NavGroup({ label, links, open, active = false, onToggle, waiting, compact = false }: { label: string; links: NavItem[]; open: boolean; /** The current page is one of its links. */ active?: boolean; onToggle: () => void; waiting: number; compact?: boolean }) {
  const Icon = GROUP_ICON[label];
  // On the rail there is no room for the links, so a group opens a flyout beside it instead.
  const [fly, setFly] = useState<{ top: number; left: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const flyRef = useRef<HTMLDivElement>(null);
  const closeFly = () => {
    setLeaving(true);
    setTimeout(() => {
      setFly(null);
      setLeaving(false);
    }, 140);
  };
  const flyOpen = fly !== null && !leaving;
  useEffect(() => {
    if (!fly || leaving) return;
    const away = (e: PointerEvent) => !flyRef.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-flyout-trigger]') && closeFly();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeFly();
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [fly, leaving]);
  // Leaving the rail (expanding it) or changing page drops the flyout without ceremony.
  useEffect(() => setFly(null), [compact]);
  const openFly = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const height = links.length * 40 + 56;
    setLeaving(false);
    setFly({ top: Math.max(8, Math.min(r.top - 6, window.innerHeight - height - 8)), left: r.right + 10 });
  };
  return (
    <div>
      <RailTip label={label} enabled={compact && !fly}>
      <button
        type="button"
        aria-expanded={compact ? fly !== null && !leaving : open}
        aria-haspopup={compact ? 'menu' : undefined}
        data-flyout-trigger={compact ? '' : undefined}
        onClick={(e) => (compact ? (flyOpen ? closeFly() : openFly(e)) : onToggle())}
        aria-label={compact ? label : undefined}
        className={cx('relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[14.5px] font-semibold transition-colors duration-150 hover:bg-surface/60 hover:text-flame-3', compact && 'justify-center', active || (compact && flyOpen) ? 'text-flame-3' : 'text-ink-2', compact && (active || flyOpen) && 'bg-surface-2')}
      >
        {Icon && <Icon size={20} />}
        {!compact && label}
        {!open && links.some((item) => item.to === '/admin/orders') && (compact ? waiting > 0 && <span className="absolute top-1.5 right-2 size-2 rounded-full bg-flame" /> : <Badge count={waiting} />)}
        {!compact && <ChevronRight size={13} className={cx('ml-auto text-ink-4 transition-transform duration-150', open && 'rotate-90')} />}
      </button>
      </RailTip>
      {compact && fly && (
        <div
          ref={flyRef}
          role="menu"
          aria-label={label}
          style={{ top: fly.top, left: fly.left }}
          onClick={(e) => (e.target as Element).closest('a') && closeFly()}
          className={cx('fixed z-60 w-56 origin-left rounded-xl bg-surface-2 p-1.5 shadow-xl shadow-black/30 ring-1 ring-hairline-strong ring-inset', leaving ? 'animate-flyout-out' : 'animate-flyout-in')}
        >
          <p className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-semibold tracking-wide text-ink-4 uppercase">{label}</p>
          {links.map((item) => (
            <SideLink key={item.to} item={item} badge={item.to === '/admin/orders' ? waiting : 0} sub />
          ))}
        </div>
      )}
      <div
        inert={!open || compact}
        className={cx('grid transition-[grid-template-rows,opacity] duration-200 ease-out-quart', open && !compact ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')}
      >
        <div className="overflow-hidden">
          <div className="ml-4 flex flex-col gap-0.5 border-l border-hairline pl-2">
            {links.map((item) => (
              <SideLink key={item.to} item={item} badge={item.to === '/admin/orders' ? waiting : 0} sub />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** `sub` is a link nested under a group: a step smaller than the group headings and top-level links. */
function SideLink({ item, badge, sub = false, compact = false }: { item: NavItem; badge: number; sub?: boolean; compact?: boolean }) {
  return (
    <RailTip label={item.label} enabled={compact}>
    <NavLink
      to={item.to}
      end={item.end}
      aria-label={compact ? item.label : undefined}
      className={({ isActive }) =>
        cx(
          'relative flex items-center gap-2.5 rounded-lg px-3 py-2 font-semibold transition-colors duration-150',
          compact && 'justify-center',
          sub ? 'text-[12.5px]' : 'text-[14px]',
          isActive ? 'bg-surface-2 text-flame-3' : 'text-ink-2 hover:bg-surface/60 hover:text-flame-3',
        )
      }
    >
      <item.icon size={sub ? 17 : 20} />
      {compact ? badge > 0 && <span className="absolute top-1.5 right-2 size-2 rounded-full bg-flame" /> : (
        <>
          {item.label}
          <Badge count={badge} />
        </>
      )}
    </NavLink>
    </RailTip>
  );
}

/** The places staff spend the shift; everything else lives behind More. */
const DOCK_PATHS = ['/admin', '/admin/orders', '/admin/menu'];

/** Phone and tablet navigation: a bottom dock in thumb reach, with the full list in a sheet. */
function BottomDock({ items, groups, waiting, attention, onNewOrder }: { items: NavItem[]; groups: [string, NavItem[]][]; waiting: number; attention: boolean; onNewOrder?: () => void }) {
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const dock = DOCK_PATHS.flatMap((to) => items.find((item) => item.to === to) ?? []);
  const inDock = dock.some((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)));
  // Popped out of the dock so the one thing a till does all day is the biggest target on screen.
  const newOrder = onNewOrder && (
    <div key="new" className="flex flex-1 justify-center">
      <button
        type="button"
        onClick={() => {
          haptic.tick();
          onNewOrder();
        }}
        aria-label="New order"
        className="-mt-5 grid size-14 place-items-center rounded-full bg-flame text-white shadow-deep ring-4 ring-bg transition-transform active:scale-90"
      >
        <Plus size={26} />
      </button>
    </div>
  );
  const tab = 'relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold transition-colors active:scale-95';
  return (
    <>
      <nav aria-label="Main" className={cx('fixed inset-x-0 bottom-0 z-40 flex border-t border-hairline px-2 pb-(--safe-b) lg:hidden', GLASS)}>
        {dock.flatMap((item, i) => [
          i === Math.min(2, dock.length - 1) && onNewOrder ? newOrder : null,
          (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => cx(tab, isActive ? 'text-flame-3' : 'text-ink-3')}>
            <item.icon size={22} />
            {item.label}
            {item.to === '/admin/orders' && waiting > 0 && (
              <span className="absolute left-1/2 top-1 ml-2 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-flame px-1 text-[10px] font-bold text-white tnum">{waiting}</span>
            )}
          </NavLink>
        )])}
        <button type="button" onClick={() => setMoreOpen(true)} aria-haspopup="dialog" className={cx(tab, !inDock ? 'text-flame-3' : 'text-ink-3')}>
          <Grid size={22} />
          More
          {attention && <span className="absolute left-1/2 top-2 ml-2 size-2 rounded-full bg-gold" role="img" aria-label="Needs attention" />}
        </button>
      </nav>
      {moreOpen && (
        <Sheet label="All sections" holdBack={false} onClose={() => setMoreOpen(false)}>
          {(close) => (
            <div className="overflow-y-auto px-5 pb-[max(1.25rem,var(--safe-b))] pt-5">
              {groups.map(([group, links]) => (
                <section key={group || 'main'} className="mb-5">
                  {group && <h2 className="mb-2 text-[12px] font-bold uppercase tracking-[0.1em] text-ink-4">{group}</h2>}
                  <div className="grid grid-cols-3 gap-2">
                    {links.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={close}
                        className={({ isActive }) =>
                          cx(
                            'relative flex flex-col items-center gap-1.5 rounded-2xl px-1 py-3 text-center text-[12px] font-semibold leading-tight transition-move active:scale-95',
                            isActive ? 'bg-flame text-white' : 'bg-surface-2 text-ink-2 ring-1 ring-hairline ring-inset',
                          )
                        }
                      >
                        <item.icon size={22} />
                        {item.label}
                        {item.to === '/admin/plan' && attention && <span className="absolute right-2 top-2 size-2 rounded-full bg-gold" role="img" aria-label="Needs attention" />}
                      </NavLink>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
