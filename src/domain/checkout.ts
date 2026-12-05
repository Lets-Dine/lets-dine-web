import { formatMoney } from './money';
import { RENEWAL_LEAD_DAYS, changeEffect, daysUntil, describeChange, planPrice, upgradeCharge } from './subscription';
import type { BillingInterval, ChangeSummary, Plan, Subscription, Usage } from './subscription';
import type { Minor } from './types';

/**
 * What choosing a plan on the checkout page will actually do, decided before the click.
 * Mirrors the API's rules; the API still decides. The page asks for a switch first (if the plan or
 * interval moved), then for the renewal charge, and sends the owner to pay whichever of the two needs money.
 */

export type CheckoutIntent = 'renew' | 'change';

export interface Checkout {
  /** The plan or billing interval differs from what the next period is already set to, so the API is asked to switch first. */
  switches: boolean;
  /** The renewal for the next period is paid in this same visit. */
  renews: boolean;
  /** Money leaves today: a renewal, or the prorated difference of an upgrade. */
  pays: boolean;
  /** Minor units owed today, when it is known to the page. Null when extra branches or seats make it the API's to say. */
  amount: Minor | null;
  /** The switch, described as in the old confirmation. Null when nothing switches. */
  change: ChangeSummary | null;
  /** Reasons this plan cannot be chosen yet. */
  blockers: string[];
  /** An upgrade is paid first and the renewal is a second payment afterwards. */
  renewalLater: boolean;
}

/** A restaurant that is past its period pays to continue whatever it was asked to do. */
const OVERDUE = ['PAST_DUE', 'RESTRICTED', 'SUSPENDED'];

/** Whether the renewal can be paid now: the API opens it a week before the period ends. */
export function canRenewNow(subscription: Subscription, now: Date): boolean {
  return subscription.status !== 'CANCELLED' && daysUntil(subscription.currentPeriodEnd, now) <= RENEWAL_LEAD_DAYS;
}

/** The plan the next period is already set to: the scheduled one when there is one. */
export const baselinePlan = (subscription: Subscription): Plan => subscription.pendingPlan ?? subscription.plan;

/** Whether this plan can be picked at all: a trial stays on its plan until it ends. */
export const selectable = (subscription: Subscription, plan: Plan): boolean => subscription.status !== 'TRIAL' || plan.key === subscription.plan.key;

export function describeCheckout(
  subscription: Subscription,
  target: Plan,
  interval: BillingInterval,
  intent: CheckoutIntent,
  usage: Usage | null,
  now: Date,
): Checkout {
  const baseline = baselinePlan(subscription);
  const switches = target.key !== baseline.key || interval !== subscription.interval;
  const change = switches ? describeChange(subscription, target, interval, usage, now) : null;

  const moving = switches && target.key !== subscription.plan.key;
  const upgradeOwed = moving && subscription.status === 'ACTIVE' && changeEffect(subscription, target) === 'now' ? upgradeCharge(subscription, target, now) : 0;
  const upgradePays = upgradeOwed > 0;

  const renewable = canRenewNow(subscription, now);
  const renews = renewable && !upgradePays && (intent === 'renew' || OVERDUE.includes(subscription.status));

  const price = planPrice(target, interval);
  const hasExtras = subscription.extraBranches > 0 || subscription.extraSeats > 0;
  const amount = upgradePays ? upgradeOwed : renews && !hasExtras ? price : null;

  return {
    switches,
    renews,
    pays: upgradePays || (renews && (price ?? 0) > 0),
    amount,
    change,
    blockers: change?.blockers ?? [],
    renewalLater: upgradePays && renewable && intent === 'renew',
  };
}

/** The button for the way the owner chose to pay. */
export function checkoutLabel(checkout: Checkout, method: 'esewa' | 'team', currency: string): string {
  if (!checkout.pays) return checkout.switches ? (checkout.change?.confirmLabel ?? 'Save') : checkout.renews ? 'Renew' : 'Nothing to change';
  if (method === 'team') return 'Contact FeastoX to pay';
  return checkout.amount !== null ? `Pay ${formatMoney(checkout.amount, currency)} with eSewa` : 'Continue to eSewa';
}
