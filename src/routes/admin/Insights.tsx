import { Link, useSearchParams } from 'react-router-dom';
import { fetchInsights } from '../../api/staff';
import { AREA_ACTION, SEVERITY_LABEL, gapText, itemPath } from '../../domain/insights';
import type { Insight, InsightItem, InsightsReport } from '../../domain/insights';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { ADMIN_TINY, Chip, Empty, Loading, Money, PageTitle, Panel, Segmented } from '../../components/admin/kit';
import { Check, ChevronDown, ChevronRight } from '../../components/icons';
import { BTN_GHOST, cx } from '../../components/ui';
import { useDashboard } from './AdminLayout';

type Tab = 'setup' | 'demand';
const TONE = { high: 'warn', medium: 'flame', low: 'plain' } as const;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * What to fix and what to watch, from the month so far. Setup is what is missing from how the restaurant is
 * configured; demand is what the numbers did against last month. Every issue opens into the full list of
 * dishes it is about, with their sales, so nothing is a vague warning and every row is a thing to go and fix.
 */
export function InsightsPage() {
  const staff = useStaff();
  const { menu } = useDashboard();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'demand' ? 'demand' : 'setup';
  const { data, error, loading, reload } = useAsync(() => fetchInsights(staff.branchId), [staff]);

  if (!data && loading) return <Loading label="Reading your setup and sales…" />;
  if (!data) {
    return (
      <Empty
        emoji={error ? '📉' : undefined}
        title={error ? "Couldn't load insights" : 'Insights need live data'}
        message={error ? error.message : 'They are worked out from your real menu and orders, so they are not available in the offline demo.'}
        action={error ? <button type="button" onClick={reload} className={cx(BTN_GHOST, 'h-10 px-4 text-[13.5px]')}>Try again</button> : undefined}
      />
    );
  }

  const month = new Date(data.range.from).toLocaleDateString(undefined, { month: 'long' });
  const toFix = data.setup.gaps.length;
  const watch = data.performance.insights.length;

  return (
    <>
      <div className="animate-rise">
        <PageTitle
          title="Insights"
          subtitle={`What to fix and what to watch, from ${month} so far.`}
          action={
            <Segmented
              label="Insights view"
              value={tab}
              onChange={(next) => setParams(next === 'setup' ? {} : { tab: next }, { replace: true })}
              options={[
                { value: 'setup', label: toFix ? `Setup · ${toFix} to fix` : 'Setup' },
                { value: 'demand', label: watch ? `Demand · ${watch} to watch` : 'Demand' },
              ]}
            />
          }
        />
      </div>

      <div className="animate-rise space-y-8 [animation-delay:60ms]">
        {tab === 'setup' ? <Setup data={data} currency={menu.restaurant.currency} /> : <Demand data={data} currency={menu.restaurant.currency} month={month} />}
      </div>
    </>
  );
}

/* ── Setup ─────────────────────────────────────────────────────────── */

