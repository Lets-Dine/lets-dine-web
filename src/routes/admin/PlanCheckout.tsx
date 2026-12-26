import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { QrPayDialog } from "../../components/admin/QrPayDialog";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  changePlan,
  redirectToEsewa,
  renewPlan,
  startEsewa,
} from "../../api/staff";
import {
  ADMIN_GHOST,
  Empty,
  Loading,
  Panel,
  Segmented,
  useCommand,
} from "../../components/admin/kit";
import { paintBrand } from "../../components/BrandName";
import { Check, ChevronLeft, ChevronRight, Lock } from "../../components/icons";
import { BTN, DISPLAY, TAG, TAG_ON, cx } from "../../components/ui";
import {
  baselinePlan,
  canRenewNow,
  checkoutLabel,
  describeCheckout,
  selectable,
} from "../../domain/checkout";
import type { Checkout, CheckoutIntent } from "../../domain/checkout";
import { formatMoney } from "../../domain/money";
import {
  formatDay,
  limitLabel,
  monthsFree,
  planPrice,
} from "../../domain/subscription";
import type {
  BillingInterval,
  Invoice,
  Plan,
  Subscription,
} from "../../domain/subscription";
import { useAuth } from "../../state/AuthContext";
import { useSubscription } from "../../state/SubscriptionContext";
import { useToast } from "../../state/ToastContext";
import { usePlans } from "../../state/queries";

type Method = "esewa" | "team";

/**
 * eSewa checkout is built but not ready for production. While false, picking eSewa shows our QR and asks for a
 * screenshot of the statement instead. Flip to true to send owners to eSewa's own checkout again.
 */
const ESEWA_LIVE = false;

/**
 * Where an owner renews or changes the plan, start to finish. Opened from the next-step card, the banner
 * or the comparison, so nobody has to find it; the button on it is the last click.
 *
 * This part only reads the state and does the work. What it looks like is {@link CheckoutView}.
 */
export function PlanCheckout() {
  const { allows } = useAuth();
  const sub = useSubscription();
  const subscription = sub.subscription;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const push = useToast();
  const plans = usePlans();
  const { busy, run } = useCommand();
  const [now] = useState(() => new Date());

  const [planKey, setPlanKey] = useState(() => params.get("plan"));
  const [picked, setPicked] = useState<BillingInterval | null>(() =>
    params.get("interval") === "ANNUAL"
      ? "ANNUAL"
      : params.get("interval") === "MONTHLY"
        ? "MONTHLY"
        : null,
  );
  const [method, setMethod] = useState<Method>("esewa");
  const [qrInvoice, setQrInvoice] = useState<Invoice | null>(null);

  const baseline = subscription ? baselinePlan(subscription) : null;
  const list = plans.data;
  const target = useMemo(() => {
    if (!subscription || !baseline) return null;
    const asked = list?.find((p) => p.key === planKey);
    return asked && selectable(subscription, asked)
      ? asked
      : (list?.find((p) => p.key === baseline.key) ?? baseline);
  }, [subscription, baseline, list, planKey]);

  if (!allows("billing:manage")) return <Navigate to="/admin/plan" replace />;
  if (!subscription || !target) {
    if (sub.phase === "loading") return <Loading label="Reading your plan…" />;
    return (
      <Panel>
        <Empty
          title="The plan could not be read"
          message={
            sub.error ??
            "Something went wrong reading the plan. Nothing has changed."
          }
          action={
            <button
              type="button"
              className={ADMIN_GHOST}
              onClick={() => void sub.reload()}
            >
              Try again
            </button>
          }
        />
      </Panel>
    );
  }
  if (subscription.status === "CANCELLED")
    return <Navigate to="/admin/plan" replace />;

  const interval = picked ?? subscription.interval;
  const intent: CheckoutIntent =
    params.get("intent") === "renew" && canRenewNow(subscription, now)
      ? "renew"
      : "change";
  const checkout = describeCheckout(
    subscription,
    target,
    interval,
    intent,
    sub.usage,
    now,
  );
  const how: Method = target.currency === "NPR" ? method : "team";

  const submit = () => {
    let sentToPay = false;
    const viaQr = !ESEWA_LIVE;
    void run("checkout", async () => {
      if (checkout.switches) {
        const result = await changePlan(target.key, interval);
        if (result.invoice && result.invoice.currency === "NPR") {
          sentToPay = true;
          if (viaQr) setQrInvoice(result.invoice);
          else redirectToEsewa(await startEsewa(result.invoice.id));
          return;
        }
      }
      if (checkout.renews) {
        const result = await renewPlan(viaQr);
        if (result.invoice) {
          sentToPay = true;
          setQrInvoice(result.invoice);
        } else if (result.checkout) {
          sentToPay = true;
          redirectToEsewa(result.checkout);
        }
      }
    }).then(async (ok) => {
      if (!ok || sentToPay) return;
      push(
        checkout.renews
          ? "Plan renewed."
          : checkout.change?.confirmLabel.startsWith("Schedule")
            ? "Switch scheduled"
            : "Plan updated",
      );
      await sub.reload();
      navigate("/admin/plan");
    });
  };

  return (
    <>
      {qrInvoice && (
        <QrPayDialog
          invoice={qrInvoice}
          onClose={() => setQrInvoice(null)}
          onDone={() => {
            setQrInvoice(null);
            void sub.reload().then(() => navigate("/admin/plan"));
          }}
        />
      )}
      <CheckoutView
        subscription={subscription}
        plans={list}
        plansLoading={plans.loading}
        onReloadPlans={plans.reload}
        target={target}
        interval={interval}
        intent={intent}
        method={how}
        checkout={checkout}
        busy={busy}
        onPlan={setPlanKey}
        onInterval={setPicked}
        onMethod={setMethod}
        onSubmit={submit}
      />
    </>
  );
}

