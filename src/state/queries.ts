import { useCallback, useMemo } from 'react';
import type { SetStateAction } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DATA_CHANGED_EVENT } from '../api/http';
import { listMoneyAccounts, listPaymentMethods } from '../api/moneyAccounts';
import type { MoneyAccount, PaymentMethodConfig } from '../api/moneyAccounts';
import { BRANCHES_ENABLED, ROLES_ENABLED, fetchPlans, listBranches, listCustomRoles, listFloors, listStaff } from '../api/staff';
import { fetchIngredients } from '../api/inventory';
import { fetchSuppliers } from '../api/suppliers';
import { listPrinters } from '../api/printers';
import { fetchBilledItems, subscribeToBilled } from '../api/staff';
import { can } from '../domain/permissions';
import type { Permission } from '../domain/permissions';
import type { StaffMember } from '../domain/types';
import { useAuth } from './AuthContext';
import type { AsyncState } from './useAsync';
import { queryClient } from './queryClient';

/*
 * Shared cache for the restaurant's reference lists (money accounts, payment methods, floors, staff…): read once,
 * then every sheet and page that needs one gets the cached copy. One-off reads stay on `useAsync`.
 */

const SCOPE = 'ref';

interface Resource<T> {
  name: string;
  fetch: (staff: StaffMember) => Promise<T>;
  /** Without it the server answers 403, so the list is just empty and no request goes out. */
  permission?: Permission;
  staleTime?: number;
  /** Read once per session and kept: only a write to it (see INVALIDATES) or signing out makes it be read again. */
  session?: boolean;
}

const MONEY_ACCOUNTS: Resource<MoneyAccount[]> = { name: 'money-accounts', fetch: listMoneyAccounts, permission: 'settings:view', session: true };
const PAYMENT_METHODS: Resource<PaymentMethodConfig[]> = { name: 'payment-methods', fetch: listPaymentMethods, permission: 'payments:view', session: true };
const BRANCHES = { name: 'branches', fetch: () => (BRANCHES_ENABLED ? listBranches() : Promise.resolve([])) };
const FLOORS = { name: 'floors', fetch: listFloors };
const ROSTER = { name: 'staff', fetch: listStaff };
const ROLES = { name: 'roles', fetch: () => (ROLES_ENABLED ? listCustomRoles() : Promise.resolve([])) };
// Stock and balances also move with orders and payments made elsewhere, so these go stale sooner.
const SUPPLIERS = { name: 'suppliers', fetch: () => fetchSuppliers(), staleTime: 60_000 };
const INGREDIENTS = { name: 'ingredients', fetch: () => fetchIngredients(), staleTime: 30_000 };
const PRINTERS = { name: 'printers', fetch: () => listPrinters() };
const PLANS = { name: 'plans', fetch: () => fetchPlans() };

/** A write to the path on the left makes these lists stale (a method shows its account's name, a member their role's). */
const INVALIDATES: [string, string[]][] = [
  ['/restaurant/money-accounts', ['money-accounts', 'payment-methods']],
  ['/restaurant/payment-methods', ['payment-methods']],
  ['/restaurant/branches', ['branches']],
  ['/restaurant/floors', ['floors']],
  ['/restaurant/staff', ['staff']],
  ['/restaurant/roles', ['roles', 'staff']],
  ['/restaurant/suppliers', ['suppliers']],
  ['/restaurant/inventory', ['ingredients', 'suppliers']],
  ['/restaurant/printers', ['printers']],
  ['/restaurant/billing', ['plans']],
];

if (typeof window !== 'undefined') {
  window.addEventListener(DATA_CHANGED_EVENT, (e) => {
    const path = (e as CustomEvent<string | undefined>).detail;
    if (!path) return;
    for (const [prefix, names] of INVALIDATES) {
      if (path.startsWith(prefix)) for (const name of names) void queryClient.invalidateQueries({ queryKey: [SCOPE, name] });
    }
  });
}