function Setup({ data, currency }: { data: InsightsReport; currency: string }) {
  const { score, gaps, checks } = data.setup;
  const passed = checks.filter((check) => check.passed);

  return (
    <>
      <Panel>
        <p className="text-[17px] font-semibold tracking-tight">{gaps.length === 0 ? 'Setup is complete' : `Setup is ${score}% complete`}</p>
        <div
          role="img"
          aria-label={`Setup ${score}% complete`}
          className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2 ring-1 ring-hairline ring-inset"
        >
          <div className={cx('h-full rounded-full', score === 100 ? 'bg-leaf' : 'bg-flame')} style={{ width: `${score}%` }} />
        </div>
        <p className="mt-3 text-[13.5px] text-ink-3">
          {gaps.length === 0
            ? 'Nothing is missing that would cost you sales.'
            : `${plural(gaps.length, 'thing', 'things')} to fix, most important first. ${plural(passed.length, 'check is', 'checks are')} already right.`}
        </p>
      </Panel>

      {gaps.length > 0 && (
        <section aria-label="To fix" className="space-y-3">
          {gaps.map((gap, index) => (
            <Issue key={gap.id} insight={gap} currency={currency} open={index === 0 || gap.severity === 'high'} />
          ))}
        </section>
      )}

      {passed.length > 0 && (
        <section aria-label="Already right">
          <h2 className="mb-3 text-[15px] font-semibold tracking-tight">Already right</h2>
          <ul className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2">
            {passed.map((check) => (
              <li key={check.id} className="flex items-center gap-2.5 text-[13.5px] text-ink-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-leaf/15 text-leaf" aria-hidden>
                  <Check size={12} />
                </span>
                {check.label}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/* ── Demand ────────────────────────────────────────────────────────── */

function Demand({ data, currency, month }: { data: InsightsReport; currency: string; month: string }) {
  const { ready, insights } = data.performance;

  if (!ready && insights.length === 0) {
    return (
      <Panel>
        <p className="text-[17px] font-semibold tracking-tight">Too early to tell</p>
        <p className="mt-1.5 max-w-[56ch] text-[13.5px] leading-relaxed text-ink-3">
          Demand signals start once {month} is a week old. Until then a few orders would say more about luck than about your menu. Setup is worth a look in the meantime.
        </p>
      </Panel>
    );
  }
  if (insights.length === 0) {
    return (
      <Panel>
        <p className="text-[17px] font-semibold tracking-tight">Nothing unusual</p>
        <p className="mt-1.5 text-[13.5px] text-ink-3">Every dish is selling at about its usual pace against last month.</p>
      </Panel>
    );
  }
  return (
    <section aria-label="To watch" className="space-y-3">
      {!ready && (
        <p className="text-[13.5px] text-ink-3">Checks that compare dishes with last month start once {month} is a week old. These two don't need to wait.</p>
      )}
      {insights.map((insight, index) => (
        <Issue key={insight.id} insight={insight} currency={currency} open={index === 0} />
      ))}
    </section>
  );
}

/* ── One issue, opened into its full list ──────────────────────────── */

function Issue({ insight, currency, open }: { insight: Insight; currency: string; open: boolean }) {
  const action = AREA_ACTION[insight.area];
  const coverage =
    insight.total !== undefined
      ? `${insight.count} of ${plural(insight.total, 'dish', 'dishes')}${insight.salesPct ? ` · ${insight.salesPct}% of sales` : ''}`
      : insight.count > 0
        ? plural(insight.count, 'item', 'items')
        : null;

  return (
    <details open={open} className="group rounded-2xl bg-surface ring-1 ring-hairline ring-inset">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-4 sm:px-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={TONE[insight.severity]}>{SEVERITY_LABEL[insight.severity]}</Chip>
            {coverage && <span className="text-[12.5px] text-ink-3">{coverage}</span>}
          </div>
          <p className="mt-2 text-[14.5px] leading-snug text-ink">{insight.message}</p>
        </div>
        <ChevronDown size={18} className="mt-1 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>

      <div className="border-t border-hairline px-4 py-4 sm:px-5">
        <Link to={action.to} className={cx(ADMIN_TINY, 'mb-4 bg-surface-2 text-ink ring-1 ring-hairline ring-inset hover:text-flame-2')}>
          {action.label} <ChevronRight size={13} />
        </Link>
        {insight.items.length > 0 && <Breakdown insight={insight} currency={currency} />}
      </div>
    </details>
  );
}

function Breakdown({ insight, currency }: { insight: Insight; currency: string }) {
  const { items } = insight;

  // Quiet stretches, customers, order types, tables: a name and one line of context.
  if (items[0].detail !== undefined) {
    return (
      <ul className="divide-y divide-hairline">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0">
            <ItemName insight={insight} item={item} />
            <span className="text-[12.5px] text-ink-3">
              {item.detail}
              {item.revenue ? <> · <Money value={item.revenue} currency={currency} /> spent</> : null}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  // Ingredients carry no sales; a plain list of names is the whole breakdown.
  if (items[0].units === undefined) {
    return (
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <li key={item.id}>
            <ItemLink insight={insight} item={item} />
          </li>
        ))}
      </ul>
    );
  }

  const dropping = insight.id === 'dropping';
  return (
    <div className="-mx-4 overflow-x-auto sm:-mx-5">
      <table className="w-full min-w-[34rem] border-collapse text-[13.5px]">
        <thead>
          <tr className="text-left text-[12px] font-semibold text-ink-3">
            <th scope="col" className="px-4 pb-2 sm:px-5">Dish</th>
            {dropping ? (
              <>
                <th scope="col" className="pb-2 text-right">Last month</th>
                <th scope="col" className="pb-2 text-right">Expected by now</th>
                <th scope="col" className="pb-2 text-right">This month</th>
                <th scope="col" className="px-4 pb-2 text-right sm:px-5">Change</th>
              </>
            ) : (
              <>
                <th scope="col" className="pb-2 text-right">Sold</th>
                <th scope="col" className="pb-2 text-right">Revenue</th>
                <th scope="col" className="px-4 pb-2 sm:px-5">Also missing</th>
              </>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-hairline border-t border-hairline">
          {items.map((item) => (
            <tr key={item.id}>
              <th scope="row" className="px-4 py-2.5 text-left font-medium sm:px-5">
                <ItemName insight={insight} item={item} />
              </th>
              {dropping ? (
                <>
                  <td className="tnum py-2.5 text-right text-ink-2">{item.previousUnits}</td>
                  <td className="tnum py-2.5 text-right text-ink-2">{item.expectedUnits}</td>
                  <td className="tnum py-2.5 text-right text-ink">{item.units}</td>
                  <td className="tnum px-4 py-2.5 text-right font-semibold text-berry-ink sm:px-5">{change(item)}</td>
                </>
              ) : (
                <>
                  <td className="tnum py-2.5 text-right text-ink-2">{item.units}</td>
                  <td className="py-2.5 text-right text-ink-2"><Money value={item.revenue ?? 0} currency={currency} /></td>
                  <td className="px-4 py-2.5 text-[12.5px] text-ink-3 sm:px-5">
                    {item.gaps?.length ? item.gaps.map(gapText).join(', ') : '—'}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const change = (item: InsightItem): string => {
  const expected = item.expectedUnits ?? 0;
  return expected > 0 ? `${Math.round((((item.units ?? 0) - expected) / expected) * 100)}%`.replace('-', '−') : '—';
};

function ItemName({ insight, item }: { insight: Insight; item: InsightItem }) {
  const to = itemPath(insight, item);
  const cls = 'text-[13.5px] font-medium';
  return to ? (
    <Link to={to} className={cx(cls, 'hover:text-flame-2 hover:underline underline-offset-2')}>{item.name}</Link>
  ) : (
    <span className={cls}>{item.name}</span>
  );
}

function ItemLink({ insight, item }: { insight: Insight; item: InsightItem }) {
  return (
    <Link
      to={itemPath(insight, item) ?? '#'}
      className="inline-flex items-center rounded-md bg-surface-2 px-2 py-1 text-[12.5px] text-ink ring-1 ring-hairline ring-inset transition-move hover:ring-flame/40"
    >
      {item.name}
    </Link>
  );
}
