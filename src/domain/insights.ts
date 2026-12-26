/** What `GET /restaurant/analytics/insights` answers: setup gaps plus demand signals for the month so far. */
export type InsightSeverity = 'high' | 'medium' | 'low';
export type InsightArea = 'menu' | 'inventory' | 'loyalty' | 'payments' | 'settings' | 'customers' | 'tables' | 'offers';

export interface InsightItem {
  id: string;
  name: string;
  /** One line of context for items that aren't dishes ("12 orders, none by QR"). */
  detail?: string;
  /** Setup gaps this dish also has ("photo", "recipe"…), so a slow seller can be told from a badly presented one. */
  gaps?: string[];
  /** Dishes only: this month so far (revenue in minor units). */
  units?: number;
  revenue?: number;
  /** Dropping dishes only: last month's total, and what that pace predicts for this far into the month. */
  previousUnits?: number;
  expectedUnits?: number;
}

export interface Insight {
  id: string;
  severity: InsightSeverity;
  area: InsightArea;
  message: string;
  count: number;
  /** Dish checks only: dishes checked, and the share of sales the affected ones carry (0–100). */
  total?: number;
  salesPct?: number;
  /** Everything the message is about, biggest sellers first. */
  items: InsightItem[];
}

export interface SetupCheck {
  id: string;
  label: string;
  area: InsightArea;
  passed: boolean;
}

export interface InsightsReport {
  range: { from: string; to: string };
  setup: { score: number; gaps: Insight[]; checks: SetupCheck[] };
  /** False early in the month: too little data to say anything about demand. */
  performance: { ready: boolean; insights: Insight[] };
}

export const SEVERITY_LABEL: Record<InsightSeverity, string> = { high: 'Fix first', medium: 'Worth fixing', low: 'When you can' };

/** Where each area is fixed. The API names the area; the app owns its own routes. */
export const AREA_ACTION: Record<InsightArea, { to: string; label: string }> = {
  menu: { to: '/admin/menu', label: 'Open menu' },
  inventory: { to: '/admin/inventory', label: 'Open inventory' },
  loyalty: { to: '/admin/settings', label: 'Open settings' },
  payments: { to: '/admin/payment-modes', label: 'Open payment methods' },
  settings: { to: '/admin/settings', label: 'Open settings' },
  customers: { to: '/admin/customers', label: 'Open customers' },
  tables: { to: '/admin/tables', label: 'Open tables' },
  offers: { to: '/admin/offers', label: 'Open offers' },
};

/** The page an item's name opens, or null when it is not a thing with a page (a quiet stretch, an order type). */
export const itemPath = (insight: Insight, item: InsightItem): string | null => {
  switch (insight.id) {
    case 'ingredient-no-cost':
      return `/admin/inventory/${item.id}`;
    case 'lapsed-regulars':
      return `/admin/customers/${item.id}`;
    case 'low-qr-use':
      return `/admin/tables/${item.id}`;
    case 'dead-hours':
    case 'orders-no-customer':
      return null;
    default:
      return `/admin/menu/${item.id}`;
  }
};

export const gapText = (gap: string): string => (gap === 'price' ? 'price is 0' : `no ${gap}`);
