import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
// Store orders only: the 90-day history `allOrders` adds never falls inside today, and today is all this page reads.
import { listQueue as storeOrders } from '../../api/admin';
import {
  BRANCHES_ENABLED,
  completeOrderPayment,
  fetchBranchPerformance,
  fetchOrderComparison,
  fetchRevenueComparison,
  fetchRevenueTrend,
  fetchTopSellingDishes,
  isFeatureLocked,
} from '../../api/staff';
import { funnel } from '../../domain/analytics';
import { byUrgencyThenAge, floorBillSubject, focusMap } from '../../domain/orderStatus';
import type { TrendPeriod } from '../../domain/adminMetrics';
import { feedbackSummary, periodReport } from '../../domain/adminMetrics';
import { formatMoney } from '../../domain/money';
import type { Order, OrderStatus } from '../../domain/types';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useRefreshOnOrderChange } from '../../state/useRefreshOnOrderChange';
import { useNow } from '../../state/useNow';
import { Empty, Loading, PageTitle, Panel, Row, Segmented, StatTile, useCommand } from '../../components/admin/kit';
import { LowStockPanel } from '../../components/admin/LowStockPanel';
import { useOrderSheet } from '../../components/admin/OrderSheet';
import { PassCardV2 } from '../../components/admin/PassCardV2';
import { RevenueTrendChart } from '../../components/admin/RevenueTrendChart';
import { PaymentSheet } from '../../components/admin/PaymentSheet';
import { TablePaySheet } from '../../components/admin/TablePaySheet';
import { DISPLAY, cx } from '../../components/ui';
import { useDashboard } from './AdminLayout';
import { usePayingOrder } from '../../components/admin/usePayingOrder';

/** How many of the oldest working tickets the hero grid shows before pointing to the full pass. */
const PASS_GRID_SIZE = 9;

/** How often the ages on screen re-read the clock. */
const TICK_MS = 15_000;

type Lane = 'all' | 'focus' | 'new' | 'kitchen' | 'ready' | 'unpaid';

/** `statuses: null` means the lane is not about status — see `inLane` below. */
const LANES: { value: Lane; label: string; statuses: OrderStatus[] | null }[] = [
  { value: 'all', label: 'All', statuses: null },
  { value: 'focus', label: 'Needs you', statuses: null },
  { value: 'new', label: 'New', statuses: ['PENDING'] },
  { value: 'kitchen', label: 'In the kitchen', statuses: ['ACCEPTED', 'PREPARING'] },
  // Covers a delivery ticket already dispatched too, or it would fall out of every lane once it leaves READY.
  { value: 'ready', label: 'Ready', statuses: ['READY', 'OUT_FOR_DELIVERY', 'SETTLE'] },
  { value: 'unpaid', label: 'Awaiting payment', statuses: ['UNPAID'] },
];

/**
 * §26. The opening screen answers three questions in the order a restaurant
 * asks them: is anything waiting on me, how is today going, and is anything
 * about the menu quietly broken. Nothing here is a number for its own sake —
 * every tile is either an action or a comparison.
 *
 * The pass is the one question that never waits, so it leads: a full-width
 * hero, not a panel sharing a row with sales figures, with the same
 * accept/advance/cancel moves the full queue has — nobody should have to
 * leave the dashboard to touch a ticket.
 */
