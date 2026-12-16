import { isRevenue } from './adminMetrics';
import type { Dish, MenuCategory, Minor, Order } from './types';

/** Orders placed inside the window, cancelled ones included — callers filter with `isRevenue`. */
function placedIn(orders: Order[], from: number, to: number): Order[] {
  return orders.filter((o) => {
    const at = Date.parse(o.createdAt);
    return at >= from && at <= to;
  });
}

/* ── Day × hour ────────────────────────────────────────────────────── */

/** Orders per weekday (Monday first) and hour of day — what a rota is built from. */
export function weekdayHourGrid(orders: Order[], from: number, to: number): number[][] {
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const order of placedIn(orders, from, to)) {
    if (!isRevenue(order)) continue;
    const at = new Date(order.createdAt);
    grid[(at.getDay() + 6) % 7][at.getHours()] += 1;
  }
  return grid;
}

/* ── Category mix ──────────────────────────────────────────────────── */

export interface CategoryShare {
  categoryId: string;
  name: string;
  emoji: string;
  revenue: Minor;
  units: number;
  /** Fraction of the window's item revenue, 0–1. */
  share: number;
}

/** Item revenue by menu category, largest first. A dish archived out of the menu lands in "Other". */
export function categoryMix(orders: Order[], dishes: Dish[], categories: MenuCategory[], from: number, to: number): CategoryShare[] {
  const categoryOf = new Map(dishes.map((d) => [d.id, d.categoryId]));
  const rows = new Map<string, CategoryShare>();
  for (const c of categories) rows.set(c.id, { categoryId: c.id, name: c.name, emoji: c.emoji, revenue: 0, units: 0, share: 0 });
  let total = 0;

  for (const order of placedIn(orders, from, to)) {
    if (!isRevenue(order)) continue;
    for (const item of order.items) {
      if (item.status === 'CANCELLED') continue;
      let row = rows.get(categoryOf.get(item.dishId) ?? '');
      if (!row) {
        row = rows.get('other') ?? { categoryId: 'other', name: 'Other', emoji: '🍽️', revenue: 0, units: 0, share: 0 };
        rows.set('other', row);
      }
      const amount = item.unitPrice * item.quantity;
      row.revenue += amount;
      row.units += item.quantity;
      total += amount;
    }
  }

  return [...rows.values()]
    .filter((r) => r.revenue > 0)
    .map((r) => ({ ...r, share: total ? r.revenue / total : 0 }))
    .sort((a, b) => b.revenue - a.revenue);
}

/* ── Table turnover ────────────────────────────────────────────────── */

export interface TableTurnover {
  tableId: string;
  name: string;
  orders: number;
  revenue: Minor;
  /** Mean minutes from the order being placed to it being completed; null until one has finished. */
  avgMinutes: number | null;
}

const minutesBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / 60_000;

/** Dine-in tables ranked by revenue. Order-to-complete stands in for seat-to-paid: a session is not stored per visit. */
export function tableTurnover(orders: Order[], from: number, to: number): TableTurnover[] {
  const rows = new Map<string, TableTurnover & { minutes: number; finished: number }>();
  for (const order of placedIn(orders, from, to)) {
    if (!isRevenue(order) || !order.tableId) continue;
    const row =
      rows.get(order.tableId) ??
      { tableId: order.tableId, name: order.tableName ?? 'Table', orders: 0, revenue: 0, avgMinutes: null, minutes: 0, finished: 0 };
    row.orders += 1;
    if (order.status === 'COMPLETED') {
      row.revenue += order.total;
      if (order.completedAt) {
        row.minutes += minutesBetween(order.createdAt, order.completedAt);
        row.finished += 1;
      }
    }
    rows.set(order.tableId, row);
  }
  return [...rows.values()]
    .map(({ minutes, finished, ...row }) => ({ ...row, avgMinutes: finished ? minutes / finished : null }))
    .sort((a, b) => b.revenue - a.revenue);
}

/* ── Prep time ─────────────────────────────────────────────────────── */

export interface StageDuration {
  averageMinutes: number | null;
  samples: number;
}

export interface PrepTime {
  /** Mean minutes from preparing (or accepted) to ready across all order types. */
  averageMinutes: number | null;
  /** 9 in 10 dishes were ready within this. */
  p90Minutes: number | null;
  samples: number;
  stages?: {
    placedToPreparing: StageDuration;
    preparingToReady: StageDuration;
    readyToServed: StageDuration;
    placedToServed: StageDuration;
    placedToCompleted: StageDuration;
  };
  slowest: {
    dishId: string;
    name: string;
    averageMinutes: number;
    samples: number;
    placedToPreparingMinutes?: number | null;
    preparingToReadyMinutes?: number | null;
    readyToServedMinutes?: number | null;
  }[];
}

/**
 * Stage durations across all order types (dine-in, takeaway/pickup, delivery),
 * measured from per-dish `preparingAt`, `readyAt`, and `servedAt` timestamps (with a fallback
 * to `statusUpdatedAt` on legacy still-READY lines).
 */
