import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchAnalyticsReport, fetchWaiterLeaderboard, ordersSince } from '../../api/staff';
import { funnel } from '../../domain/analytics';
import { localStamp, ordersCsv } from '../../domain/analyticsExtras';
import type { CategoryShare, PrepTime } from '../../domain/analyticsExtras';
import { WORST_RATING_BELOW } from '../../domain/analyticsReport';
import type { AnalyticsReport, ReportDish, UpsellReport, WaiterRow } from '../../domain/analyticsReport';
import { PERIOD_LABEL, feedbackSummary } from '../../domain/adminMetrics';
import type { Period } from '../../domain/adminMetrics';
import { formatMoney } from '../../domain/money';
import type { OrderType } from '../../domain/types';
import { useStaff } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { useAsync } from '../../state/useAsync';
import { Change, Empty, Loading, PageTitle, Panel, Row, PANEL_ACCENT, Segmented } from '../../components/admin/kit';
import { Download } from '../../components/icons';
import { DateRangePicker } from '../../components/admin/DateRangePicker';
import { BTN_GHOST, DISPLAY, cx } from '../../components/ui';
import { useDashboard } from './AdminLayout';

/**
 * §31. The numbers, and only the ones a restaurant can act on.
 *
 * Every figure is compared against the same window immediately before it —
 * "Rs. 84,200 this week" says nothing on its own, and "Rs. 84,200, up 12% on
 * last week" is a decision. Cancelled orders are excluded from revenue
 * everywhere, and counted separately where that matters.
 */