export function Dashboard() {
  const staff = useStaff();
  const { menu, orders: queue, reloadOrders, applyOrder } = useDashboard();
  const history = useAsync(() => storeOrders(staff), [staff]);
  // Today's numbers are the branch being worked in, so the tiles agree with the pass beneath them.
  const revenue = useAsync(() => fetchRevenueComparison(staff, 'today', staff.branchId), [staff]);
  const orderComparison = useAsync(() => fetchOrderComparison(staff, 'today', staff.branchId), [staff]);
  // Below the fold: these wait (still showing their loading state) until scrolled near.
  const [lowerNear, lowerRef] = useNearViewport();
  const [branchesNear, branchesRef] = useNearViewport();
  const [trendPeriod, setTrendPeriod] = useState<TrendPeriod>('week');
  const trend = useAsync(() => (lowerNear ? fetchRevenueTrend(staff, trendPeriod, staff.branchId) : notYet()), [staff, trendPeriod, lowerNear]);
  // Pinned to page load, so a late fetch asks for exactly what an immediate one would have.
  const [loadedAt] = useState(() => new Date().toISOString());
  const topDishes = useAsync(
    () => (lowerNear ? fetchTopSellingDishes(staff, loadedAt, undefined, staff.branchId) : notYet()),
    [staff, loadedAt, lowerNear],
  );
  // The comparison across locations only means something with more than one to compare.
  const compareBranches = BRANCHES_ENABLED && (staff.branches?.length ?? 0) > 1;
  const branchPerformance = useAsync(
    () => (!compareBranches ? Promise.resolve([]) : branchesNear ? fetchBranchPerformance() : notYet()),
    [staff, compareBranches, branchesNear],
  );
  // A plan without analytics answers these with FEATURE_LOCKED. That is the plan talking, not something broken.
  // Today's figures come from the server, so they are re-read as orders move — otherwise a screen left open all shift goes stale.
  useRefreshOnOrderChange(queue, () => {
    revenue.reload();
    orderComparison.reload();
    topDishes.reload();
  });
  const analyticsLocked = isFeatureLocked(revenue.error) || isFeatureLocked(orderComparison.error);
  const trendLocked = isFeatureLocked(trend.error);
  const branchesLocked = isFeatureLocked(branchPerformance.error);
  const now = useNow(TICK_MS);
  const [lane, setLane] = useState<Lane>('all');
  const { pending, run } = useCommand();

  const orders = history.data;
  const today = useMemo(() => (orders ? periodReport(orders, 'today') : null), [orders]);
  const bestSellers = useMemo(() => (topDishes.data ?? []).slice(0, 5), [topDishes.data]);

  const feedback = useMemo(() => feedbackSummary(menu.dishes), [menu.dishes]);
  const { dishDecisionRate } = funnel();

  const working = useMemo(
    () => queue.filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED'),
    [queue],
  );
  const waiting = working.filter((o) => o.status === 'PENDING');
  const { setPayingId, payingOrder } = usePayingOrder(working);
  const menuDishes = useMemo(() => menu.dishes.filter((d) => !d.isArchived && d.isAvailable), [menu.dishes]);

  /** The same clocks the full pass runs on — one sweep per tick, read by every lane and card. */
  const flags = useMemo(() => focusMap(working, now), [working, now]);
  const orderSheet = useOrderSheet({ orders: queue, flags, now, onApply: applyOrder, onResync: reloadOrders, onTakePayment: (o) => setPayingId(o.id) });

  const inLane = useMemo(
    () => (value: Lane, order: Order) => {
      if (value === 'focus') return flags.has(order.id);
      const definition = LANES.find((l) => l.value === value)!;
      return definition.statuses ? definition.statuses.includes(order.status) : true;
    },
    [flags],
  );

  const laneCounts = useMemo(() => {
    const counts = {} as Record<Lane, number>;
    for (const l of LANES) counts[l.value] = working.filter((o) => inLane(l.value, o)).length;
    return counts;
  }, [working, inLane]);

  const filtered = useMemo(
    () => working.filter((o) => inLane(lane, o)).sort(byUrgencyThenAge(flags)),
    [working, inLane, lane, flags],
  );

  const shown = filtered.slice(0, PASS_GRID_SIZE);
  const hiddenCount = filtered.length - shown.length;
  const overdue = laneCounts.focus;

  return (
    <>
      <div className="animate-rise">
      <PageTitle
        title={greeting(staff.name)}
        subtitle={
          overdue > 0
            ? `${overdue} ticket${overdue === 1 ? '' : 's'} past due on the pass.`
            : waiting.length > 0
              ? `${waiting.length} order${waiting.length === 1 ? '' : 's'} waiting to be accepted.`
              : working.length > 0
                ? `${working.length} active order${working.length === 1 ? '' : 's'} on the pass.`
                : 'Nothing is waiting to be accepted right now.'
        }
        action={
          <Link
            to="/admin/orders"
            className={cx(
              'inline-flex h-10 items-center gap-2 rounded-full px-4 text-[14px] font-semibold transition-move active:scale-95 text-white',
              waiting.length > 0 ? 'bg-flame shadow-flame' : 'bg-surface-2 text-ink/50 ring-1 ring-hairline ring-inset',
            )}
          >
            Open the pass
            {waiting.length > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-bg/30 px-1.5 text-[11px] font-bold tnum">
                {waiting.length}
              </span>
            )}
          </Link>
        }
      />
      </div>

      {/* ── The pass: full-width, decorated, the first thing a shift sees ── */}
      <section className="relative mb-5 animate-rise overflow-hidden rounded-3xl bg-surface ring-1 ring-hairline ring-inset [animation-delay:60ms]">
        <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-flame-3/18 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-24 -left-16 size-64 rounded-full bg-flame-2/10 blur-3xl" aria-hidden />

        <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="relative flex size-2.5 shrink-0" aria-hidden>
              <span className={cx('absolute inline-flex size-full animate-breathe rounded-full', overdue > 0 ? 'bg-berry' : 'bg-mint')} />
              <span className={cx('relative inline-flex size-2.5 rounded-full', overdue > 0 ? 'bg-berry' : 'bg-mint')} />
            </span>
            <div>
              <h2 className={cx(DISPLAY, 'text-[19px] sm:text-[22px]')}>On the pass</h2>
              <p className={cx('mt-0.5 text-[12.5px]', overdue > 0 ? 'font-semibold text-berry-ink' : 'text-ink-3')}>
                {overdue > 0 ? `${overdue} past due · overdue tickets first` : 'Live tickets, oldest first'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="overflow-x-auto no-scrollbar">
              <Segmented
                label="Lane"
                value={lane}
                onChange={setLane}
                options={LANES.map((l) => ({
                  value: l.value,
                  label: `${l.label}${laneCounts[l.value] ? ` (${laneCounts[l.value]})` : ''}`,
                }))}
              />
            </div>
            <Link to="/admin/orders" className="hidden shrink-0 text-[13px] font-semibold text-flame-1 sm:inline">
              All orders
            </Link>
          </div>
        </div>

        <div className="relative p-4 sm:p-5">
          {working.length === 0 ? (
            <Empty
              image="/empty.svg"
              title="The kitchen is clear"
              message="A new ticket will appear here the moment a table orders."
            />
          ) : filtered.length === 0 ? (
            <p className="px-4 py-14 text-center text-[13.5px] text-ink-3">Nothing in this lane right now.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((order, i) => (
                <PassCardV2
                  key={order.id}
                  order={order}
                  index={i}
                  focus={flags.get(order.id) ?? null}
                  now={now}
                  onApply={applyOrder}
                  onResync={reloadOrders}
                  onTakePayment={(o) => setPayingId(o.id)}
                  onOpenDetail={orderSheet.open}
                />
              ))}
              {hiddenCount > 0 && (
                <Link
                  to="/admin/orders"
                  className="grid place-items-center gap-1 rounded-2xl border border-dashed border-hairline-strong px-4 py-6 text-center transition-move hover:bg-surface-2 active:scale-[0.98]"
                >
                  <span className="text-[16px] font-bold tnum text-flame-1">+{hiddenCount}</span>
                  <span className="text-[12.5px] font-semibold text-ink-3">more on the pass</span>
                </Link>
              )}
            </div>
          )}
        </div>
      </section>

      <div className="mb-5 grid grid-cols-3 gap-3">
<Rise ms={100}>
        <StatTile
          label="Orders today"
          value={orderComparison.data ? String(orderComparison.data.current) : '—'}
          change={analyticsLocked ? undefined : orderComparison.data ? orderComparison.data.differencePercentage / 100 : null}
          sub={analyticsLocked ? 'Not in your plan' : 'vs yesterday'}
          variant="primary"
        />
        </Rise>
<Rise ms={160}>
        <StatTile
          label="Revenue today"
          value={revenue.data ? formatMoney(revenue.data.current, menu.restaurant.currency) : '—'}
          change={analyticsLocked ? undefined : revenue.data ? revenue.data.differencePercentage / 100 : null}
          sub={analyticsLocked ? 'Not in your plan' : 'vs yesterday'}
          variant="primary"
        />
        </Rise>
<Rise ms={220}>
        <StatTile
          label="Average order"
          value={today ? formatMoney(today.current.averageOrder, menu.restaurant.currency) : '—'}
          sub={today ? `${today.current.covers} dishes served` : undefined}
          variant="primary"
        />
        </Rise>
      </div>

      <LowStockPanel />

      {compareBranches && (
        <div ref={branchesRef}>
        <Panel title="Branches" hint="Last 30 days, by revenue" bare className="mb-4 animate-rise [animation-delay:300ms]">
          {branchPerformance.loading && !branchPerformance.data ? (
            <Loading label="Comparing branches…" />
          ) : branchesLocked ? (
            <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">
              Comparing branches is not in your current plan.{' '}
              <Link to="/admin/plan" className="font-semibold text-flame-1">
                See what it includes
              </Link>
            </p>
          ) : (branchPerformance.data ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">No orders at any branch yet.</p>
          ) : (
            (branchPerformance.data ?? []).map((branch, n) => (
              <Row key={branch.branchId} className="animate-rise" style={rise(380 + Math.min(n, 8) * 45)}>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">
                  {branch.branchName}
                  {branch.branchId === staff.branchId && <span className="ml-1.5 font-normal text-ink-4">(here)</span>}
                </span>
                <span className="shrink-0 text-[13px] tnum text-ink-4">{branch.completed} orders</span>
                <span className="w-28 shrink-0 text-right text-[14px] font-bold tnum text-flame-1">
                  {formatMoney(branch.grossRevenue, menu.restaurant.currency)}
                </span>
              </Row>
            ))
          )}
        </Panel>
        </div>
      )}

      <div ref={lowerRef} className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="Selling today" hint="By dishes served" bare className="animate-rise [animation-delay:340ms]">
          {topDishes.loading && !topDishes.data ? (
            <Loading label="Counting today…" />
          ) : bestSellers.length === 0 ? (
            <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">Nothing has sold yet today.</p>
          ) : (
            bestSellers.map((dish, n) => (
              <Row key={dish.dishId} className="animate-rise" style={rise(420 + Math.min(n, 8) * 45)}>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{dish.dishName}</span>
                <span className="shrink-0 text-[13.5px] tnum text-ink-3">
                  {formatMoney(dish.totalAmount, menu.restaurant.currency)}
                </span>
                <span className="w-12 shrink-0 text-right text-[14px] font-bold tnum text-flame-1">×{dish.orderCount}</span>
              </Row>
            ))
          )}
        </Panel>

        <Rise ms={380}>
        <RevenueTrendChart
          trend={trend.data}
          period={trendPeriod}
          onPeriodChange={setTrendPeriod}
          loading={trend.loading}
          failed={trend.error !== null && !trendLocked}
          locked={trendLocked}
          onRetry={trend.reload}
          currency={menu.restaurant.currency}
        />
        </Rise>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
<Rise ms={420}>
        <StatTile
          label="Restaurant rating"
          value={feedback.restaurantRating ? `${feedback.restaurantRating.toFixed(2)} ★` : '—'}
          sub={`${feedback.reviewCount.toLocaleString()} verified reviews`}
          variant="subtle"
        />
        </Rise>
<Rise ms={480}>
        <StatTile
          label="Would order again"
          value={feedback.recommendRate !== null ? `${Math.round(feedback.recommendRate * 100)}%` : '—'}
          sub="across rated dishes"
          variant="subtle"
        />
        </Rise>
<Rise ms={540}>
        <StatTile
          label="Dishes without ratings"
          value={String(feedback.unratedDishes)}
          sub={`of ${feedback.ratedDishes + feedback.unratedDishes} on the menu`}
          variant="subtle"
        />
        </Rise>
<Rise ms={600}>
        <StatTile
          label="Dish decision rate"
          value={dishDecisionRate !== null ? `${Math.round(dishDecisionRate * 100)}%` : '—'}
          sub="dish page → added to cart"
          variant="subtle"
        />
        </Rise>
      </div>

      {orderSheet.sheet}

      {payingOrder?.tableId && <TablePaySheet order={payingOrder} onClose={() => setPayingId(null)} onPaid={reloadOrders} />}
      <PaymentSheet
        table={payingOrder && !payingOrder.tableId ? floorBillSubject(payingOrder) : null}
        orders={payingOrder && !payingOrder.tableId ? [payingOrder] : []}
        dishes={menuDishes}
        restaurantName={menu.restaurant.name}
        legalName={menu.restaurant.legalName}
        vatPanNumber={menu.restaurant.vatPanNumber}
        vatRegistered={menu.restaurant.vatRegistered}
        serviceChargeRate={menu.restaurant.serviceChargeRate}
        taxRate={menu.restaurant.taxRate}
        pending={pending}
        onClose={() => setPayingId(null)}
        onSettle={(changes) => {
          if (!payingOrder) return Promise.resolve(false);
          const order = payingOrder;
          return run(
            order.id,
            () => completeOrderPayment(staff, order, changes.items, changes.method, changes.discount, changes.redeemPoints, changes.customerId, changes.credit, changes.paidNow, changes.dueInDays),
            `${order.reference} paid up`,
          ).then((ok) => {
            if (ok) reloadOrders();
            return ok;
          });
        }}
        onEndSession={() => setPayingId(null)}
        onShowQr={() => setPayingId(null)}
      />
    </>
  );
}

const rise = (ms: number) => ({ animationDelay: `${ms}ms` });

/** Never settles, so `useAsync` stays in its loading state until the real request replaces it. */
const notYet = (): Promise<never> => new Promise<never>(() => {});

/** Latches true once the element comes within 400px of the viewport (or at once where IntersectionObserver is missing). */
function useNearViewport() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near || !el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [el, near]);
  return [near, setEl] as const;
}

function Rise({ ms, children }: { ms: number; children: ReactNode }) {
  return (
    <div className="animate-rise *:h-full" style={rise(ms)}>
      {children}
    </div>
  );
}

function greeting(name: string): string {
  const hour = new Date().getHours();
  const first = name.split(' ')[0];
  if (hour < 11) return `Good morning, ${first}`;
  if (hour < 17) return `Good afternoon, ${first}`;
  return `Good evening, ${first}`;
}