export function prepTime(orders: Order[], from: number, to: number): PrepTime {
  const all: number[] = [];
  const placedToPrep: number[] = [];
  const prepToReady: number[] = [];
  const readyToServed: number[] = [];
  const placedToServed: number[] = [];
  const placedToCompleted: number[] = [];
  const perDish = new Map<
    string,
    { name: string; total: number; n: number; p2pSum: number; p2pN: number; p2rSum: number; p2rN: number; r2sSum: number; r2sN: number }
  >();

  for (const order of placedIn(orders, from, to)) {
    if (!isRevenue(order)) continue;
    if (order.completedAt) {
      const m = minutesBetween(order.createdAt, order.completedAt);
      if (m >= 0) placedToCompleted.push(m);
    }
    for (const item of order.items) {
      if (item.status === 'CANCELLED') continue;
      const start = item.preparingAt ?? order.acceptedAt;
      const readyAt = item.readyAt ?? (item.status === 'READY' ? item.statusUpdatedAt : null);
      const p2p = item.preparingAt ? minutesBetween(order.createdAt, item.preparingAt) : null;
      const p2r = item.preparingAt && item.readyAt ? minutesBetween(item.preparingAt, item.readyAt) : null;
      const r2s = item.readyAt && item.servedAt ? minutesBetween(item.readyAt, item.servedAt) : null;
      const p2s = item.servedAt ? minutesBetween(order.createdAt, item.servedAt) : null;

      if (p2p !== null && p2p >= 0) placedToPrep.push(p2p);
      if (p2r !== null && p2r >= 0) prepToReady.push(p2r);
      if (r2s !== null && r2s >= 0) readyToServed.push(r2s);
      if (p2s !== null && p2s >= 0) placedToServed.push(p2s);

      if (!start || !readyAt) continue;
      const minutes = minutesBetween(start, readyAt);
      if (!(minutes >= 0)) continue;
      all.push(minutes);
      const row = perDish.get(item.dishId) ?? { name: item.dishNameSnapshot, total: 0, n: 0, p2pSum: 0, p2pN: 0, p2rSum: 0, p2rN: 0, r2sSum: 0, r2sN: 0 };
      row.total += minutes;
      row.n += 1;
      if (p2p !== null && p2p >= 0) {
        row.p2pSum += p2p;
        row.p2pN += 1;
      }
      if (p2r !== null && p2r >= 0) {
        row.p2rSum += p2r;
        row.p2rN += 1;
      }
      if (r2s !== null && r2s >= 0) {
        row.r2sSum += r2s;
        row.r2sN += 1;
      }
      perDish.set(item.dishId, row);
    }
  }

  const avg = (xs: number[]): StageDuration => ({ averageMinutes: xs.length ? xs.reduce((s, m) => s + m, 0) / xs.length : null, samples: xs.length });
  all.sort((a, b) => a - b);
  return {
    averageMinutes: all.length ? all.reduce((s, m) => s + m, 0) / all.length : null,
    p90Minutes: all.length ? all[Math.ceil(all.length * 0.9) - 1] : null,
    samples: all.length,
    stages: {
      placedToPreparing: avg(placedToPrep),
      preparingToReady: avg(prepToReady),
      readyToServed: avg(readyToServed),
      placedToServed: avg(placedToServed),
      placedToCompleted: avg(placedToCompleted),
    },
    slowest: [...perDish.entries()]
      .filter(([, r]) => r.n >= 1)
      .map(([dishId, r]) => ({
        dishId,
        name: r.name,
        averageMinutes: r.total / r.n,
        samples: r.n,
        placedToPreparingMinutes: r.p2pN ? r.p2pSum / r.p2pN : null,
        preparingToReadyMinutes: r.p2rN ? r.p2rSum / r.p2rN : null,
        readyToServedMinutes: r.r2sN ? r.r2sSum / r.r2sN : null,
      }))
      .sort((a, b) => b.averageMinutes - a.averageMinutes)
      .slice(0, 5),
  };
}

/* ── CSV ───────────────────────────────────────────────────────────── */

const pad = (n: number): string => String(n).padStart(2, '0');

/** Local "2026-03-02 12:00" — the same clock every figure on the page uses. */
export const localStamp = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const cell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  // A leading = + - @ (or tab / CR) makes a spreadsheet read the cell as a formula.
  const safe = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** One row per order in the window, money in major units (Rs. 12.50 → 12.5). Cancelled and unpaid orders are included at full total — filter on `status` before summing. */
export function ordersCsv(orders: Order[], from: number, to: number): string {
  const header = ['reference', 'placed_at', 'table', 'status', 'items', 'subtotal', 'service_charge', 'tax', 'delivery_fee', 'discount', 'total'];
  const lines = placedIn(orders, from, to)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .map((o) =>
      [
        o.reference,
        localStamp(o.createdAt),
        o.tableName ?? (o.orderType === 'DELIVERY' ? 'Delivery' : ''),
        o.status,
        o.items.reduce((n, i) => (i.status === 'CANCELLED' ? n : n + i.quantity), 0),
        o.subtotal / 100,
        o.serviceCharge / 100,
        o.tax / 100,
        o.deliveryFee / 100,
        o.discount / 100,
        o.total / 100,
      ]
        .map(cell)
        .join(','),
    );
  return [header.join(','), ...lines].join('\n');
}