function options<T>(resource: Resource<T>, staff: StaffMember | null) {
  const allowed = !!staff && (!resource.permission || can(staff, resource.permission));
  return {
    // Per branch and person: switching branch swaps the token, and with it what the server answers.
    queryKey: [SCOPE, resource.name, staff?.restaurantId, staff?.branchId, staff?.id, allowed],
    queryFn: () => (allowed ? resource.fetch(staff!) : Promise.resolve([] as T)),
    // Only when set: an explicit `undefined` would override the client's default and make every mount refetch.
    ...(resource.session
      ? { staleTime: Infinity, gcTime: Infinity }
      : resource.staleTime !== undefined && { staleTime: resource.staleTime }),
  };
}

/** `enabled: false` for a component that is mounted but closed (a sheet): nothing is read until it opens. */
function useShared<T>(resource: Resource<T>, enabled = true): AsyncState<T> {
  const { staff } = useAuth();
  const opts = options(resource, staff);
  const query = useQuery({ ...opts, enabled });
  const hash = JSON.stringify(opts.queryKey);
  // A write already made the DATA_CHANGED listener start a fresh read; a caller's own reload right after joins it, not repeats it.
  const reload = useCallback(() => void queryClient.invalidateQueries({ queryKey: JSON.parse(hash) as unknown[], exact: true }, { cancelRefetch: false }), [hash]);
  const set = useCallback(
    (action: SetStateAction<T | null>) =>
      queryClient.setQueryData<T | null>(JSON.parse(hash) as unknown[], (old) => (typeof action === 'function' ? (action as (prev: T | null) => T | null)(old ?? null) : action)),
    [hash],
  );
  return { data: query.data ?? null, error: query.error, loading: query.isPending, reload, set };
}

/** Reads accounts and payment methods once, at the dashboard's first load; every sheet after that reads the cache. */
export function prefetchSessionLists(staff: StaffMember): void {
  void queryClient.prefetchQuery(options(MONEY_ACCOUNTS, staff));
  void queryClient.prefetchQuery(options(PAYMENT_METHODS, staff));
}

export const useMoneyAccounts = (enabled?: boolean) => useShared(MONEY_ACCOUNTS, enabled);
export const usePaymentMethods = (enabled?: boolean) => useShared(PAYMENT_METHODS, enabled);
export const useBranches = () => useShared(BRANCHES);
export const useFloors = () => useShared(FLOORS);
export const useStaffRoster = (enabled?: boolean) => useShared(ROSTER, enabled);
export const useCustomRoles = () => useShared(ROLES);
export const useSuppliers = () => useShared(SUPPLIERS);
export const useIngredients = () => useShared(INGREDIENTS);
export const usePrinters = () => useShared(PRINTERS);
export const usePlans = () => useShared(PLANS);

/** The same cached list, narrowed for a caller that only shows some of it. */
function useNarrowed<T>(state: AsyncState<T[]>, keep: (item: T) => boolean): AsyncState<T[]> {
  const { data } = state;
  const narrowed = useMemo(() => data?.filter(keep) ?? null, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, data: narrowed };
}

/** What the till offers: switched on and not archived. */
export const useEnabledPaymentMethods = (enabled?: boolean) => useNarrowed(usePaymentMethods(enabled), (m) => m.enabled && !m.archivedAt);
export const useActiveMoneyAccounts = (enabled?: boolean) => useNarrowed(useMoneyAccounts(enabled), (a) => !a.archivedAt);

/*
 * What a table visit's split bills already cover, per order line. Read the first time a pass card (or order sheet)
 * needs it, then kept: it changes only when a bill is taken, which the server announces (`session.billed`).
 */
const BILLED = 'billed';

export function useBilledItems(sessionId: string, enabled: boolean) {
  return useQuery({
    queryKey: [BILLED, sessionId],
    queryFn: () => fetchBilledItems(sessionId),
    enabled,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });
}

/**
 * Keeps the billed cache true: drops a visit's entry when a bill is taken on it. After a fresh (not recovered) reconnect
 * events may have been missed, so every billed entry goes, and the session lists too (edited on another device meanwhile).
 */
export function watchBilled(): () => void {
  return subscribeToBilled(
    (sessionId) => void queryClient.invalidateQueries({ queryKey: [BILLED, sessionId] }),
    () => {
      void queryClient.invalidateQueries({ queryKey: [BILLED] });
      for (const name of [MONEY_ACCOUNTS.name, PAYMENT_METHODS.name]) void queryClient.invalidateQueries({ queryKey: [SCOPE, name] });
    },
  );
}
