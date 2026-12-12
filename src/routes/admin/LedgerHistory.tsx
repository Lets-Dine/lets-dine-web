import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchCashBook } from '../../api/finance';
import type { CashBookAccount } from '../../api/finance';
import type { LedgerEntry } from '../../api/ledger';
import { MONEY_ACCOUNT_TYPE_LABEL } from '../../api/moneyAccounts';
import { Empty, Loading, Perforation, DOCKET_CARD, ADMIN_GHOST, Segmented } from '../../components/admin/kit';
import { Block, Num } from '../../components/admin/profile';
import { ChevronLeft } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';
import { formatMoney } from '../../domain/money';
import type { Minor } from '../../domain/types';
import type { CashBook } from '../../api/finance';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';
import { FlowDialog, Sum, TapeHeader, TapeLine, Total } from './Ledger';
import type { Flow } from './Ledger';
import { DateRangePicker } from '../../components/admin/DateRangePicker';

const DAY = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const toInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromInput = (v: string) => new Date(`${v}T00:00`);
/** The longest run of days read at once; the API refuses more. */
const MAX_DAYS = 31;

/** Whole days as the API's exclusive-from / inclusive-to pair: midnight just before the first day, the last millisecond of the last. */
const span = (first: Date, last: Date) => ({ from: new Date(DAY(first).getTime() - 1).toISOString(), to: new Date(addDays(DAY(last), 1).getTime() - 1).toISOString() });

const PRESETS = [
  { key: 'today', label: 'Today', days: 0 },
  { key: 'yesterday', label: 'Yesterday', days: 1 },
  { key: 'week', label: 'Last 7 days', days: 6 },
] as const;

/**
 * The books read back by day: pick today, yesterday, a week or any run of days and see every sale,
 * expense and transfer in it. A past close's "Lines" link lands here too, carrying that period's
 * opening balances so the tape can show what the drawer and bank held after each line.
 * The window lives in the URL, so a reload or the back button returns to the same days.
 */
