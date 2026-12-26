import { categoryMix, prepTime, tableTurnover, weekdayHourGrid } from './analyticsExtras';
import type { CategoryShare, PrepTime } from './analyticsExtras';
import { changeRatio, dailySeries, dishPerformance, periodReport, rankedByRating, rankedByReorder } from './adminMetrics';
import type { Period, Window } from './adminMetrics';
import type { Dish, MenuCategory, Minor, Order, OrderType } from './types';

/**
 * What `GET /restaurant/analytics/report` answers: every figure the Analytics page shows, already added up.
 * The page never receives orders. In demo mode (no backend) `buildReportFromOrders` produces the same shape
 * from the local store, so the page has one code path.
 */

export interface ReportFigure {
  current: number;
  previous: number;
  /** Percent, 12.5 = +12.5%. */
  differencePercentage: number;
}

export interface ReportDish {
  dishId: string;
  name: string;
  isAvailable: boolean;
  isArchived: boolean;
  units: number;
  revenue: Minor;
  avgRating: number | null;
  ratingCount: number;
  recommendRate: number | null;
}

/** What suggestions added: the cart strip, the waiter's "ask about" chips, the post-order "anything else?". */
export interface UpsellReport {
  /** Orders with at least one suggested item, and those items' count and value. */
  orders: number;
  items: number;
  revenue: Minor;
  /** Share of all orders (0..1) that carried a suggested item, and the same for the period before; null with no orders. */
  attachRate: number | null;
  previousAttachRate: number | null;
  bySource: { source: string; orders: number; items: number; revenue: Minor }[];
}

/** What one staff member put on orders: lines they added at the till or to a table. Diners' own orders have no staff member. */
export interface WaiterRow {
  memberId: string;
  name: string;
  orders: number;
  items: number;
  revenue: Minor;
  /** Orders where one of their lines was a suggested item, and those lines. */
  upsellOrders: number;
  upsellItems: number;
  upsellRevenue: Minor;
}

export interface AnalyticsReport {
  period: Period;
  /** ISO instants; the window every figure below covers. */
  range: { from: string; to: string };
  summary: {
    revenue: ReportFigure;
    orders: ReportFigure;
    averageOrder: ReportFigure;
    cancelled: { current: number; previous: number; tickets: number };
    dishesServed: number;
  };
  /** Every restaurant-local day of the window, oldest first. `date` is "2026-01-14". */
  dailyRevenue: { date: string; revenue: Minor }[];
  /** `[weekday 0 = Monday .. 6][hour 0..23]` */
  weekdayHours: number[][];
  categories: CategoryShare[];
  /** Non-cancelled orders per type, most orders first; a type with none is absent. */
  orderTypes: { orderType: OrderType; orders: number; total: Minor }[];
  tables: { tableId: string; name: string; orders: number; revenue: Minor; averageMinutes: number | null }[];
  prep: PrepTime;
  dishes: {
    mostOrdered: ReportDish[];
    leastOrdered: ReportDish[];
    bestRated: ReportDish[];
    worstRated: ReportDish[];
    reorder: ReportDish[];
  };
  upsell: UpsellReport;
}

/** Whole local days, `from` and `to` inclusive, as "YYYY-MM-DD". */
export interface DateRange {
  from: string;
  to: string;
}

const LIMIT = 8;
/** Keep in step with the backend: only a dish that scores below this is "worst". */
export const WORST_RATING_BELOW = 4.2;
const percent = (ratio: number | null, current: number): number =>
  ratio === null ? (current > 0 ? 100 : 0) : Number((ratio * 100).toFixed(2));
const localDate = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function orderTypeTotals(orders: Order[], from: number, to: number): AnalyticsReport['orderTypes'] {
  const rows = new Map<OrderType, { orderType: OrderType; orders: number; total: Minor }>();
  for (const order of orders) {
    const placed = Date.parse(order.createdAt);
    if (placed < from || placed >= to || order.status === 'CANCELLED') continue;
    const row = rows.get(order.orderType) ?? { orderType: order.orderType, orders: 0, total: 0 };
    row.orders += 1;
    row.total += order.total;
    rows.set(order.orderType, row);
  }
  return [...rows.values()].sort((a, b) => b.orders - a.orders);
}

