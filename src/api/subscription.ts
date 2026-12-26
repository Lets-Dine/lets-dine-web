import type { Invoice, BillingInterval, Plan, Subscription, Usage } from '../domain/subscription';
import { IS_LIVE_API, apiRequest } from './http';
import type { Paginated } from './http';
import { authHeaders } from './live-admin';
import { ApiError } from './store';

/**
 * A restaurant's own plan: what it is on, how much of it is used, and — for an
 * owner — renewal and the plan switch. It exists only on the live backend;
 * the offline demo has no billing to show, so every plan screen is gated on this.
 */
export const SUBSCRIPTION_ENABLED = IS_LIVE_API;

const BASE = '/restaurant/billing';

export interface Referral {
  id: string;
  name: string;
  joinedAt: string;
  /** Set once their first payment has added a month to the inviter. */
  rewardedAt: string | null;
}

export interface Referrals {
  code: string;
  referrals: Referral[];
}

export function fetchReferrals(): Promise<Referrals> {
  return apiRequest<Referrals>(`${BASE}/referrals`, { headers: authHeaders() });
}

export function fetchSubscription(): Promise<Subscription> {
  return apiRequest<Subscription>(`${BASE}/subscription`, { headers: authHeaders() });
}

export function fetchUsage(): Promise<Usage> {
  return apiRequest<Usage>(`${BASE}/usage`, { headers: authHeaders() });
}

/** The plans an owner may switch to on their own, cheapest first. */
export function fetchPlans(): Promise<Plan[]> {
  return apiRequest<Plan[]>(`${BASE}/plans`, { headers: authHeaders() });
}

/** The same public plans, for the pricing page. No account required. */
export interface PublicPlanCatalogue {
  plans: Plan[];
  trialDays: number;
  trialPlanKey: string;
}

export function fetchPublicPlans(): Promise<PublicPlanCatalogue> {
  return apiRequest<PublicPlanCatalogue>('/public/plans');
}

export async function fetchInvoices(limit = 12): Promise<Invoice[]> {
  const page = await apiRequest<Paginated<Invoice>>(`${BASE}/invoices?limit=${limit}`, { headers: authHeaders() });
  return page.rows;
}

export interface ChangePlanResult {
  /** `immediately` for a trial; `on_payment` for an upgrade on a paid period; `next_period` for a downgrade, which waits for the paid period to end. */
  effective: 'immediately' | 'next_period' | 'on_payment';
  subscription: Subscription;
  /** `on_payment`: the prorated upgrade invoice, which must be paid before the new plan starts. */
  invoice?: Invoice;
}

export function changePlan(planKey: string, interval?: BillingInterval): Promise<ChangePlanResult> {
  return apiRequest<ChangePlanResult>(`${BASE}/change-plan`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ planKey, ...(interval ? { interval } : null) }),
  });
}

export interface EsewaCheckout {
  url: string;
  fields: Record<string, string>;
}

export interface RenewResult {
  /** Nothing was owed, so the period was extended without a payment. */
  settled: boolean;
  /** Set when the owner should be sent to eSewa. */
  checkout: EsewaCheckout | null;
  /** `manual` renewals: the open invoice to pay by QR. */
  invoice?: Invoice | null;
}

/** `manual` skips eSewa checkout and returns the invoice, to be paid by QR and proved with a screenshot. */
export function renewPlan(manual = false): Promise<RenewResult> {
  return apiRequest<RenewResult>(`${BASE}/renew`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ manual }) });
}

/** The platform's eSewa QR, or null when the operator has not set one. */
export async function fetchPaymentQr(): Promise<string | null> {
  return (await apiRequest<{ url: string | null }>(`${BASE}/payment-qr`, { headers: authHeaders() })).url;
}

/** Attach the statement screenshot (a Cloudinary URL) to an open invoice paid by QR. The team confirms it. */
export function submitPaymentProof(invoiceId: string, url: string): Promise<Invoice> {
  return apiRequest<Invoice>(`${BASE}/invoices/${invoiceId}/payment-proof`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ url }) });
}

export function startEsewa(invoiceId: string): Promise<EsewaCheckout> {
  return apiRequest<EsewaCheckout>(`${BASE}/invoices/${invoiceId}/esewa`, { method: 'POST', headers: authHeaders() });
}

/** `data` is the base64 blob eSewa puts on the return URL; the API checks it with eSewa before settling. */
export function confirmEsewa(data: string): Promise<Invoice> {
  return apiRequest<Invoice>(`${BASE}/esewa/verify`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ data }) });
}

/** eSewa takes a form POST, not a link — so build one and send the payer there. */
export function redirectToEsewa({ url, fields }: EsewaCheckout): void {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}

/** The API's own keys for "your plan is why this was refused" — the app turns each into a way to the plan page. */
export const PLAN_ERROR_KEYS = ['PLAN_LIMIT_REACHED', 'FEATURE_LOCKED', 'SUBSCRIPTION_RESTRICTED'] as const;

export const isPlanError = (error: unknown): boolean => error instanceof ApiError && PLAN_ERROR_KEYS.some((key) => key === error.key);
export const isSuspension = (error: unknown): boolean => error instanceof ApiError && error.key === 'SUBSCRIPTION_SUSPENDED';
export const isFeatureLocked = (error: unknown): boolean => error instanceof ApiError && error.key === 'FEATURE_LOCKED';