export function LedgerHistory() {
  const { menu } = useDashboard();
  const currency = menu?.restaurant.currency ?? '';
  const money = (v: Minor) => formatMoney(v, currency);
  const [params, setParams] = useSearchParams();

  const today = DAY(new Date());
  const given = params.get('from') && params.get('to') ? { from: params.get('from')!, to: params.get('to')! } : null;
  const preset = !given ? (PRESETS.find((p) => p.key === params.get('days')) ?? PRESETS[0]) : null;
  const range = given ?? span(addDays(today, -(preset?.days ?? 0)), preset?.key === 'yesterday' ? addDays(today, -1) : today);
  const label = given ? (params.get('label') ?? 'Chosen days') : (preset?.label ?? 'Today');
  const book = useAsync(() => fetchCashBook(range), [range.from, range.to]);
  // The book knows what each account (and drawer/bank) held when the window opened.
  const base = book.data ? book.data.opening : null;
  const shownAccounts = useMemo(
    () =>
      (book.data?.accounts ?? []).filter(
        (a) => !a.archived || a.receipts || a.payments || a.transfersIn || a.transfersOut || a.opening !== null || a.closing !== null,
      ),
    [book.data?.accounts],
  );
  const tapeAccounts = useMemo(() => shownAccounts.map((a) => ({ id: a.accountId, name: a.name })), [shownAccounts]);
  const lines = { data: book.data?.entries, error: book.error, reload: book.reload };
  const [flow, setFlow] = useState<Flow | null>(null);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [over, setOver] = useState(false);

  const tape = useMemo(() => {
    const initialBalances: Record<string, Minor | null> = {};
    for (const a of shownAccounts) initialBalances[a.accountId] = a.opening;
    return (lines.data ?? []).reduce<{ entry: LedgerEntry; cash?: Minor; bank?: Minor; accountBalances?: Record<string, Minor | null> }[]>(
      (acc, entry) => {
        const prev = acc.at(-1);
        const accountBalances =
          shownAccounts.length > 0
            ? Object.fromEntries(
                shownAccounts.map((a) => {
                  const cur = prev?.accountBalances ? prev.accountBalances[a.accountId] : initialBalances[a.accountId];
                  const delta = entry.accountDeltas?.[a.accountId] ?? 0;
                  return [a.accountId, cur === null || cur === undefined ? null : cur + delta];
                }),
              )
            : undefined;
        acc.push(
          base
            ? { entry, cash: (prev?.cash ?? base.cash) + entry.cashDelta, bank: (prev?.bank ?? base.bank) + entry.bankDelta, accountBalances }
            : { entry, accountBalances },
        );
        return acc;
      },
      [],
    );
  }, [lines.data, base, shownAccounts]);

  const ins = (lines.data ?? []).filter((e) => e.kind === 'sale' || e.kind === 'income');
  const outs = (lines.data ?? []).filter((e) => e.kind === 'expense' || e.kind === 'refund');
  // The bank side is everything that is not cash — card, QR and any other off-cash method.
  const sum = (list: LedgerEntry[], side?: 'CASH' | 'BANK') => list.filter((e) => !side || (side === 'CASH') === (e.method === 'CASH')).reduce((n, e) => n + e.amount, 0);
  const totalIn = sum(ins);
  const totalOut = sum(outs);

  const pickDays = (a: string, b: string) => {
    if (!a || !b) return;
    const [lo, hi] = a <= b ? [a, b] : [b, a];
    const tooLong = fromInput(hi) > addDays(fromInput(lo), MAX_DAYS - 1);
    setOver(tooLong);
    if (tooLong) return;
    const { from, to } = span(fromInput(lo), fromInput(hi));
    setParams({ from, to, label: lo === hi ? lo : `${lo} → ${hi}` });
  };

  const loaded = Boolean(lines.data);

  return (
    <div className="w-full">
      <Link to="/admin/ledger" className="mb-4 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ChevronLeft size={15} /> Cash book
      </Link>

      <header>
        <h1 className={cx(DISPLAY, 'animate-rise text-[clamp(36px,6vw,64px)] leading-[0.98] tracking-[-0.03em]')}>Statement</h1>
        <p className="mt-4 min-h-[2.6em] max-w-[36ch] animate-rise text-[clamp(18px,2.4vw,26px)] font-medium leading-[1.3] text-ink-2 [animation-delay:80ms]">
          {loaded ? (
            tape.length === 0 ? (
              <>Nothing was recorded for {label.toLowerCase()}.</>
            ) : (
              <>
                {label}: <Num>{money(totalIn)}</Num> in, <Num>{money(totalOut)}</Num> out — <Num>{money(totalIn - totalOut)}</Num> net.
              </>
            )
          ) : null}
        </p>

        <div className="mt-5 flex animate-rise flex-wrap items-center gap-2 [animation-delay:160ms]">
          <Segmented
            label="Period"
            value={preset?.key ?? ''}
            onChange={(key) => (setParams({ days: key }), setFirst(''), setLast(''), setOver(false))}
            options={PRESETS.map((p) => ({ value: p.key, label: p.label }))}
          />
          <span className="mx-1 hidden h-5 w-px bg-hairline sm:block" aria-hidden />
          <DateRangePicker compact className="w-60" aria-label="Pick dates" from={first} to={last} max={toInput(today)} onChange={(f, t) => (setFirst(f), setLast(t), pickDays(f, t))} />
          <span className={cx('text-[12.5px]', over ? 'font-semibold text-berry' : 'text-ink-3')} role={over ? 'alert' : undefined}>
            {over ? `Pick ${MAX_DAYS} days or fewer.` : `Up to ${MAX_DAYS} days at a time`}
          </span>
        </div>
      </header>

      <div className="mt-8 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Block title="Statement" hint={label} delay={200}>
          {book.data &&
            (book.data.accounts.length > 0 ? (
              <AccountsStatement accounts={book.data.accounts} money={money} />
            ) : (
              <Statement book={book.data} money={money} />
            ))}
          <div className="my-4 border-t border-hairline" />
          <dl className="grid gap-y-4">
            <Total label="In" value={money(totalIn)} active={flow === 'in'} onClick={() => setFlow(flow === 'in' ? null : 'in')} />
            <Total label="Out" value={money(totalOut)} active={flow === 'out'} onClick={() => setFlow(flow === 'out' ? null : 'out')} />
            <Total label="Net" value={money(totalIn - totalOut)} />
          </dl>
          {(!book.data || book.data.accounts.length === 0) && (
            <>
              <div className="my-4 border-t border-hairline" />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
                <Sum label="Cash in" value={money(sum(ins, 'CASH'))} />
                <Sum label="Cash out" value={money(sum(outs, 'CASH'))} />
                <Sum label="Bank in" value={money(sum(ins, 'BANK'))} />
                <Sum label="Bank out" value={money(sum(outs, 'BANK'))} />
              </dl>
            </>
          )}
        </Block>

        <section className="animate-rise lg:col-start-1 lg:row-start-1 [animation-delay:260ms]">
          {lines.error ? (
            <Empty emoji="⚠️" title="Couldn't read these days" message={lines.error.message} action={<button type="button" className={ADMIN_GHOST} onClick={lines.reload}>Try again</button>} />
          ) : !loaded ? (
            <Loading label="Reading the tape…" />
          ) : (
            <div className={cx(DOCKET_CARD, 'min-h-56 overflow-x-auto')}>
              <TapeHeader balances={Boolean(base) || tapeAccounts.length > 0} accounts={tapeAccounts} />
              {tape.length === 0 ? (
                <p className="px-6 py-8 text-[13.5px] text-docket-inksoft">No money moved in or out in these days. Try a wider range.</p>
              ) : (
                <ol>
                  {tape.map(({ entry, cash, bank, accountBalances }, i) => (
                    <li key={entry.id}>
                      {i > 0 && <Perforation />}
                      <TapeLine entry={entry} cash={cash} bank={bank} accounts={tapeAccounts} accountBalances={accountBalances} money={money} busy readOnly />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </section>
      </div>

      {flow && <FlowDialog flow={flow} lines={flow === 'in' ? ins : outs} total={flow === 'in' ? totalIn : totalOut} money={money} onClose={() => setFlow(null)} />}
    </div>
  );
}

/**
 * Each configured account's part of the window. Active accounts always appear; archived ones appear when they had activity
 * or a balance in this window. An account never counted shows only its movements until a cash-up counts it.
 */
function AccountsStatement({ accounts, money }: { accounts: CashBookAccount[]; money: (v: Minor) => string }) {
  const shown = accounts.filter(
    (a) => !a.archived || a.receipts || a.payments || a.transfersIn || a.transfersOut || a.opening !== null || a.closing !== null,
  );
  if (shown.length === 0) return null;
  return (
    <ul className="divide-y divide-hairline">
      {shown.map((a) => {
        const moved = a.transfersIn - a.transfersOut;
        return (
          <li key={a.accountId} className={cx('py-2.5 first:pt-0 last:pb-0', a.archived && 'opacity-70')}>
            <div className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-[13.5px] font-semibold text-ink">{a.name}</div>
                <div className="text-[11.5px] text-ink-3">
                  {MONEY_ACCOUNT_TYPE_LABEL[a.type]}
                  {a.isDefault ? ' · default' : ''}
                  {a.archived ? ' · archived' : ''}
                </div>
              </div>
              <div className="shrink-0 text-right tnum">
                <div className="text-[14px] font-semibold text-ink">
                  {a.closing === null ? <span className="text-[12.5px] font-normal text-ink-4">Not counted</span> : money(a.closing)}
                </div>
                {a.opening !== null && <div className="text-[11.5px] text-ink-3">Opened {money(a.opening)}</div>}
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink-3 tnum">
              <span>In +{money(a.receipts)}</span>
              <span>Out −{money(a.payments)}</span>
              {moved !== 0 && (
                <span>
                  Moved {moved < 0 ? '−' : '+'}
                  {money(Math.abs(moved))}
                </span>
              )}
              {a.adjustment !== null && a.adjustment !== 0 && (
                <span>
                  Counted {a.adjustment < 0 ? '−' : '+'}
                  {money(Math.abs(a.adjustment))}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Opening, what came in, what went out, what moved between the two, and the closing balance — for the drawer and
 * the bank side by side. Only money that moved is here: an unpaid sale or bill has no collection or payment, so it
 * never appears. The last line checks the listed entries add up to the closing balance.
 */
function Statement({ book, money }: { book: CashBook; money: (v: Minor) => string }) {
  const { opening, receipts, payments, transfers, adjustment, closing, entries } = book;
  const cashMoved = receipts.cash - payments.cash - transfers.cashToBank + transfers.bankToCash;
  const bankMoved = receipts.bank - payments.bank + transfers.cashToBank - transfers.bankToCash;
  // The entries explain the same movement the totals sum; a gap means a line is missing from one of them.
  const listedCash = entries.reduce((n, e) => n + e.cashDelta, 0);
  const listedBank = entries.reduce((n, e) => n + e.bankDelta, 0);
  const reconciled = opening.cash + listedCash + adjustment.cash === closing.cash && opening.bank + listedBank + adjustment.bank === closing.bank && cashMoved + adjustment.cash === closing.cash - opening.cash && bankMoved + adjustment.bank === closing.bank - opening.bank;
  // `signed` shows each side's net change with its direction; plain rows are balances or one-way flows.
  const amount = (v: Minor, sign: string, signed?: boolean) => (signed ? `${v < 0 ? '−' : '+'}${money(Math.abs(v))}` : `${sign}${money(v)}`);
  const row = (label: string, cash: Minor, bank: Minor, strong?: boolean, sign = '', signed?: boolean) => (
    <tr className={strong ? 'border-t border-hairline font-semibold' : ''}>
      <th scope="row" className="py-1 pr-3 text-left font-normal text-docket-inksoft">{label}</th>
      <td className="py-1 text-right tnum">{amount(cash, sign, signed)}</td>
      <td className="py-1 pl-3 text-right tnum">{amount(bank, sign, signed)}</td>
    </tr>
  );
  return (
    <div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">
            <th className="text-left font-bold"><span className="sr-only">Line</span></th>
            <th className="text-right font-bold">Drawer</th>
            <th className="pl-3 text-right font-bold">Bank</th>
          </tr>
        </thead>
        <tbody>
          {row('Opening', opening.cash, opening.bank)}
          {row('Receipts', receipts.cash, receipts.bank, false, '+')}
          {row('Payments out', payments.cash, payments.bank, false, '−')}
          {row('Moved between', transfers.bankToCash - transfers.cashToBank, transfers.cashToBank - transfers.bankToCash, false, '', true)}
          {(adjustment.cash !== 0 || adjustment.bank !== 0) && row('Counted at cash-up', adjustment.cash, adjustment.bank, false, '', true)}
          {row('Closing', closing.cash, closing.bank, true)}
        </tbody>
      </table>
      <p className={reconciled ? 'mt-2 text-[12px] text-docket-inksoft' : 'mt-2 text-[12px] font-semibold text-berry'} role={reconciled ? undefined : 'alert'}>
        {reconciled ? 'Opening plus every line below equals the closing balance.' : 'The lines below do not add up to the closing balance — a line may be missing from this window.'}
      </p>
    </div>
  );
}