export function Analytics() {
  const staff = useStaff();
  const { menu } = useDashboard();
  // The day-close email links here with ?period=today.
  const [params] = useSearchParams();
  const [period, setPeriod] = useState<Period>(params.get('period') === 'today' ? 'today' : 'week');
  // Custom is a choice beside the three periods; the dates only count once both are set and in order.
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selling, setSelling] = useState<'most' | 'least'>('most');
  const [opinion, setOpinion] = useState<'best' | 'worst' | 'again'>('best');
  const [exporting, setExporting] = useState(false);
  const push = useToast();

  // One call, summed in the database. The previous report stays on screen while the next period loads.
  const range = custom && from && to && from <= to ? { from, to } : undefined;
  const { data: report, error, loading, reload } = useAsync(
    () => fetchAnalyticsReport(staff, period, staff.branchId, range),
    [staff, period, range?.from, range?.to],
  );
  // Beside the report, so a slow or failed leaderboard never holds the page back.
  const team = useAsync(() => fetchWaiterLeaderboard(period, staff.branchId, range), [staff, period, range?.from, range?.to]);
  const currency = menu.restaurant.currency;
  const feedback = useMemo(() => feedbackSummary(menu.dishes), [menu.dishes]);
  const { dishDecisionRate } = funnel();
  const hours = useMemo(() => (report ? hourTotals(report.weekdayHours) : []), [report]);

  if (!report && loading) return <Loading label="Adding up the numbers…" />;
  if (!report) {
    return (
      <Empty
        emoji="📉"
        title={error ? "Couldn't load analytics" : 'No data yet'}
        message={error ? error.message : 'Analytics appear once orders start coming in.'}
        action={error ? <button type="button" onClick={reload} className={cx(BTN_GHOST, 'h-10 px-4 text-[13.5px]')}>Try again</button> : undefined}
      />
    );
  }

  // Every label below follows the report on screen, not the picker, so the two never disagree mid-switch.
  const shown = report.period;
  const windowLabel = range ? rangeLabel(range) : PERIOD_LABEL[shown].toLowerCase();
  const { summary, dishes } = report;

  const exportCsv = async () => {
    setExporting(true);
    try {
      const from = Date.parse(report.range.from);
      const rows = await ordersSince(staff, from);
      // BOM so Excel reads the file as UTF-8 (Devanagari table names).
      const blob = new Blob(['\ufeff', ordersCsv(rows, from, Date.parse(report.range.to))], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `orders-${range ? `${range.from}-to-${range.to}` : shown}-${localStamp(new Date().toISOString()).slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      push("Couldn't prepare the CSV. Try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <div className="animate-rise">
        <PageTitle
          title="Analytics"
          subtitle="Cancelled orders are excluded from revenue throughout."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void exportCsv()}
                disabled={exporting}
                className={cx(BTN_GHOST, 'h-10 gap-1.5 px-3.5 text-[13.5px] disabled:opacity-50')}
              >
                <Download size={15} /> {exporting ? 'Preparing…' : 'Export CSV'}
              </button>
              <Segmented
                label="Period"
                value={custom ? 'custom' : period}
                onChange={(next) => {
                  setCustom(next === 'custom');
                  if (next !== 'custom') return setPeriod(next);
                  if (!from || !to) {
                    const week = new Date(Date.now() - 6 * 86_400_000);
                    setFrom(localDay(week));
                    setTo(localDay(new Date()));
                  }
                }}
                options={[
                  ...(['today', 'week', 'month'] as Period[]).map((p) => ({ value: p, label: PERIOD_LABEL[p] })),
                  { value: 'custom', label: 'Custom' },
                ]}
              />
            </div>
          }
        />
      </div>

      {custom && (
        <div className="mb-6">
          <DateRangePicker
            className="w-64"
            aria-label="Custom dates"
            from={from}
            to={to}
            max={localDay(new Date())}
            clearable={false}
            onChange={(start, end) => {
              setFrom(start);
              setTo(end);
            }}
          />
        </div>
      )}

      {error && (
        <p role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl bg-berry/10 px-4 py-3 text-[13.5px] text-berry-ink ring-1 ring-berry/25 ring-inset">
          Couldn't load {range ? rangeLabel(range) : PERIOD_LABEL[period].toLowerCase()}. Showing {windowLabel} instead.
          <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">Try again</button>
        </p>
      )}

      <div className={cx('space-y-14 transition-opacity duration-200', loading && 'opacity-60')} aria-busy={loading}>
        {/* The verdict: revenue is the answer, the trend is its story, the rest is supporting evidence. */}
        <div className="animate-rise [animation-delay:60ms]">
          <Verdict label={windowLabel} previous={range ? 'the days before' : previousLabel(shown)} currency={currency} summary={summary} dailyRevenue={report.dailyRevenue} />
        </div>

        <Section title="Busy times" note={`Across ${windowLabel}`} delay={120}>
          <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[1.7fr_1fr]">
            <Heatmap grid={report.weekdayHours} />
            <HourChart hours={hours} />
          </div>
        </Section>

        <Section title="Where the money comes from" note="Share of item revenue, by category" delay={160}>
          <MixBar rows={report.categories} currency={currency} />
        </Section>

        <Section title="How people order" note="Share of orders, by type" delay={180}>
          <OrderTypes rows={report.orderTypes} currency={currency} />
        </Section>

        <Section title="Suggestions" note="Orders where a diner or waiter added a suggested dish" delay={190}>
          <Upsell upsell={report.upsell} currency={currency} />
        </Section>

        <Section title="Team" note="Lines each person added at the till or to a table. Diners' own orders aren't counted." delay={195}>
          <Team rows={team.data ?? []} currency={currency} loading={team.loading && !team.data} />
        </Section>

        <Section title="Floor and kitchen" note="How service is running" delay={200}>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Tables" hint="Ranked by revenue. Time is order placed to completed." bare>
              <TableList rows={report.tables} currency={currency} />
            </Panel>
            <Panel title="Kitchen speed" hint="How long dishes take, from order to table" bare>
              <PrepPanel prep={report.prep} />
            </Panel>
          </div>
        </Section>

        <Section title="Menu and diners" note="What sold, and what people thought" delay={240}>
          <div className="mb-5 grid grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-4 lg:divide-x lg:divide-hairline">
            <FeedbackFigure
              label="Restaurant rating"
              value={feedback.restaurantRating ? `${feedback.restaurantRating.toFixed(2)} ★` : '—'}
              sub={`${feedback.reviewCount.toLocaleString()} reviews`}
            />
            <FeedbackFigure
              label="Average dish rating"
              value={feedback.averageDishRating ? `${feedback.averageDishRating.toFixed(2)} ★` : '—'}
              sub="unweighted, per dish"
            />
            <FeedbackFigure
              label="Recommendation rate"
              value={feedback.recommendRate !== null ? `${Math.round(feedback.recommendRate * 100)}%` : '—'}
              sub="would order again"
            />
            <FeedbackFigure
              label="Dish decision rate"
              value={dishDecisionRate !== null ? `${Math.round(dishDecisionRate * 100)}%` : '—'}
              sub="dish page → added to cart"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel
              title="What's selling"
              hint={range ? windowLabel : PERIOD_LABEL[shown]}
              action={
                <Segmented
                  label="Sales ranking"
                  value={selling}
                  onChange={setSelling}
                  options={[
                    { value: 'most', label: 'Most' },
                    { value: 'least', label: 'Least' },
                  ]}
                />
              }
              bare
            >
              {selling === 'most' ? (
                <DishTable
                  rows={dishes.mostOrdered}
                  currency={currency}
                  value={(d) => `×${d.units}`}
                  weight={(d) => d.units / Math.max(1, dishes.mostOrdered[0]?.units ?? 1)}
                  empty="Nothing has sold in this period yet."
                />
              ) : (
                <DishTable
                  rows={dishes.leastOrdered}
                  currency={currency}
                  value={(d) => `×${d.units}`}
                  tone={(d) => (d.units === 0 ? 'bad' : undefined)}
                  empty="No dishes to rank yet."
                />
              )}
            </Panel>

            <Panel
              title="What diners think"
              hint="All time, from verified reviews"
              action={
                <Segmented
                  label="Feedback ranking"
                  value={opinion}
                  onChange={setOpinion}
                  options={[
                    { value: 'best', label: 'Best' },
                    { value: 'worst', label: 'Worst' },
                    { value: 'again', label: 'Reorder' },
                  ]}
                />
              }
              bare
            >
              {opinion === 'best' && (
                <DishTable
                  rows={dishes.bestRated}
                  currency={currency}
                  value={(d) => `${d.avgRating?.toFixed(2)} ★`}
                  empty="No dish has enough ratings yet."
                />
              )}
              {opinion === 'worst' && (
                <DishTable
                  rows={dishes.worstRated}
                  currency={currency}
                  value={(d) => `${d.avgRating?.toFixed(2)} ★`}
                  tone={() => 'bad'}
                  empty={`No rated dish is below ${WORST_RATING_BELOW.toFixed(1)} ★. Nothing to flag.`}
                />
              )}
              {opinion === 'again' && (
                <DishTable
                  rows={dishes.reorder}
                  currency={currency}
                  value={(d) => `${Math.round((d.recommendRate ?? 0) * 100)}%`}
                  empty="Not enough reviews to claim a rate."
                />
              )}
            </Panel>
          </div>
          <p className="mt-4 max-w-[68ch] text-[12.5px] leading-relaxed text-ink-4">
            Best means highest rated with five or more ratings. Worst is any rated dish below 4.2 ★, where the kitchen should look first. Reorder is the
            share of diners who would order the dish again, the strongest signal in the product. Dish decision rate (§32) is
            how often opening a dish page ends in that dish going into a cart. It is measured from this browser's diner
            session, so it reads as a demo figure here.
          </p>
        </Section>
      </div>
    </>
  );
}

/** A named group: a heading that outranks its panels, and the spacing around it does the separating. */
function Section({ title, note, delay, children }: { title: string; note?: string; delay: number; children: ReactNode }) {
  return (
    <section className="animate-rise border-t border-hairline pt-6" style={{ animationDelay: `${delay}ms` }}>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <h2 className="text-[19px] font-semibold tracking-tight">{title}</h2>
        {note && <p className="text-[13px] text-ink-3">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/** The local calendar day as "YYYY-MM-DD" — what the date picker and the report's `from`/`to` speak. */
const localDay = (d: Date): string => d.toLocaleDateString('en-CA');

const rangeLabel = ({ from, to }: { from: string; to: string }): string =>
  from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`;

function previousLabel(period: Period): string {
  return period === 'today' ? 'yesterday' : period === 'week' ? 'last week' : 'last month';
}

function DishTable({
  rows,
  currency,
  value,
  tone,
  weight,
  empty,
}: {
  rows: ReportDish[];
  currency: string;
  value: (row: ReportDish) => string;
  tone?: (row: ReportDish) => 'bad' | undefined;
  /** 0-1: draws that share of the row as a quiet bar behind it, so a list reads as a chart too. */
  weight?: (row: ReportDish) => number;
  empty: string;
}) {
  if (rows.length === 0) return <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">{empty}</p>;
  return (
    <ol>
      {rows.map((row, index) => (
        <li key={row.dishId} className="relative">
          {weight && (
            <span
              aria-hidden
              className="absolute inset-y-1 left-2 rounded-lg bg-flame/10"
              style={{ width: `calc(${Math.max(0.04, weight(row)) * 100}% - 1rem)` }}
            />
          )}
          <Row className="relative">
            <span className="w-4 shrink-0 text-[12.5px] font-bold tnum text-ink-4">{index + 1}</span>
            <span className="min-w-0 flex-1">
              <Link to={`/admin/menu/${row.dishId}`} className="block truncate text-[14px] font-semibold hover:text-flame-1">
                {row.name}
              </Link>
              <span className="block text-[12px] text-ink-4 tnum">
                {row.units > 0 ? `${formatMoney(row.revenue, currency)} · ` : ''}
                {row.ratingCount > 0 ? `${row.ratingCount} ratings` : 'no ratings yet'}
              </span>
            </span>
            <span className={cx('shrink-0 text-[14.5px] font-bold tnum', tone?.(row) === 'bad' && 'text-berry')}>
              {value(row)}
            </span>
          </Row>
        </li>
      ))}
    </ol>
  );
}

type Summary = AnalyticsReport['summary'];
type DaySeries = AnalyticsReport['dailyRevenue'];

/** The top of the page: one number to read first, its 30-day shape beside it, three supporting figures under it. */
function Verdict({ label, previous, currency, summary, dailyRevenue }: { label: string; previous: string; currency: string; summary: Summary; dailyRevenue: DaySeries }) {
  const { revenue, orders, averageOrder, cancelled, dishesServed } = summary;
  return (
    <section aria-label="Summary" className={cx(PANEL_ACCENT, 'overflow-hidden')}>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="flex flex-col justify-between gap-8 p-5 sm:p-7">
          <div>
            <p className="text-[13px] font-semibold text-ink-3">Revenue {label}</p>
            <p className={cx(DISPLAY, 'mt-2 break-words text-[36px] tnum sm:text-[60px]')}>{formatMoney(revenue.current, currency)}</p>
            <p className="mt-2.5 flex items-center gap-2 text-[13.5px] text-ink-3">
              <Change value={revenue.differencePercentage / 100} /> vs {previous}
            </p>
          </div>

          <dl className="grid grid-cols-1 gap-4 border-t border-hairline pt-5 sm:grid-cols-3">
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold text-ink-4">Orders</dt>
              <dd className="mt-1 break-words text-[22px] font-semibold tnum">{orders.current.toLocaleString()}</dd>
              <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px]">
                <Change value={orders.differencePercentage / 100} />
                <span className="text-ink-4 tnum">{dishesServed.toLocaleString()} dishes served</span>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold text-ink-4">Average order</dt>
              <dd className="mt-1 break-words text-[22px] font-semibold tnum">{formatMoney(averageOrder.current, currency)}</dd>
              <dd className="mt-0.5 text-[12px]">
                <Change value={averageOrder.differencePercentage / 100} />
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[12px] font-semibold text-ink-4">Cancelled</dt>
              <dd className="mt-1 break-words text-[22px] font-semibold tnum">{cancelled.current.toLocaleString()}</dd>
              <dd className="mt-0.5 text-[12px] text-ink-4 tnum">
                {cancelled.tickets > 0 ? `${((cancelled.current / cancelled.tickets) * 100).toFixed(1)}% of tickets` : 'no tickets yet'}
              </dd>
            </div>
          </dl>
        </div>

        <div className="border-t border-hairline bg-flame-dim/40 p-5 sm:p-7 lg:border-l lg:border-t-0">
          <TrendLine series={dailyRevenue} currency={currency} label={label} />
        </div>
      </div>
    </section>
  );
}

/** Orders per hour of day, all weekdays combined — the column sums of the weekday x hour grid. */
function hourTotals(grid: number[][]): number[] {
  return Array.from({ length: 24 }, (_, hour) => grid.reduce((sum, row) => sum + (row[hour] ?? 0), 0));
}

const dayLabel = (date: string): string =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

function FeedbackFigure({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="lg:px-6 lg:first:pl-0">
      <p className="text-[12px] font-semibold text-ink-4">{label}</p>
      <p className={cx(DISPLAY, 'mt-1 text-[28px] tnum')}>{value}</p>
      <p className="mt-0.5 text-[12.5px] text-ink-3">{sub}</p>
    </div>
  );
}

/**
 * The exact figure behind a point. Tap or click selects it (hover does too, with a mouse); tapping elsewhere or
 * pressing Escape clears it. The readout sits inside the element it describes, so it needs no coordinates.
 */
function useReadout() {
  const [active, setActive] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (active === null) return;
    const away = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setActive(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActive(null);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [active]);

  const handlers = (id: string) => ({
    onClick: () => setActive(id),
    onFocus: () => setActive(id),
    onPointerEnter: (event: React.PointerEvent) => event.pointerType === 'mouse' && setActive(id),
  });
  const container = {
    ref,
    onPointerLeave: (event: React.PointerEvent) => event.pointerType === 'mouse' && setActive(null),
  };
  return { active, handlers, container };
}

/** Which way a readout opens so it stays on screen: toward the middle of the chart. */
const alignFor = (index: number, count: number): 'start' | 'center' | 'end' =>
  index < count * 0.18 ? 'start' : index > count * 0.82 ? 'end' : 'center';

/** Sits above its (zero-size) parent, which is placed on the point being described. */
function Readout({ title, value, align }: { title: string; value: string; align: 'start' | 'center' | 'end' }) {
  return (
    <span
      role="status"
      className={cx(
        'pointer-events-none absolute bottom-full z-20 mb-2 whitespace-nowrap rounded-lg bg-surface-3 px-2.5 py-1.5 text-left shadow-lift ring-1 ring-hairline-strong',
        align === 'center' && 'left-1/2 -translate-x-1/2',
        align === 'start' && 'left-0',
        align === 'end' && 'right-0',
      )}
    >
      <span className="block text-[11.5px] leading-tight text-ink-3">{title}</span>
      <span className="block text-[13.5px] font-semibold leading-snug tnum">{value}</span>
    </span>
  );
}

/** A line, not bars: the window's days are a shape to read, and its last day is the one thing that is marked. */
function TrendLine({ series, currency, label }: { series: DaySeries; currency: string; label: string }) {
  const W = 600;
  const H = 150;
  const n = series.length;
  const highest = Math.max(0, ...series.map((p) => p.revenue));
  const peak = Math.max(1, highest);
  const x = (i: number) => (n < 2 ? 0 : (i / (n - 1)) * W);
  const y = (v: number) => H - 8 - (v / peak) * (H - 22);
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.revenue).toFixed(1)}`).join(' ');
  const total = series.reduce((sum, p) => sum + p.revenue, 0);
  const last = series[n - 1];
  const { active, handlers, container } = useReadout();
  if (n < 2) return <p className="py-6 text-[13.5px] text-ink-3">Pick a period of two days or more to see a trend.</p>;

  return (
    <div {...container}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-semibold text-ink-3">Revenue trend · {label}</p>
        <p className="text-[13px] text-ink-3 tnum">{formatMoney(total, currency)} in total</p>
      </div>
      <div
        className="relative mr-1.5 h-40"
        role="group"
        aria-label={`Daily revenue for ${label}, ${formatMoney(total, currency)} in total${highest > 0 ? `, peaking at ${formatMoney(highest, currency)}` : ''}`}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="revenue-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--color-flame-2)" stopOpacity="0.32" />
              <stop offset="1" stopColor="var(--color-flame-2)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#revenue-fill)" />
          <path
            d={line}
            fill="none"
            stroke="var(--color-flame-2)"
            strokeWidth="2.25"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {last && (
          <span
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-flame ring-4 ring-flame/25"
            style={{ left: '100%', top: `${(y(last.revenue) / H) * 100}%` }}
          />
        )}
        {series.map((point, i) => {
          const on = active === point.date;
          const left = n < 2 ? 0 : (i / (n - 1)) * 100;
          return (
            <button
              key={point.date}
              type="button"
              aria-label={`${dayLabel(point.date)}: ${formatMoney(point.revenue, currency)}`}
              {...handlers(point.date)}
              className="absolute inset-y-0 -translate-x-1/2 outline-none focus-visible:bg-flame/10"
              style={{ left: `${left}%`, width: `${n < 2 ? 100 : 100 / (n - 1)}%` }}
            >
              {on && (
                <>
                  <span aria-hidden className="absolute inset-y-0 left-1/2 w-px bg-flame/40" />
                  <span
                    aria-hidden
                    className="absolute left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-flame ring-4 ring-flame/25"
                    style={{ top: `${(y(point.revenue) / H) * 100}%` }}
                  />
                  <span className="absolute left-1/2 w-0" style={{ top: `${(y(point.revenue) / H) * 100}%` }}>
                    <Readout title={dayLabel(point.date)} value={formatMoney(point.revenue, currency)} align={alignFor(i, n)} />
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex justify-between text-[12px] text-ink-4">
        <span>{series[0] ? dayLabel(series[0].date) : ''}</span>
        <span className="tnum">{highest > 0 ? `peak day ${formatMoney(highest, currency)}` : 'no revenue yet'}</span>
        <span>today</span>
      </div>
    </div>
  );
}

function HourChart({ hours }: { hours: number[] }) {
  // Scale to the hours that are drawn, so an after-midnight peak can't flatten the bars or hide the highlight.
  const shown = hours.slice(8, 24);
  const peak = Math.max(0, ...shown);
  const busiest = peak > 0 ? shown.indexOf(peak) + 8 : null;
  const { active, handlers, container } = useReadout();

  return (
    <div {...container}>
      <p className="mb-3 text-[13px] font-semibold text-ink-3">All days combined</p>
      <div className="flex h-40 items-end gap-[3px]" role="group" aria-label="Orders by hour of day">
        {shown.map((count, index) => {
          const hour = index + 8;
          const id = String(hour);
          const height = Math.max(2, peak > 0 ? (count / peak) * 100 : 0);
          const on = active === id;
          return (
            <button
              key={hour}
              type="button"
              aria-label={`${hour}:00: ${count} orders`}
              {...handlers(id)}
              className="group relative flex h-full min-w-0 flex-1 items-end outline-none"
            >
              <span
                className={cx(
                  'block w-full rounded-t-[3px] transition-colors group-focus-visible:bg-flame-2',
                  on ? 'bg-flame-2' : hour === busiest ? 'bg-flame' : 'bg-surface-3',
                )}
                style={{ height: `${height}%` }}
              />
              {on && (
                <span className="absolute left-1/2 h-0 w-0" style={{ bottom: `${height}%` }}>
                  <Readout title={`${hour}:00`} value={`${count} ${count === 1 ? 'order' : 'orders'}`} align={alignFor(index, shown.length)} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-ink-4">
        <span>8am</span>
        <span className="font-semibold text-ink-3">{busiest === null ? 'no orders yet' : `busiest ${busiest}:00`}</span>
        <span>11pm</span>
      </div>
    </div>
  );
}

const minutesLabel = (m: number | null): string => (m === null ? '—' : m < 1 ? '<1 min' : `${Math.round(m)} min`);

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** One cell per weekday × hour, 8am–11pm. Intensity is the only encoding; the count is in each cell's label. */
function Heatmap({ grid }: { grid: number[][] }) {
  const hours = Array.from({ length: 16 }, (_, i) => i + 8);
  // Scale to the hours that are drawn, so an after-midnight peak can't wash the grid out.
  const peak = Math.max(1, ...grid.flatMap((row) => row.slice(8, 24)));
  const { active, handlers, container } = useReadout();
  let busiest = { day: 0, hour: 8, count: 0 };
  grid.forEach((row, day) => hours.forEach((hour) => row[hour] > busiest.count && (busiest = { day, hour, count: row[hour] })));
  return (
    <div {...container}>
      <p className="mb-3 text-[13px] font-semibold text-ink-3">Orders by weekday and hour</p>
      <p className="sr-only">
        {busiest.count > 0 ? `Busiest slot: ${WEEKDAYS[busiest.day]} at ${busiest.hour}:00 with ${busiest.count} orders.` : 'No orders in this period.'}
      </p>
      {/* Cells share whatever width there is (down to a 320px phone), so the grid never scrolls and never widens the page. */}
      <div aria-hidden>
        <div className="mb-1 grid grid-cols-[28px_repeat(16,minmax(0,1fr))] gap-[2px] text-[10.5px] text-ink-4 tnum sm:grid-cols-[32px_repeat(16,minmax(0,1fr))] sm:gap-[3px] sm:text-[11px]">
          <span />
          {hours.map((h) => (
            <span key={h} className="whitespace-nowrap text-center">{h % 3 === 2 ? h : ''}</span>
          ))}
        </div>
        {grid.map((row, day) => (
          <div
            key={WEEKDAYS[day]}
            className="mb-[2px] grid grid-cols-[28px_repeat(16,minmax(0,1fr))] gap-[2px] sm:mb-[3px] sm:grid-cols-[32px_repeat(16,minmax(0,1fr))] sm:gap-[3px]"
          >
            <span className="self-center text-[11px] font-semibold text-ink-4 sm:text-[11.5px]">{WEEKDAYS[day]}</span>
            {hours.map((h, col) => {
              const id = `${day}-${h}`;
              const on = active === id;
              return (
                // Pointer-only: 112 tab stops would bury a keyboard user. The busiest slot is read out above.
                <button
                  key={h}
                  type="button"
                  tabIndex={-1}
                  aria-label={`${WEEKDAYS[day]} ${h}:00: ${row[h]} orders`}
                  {...handlers(id)}
                  className={cx('relative aspect-square rounded-[3px] outline-none sm:rounded-[4px]', on && 'ring-2 ring-ink/80')}
                >
                  <span
                    className="absolute inset-0 rounded-[inherit] bg-flame"
                    style={{ opacity: row[h] === 0 ? 0.08 : 0.25 + 0.75 * (row[h] / peak) }}
                  />
                  {on && (
                    <span className="absolute left-1/2 top-0 h-0 w-0">
                      <Readout
                        title={`${WEEKDAYS[day]} ${h}:00`}
                        value={`${row[h]} ${row[h] === 1 ? 'order' : 'orders'}`}
                        align={alignFor(col, hours.length)}
                      />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
        <div className="mt-2 flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-[11.5px] text-ink-4">
          fewer
          {[0.1, 0.35, 0.6, 1].map((o) => (
            <span key={o} className="size-3 rounded-[3px] bg-flame" style={{ opacity: o }} />
          ))}
          more · 8am–11pm
        </div>
      </div>
    </div>
  );
}

function MixBar({ rows, currency }: { rows: CategoryShare[]; currency: string }) {
  if (rows.length === 0) return <p className="py-6 text-sm text-ink-3">Nothing has sold in this period yet.</p>;
  const shown = rows.slice(0, 7);
  const strength = (i: number) => Math.max(0.22, 1 - i * 0.14);
  return (
    <div>
      <div className="flex h-4 gap-[3px] overflow-hidden rounded-full" role="img" aria-label="Item revenue share by category">
        {shown.map((row, i) => (
          <div
            key={row.categoryId}
            className="h-full bg-flame first:rounded-l-full last:rounded-r-full"
            style={{ width: `${Math.max(1.5, row.share * 100)}%`, opacity: strength(i) }}
            title={`${row.name}: ${Math.round(row.share * 100)}%`}
          />
        ))}
      </div>
      <ul className="mt-6 grid grid-cols-1 gap-x-10 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((row, i) => (
          <li key={row.categoryId} className="flex items-baseline gap-3">
            <span className="size-2.5 shrink-0 translate-y-[1px] rounded-[3px] bg-flame" style={{ opacity: strength(i) }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{row.name}</span>
            <span className="shrink-0 text-[14px] font-bold tnum">{Math.round(row.share * 100)}%</span>
            <span className="hidden w-24 shrink-0 text-right text-[13px] text-ink-3 tnum sm:block">{formatMoney(row.revenue, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ORDER_TYPE_LABEL: Record<OrderType, string> = { DINE_IN: 'Dine-in', DELIVERY: 'Delivery', PICKUP: 'Pickup' };

function OrderTypes({ rows, currency }: { rows: AnalyticsReport['orderTypes']; currency: string }) {
  if (rows.length === 0) return <p className="py-6 text-sm text-ink-3">No orders in this period yet.</p>;
  const count = rows.reduce((sum, row) => sum + row.orders, 0);
  return (
    <ul className="grid grid-cols-1 gap-x-10 gap-y-5 sm:grid-cols-3">
      {rows.map((row) => {
        const share = row.orders / count;
        return (
          <li key={row.orderType}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[14px] font-semibold">{ORDER_TYPE_LABEL[row.orderType]}</span>
              <span className="text-[14px] font-bold tnum">{Math.round(share * 100)}%</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-flame" style={{ width: `${Math.max(2, share * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-3 tnum">
              {row.orders.toLocaleString()} {row.orders === 1 ? 'order' : 'orders'} · {formatMoney(row.total, currency)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

const UPSELL_LABEL: Record<string, string> = {
  cart_strip: 'In the cart',
  order_nudge: 'After ordering',
  waiter_chip: 'Waiter suggestions',
};

function Upsell({ upsell, currency }: { upsell: UpsellReport; currency: string }) {
  if (upsell.orders === 0) {
    return <p className="py-6 text-sm text-ink-3">No suggested dishes have been added in this period yet.</p>;
  }
  const rate = upsell.attachRate === null ? null : Math.round(upsell.attachRate * 100);
  const before = upsell.previousAttachRate === null ? null : Math.round(upsell.previousAttachRate * 100);
  const diff = rate !== null && before !== null ? rate - before : null;
  const top = Math.max(...upsell.bySource.map((r) => r.revenue), 1);
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,260px)_1fr]">
      <div>
        <p className="text-[12.5px] font-semibold text-ink-3">Attach rate</p>
        <p className={cx(DISPLAY, 'text-[44px] leading-none tracking-[-0.03em] tnum')}>{rate === null ? '–' : `${rate}%`}</p>
        <p className="mt-1.5 text-[12.5px] text-ink-3 tnum">
          {diff === null ? 'Nothing to compare with yet' : diff === 0 ? 'Same as the period before' : `${diff > 0 ? '+' : '-'}${Math.abs(diff)} points vs the period before`}
        </p>
        <p className="mt-4 text-[13.5px] tnum">
          {upsell.orders.toLocaleString()} {upsell.orders === 1 ? 'order' : 'orders'} · {upsell.items.toLocaleString()} {upsell.items === 1 ? 'item' : 'items'}
        </p>
        <p className="text-[13.5px] font-semibold tnum">{formatMoney(upsell.revenue, currency)} added</p>
      </div>
      <ul className="flex flex-col gap-4">
        {upsell.bySource.map((row) => (
          <li key={row.source}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[14px] font-semibold">{UPSELL_LABEL[row.source] ?? row.source}</span>
              <span className="text-[14px] font-bold tnum">{formatMoney(row.revenue, currency)}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-flame" style={{ width: `${Math.max(2, (row.revenue / top) * 100)}%` }} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-ink-3 tnum">
              {row.orders.toLocaleString()} {row.orders === 1 ? 'order' : 'orders'} · {row.items.toLocaleString()} {row.items === 1 ? 'item' : 'items'}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Fewer orders than this and a suggestion rate says more about luck than skill, so such a person sorts last by rate. */
const RATE_MIN_ORDERS = 5;

function Team({ rows, currency, loading }: { rows: WaiterRow[]; currency: string; loading: boolean }) {
  const [by, setBy] = useState<'sales' | 'rate'>('sales');
  const rate = (r: WaiterRow) => (r.orders > 0 ? r.upsellOrders / r.orders : 0);
  const sorted = useMemo(
    () =>
      [...rows].sort((a, b) =>
        by === 'sales'
          ? b.revenue - a.revenue
          : Number(b.orders >= RATE_MIN_ORDERS) - Number(a.orders >= RATE_MIN_ORDERS) || rate(b) - rate(a) || b.revenue - a.revenue,
      ),
    [rows, by],
  );
  if (loading) return <p className="py-6 text-sm text-ink-3">Loading…</p>;
  if (rows.length === 0) {
    return <p className="py-6 text-sm text-ink-3">Nobody has placed an order in this period yet. Orders placed from now on are credited to the person who typed them in.</p>;
  }
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Segmented
          value={by}
          onChange={setBy}
          label="Rank by"
          options={[
            { value: 'sales', label: 'Sales' },
            { value: 'rate', label: 'Suggestions' },
          ]}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-[13.5px]">
          <thead className="text-[12px] text-ink-3">
            <tr>
              <th className="py-2 pr-3 font-semibold">Name</th>
              <th className="px-3 py-2 text-right font-semibold">Orders</th>
              <th className="px-3 py-2 text-right font-semibold">Sales added</th>
              <th className="px-3 py-2 text-right font-semibold">Per order</th>
              <th className="py-2 pl-3 text-right font-semibold">Suggested</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, i) => (
              <tr key={r.memberId} className="border-t border-hairline tnum">
                <td className="py-2.5 pr-3 font-semibold">
                  <span className="mr-2 text-ink-4">{i + 1}</span>
                  {r.name}
                </td>
                <td className="px-3 py-2.5 text-right">{r.orders.toLocaleString()}</td>
                <td className="px-3 py-2.5 text-right">{formatMoney(r.revenue, currency)}</td>
                <td className="px-3 py-2.5 text-right">{formatMoney(Math.round(r.revenue / r.orders), currency)}</td>
                <td className="py-2.5 pl-3 text-right">
                  {Math.round(rate(r) * 100)}%
                  <span className="ml-1.5 text-[12px] text-ink-3">
                    {r.upsellOrders} of {r.orders}
                    {r.orders < RATE_MIN_ORDERS && ' · few orders'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TableList({ rows, currency }: { rows: AnalyticsReport['tables']; currency: string }) {
  if (rows.length === 0) return <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">No table orders in this period.</p>;
  return (
    <ol>
      {rows.map((row) => (
        <li key={row.tableId}>
          <Row>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">{row.name}</span>
              <span className="block text-[12px] text-ink-4 tnum">
                {row.orders} {row.orders === 1 ? 'order' : 'orders'} · {minutesLabel(row.averageMinutes)}
              </span>
            </span>
            <span className="shrink-0 text-[14.5px] font-bold tnum">{formatMoney(row.revenue, currency)}</span>
          </Row>
        </li>
      ))}
    </ol>
  );
}

/** The three waits a dish goes through, in order, in the words a manager uses. */
const PREP_STEPS = [
  { key: 'placedToPreparing', label: 'Waiting for the kitchen', short: 'waits', swatch: 'bg-gold' },
  { key: 'preparingToReady', label: 'Cooking', short: 'cooks', swatch: 'bg-flame-2' },
  { key: 'readyToServed', label: 'Waiting to be served', short: 'served', swatch: 'bg-mint' },
] as const;

/**
 * Kitchen speed, read as a sentence: how long a dish takes from order to table, where that time goes,
 * and which dishes are slowest to cook. Sample counts become one footnote instead of a number on every row.
 */
function PrepPanel({ prep }: { prep: PrepTime | null }) {
  const stages = prep?.stages;
  const steps = stages
    ? PREP_STEPS.map((step) => ({ ...step, minutes: stages[step.key].samples > 0 ? stages[step.key].averageMinutes : null }))
    : [];
  const measured = steps.filter((s): s is (typeof steps)[number] & { minutes: number } => s.minutes !== null);
  const toTable = stages && stages.placedToServed.samples > 0 ? stages.placedToServed.averageMinutes : null;
  const wholeOrder = stages && stages.placedToCompleted.samples > 0 ? stages.placedToCompleted.averageMinutes : null;

  if (!prep || (prep.samples === 0 && measured.length === 0 && toTable === null)) {
    return (
      <p className="px-5 py-8 text-center text-[13.5px] text-ink-3">
        Nothing to measure yet. Times show up here once the kitchen moves dishes through preparing, ready and served.
      </p>
    );
  }

  const span = measured.reduce((sum, s) => sum + s.minutes, 0);
  const longest = measured.length > 1 ? measured.reduce((a, b) => (b.minutes > a.minutes ? b : a)) : null;
  const dishes = Math.max(prep.samples, stages?.placedToServed.samples ?? 0);

  return (
    <div>
      <div className="px-5 pb-5 pt-4">
        {toTable !== null ? (
          <p className="text-[15px] leading-snug text-ink-2">
            A dish reaches the table about <strong className="font-semibold text-ink tnum">{minutesLabel(toTable)}</strong> after it is ordered.
          </p>
        ) : (
          prep.averageMinutes !== null && (
            <p className="text-[15px] leading-snug text-ink-2">
              A dish takes about <strong className="font-semibold text-ink tnum">{minutesLabel(prep.averageMinutes)}</strong> to cook.
            </p>
          )
        )}
        {prep.p90Minutes !== null && (
          <p className="mt-1 text-[13px] text-ink-3">
            Most dishes (9 in 10) are cooked within <span className="font-semibold text-ink-2 tnum">{minutesLabel(prep.p90Minutes)}</span>.
          </p>
        )}

        {span > 0 && (
          <>
            <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={measured.map((s) => `${s.label} ${minutesLabel(s.minutes)}`).join(', ')}>
              {measured.map((s) => (
                <span key={s.key} className={cx('h-full first:rounded-l-full last:rounded-r-full', s.swatch)} style={{ flexGrow: Math.max(s.minutes, span * 0.03) }} />
              ))}
            </div>
            <ul className="mt-3 grid gap-2 sm:grid-cols-3">
              {steps.map((s) => (
                <li key={s.key} className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[12.5px] text-ink-3">
                    <span aria-hidden className={cx('size-2 shrink-0 rounded-full', s.swatch)} />
                    <span className="truncate">{s.label}</span>
                  </span>
                  <span className="mt-0.5 block text-[15px] font-semibold text-ink tnum">
                    {s.minutes === null ? '—' : minutesLabel(s.minutes)}
                    {longest?.key === s.key && <span className="ml-2 text-[12px] font-medium text-flame-1">longest step</span>}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="mt-4 text-[12.5px] text-ink-4">
          {wholeOrder !== null && <>A whole order, from placed to closed, takes about {minutesLabel(wholeOrder)}. </>}
          Based on {dishes.toLocaleString()} {dishes === 1 ? 'dish' : 'dishes'} in this period.
        </p>
      </div>

      {prep.slowest.length > 0 && (
        <div className="border-t border-hairline">
          <p className="px-5 pb-1 pt-4 text-[13px] font-semibold text-ink-2">Slowest to cook</p>
          <ol>
            {prep.slowest.map((row) => {
              const parts = [
                row.placedToPreparingMinutes != null ? `waits ${minutesLabel(row.placedToPreparingMinutes)} for the kitchen` : null,
                row.readyToServedMinutes != null ? `served ${minutesLabel(row.readyToServedMinutes)} after it's ready` : null,
              ].filter(Boolean);
              return (
                <li key={row.dishId}>
                  <Row>
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{row.name}</span>
                      {parts.length > 0 && <span className="block truncate text-[12px] text-ink-3 tnum first-letter:uppercase">{parts.join(' · ')}</span>}
                    </div>
                    <span className="shrink-0 text-right">
                      <span className="block text-[14.5px] font-bold tnum">{minutesLabel(row.averageMinutes)}</span>
                      <span className="block text-[11.5px] text-ink-4">to cook</span>
                    </span>
                  </Row>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