export interface CheckoutViewProps {
  subscription: Subscription;
  /** Null until the catalogue has been read, or when it could not be. */
  plans: Plan[] | null;
  plansLoading: boolean;
  onReloadPlans: () => void;
  target: Plan;
  interval: BillingInterval;
  intent: CheckoutIntent;
  method: Method;
  checkout: Checkout;
  busy: boolean;
  onPlan: (planKey: string) => void;
  onInterval: (interval: BillingInterval) => void;
  onMethod: (method: Method) => void;
  onSubmit: () => void;
}

const CTA = `${BTN} h-12 w-full bg-flame px-6 text-[15px] text-white shadow-flame sm:w-auto sm:min-w-56`;
const H2 = cx(DISPLAY, "text-[22px]");

export function CheckoutView({
  subscription,
  plans,
  plansLoading,
  onReloadPlans,
  target,
  interval,
  intent,
  method,
  checkout,
  busy,
  onPlan,
  onInterval,
  onMethod,
  onSubmit,
}: CheckoutViewProps) {
  const endDay = formatDay(subscription.currentPeriodEnd);
  const saves = monthsFree(target);

  return (
    <div className="relative">
      <div className="animate-rise mb-5">
        <Link
          to="/admin/plan"
          className="mb-3 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink"
        >
          <ChevronLeft size={14} /> Back to plan
        </Link>
        <h1 className={cx(DISPLAY, "text-balance text-[32px] sm:text-[38px]")}>
          {intent === "renew" ? "Renew your plan" : "Change your plan"}
        </h1>
        <p className="mt-2 max-w-[56ch] text-[14.5px] leading-relaxed text-ink-3">
          {intent === "renew"
            ? `Renewing keeps ${(subscription.pendingPlan ?? subscription.plan).name} going from ${endDay}.${subscription.status === "TRIAL" ? "" : " Pick a different plan first if you want to."}`
            : subscription.status === "TRIAL"
              ? "Your trial plan stays until the trial ends. Choose how to be billed, then pay."
              : `You are on ${subscription.plan.name}. Pick a plan, then pay from the bar at the bottom.`}
        </p>
      </div>

      <section
        className="animate-rise [animation-delay:90ms]"
        aria-labelledby="co-plan"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <h2 id="co-plan" className={H2}>
            Choose your plan
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {saves > 0 && interval === "MONTHLY" && (
              <span className="text-[12.5px] font-semibold text-mint-ink">
                Yearly saves {saves} months
              </span>
            )}
            <Segmented
              label="Billing interval"
              value={interval}
              onChange={onInterval}
              options={[
                { value: "MONTHLY", label: "Monthly" },
                { value: "ANNUAL", label: "Yearly" },
              ]}
            />
          </div>
        </div>

        {plansLoading && !plans ? (
          <PlanSkeleton />
        ) : !plans ? (
          <Panel>
            <Empty
              title="The plans could not be loaded"
              message="Nothing has changed. Try again in a moment."
              action={
                <button
                  type="button"
                  className={ADMIN_GHOST}
                  onClick={onReloadPlans}
                >
                  Try again
                </button>
              }
            />
          </Panel>
        ) : (
          <div
            role="radiogroup"
            aria-labelledby="co-plan"
            className="grid gap-4 lg:grid-cols-3"
          >
            {plans.map((plan) => (
              <PlanCard
                key={plan.key}
                plan={plan}
                interval={interval}
                current={plan.key === subscription.plan.key}
                scheduled={subscription.pendingPlan?.key === plan.key}
                periodEnd={subscription.currentPeriodEnd}
                selected={plan.key === target.key}
                disabled={!selectable(subscription, plan)}
                onSelect={() => onPlan(plan.key)}
              />
            ))}
          </div>
        )}
      </section>

      {(checkout.change?.deltas.length ?? 0) > 0 && (
        <section
          className="animate-rise mt-10 [animation-delay:160ms]"
          aria-labelledby="co-diff"
        >
          <h2 id="co-diff" className={cx(H2, "mb-4")}>
            What changes for you
          </h2>
          <ul className="grid overflow-hidden rounded-2xl bg-docket-surface ring-1 ring-hairline ring-inset sm:grid-cols-2">
            {checkout.change?.deltas.map((delta) => (
              <li
                key={delta.label}
                className="flex items-baseline justify-between gap-4 border-b border-hairline px-5 py-3.5 text-[14px] sm:px-6 sm:odd:border-r"
              >
                <span className="text-ink-3">{delta.label}</span>
                <span className="tnum">
                  <span className="text-ink-3 line-through decoration-ink-3/60">
                    {delta.from}
                  </span>
                  <span className="mx-2 text-ink-4" aria-hidden>
                    to
                  </span>
                  <span
                    className={cx(
                      "font-semibold",
                      delta.direction === "more"
                        ? "text-mint-ink"
                        : "text-berry-ink",
                    )}
                  >
                    {delta.to}
                  </span>
                  <span className="sr-only">
                    {delta.direction === "more" ? ", more" : ", less"}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dock
        subscription={subscription}
        target={target}
        interval={interval}
        checkout={checkout}
        method={method}
        onMethod={onMethod}
        busy={busy}
        ready={!!plans}
        onSubmit={onSubmit}
      />
    </div>
  );
}

/* ── The dock ──────────────────────────────────────────────────────── */

/**
 * The order and the way to pay it, pinned to the bottom of the screen so nobody scrolls to find either: what is due,
 * what will happen, how to pay, and the button. The itemised docket opens upward out of it on request.
 */
function Dock({
  subscription,
  target,
  interval,
  checkout,
  method,
  onMethod,
  busy,
  ready,
  onSubmit,
}: {
  subscription: Subscription;
  target: Plan;
  interval: BillingInterval;
  checkout: Checkout;
  method: Method;
  onMethod: (method: Method) => void;
  busy: boolean;
  ready: boolean;
  onSubmit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const viaTeam = checkout.pays && method === "team";
  const nothing = !checkout.switches && !checkout.renews;
  const blocked = checkout.blockers.length > 0;
  const per = interval === "ANNUAL" ? "year" : "month";

  const line = blocked
    ? checkout.blockers[0]
    : viaTeam
      ? `Tell the FeastoX team you want ${target.name}, billed ${interval === "ANNUAL" ? "yearly" : "monthly"}.`
      : nothing
        ? "Choose a different plan or billing interval to change anything."
        : (checkout.change?.title ??
          `Renews ${target.name} for the next ${per}, from ${formatDay(subscription.currentPeriodEnd)}.`);

  return (
    <div className="sticky bottom-4 z-20 mt-10 grid gap-2.5">
      {open && (
        <div
          id="co-details"
          className="animate-rise max-h-[52dvh] overflow-y-auto overscroll-contain"
        >
          <Docket
            subscription={subscription}
            target={target}
            interval={interval}
            checkout={checkout}
            method={method}
          />
        </div>
      )}

      <div className="rounded-[1.75rem] bg-surface-2 p-1.5 shadow-[0_22px_44px_-16px_rgb(0_0_0/0.55)] ring-1 ring-hairline-strong ring-inset">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[calc(1.75rem-0.375rem)] bg-docket-surface px-4 py-3.5 text-docket-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.07)] sm:px-5">
          <div className="min-w-0 flex-1 basis-60">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-docket-inksoft">
                Due today
              </span>
              <span className="font-mono text-[24px] font-bold leading-none tnum">
                {checkout.pays
                  ? checkout.amount !== null
                    ? formatMoney(checkout.amount, target.currency)
                    : "See eSewa"
                  : formatMoney(0, target.currency)}
              </span>
              <button
                type="button"
                aria-expanded={open}
                aria-controls="co-details"
                onClick={() => setOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-md text-[13px] font-semibold text-docket-inksoft underline decoration-docket-inksoft/40 underline-offset-4 transition-colors hover:text-docket-ink"
              >
                {open ? "Hide details" : "Order details"}
                <ChevronRight
                  size={12}
                  className={cx(
                    "transition-transform duration-200",
                    open ? "-rotate-90" : "rotate-90",
                  )}
                />
              </button>
            </div>
            <p
              className={cx(
                "mt-1 line-clamp-2 text-[13px] leading-snug",
                blocked ? "text-docket-berry" : "text-docket-inksoft",
              )}
              role={blocked ? "alert" : undefined}
            >
              {paintBrand(line)}
            </p>
          </div>

          {checkout.pays && (
            <div
              role="radiogroup"
              aria-label="Payment method"
              className="flex gap-1 rounded-full bg-surface-2 p-1 ring-1 ring-hairline ring-inset"
            >
              <MethodPill
                label="eSewa"
                selected={method === "esewa"}
                disabled={target.currency !== "NPR"}
                onSelect={() => onMethod("esewa")}
              />
              <MethodPill
                label="Bank or cash"
                selected={method === "team"}
                onSelect={() => onMethod("team")}
              />
            </div>
          )}

          {viaTeam ? (
            <Link to="/contact" className={CTA}>
              {checkoutLabel(checkout, method, target.currency)}
            </Link>
          ) : (
            <button
              type="button"
              className={CTA}
              disabled={busy || nothing || blocked || !ready}
              onClick={onSubmit}
            >
              {busy
                ? "Working…"
                : checkoutLabel(checkout, method, target.currency)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function MethodPill({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  return (
    <label
      className={cx(
        "flex h-9 cursor-pointer items-center rounded-full px-3.5 text-[13px] font-semibold transition-colors duration-200 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-flame-1",
        selected
          ? "bg-flame-2/20 text-flame-1 ring-1 ring-flame-2/45 ring-inset"
          : "text-ink-3 hover:text-ink",
        disabled && "cursor-not-allowed opacity-50 hover:text-ink-3",
      )}
    >
      <input
        type="radio"
        name="method"
        className="sr-only"
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      {label}
    </label>
  );
}

/* ── The docket ────────────────────────────────────────────────────── */

/** A line of the docket: what it is, a dotted run to the amount, the amount. The way a menu or a bill sets a price. */
function Leader({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span className="min-w-0 text-[14px] text-docket-ink">{label}</span>
      <span
        aria-hidden
        className="min-w-4 flex-1 -translate-y-[0.3em] border-b border-dotted border-docket-inksoft/50"
      />
      <span className="shrink-0 font-mono text-[13.5px] tnum">{children}</span>
    </div>
  );
}

/**
 * The order itemised, set as a kitchen docket: ruled lines, a total in monospace, a torn edge. It is the one place the
 * page spends its character, and it comes out of the dock only when asked for.
 */
function Docket({
  subscription,
  target,
  interval,
  checkout,
  method,
}: {
  subscription: Subscription;
  target: Plan;
  interval: BillingInterval;
  checkout: Checkout;
  method: Method;
}) {
  const price = planPrice(target, interval);
  const per = interval === "ANNUAL" ? "yearly" : "monthly";
  const facts =
    checkout.change?.facts.filter((fact) => fact.label !== "You pay today") ??
    [];
  const hasExtras =
    subscription.extraBranches > 0 || subscription.extraSeats > 0;
  const prorated =
    checkout.pays && !checkout.renews && checkout.amount !== null;

  return (
    <div className="drop-shadow-[0_-10px_28px_rgb(0_0_0/0.6)]">
      <section
        aria-label="Order details"
        className="docket-edge rounded-t-2xl bg-docket-surface px-5 pb-9 pt-5 ring-1 ring-hairline-strong ring-inset text-docket-ink sm:px-6"
      >
        <h2 className={H2}>Your order</h2>

        <div className="mt-4 grid gap-2.5 border-t border-dashed border-docket-line pt-4">
          <Leader label={`${target.name}, billed ${per}`}>
            {price !== null ? formatMoney(price, target.currency) : ""}
          </Leader>
          {prorated && (
            <Leader label="Upgrade, for the days left">
              {formatMoney(checkout.amount ?? 0, target.currency)}
            </Leader>
          )}
          {checkout.renews && hasExtras && (
            <Leader label="Extra branches and seats">added at payment</Leader>
          )}
        </div>

        <dl className="mt-4 grid gap-2.5 border-t border-dashed border-docket-line pt-4 text-[13px]">
          {checkout.renews && (
            <Fact label="Covers">{`The next ${interval === "ANNUAL" ? "year" : "month"}, from ${formatDay(subscription.currentPeriodEnd)}`}</Fact>
          )}
          {facts.map((fact) => (
            <Fact key={fact.label} label={fact.label}>
              {fact.value}
            </Fact>
          ))}
          {checkout.pays && (
            <Fact label="Payment">
              {method === "team" || target.currency !== "NPR"
                ? paintBrand(
                    "Pay the FeastoX team directly. They record it once the money arrives.",
                  )
                : ESEWA_LIVE
                  ? "eSewa. Your plan continues as soon as eSewa confirms, then you come straight back here."
                  : "eSewa QR. Scan and pay, then attach a screenshot of your statement. Your plan continues once we confirm it."}
            </Fact>
          )}
        </dl>

        {checkout.renewalLater && (
          <p className="mt-3 text-[12.5px] leading-snug text-docket-inksoft">
            Renewing for the next period is a separate payment, made after this
            one.
          </p>
        )}
      </section>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[6.5rem_1fr] sm:gap-x-3">
      <dt className="text-docket-inksoft">{label}</dt>
      <dd className="min-w-0 text-docket-ink">{children}</dd>
    </div>
  );
}

const EASE = "ease-[cubic-bezier(0.22,1,0.36,1)]";

/**
 * A plan as a card set in a shell, like a plate on a tray: the shell carries the choice (a ring that warms when picked),
 * the inner face carries the plan. The whole card is one label, so it is one big target and the arrow keys move between plans.
 */
function PlanCard({
  plan,
  interval,
  current,
  scheduled,
  periodEnd,
  selected,
  disabled,
  onSelect,
}: {
  plan: Plan;
  interval: BillingInterval;
  current: boolean;
  scheduled: boolean;
  periodEnd: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const price = planPrice(plan, interval);
  const free = monthsFree(plan);
  const { limits, features } = plan;
  const limitRows = [
    `${limitLabel(limits.branches)} ${limits.branches === 1 ? "branch" : "branches"}`,
    `${limitLabel(limits.staffSeats)} staff ${limits.staffSeats === 1 ? "seat" : "seats"}`,
    `${limitLabel(limits.ordersPerMonth)} orders a month`,
  ];
  const featureRows: { on: boolean; text: string }[] = [
    {
      on: features.analyticsTier === "full",
      text:
        features.analyticsTier === "full"
          ? "Full analytics"
          : "Basic analytics",
    },
    { on: features.exports, text: "Data exports" },
    { on: features.autoStockConsumption, text: "Automatic stock use" },
    {
      on: true,
      text: features.auditRetentionDays
        ? `${features.auditRetentionDays} days of audit history`
        : "Full audit history",
    },
  ];

  return (
    <label
      className={cx(
        "group block rounded-[1.75rem] p-1.5 ring-1 ring-inset transition-colors duration-300",
        EASE,
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-flame-1",
        selected
          ? "bg-flame-2/12 ring-flame-2/55"
          : "bg-surface-2/40 ring-hairline",
        disabled
          ? "cursor-not-allowed opacity-70"
          : cx("cursor-pointer", !selected && "hover:bg-surface-2/70"),
      )}
    >
      <input
        type="radio"
        name="plan"
        className="sr-only"
        checked={selected}
        disabled={disabled}
        onChange={onSelect}
      />
      <span className="flex h-full flex-col rounded-[calc(1.75rem-0.375rem)] bg-docket-surface p-5 shadow-[inset_0_1px_0_rgb(255_255_255/0.07)]">
        <span className="flex flex-wrap items-center gap-2">
          <span className={cx(DISPLAY, "text-[26px]")}>{plan.name}</span>
          {current && (
            <span className={cx(TAG, TAG_ON, "h-6 px-2.5 text-[12px]")}>
              Your plan
            </span>
          )}
          {scheduled && (
            <span className={cx(TAG, TAG_ON, "h-6 px-2.5 text-[12px]")}>
              From {formatDay(periodEnd)}
            </span>
          )}
        </span>

        {price !== null && (
          <span className="mt-3 block tnum">
            <span className="text-[34px] font-semibold leading-none tracking-tight">
              {formatMoney(price, plan.currency)}
            </span>
            <span className="ml-1.5 text-[13.5px] text-ink-3">
              {interval === "ANNUAL" ? "a year" : "a month"}
            </span>
            {interval === "ANNUAL" && free > 0 && (
              <span className="mt-1.5 block text-[12.5px] font-semibold text-mint-ink">
                {free} months free
              </span>
            )}
          </span>
        )}

        <ul className="mt-4 grid gap-2 border-t border-hairline pt-4">
          {limitRows.map((text) => (
            <li
              key={text}
              className="flex items-center gap-2.5 text-[14px] font-semibold"
            >
              <Check size={14} className="shrink-0 text-mint-ink" />
              {text}
            </li>
          ))}
        </ul>
        <ul className="mt-2 grid gap-2">
          {featureRows.map((row) => (
            <li
              key={row.text}
              className={cx(
                "flex items-center gap-2.5 text-[13.5px]",
                row.on ? "text-ink-2" : "text-ink-3",
              )}
            >
              <span
                className={cx(
                  "shrink-0",
                  row.on ? "text-mint-ink" : "text-ink-3",
                )}
              >
                {row.on ? <Check size={14} /> : <Lock size={13} />}
              </span>
              {row.text}
              {!row.on && <span className="sr-only"> (not included)</span>}
            </li>
          ))}
        </ul>

        <span className="mt-auto block pt-4">
          {disabled ? (
            <span className="block text-center text-[13px] leading-snug text-ink-3">
              You can move to this plan once your trial ends.
            </span>
          ) : (
            <span
              className={cx(
                "flex h-10 items-center justify-between rounded-full pl-5 pr-1 text-[14px] font-semibold transition-colors duration-300",
                EASE,
                selected
                  ? "bg-flame text-white"
                  : "bg-surface-2 text-ink ring-1 ring-hairline ring-inset group-hover:bg-surface-3",
              )}
            >
              {selected ? "Selected" : `Choose ${plan.name}`}
              <span
                className={cx(
                  "grid size-8 place-items-center rounded-full transition-colors duration-300",
                  EASE,
                  selected
                    ? "bg-white/20"
                    : "bg-surface-3 group-hover:bg-flame-2/20",
                )}
              >
                {selected ? <Check size={14} /> : <ChevronRight size={14} />}
              </span>
            </span>
          )}
        </span>
      </span>
    </label>
  );
}

function PlanSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading the plans"
      className="grid gap-4 lg:grid-cols-3"
    >
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="rounded-[1.75rem] bg-surface-2/40 p-1.5 ring-1 ring-hairline ring-inset"
        >
          <div className="rounded-[calc(1.75rem-0.375rem)] bg-docket-surface p-6">
            <div className="h-6 w-28 animate-pulse rounded bg-surface-3 motion-reduce:animate-none" />
            <div className="mt-5 h-9 w-40 animate-pulse rounded bg-surface-2 motion-reduce:animate-none" />
            <div className="mt-6 grid gap-3">
              {[0, 1, 2, 3].map((j) => (
                <div
                  key={j}
                  className="h-3.5 w-full max-w-[14rem] animate-pulse rounded bg-surface-2 motion-reduce:animate-none"
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
