import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { confirmEsewa, fetchPlans } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import { formatDay, intervalLabel, keyDate, meterFraction, meterLabel, meterNote, nextStep, planPrice } from '../../domain/subscription';
import type { MeterKind, NextStep, StepAction, Subscription, Usage, UsageMeter } from '../../domain/subscription';
import { useAuth } from '../../state/AuthContext';
import { useSubscription } from '../../state/SubscriptionContext';
import { useAsync } from '../../state/useAsync';
import { ADMIN_GHOST, ADMIN_PRIMARY, Empty, Loading, PANEL, PageTitle, Panel, useCommand } from '../../components/admin/kit';
import { PlanCompareModal } from '../../components/admin/PlanCompareModal';
import { SubscriptionStatusPill } from '../../components/admin/SubscriptionBits';
import { Check, Lock } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';

/**
 * The restaurant's plan: what it is on, how much of it is used, and — for an
 * owner — what to pay and how to change it.
 *
 * A manager sees the same page minus the money, so they know what to expect
 * (a trial running out, a limit coming up) without being shown figures that are
 * the owner's to manage. The page never needs the rest of the dashboard — an owner
 * of a suspended restaurant reaches this and nothing else, to put things right.
 */
export function Plan() {
  const { allows } = useAuth();
  const sub = useSubscription();
  const canManage = allows('billing:manage');
  const { hash } = useLocation();
  const subscription = sub.subscription;
  // Read once per visit: "days left" and "overdue" do not need to tick while someone reads a page.
  const [now] = useState(() => new Date());
  const plans = useAsync(() => fetchPlans(), []);
  const [comparing, setComparing] = useState(false);

  // eSewa sends the payer back here with the result in `?data=`. The API checks it with eSewa; the page only reloads.
  const { search } = useLocation();
  const navigate = useNavigate();
  const { run } = useCommand();
  useEffect(() => {
    const data = new URLSearchParams(search).get('data');
    if (!data) return;
    navigate('/admin/plan', { replace: true });
    void run('esewa-confirm', () => confirmEsewa(data), 'Payment received. Your plan is renewed.').then(() => sub.reload());
  }, [search]);

  // A banner or a toast can point at a section; the page is long enough that the link has to land on it.
  useEffect(() => {
    if (!subscription || !hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [hash, subscription]);

  if (!subscription) {
    if (sub.phase === 'loading') return <Loading label="Reading your plan…" />;
    return (
      <Panel>
        <Empty
          title="The plan could not be read"
          message={sub.error ?? 'Something went wrong reading the plan. Nothing has changed.'}
          action={
            <button type="button" className={ADMIN_GHOST} onClick={() => void sub.reload()}>
              Try again
            </button>
          }
        />
      </Panel>
    );
  }

  const onTrial = subscription.status === 'TRIAL';
  const step = nextStep(subscription, canManage, now);

  const act = (action: StepAction) => {
    if (action === 'compare') setComparing(true);
    else if (action === 'keep') navigate(`/admin/plan/checkout?plan=${subscription.plan.key}`);
    else navigate(`/admin/plan/checkout?intent=${action === 'renew' || step.primary?.action === 'renew' ? 'renew' : 'change'}`);
  };

  return (
    <>
      <div className="animate-rise">
        <PageTitle
          title="Plan"
          subtitle={canManage ? 'Your subscription and how much of it is used' : 'What this restaurant is on, and how much of it is used'}
          action={
            <button type="button" className={ADMIN_GHOST} onClick={() => setComparing(true)}>
              Compare plans
            </button>
          }
        />
      </div>
      {comparing && (
        <PlanCompareModal
          plans={plans}
          current={subscription.plan.key}
          interval={subscription.interval}
          onChoose={canManage && !onTrial ? (key, interval) => navigate(`/admin/plan/checkout?plan=${key}&interval=${interval}`) : undefined}
          note={canManage && onTrial ? 'Plans can be switched once the trial ends. Until then you have everything in your trial plan.' : undefined}
          onClose={() => setComparing(false)}
        />
      )}

      <div className="grid gap-4">
        <div className="animate-rise [animation-delay:120ms]">
          <StatusBand subscription={subscription} canManage={canManage} step={step} onAct={act} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
          <div className="animate-rise [animation-delay:200ms]">
            <UsageSection usage={sub.usage} />
          </div>
          <div className="animate-rise [animation-delay:200ms]">
            <IncludedSection subscription={subscription} />
          </div>
        </div>
      </div>
    </>
  );
}

/* ── Where it stands ───────────────────────────────────────────────── */

const STEP_STRIP: Record<NextStep['tone'], string> = {
  good: 'bg-surface-2/50 ring-hairline',
  muted: 'bg-surface-2/50 ring-hairline',
  info: 'bg-flame-2/8 ring-flame-2/25',
  warn: 'bg-gold/10 ring-gold/30',
  bad: 'bg-berry/10 ring-berry/30',
};

/**
 * Who is on which plan, and, directly under it, the one thing to do about it. The step is the same
 * strip in the same place for every state (a renewal, a lapsed payment, a trial, "nothing to do"), so an
 * owner learns where to look instead of searching the page for the button.
 */
function StatusBand({
  subscription,
  canManage,
  step,
  onAct,
}: {
  subscription: Subscription;
  canManage: boolean;
  step: NextStep;
  onAct: (action: StepAction) => void;
}) {
  const { plan, interval, status } = subscription;
  const next = subscription.pendingPlan ?? plan;
  // What renewing costs is what the next period is billed at, which is the scheduled plan when there is one.
  const price = canManage ? planPrice(next, interval) : null;
  const date = keyDate(subscription);
  const extras = [
    subscription.extraBranches > 0 && `${subscription.extraBranches} extra ${subscription.extraBranches === 1 ? 'branch' : 'branches'}`,
    subscription.extraSeats > 0 && `${subscription.extraSeats} extra staff ${subscription.extraSeats === 1 ? 'seat' : 'seats'}`,
  ].filter(Boolean);

  const edge: Partial<Record<typeof status, string>> = { RESTRICTED: 'ring-berry/30', SUSPENDED: 'ring-berry/30', PAST_DUE: 'ring-gold/35' };

  return (
    <section className={cx(PANEL, 'overflow-hidden', edge[status])}>
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 p-5 pb-4 sm:p-6 sm:pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className={cx(DISPLAY, 'text-[30px] sm:text-[36px]')}>{plan.name}</h2>
          <SubscriptionStatusPill status={status} />
        </div>
        {price !== null && (
          <div className="sm:text-right">
            <div className="text-[22px] font-semibold tnum">{formatMoney(price, next.currency)}</div>
            <div className="text-[12.5px] text-ink-3">
              {interval === 'ANNUAL' ? 'per year' : 'per month'}
              {status === 'TRIAL' && ' once the trial ends'}
            </div>
            {extras.length > 0 && <div className="mt-1 text-[12.5px] text-ink-4">plus {extras.join(' and ')}</div>}
          </div>
        )}
      </div>

      <div id="renew" className="scroll-mt-24 px-5 pb-5 sm:px-6 sm:pb-6">
        <div className={cx('flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-xl px-4 py-4 ring-1 ring-inset sm:px-5', STEP_STRIP[step.tone])}>
          <div className="min-w-0 flex-1 basis-72">
            <h3 className="text-[16px] font-semibold leading-snug">{step.title}</h3>
            <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-ink-2">{step.body}</p>
          </div>
          {(step.primary || step.secondary) && (
            <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row sm:items-center">
              {step.secondary && <StepButton step={step.secondary} kind="secondary" onAct={onAct} />}
              {step.primary && <StepButton step={step.primary} kind="primary" onAct={onAct} />}
            </div>
          )}
        </div>
      </div>

      <dl className="flex flex-col border-t border-hairline sm:flex-row">
        <Fact label="Current period" value={`${formatDay(subscription.currentPeriodStart)} to ${formatDay(subscription.currentPeriodEnd)}`} />
        {date && <Fact label={date.label} value={date.value} />}
        <Fact label="Billing" value={subscription.pendingPlan ? `${intervalLabel(interval)} · then ${subscription.pendingPlan.name}` : intervalLabel(interval)} />
      </dl>
    </section>
  );
}

const STEP_BTN = 'w-full sm:w-auto';

function StepButton({ step, kind, onAct }: { step: NonNullable<NextStep['primary']>; kind: 'primary' | 'secondary'; onAct: (action: StepAction) => void }) {
  const className = cx(kind === 'primary' ? ADMIN_PRIMARY : ADMIN_GHOST, STEP_BTN);
  if (step.action === 'contact') {
    return (
      <Link to="/contact" className={className}>
        {step.label}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={() => onAct(step.action)}>
      {step.label}
    </button>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-hairline px-5 py-3.5 not-first:border-t sm:flex-1 sm:px-6 sm:not-first:border-t-0 sm:not-first:border-l">
      <dt className="text-[12px] font-semibold uppercase tracking-[0.09em] text-ink-4">{label}</dt>
      <dd className="mt-0.5 text-[14px] font-semibold tnum">{value}</dd>
    </div>
  );
}

/* ── Usage against the plan ────────────────────────────────────────── */

const FILL: Record<UsageMeter['level'], string> = { ok: 'bg-mint', warn: 'bg-gold', over: 'bg-berry' };

function UsageSection({ usage }: { usage: Usage | null }) {
  const rows: { kind: MeterKind; label: string; sub: string; meter: UsageMeter }[] = usage
    ? [
        { kind: 'orders', label: 'Orders this month', sub: 'Counted from the 1st of the month', meter: usage.orders },
        { kind: 'branches', label: 'Branches', sub: 'Active branches', meter: usage.branches },
        { kind: 'seats', label: 'Staff seats', sub: 'Active team members', meter: usage.seats },
      ]
    : [];

  return (
    <Panel title="Usage" hint="Against what the plan includes" bare>
      {!usage ? (
        <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">Usage could not be read just now. Reload the page to try again.</p>
      ) : (
        rows.map(({ kind, label, sub, meter }, i) => <MeterRow key={kind} kind={kind} label={label} sub={sub} meter={meter} delay={360 + Math.min(i, 10) * 40} />)
      )}
    </Panel>
  );
}

function MeterRow({ kind, label, sub, meter, delay }: { kind: MeterKind; label: string; sub: string; meter: UsageMeter; delay: number }) {
  const note = meterNote(kind, meter);
  return (
    <div className="animate-rise border-b border-hairline px-4 py-4 last:border-0 sm:px-5" style={{ animationDelay: `${delay}ms` }}>
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold">{label}</div>
          <div className="text-[12.5px] text-ink-4">{sub}</div>
        </div>
        <div className="shrink-0 text-[14px] font-semibold tnum">{meterLabel(meter)}</div>
      </div>

      {meter.limit !== undefined && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={meter.limit}
          aria-valuenow={Math.min(meter.used, meter.limit)}
          className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3"
        >
          <div className={cx('h-full origin-left animate-grow-x rounded-full', FILL[meter.level])} style={{ width: `${meterFraction(meter) * 100}%`, animationDelay: `${delay + 100}ms` }} />
        </div>
      )}

      {note && <p className="mt-2 text-[12.5px] leading-snug text-ink-3">{note}</p>}
    </div>
  );
}

/* ── What the plan includes ────────────────────────────────────────── */

function IncludedSection({ subscription }: { subscription: Subscription }) {
  const { features } = subscription.plan;
  const full = features.analyticsTier === 'full';
  const rows = [
    {
      included: full,
      label: full ? 'Full analytics' : 'Basic analytics',
      note: full ? 'Revenue trends, comparisons and branch performance.' : 'Trends, comparisons and branch performance are on higher plans.',
    },
    { included: features.exports, label: 'Data exports', note: features.exports ? 'Part of this plan.' : 'Not part of this plan.' },
    {
      included: features.autoStockConsumption,
      label: 'Automatic stock use',
      note: features.autoStockConsumption ? 'Stock comes off by itself when the kitchen starts a dish.' : 'Not part of this plan. Stock is changed by hand.',
    },
    {
      included: true,
      label: 'Audit history',
      note: features.auditRetentionDays ? `Changes are kept for ${features.auditRetentionDays} days.` : 'The full history is kept.',
    },
  ];
  const extras = [
    subscription.extraBranches > 0 && `${subscription.extraBranches} extra ${subscription.extraBranches === 1 ? 'branch' : 'branches'}`,
    subscription.extraSeats > 0 && `${subscription.extraSeats} extra staff ${subscription.extraSeats === 1 ? 'seat' : 'seats'}`,
  ].filter(Boolean);

  return (
    <Panel title="What's included" hint={`In ${subscription.plan.name}`} bare>
      <ul>
        {rows.map((row, i) => (
          <li key={row.label} className="animate-rise flex items-start gap-3 border-b border-hairline px-4 py-3.5 last:border-0 sm:px-5" style={{ animationDelay: `${360 + Math.min(i, 10) * 40}ms` }}>
            <span className={cx('mt-0.5 shrink-0', row.included ? 'text-mint-ink' : 'text-ink-4')}>{row.included ? <Check size={16} /> : <Lock size={16} />}</span>
            <div className="min-w-0">
              <div className={cx('text-[14px] font-semibold', !row.included && 'text-ink-3')}>{row.label}</div>
              <div className="text-[12.5px] leading-snug text-ink-3">{row.note}</div>
            </div>
          </li>
        ))}
      </ul>
      {extras.length > 0 && <p className="animate-rise border-t border-hairline px-4 py-3 text-[12.5px] leading-snug text-ink-3 sm:px-5" style={{ animationDelay: `${360 + Math.min(rows.length, 10) * 40}ms` }}>Includes {extras.join(' and ')}, added to the limits shown under Usage.</p>}
    </Panel>
  );
}