/** The days themselves, then the same number of days straight before them to compare against. */
function customWindow({ from, to }: DateRange): Window {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = new Date(fy, fm - 1, fd).getTime();
  const end = new Date(ty, tm - 1, td + 1).getTime();
  return { from: start, to: end - 1, prevFrom: start - (end - start), prevTo: start - 1 };
}

/** Calendar days from `from` through `to`, both included. */
function localDayCount(from: number, to: number): number {
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  const last = new Date(to);
  last.setHours(0, 0, 0, 0);
  let days = 0;
  for (; day.getTime() <= last.getTime(); day.setDate(day.getDate() + 1)) days++;
  return days;
}

/** Demo mode only: the same report, summed in the browser from the local store. */
export function buildReportFromOrders(
  orders: Order[],
  dishes: Dish[],
  categories: MenuCategory[],
  period: Period,
  now: number = Date.now(),
  custom?: DateRange,
): AnalyticsReport {
  const report = periodReport(orders, period, now, custom && customWindow(custom));
  const { from, to } = report.window;
  const { current, previous } = report;

  const performance: ReportDish[] = dishPerformance(orders, dishes, from, to).map((d) => ({
    dishId: d.dishId,
    name: d.name,
    isAvailable: d.isAvailable,
    isArchived: d.isArchived,
    units: d.units,
    revenue: d.revenue,
    avgRating: d.avgRating,
    ratingCount: d.ratingCount,
    recommendRate: d.recommendRate,
  }));
  const asReport = (rows: { dishId: string }[]): ReportDish[] =>
    rows.map((row) => performance.find((d) => d.dishId === row.dishId)!).slice(0, LIMIT);
  const asRows = performance.map((d) => ({ ...d, orders: 0 }));

  const hours = weekdayHourGrid(orders, from, to);
  return {
    period,
    range: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
    summary: {
      revenue: { current: current.revenue, previous: previous.revenue, differencePercentage: percent(report.revenueChange, current.revenue) },
      orders: { current: current.orders, previous: previous.orders, differencePercentage: percent(report.orderChange, current.orders) },
      averageOrder: {
        current: current.averageOrder,
        previous: previous.averageOrder,
        differencePercentage: percent(changeRatio(current.averageOrder, previous.averageOrder), current.averageOrder),
      },
      cancelled: { current: current.cancelled, previous: previous.cancelled, tickets: current.orders + current.cancelled },
      dishesServed: current.covers,
    },
    dailyRevenue: dailySeries(orders, localDayCount(from, to), to).map((p) => ({ date: localDate(p.day), revenue: p.revenue })),
    weekdayHours: hours,
    categories: categoryMix(orders, dishes, categories, from, to),
    orderTypes: orderTypeTotals(orders, from, to),
    tables: tableTurnover(orders, from, to)
      .slice(0, LIMIT)
      .map((t) => ({ tableId: t.tableId, name: t.name, orders: t.orders, revenue: t.revenue, averageMinutes: t.avgMinutes })),
    prep: prepTime(orders, from, to),
    // The offline demo has no suggestions to attribute.
    upsell: { orders: 0, items: 0, revenue: 0, attachRate: null, previousAttachRate: null, bySource: [] },
    dishes: {
      mostOrdered: performance
        .filter((d) => d.units > 0)
        .sort((a, b) => b.units - a.units)
        .slice(0, LIMIT),
      leastOrdered: performance
        .filter((d) => !d.isArchived && d.isAvailable)
        .sort((a, b) => a.units - b.units)
        .slice(0, LIMIT),
      bestRated: asReport(rankedByRating(asRows, 'best')),
      worstRated: asReport(rankedByRating(asRows, 'worst').filter((d) => (d.avgRating ?? 5) < WORST_RATING_BELOW)),
      reorder: asReport(rankedByReorder(asRows)),
    },
  };
}
