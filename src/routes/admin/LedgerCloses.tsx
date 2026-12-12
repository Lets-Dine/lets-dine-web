import { Link, useNavigate } from 'react-router-dom';
import { fetchCloses } from '../../api/ledger';
import { Loading, PageTitle, Panel } from '../../components/admin/kit';
import { ChevronLeft } from '../../components/icons';
import { relativeTime } from '../../components/time';
import { formatMoney } from '../../domain/money';
import type { Minor } from '../../domain/types';
import { useAsync } from '../../state/useAsync';
import { usePageTitle } from '../../state/usePageTitle';
import { useDashboard } from './AdminLayout';

export function LedgerCloses() {
  usePageTitle('Past closes');
  const navigate = useNavigate();
  const { menu } = useDashboard();
  const currency = menu?.restaurant.currency ?? '';
  const money = (v: Minor) => formatMoney(v, currency);

  const closes = useAsync(() => fetchCloses(), []);
  const rows = closes.data ?? [];

  return (
    <>
      <div className="animate-rise">
        <Link to="/admin/ledger" className="mb-2 inline-flex items-center gap-1 text-[13px] font-medium text-ink-3 transition-colors hover:text-ink">
          <ChevronLeft size={14} /> Cash book
        </Link>
        <PageTitle title="Past closes" subtitle="Every closed period and what each account held at the count." />
      </div>

      <Panel className="animate-rise [animation-delay:80ms]" bare>
        {closes.loading && !closes.data ? (
          <Loading label="Loading past closes…" />
        ) : rows.length <= 1 ? (
          <p className="p-5 text-[13px] text-ink-3">No closed periods yet.</p>
        ) : (
          <div className="divide-y divide-hairline">
            {rows.map((c, i) => {
              const prev = rows[i + 1];
              const isOpening = !prev;
              const totalIn = c.cashSales + c.cardSales + c.cashIncome + c.cardIncome;
              const totalOut = c.cashExpenses + c.cardExpenses;
              const totalCounted = c.accounts?.length
                ? c.accounts.reduce((sum, a) => sum + a.counted, 0)
                : c.closingCounted + c.bankCounted;
              const accountRows = c.accounts?.length
                ? c.accounts.map((a) => ({ id: a.accountId, name: a.name, counted: a.counted, variance: a.variance }))
                : [
                    { id: 'drawer', name: 'Drawer', counted: c.closingCounted, variance: c.variance },
                    { id: 'bank', name: 'Bank', counted: c.bankCounted, variance: c.bankVariance },
                  ];
              return (
                <div key={c.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="text-[14px] font-semibold text-ink">{relativeTime(c.closedAt)}</span>
                        {isOpening && <span className="text-[12px] font-medium text-ink-3">Opening balance</span>}
                        {c.closedByName && <span className="text-[12.5px] text-ink-3">by {c.closedByName}</span>}
                      </div>
                      {c.note && !(isOpening && c.note === 'Opening balance') && (
                        <p className="mt-0.5 text-[12.5px] text-ink-3">{c.note}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px] tnum">
                      {!isOpening && (
                        <>
                          <span className="text-ink-3">
                            Opened <span className="font-medium text-ink">{money(c.opening + c.bankOpening)}</span>
                          </span>
                          <span className="text-ink-3">
                            In <span className="font-medium text-leaf">+{money(totalIn)}</span>
                          </span>
                          <span className="text-ink-3">
                            Out <span className="font-medium text-berry">−{money(totalOut)}</span>
                          </span>
                        </>
                      )}
                      <span className="text-ink-3">
                        Total <span className="font-semibold text-ink">{money(totalCounted)}</span>
                      </span>
                      {prev && (
                        <button
                          type="button"
                          className="font-semibold text-ink-3 underline underline-offset-4 transition-colors hover:text-ink"
                          onClick={() =>
                            navigate(
                              `/admin/ledger/transactions?${new URLSearchParams({
                                from: prev.closedAt,
                                to: c.closedAt,
                                label: `Period closed ${relativeTime(c.closedAt)}`,
                                cash: String(c.opening),
                                bank: String(c.bankOpening),
                              })}`,
                            )
                          }
                        >
                          Lines
                        </button>
                      )}
                    </div>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 border-t border-hairline/60 pt-3 sm:grid-cols-3 lg:grid-cols-4">
                    {accountRows.map((a) => (
                      <div key={a.id} className="min-w-0">
                        <dt className="truncate text-[12px] text-ink-3">{a.name}</dt>
                        <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 tnum">
                          <span className="text-[14px] font-semibold text-ink">{money(a.counted)}</span>
                          {!isOpening && (
                            <span
                              className={
                                a.variance === 0
                                  ? 'text-[12px] text-ink-4'
                                  : a.variance < 0
                                    ? 'text-[12px] font-medium text-berry'
                                    : 'text-[12px] font-medium text-leaf'
                              }
                            >
                              {a.variance === 0
                                ? 'Matched'
                                : a.variance < 0
                                  ? `Short ${money(Math.abs(a.variance))}`
                                  : `Over ${money(a.variance)}`}
                            </span>
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </>
  );
}
