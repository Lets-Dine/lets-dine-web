import type { StaffRole } from './types';

/**
 * §50. Three roles, one table. STAFF work the pass and nothing else; MANAGER
 * runs the restaurant; OWNER additionally owns money and people.
 *
 * The UI asks `can()` before rendering a control *and* the API asks it again
 * before performing the action — a hidden button is a courtesy, not a rule.
 */
export type Permission =
  | 'orders:view'
  | 'orders:advance'
  | 'orders:cancel'
  | 'menu:view'
  | 'menu:edit'
  | 'menu:price'
  | 'tables:view'
  | 'tables:edit'
  | 'reviews:view'
  | 'analytics:view'
  | 'settings:view'
  | 'settings:edit'
  | 'audit:view'
  | 'payments:view'
  | 'finance:view'
  | 'payments:discount'
  | 'payments:split'
  | 'customers:view'
  | 'customers:edit'
  | 'ledger:view'
  | 'ledger:manage'
  | 'ledger:reopen'
  | 'inventory:view'
  | 'inventory:manage'
  | 'billing:view'
  | 'billing:manage';

const STAFF: Permission[] = ['orders:view', 'orders:advance', 'menu:view', 'tables:view', 'payments:view', 'customers:view'];

const MANAGER: Permission[] = [
  ...STAFF,
  'orders:cancel',
  'menu:edit',
  'menu:price',
  'tables:edit',
  'reviews:view',
  'analytics:view',
  'settings:view',
  'audit:view',
  'payments:discount',
  'payments:split',
  'customers:edit',
  // The Finance menu: sales, receivables, the books. Owner and manager only — staff take payment on an order, nothing more.
  'finance:view',
  // Expenses and the cash-up: a manager keeps the books.
  'ledger:view',
  'ledger:manage',
  // Stock is bought and counted by whoever keeps the books.
  'inventory:view',
  'inventory:manage',
  // The plan's status and usage — what the restaurant is on and when it needs attention. No money.
  'billing:view',
];

const GRANTS: Record<StaffRole, Permission[]> = {
  STAFF,
  MANAGER,
  // Prices, invoices and changing plan: the owner is who commits the restaurant to a plan.
  OWNER: [...MANAGER, 'settings:edit', 'billing:manage', 'ledger:reopen'],
};

/** A bare base role, or a role plus the server's resolved list for someone with a custom role or overrides. */
export type PermissionSubject = StaffRole | { role: StaffRole; permissions?: Permission[] };

/**
 * `finance:view` is a UI-only gate for the sidebar's Finance group; the server never heard of it. It follows `ledger:view`
 * (today: manager and up), so a custom role that holds the books sees the Finance menu without a second thing to tick.
 */
const UI_ALIAS: Partial<Record<Permission, Permission>> = { 'finance:view': 'ledger:view' };

export function can(subject: PermissionSubject, permission: Permission): boolean {
  const { role, permissions } = typeof subject === 'string' ? { role: subject, permissions: undefined } : subject;
  // An owner is never narrowed, so a restaurant cannot lock its own owner out.
  if (role === 'OWNER') return GRANTS.OWNER.includes(permission);
  const list = permissions ?? GRANTS[role];
  return list.includes(UI_ALIAS[permission] ?? permission);
}

/** What a base role holds, for showing "Manager: …" next to a custom role or override. */
export const roleGrants = (role: StaffRole): Permission[] => GRANTS[role];

/** What an editor can tick: every permission the server knows (not the UI-only alias), grouped the way people think about them. */
export const PERMISSION_GROUPS: { label: string; items: { permission: Permission; label: string; hint?: string }[] }[] = [
  {
    label: 'Orders',
    items: [
      { permission: 'orders:view', label: 'See orders' },
      { permission: 'orders:advance', label: 'Take and advance orders', hint: 'Place, accept, serve and collect payment' },
      { permission: 'orders:cancel', label: 'Cancel orders and remove served items' },
    ],
  },
  {
    label: 'Menu',
    items: [
      { permission: 'menu:view', label: 'See the menu' },
      { permission: 'menu:edit', label: 'Edit dishes, categories and combos' },
      { permission: 'menu:price', label: 'Change prices' },
    ],
  },
  {
    label: 'Tables and reviews',
    items: [
      { permission: 'tables:view', label: 'See tables' },
      { permission: 'tables:edit', label: 'Edit tables and floors' },
      { permission: 'reviews:view', label: 'See reviews' },
    ],
  },
  {
    label: 'Payments and customers',
    items: [
      { permission: 'payments:view', label: 'See payments' },
      { permission: 'payments:discount', label: 'Give discounts and approve them', hint: 'Needs an approval PIN' },
      { permission: 'payments:split', label: 'Split bills' },
      { permission: 'customers:view', label: 'See customers' },
      { permission: 'customers:edit', label: 'Edit customers and loyalty' },
    ],
  },
  {
    label: 'The books',
    items: [
      { permission: 'ledger:view', label: 'See expenses and the cash book', hint: 'Also shows the Finance menu' },
      { permission: 'ledger:manage', label: 'Record expenses, refunds and cash-ups' },
      { permission: 'ledger:reopen', label: 'Reopen a closed cash-up', hint: 'Undoes a manager’s count' },
      { permission: 'inventory:view', label: 'See stock' },
      { permission: 'inventory:manage', label: 'Buy and count stock' },
    ],
  },
  {
    label: 'Business',
    items: [
      { permission: 'analytics:view', label: 'See analytics' },
      { permission: 'audit:view', label: 'See the audit log' },
      { permission: 'settings:view', label: 'See settings and the team' },
      { permission: 'settings:edit', label: 'Change settings and manage the team', hint: 'Can create roles and give others access' },
      { permission: 'billing:view', label: 'See the plan and usage' },
      { permission: 'billing:manage', label: 'Change the plan and pay invoices' },
    ],
  },
];

export const ROLE_LABEL: Record<StaffRole, string> = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  STAFF: 'Staff',
};

export const ROLE_SCOPE: Record<StaffRole, string> = {
  OWNER: 'Everything, including settings, fees and the plan',
  MANAGER: 'Menu, tables, orders, reviews, analytics and the plan status',
  STAFF: 'The order queue and the tables',
};
