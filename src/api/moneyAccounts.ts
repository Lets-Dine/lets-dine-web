import { IS_LIVE_API, apiRequest } from './http';
import { authHeaders } from './live-admin';

/**
 * Where money is kept, and how guests pay into it. Both live on the backend and are set up per restaurant. The offline demo
 * has no backend to keep them, so it shows what a new restaurant starts with, read-only.
 */
export const MONEY_ACCOUNTS_ENABLED = IS_LIVE_API;

export type MoneyAccountType = 'CASH' | 'BANK' | 'WALLET';
/** How a method takes money: cash at the till, a card machine, a static QR picture, or a dynamic (Fonepay) QR. */
export type PaymentMethodKind = 'CASH' | 'MANUAL' | 'STATIC_QR' | 'DYNAMIC_QR';

export interface MoneyAccount {
  id: string;
  /** Null = shared by every branch. */
  branchId: string | null;
  name: string;
  type: MoneyAccountType;
  isDefault: boolean;
  openingBalance?: number;
  archivedAt: string | null;
}

export interface PaymentMethodConfig {
  id: string;
  name: string;
  kind: PaymentMethodKind;
  accountId: string;
  accountName: string;
  allowAccountOverride: boolean;
  enabled: boolean;
  sortOrder: number;
  qrImageUrl?: string | null;
  archivedAt: string | null;
}

export interface MoneyAccountDraft {
  name: string;
  type: MoneyAccountType;
  branchId: string | null;
  isDefault: boolean;
  openingBalance?: number;
}

export interface MoneyAccountPatch {
  name?: string;
  /** The server only accepts `true`: another account takes the default by being made it. */
  isDefault?: boolean;
  openingBalance?: number;
  archived?: boolean;
}

export interface PaymentMethodDraft {
  name: string;
  kind: PaymentMethodKind;
  accountId: string;
  allowAccountOverride: boolean;
  enabled: boolean;
  sortOrder: number;
  qrImageUrl?: string | null;
}

export interface PaymentMethodPatch {
  name?: string;
  accountId?: string;
  allowAccountOverride?: boolean;
  enabled?: boolean;
  sortOrder?: number;
  qrImageUrl?: string | null;
  archived?: boolean;
}

export const MONEY_ACCOUNT_TYPE_LABEL: Record<MoneyAccountType, string> = { CASH: 'Cash drawer', BANK: 'Bank', WALLET: 'Wallet' };
export const PAYMENT_KIND_LABEL: Record<PaymentMethodKind, string> = {
  CASH: 'Cash',
  MANUAL: 'Card machine',
  STATIC_QR: 'Static QR',
  DYNAMIC_QR: 'Fonepay QR',
};

/** The accounts a new restaurant starts with, and the four methods the app always had. Demo only. */
const DEMO_ACCOUNTS: MoneyAccount[] = [
  { id: 'demo-drawer', branchId: null, name: 'Drawer', type: 'CASH', isDefault: true, archivedAt: null },
  { id: 'demo-bank', branchId: null, name: 'Bank', type: 'BANK', isDefault: true, archivedAt: null },
];
const DEMO_METHODS: PaymentMethodConfig[] = [
  { id: 'demo-cash', name: 'Cash', kind: 'CASH', accountId: 'demo-drawer', accountName: 'Drawer', allowAccountOverride: false, enabled: true, sortOrder: 0, archivedAt: null },
  { id: 'demo-card', name: 'Card', kind: 'MANUAL', accountId: 'demo-bank', accountName: 'Bank', allowAccountOverride: false, enabled: true, sortOrder: 1, archivedAt: null },
  { id: 'demo-static-qr', name: 'Static QR', kind: 'STATIC_QR', accountId: 'demo-bank', accountName: 'Bank', allowAccountOverride: false, enabled: true, sortOrder: 2, archivedAt: null },
  { id: 'demo-fonepay', name: 'Fonepay QR', kind: 'DYNAMIC_QR', accountId: 'demo-bank', accountName: 'Bank', allowAccountOverride: false, enabled: true, sortOrder: 3, archivedAt: null },
];

const ACCOUNTS = '/restaurant/money-accounts';
const METHODS = '/restaurant/payment-methods';

export function listMoneyAccounts(): Promise<MoneyAccount[]> {
  return IS_LIVE_API ? apiRequest<MoneyAccount[]>(ACCOUNTS, { headers: authHeaders() }) : Promise.resolve(DEMO_ACCOUNTS);
}

export function createMoneyAccount(draft: MoneyAccountDraft): Promise<MoneyAccount> {
  return apiRequest<MoneyAccount>(ACCOUNTS, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });
}

export function updateMoneyAccount(id: string, patch: MoneyAccountPatch): Promise<MoneyAccount> {
  return apiRequest<MoneyAccount>(`${ACCOUNTS}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });
}

/** Every method the restaurant has, archived ones included, in the order the till shows them. */
export function listPaymentMethods(): Promise<PaymentMethodConfig[]> {
  return IS_LIVE_API ? apiRequest<PaymentMethodConfig[]>(METHODS, { headers: authHeaders() }) : Promise.resolve(DEMO_METHODS);
}

export function createPaymentMethod(draft: PaymentMethodDraft): Promise<PaymentMethodConfig> {
  return apiRequest<PaymentMethodConfig>(METHODS, { method: 'POST', headers: authHeaders(), body: JSON.stringify(draft) });
}

export function updatePaymentMethod(id: string, patch: PaymentMethodPatch): Promise<PaymentMethodConfig> {
  return apiRequest<PaymentMethodConfig>(`${METHODS}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify(patch) });
}

/** Hard delete. Collections keep the method's name. The server only refuses while a delivered order paid with it is still to be settled. */
export function deleteMoneyAccount(id: string): Promise<null> {
  return apiRequest<null>(`${ACCOUNTS}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() });
}

export function deletePaymentMethod(id: string): Promise<null> {
  return apiRequest<null>(`${METHODS}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: authHeaders() });
}

/** Which of the till's own flows a method uses. Cash and card are recorded; the QR kinds show a code or are recorded as paid. */
export function flowOf(kind: PaymentMethodKind): 'cash' | 'card' | 'qr' {
  return kind === 'CASH' ? 'cash' : kind === 'MANUAL' ? 'card' : 'qr';
}
