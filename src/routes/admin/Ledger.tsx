import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { fetchCashBook } from '../../api/finance';
import type { CashBook, CashBookAccount } from '../../api/finance';
import { addExpense, closeLedger, deleteExpense, fetchEntries, fetchLedger, reopenLedger } from '../../api/ledger';
import type { AccountCount, LedgerEntry } from '../../api/ledger';
import {  MONEY_ACCOUNT_TYPE_LABEL } from '../../api/moneyAccounts';
import { DatePicker } from '../../components/admin/DatePicker';
import { ADMIN_BTN, ADMIN_GHOST, ADMIN_PRIMARY, ADMIN_QUIET, ADMIN_TINY, Confirm, DOCKET_CARD, Field, Loading, MoneyInput, PageTitle, Panel, Perforation, Segmented, Select, TextInput, useCommand } from '../../components/admin/kit';
import { cx } from '../../components/ui';
import { ChevronRight, X } from '../../components/icons';
import { clockTime, relativeTime } from '../../components/time';
import { formatMoney } from '../../domain/money';
import type { Minor, PaymentMethod } from '../../domain/types';
import { can } from '../../domain/permissions';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';
import { useMoneyAccounts, useSuppliers } from '../../state/queries';
import { PurchaseDialog } from '../../components/admin/PurchaseDialog';

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Bank' },
];
const DIRECTIONS: { value: 'DEPOSIT' | 'WITHDRAWAL'; label: string }[] = [
  { value: 'DEPOSIT', label: 'Drawer → Bank' },
  { value: 'WITHDRAWAL', label: 'Bank → Drawer' },
];
/** The three ways to put a line on the tape, coloured by what they do to the money: mint in, berry out, plain ink for a transfer (it changes neither total). */
const COMPOSERS = [
  { key: 'INCOME', label: '+ Income', idle: 'bg-surface-2 text-mint-ink ring-mint/30 hover:bg-mint/10', on: 'bg-mint/15 text-mint-ink ring-mint/55' },
  { key: 'EXPENSE', label: '+ Expense', idle: 'bg-surface-2 text-berry-ink ring-berry/30 hover:bg-berry/10', on: 'bg-berry/15 text-berry-ink ring-berry/55' },
  { key: 'TRANSFER', label: 'Transfer', idle: 'bg-surface-2 text-ink ring-hairline hover:bg-surface-3', on: 'bg-surface-3 text-ink ring-hairline-strong' },
] as const satisfies readonly { key: Panel; label: string; idle: string; on: string }[];

const CATEGORY_HINTS = {
  EXPENSE: ['Stock', 'Supplies', 'Salaries', 'Rent', 'Utilities', 'Maintenance', 'Other'],
  INCOME: ['Deposit', 'Cash top-up', 'Supplier refund', 'Other'],
};

/** Which composer is open under the tape; none until the cashier asks for one. */
type Panel = null | 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'close';

/** Which side of the period is open under the totals. */
export type Flow = 'in' | 'out';

/** What a line is grouped under in the breakdown: sales by how they were paid, anything else by its category. */
function sourceOf(e: LedgerEntry): string {
  return e.kind === 'sale' ? `Sales · ${e.accountName ?? (e.method === 'CASH' ? 'Cash' : 'Bank')}` : e.label;
}

function breakdown(lines: LedgerEntry[]): { name: string; total: Minor; count: number }[] {
  const groups = new Map<string, { name: string; total: Minor; count: number }>();
  for (const e of lines) {
    const g = groups.get(sourceOf(e)) ?? { name: sourceOf(e), total: 0, count: 0 };
    g.total += e.amount;
    g.count += 1;
    groups.set(g.name, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.total - a.total);
  if (sorted.length <= SLICE_COLORS.length) return sorted;
  // The palette only validates for a handful of hues — the tail folds into one grey slice rather than inventing more.
  const rest = sorted.slice(SLICE_COLORS.length);
  return [...sorted.slice(0, SLICE_COLORS.length), { name: 'Other', total: rest.reduce((n, g) => n + g.total, 0), count: rest.reduce((n, g) => n + g.count, 0) }];
}

/** Categorical slots in fixed order (validated against the dark surface); the grey tail is "Other". */
const SLICE_COLORS = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'];
const OTHER_COLOR = 'var(--color-ink-4)';

/**
 * The open period read line by line, the way a cashier's tape reads: day opened with so much,
 * then each sale, expense and transfer as it happened, with what the drawer and the bank hold
 * after it. The forms for adding a line and closing sit below the tape, where the next line would go.
 */
export function Ledger() {
  const { menu } = useDashboard();
  const currency = menu?.restaurant.currency ?? '';
  const money = (v: Minor) => formatMoney(v, currency);
  const { run, busy } = useCommand();
  const staff = useStaff();

  const summary = useAsync(fetchLedger, []);
  const periodStart = summary.data?.periodStart ?? null;
  const entries = useAsync(fetchEntries, [periodStart]);
  // Reading accounts needs settings access, which a cashier may not have. Without it the cash-up falls back to Drawer/Bank.
  const accounts = useMoneyAccounts();
  // Per-account figures for the open period. If the open period is wider than 31 days the book endpoint refuses it, and we fall back to Drawer/Bank.
  const periodBook = useAsync(
    () => (periodStart ? fetchCashBook({ from: periodStart, to: new Date().toISOString() }).catch(() => null as CashBook | null) : Promise.resolve(null as CashBook | null)),
    [periodStart],
  );
  const reload = () => {
    summary.reload();
    entries.reload();
    periodBook.reload();
  };

  const [panel, setPanel] = useState<Panel>(null);
  const suppliers = useSuppliers();
  const [buySupplier, setBuySupplier] = useState('');
  const [buying, setBuying] = useState(false);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [amount, setAmount] = useState<Minor>(0);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [accountId, setAccountId] = useState('');
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [category, setCategory] = useState('');
  const isStockExpense = panel === 'EXPENSE' && category.trim().toLowerCase() === 'stock';
  const [note, setNote] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [direction, setDirection] = useState<'DEPOSIT' | 'WITHDRAWAL'>('DEPOSIT');
  const [counted, setCounted] = useState<Minor>(0);
  const [bankCounted, setBankCounted] = useState<Minor>(0);
  // Per-account counts when accounts are available. Blank reads as 0 (not counted this time).
  const [accountCounts, setAccountCounts] = useState<Record<string, Minor>>({});
  const [closeNote, setCloseNote] = useState('');
  // Remounts MoneyInput, which keeps its own text, after a submit.
  const [formKey, setFormKey] = useState(0);

  // Running drawer, bank, and per-account balances after each line.
  const tape = useMemo(
    () =>
      (entries.data ?? []).reduce<{ entry: LedgerEntry; cash: Minor; bank: Minor; accountBalances: Record<string, Minor | null> }[]>((lines, entry) => {
        const prev = lines.at(-1);
        const accountBalances: Record<string, Minor | null> = { ...(prev?.accountBalances ?? {}) };
        if (entry.kind === 'opening') {
          for (const [id, val] of Object.entries(entry.accountDeltas ?? {})) accountBalances[id] = val;
        } else if (entry.accountDeltas) {
          for (const [id, delta] of Object.entries(entry.accountDeltas)) {
            if (accountBalances[id] !== undefined && accountBalances[id] !== null) {
              accountBalances[id] = (accountBalances[id] as Minor) + delta;
            }
          }
        }
        lines.push({ entry, cash: (prev?.cash ?? 0) + entry.cashDelta, bank: (prev?.bank ?? 0) + entry.bankDelta, accountBalances });
        return lines;
      }, []),
    [entries.data],
  );

  const s = summary.data;
  if (!s) return summary.error ? <p className="text-[13px] text-berry">{summary.error.message}</p> : <Loading />;
  const variance = counted - s.closingExpected;
  const bankVariance = bankCounted - s.bankExpected;

  const allAccounts = accounts.data ?? [];
  const live = allAccounts.filter((a) => !a.archivedAt);
  const cashAccounts = live.filter((a) => a.type === 'CASH');
  const offCashAccounts = live.filter((a) => a.type !== 'CASH');
  const periodAccounts: CashBookAccount[] =
    (periodBook.data?.accounts ?? []).length > 0
      ? (periodBook.data?.accounts ?? []).filter(
          (a) => !a.archived || a.receipts || a.payments || a.transfersIn || a.transfersOut || a.opening !== null || a.closing !== null,
        )
      : live.map((a) => {
          let receipts = 0;
          let payments = 0;
          for (const { entry } of tape) {
            const delta = entry.accountDeltas?.[a.id];
            if (!delta) continue;
            if (entry.kind === 'sale' || entry.kind === 'income') receipts += delta;
            else if (entry.kind === 'expense' || entry.kind === 'refund') payments += Math.abs(delta);
          }
          const lastBal = tape.at(-1)?.accountBalances[a.id];
          return {
            accountId: a.id,
            name: a.name,
            type: a.type,
            isDefault: a.isDefault,
            archived: Boolean(a.archivedAt),
            opening: tape[0]?.accountBalances[a.id] ?? null,
            receipts,
            payments,
            transfersIn: 0,
            transfersOut: 0,
            // No cash-up inside the open period yet, so nothing has been counted beyond the movements.
            adjustment: null,
            closing: lastBal === undefined ? null : lastBal,
          };
        });
  const tapeAccounts: TapeAccount[] =
    periodAccounts.length > 0
      ? periodAccounts.map((a) => ({ id: a.accountId, name: a.name }))
      : live.map((a) => ({ id: a.id, name: a.name }));
  const expectedByAccount = new Map(periodAccounts.map((a) => [a.accountId, a.closing]));

  // When actual accounts are loaded, the close form counts each account once and derives the drawer/bank totals from them.
  const usePerAccountClose = live.length > 0;
  const derivedCashCounted = cashAccounts.reduce((n, a) => n + (accountCounts[a.id] ?? 0), 0);
  const derivedBankCounted = offCashAccounts.reduce((n, a) => n + (accountCounts[a.id] ?? 0), 0);
  const submittedCounts: AccountCount[] = live.filter((a) => accountCounts[a.id]).map((a) => ({ accountId: a.id, counted: accountCounts[a.id] }));

  // Cash and bank together — what the period took in and paid out, whatever the drawer holds. Transfers only move money between the two.
  const totalIn = s.cashSales + s.cardSales + s.cashIncome + s.cardIncome;
  const totalOut = s.cashExpenses + s.cardExpenses;
  const flowLines = flow ? (entries.data ?? []).filter((e) => (flow === 'in' ? e.kind === 'sale' || e.kind === 'income' : e.kind === 'expense' || e.kind === 'refund')) : [];

  const pickedAccount = live.find((a) => a.id === accountId) ?? live[0] ?? null;
  const today = new Date().toLocaleDateString('en-CA');
  const isPastDate = Boolean(txDate && txDate < today);
  const isBeforeLastClose = Boolean(isPastDate && s.periodStart && new Date(`${txDate}T23:59:59`).getTime() < new Date(s.periodStart).getTime());
  const transferFromList = direction === 'DEPOSIT' ? cashAccounts : offCashAccounts;
  const transferToList = direction === 'DEPOSIT' ? offCashAccounts : cashAccounts;
  const pickedFrom = transferFromList.find((a) => a.id === fromAccountId) ?? transferFromList[0] ?? null;
  const pickedTo = transferToList.find((a) => a.id === toAccountId) ?? transferToList[0] ?? null;
  // What each end of a transfer holds on the books now. With no accounts at all, the drawer and bank totals stand in;
  // with accounts but none on this side, it isn't known.
  const heldNow = (a: { id: string } | null, isCash: boolean): Minor | null =>
    a ? (expectedByAccount.get(a.id) ?? null) : live.length > 0 ? null : isCash ? s.closingExpected : s.bankExpected;
  const fromIsCash = direction === 'DEPOSIT';
  const fromName = pickedFrom?.name ?? (fromIsCash ? 'the drawer' : 'the bank');
  const toName = pickedTo?.name ?? (fromIsCash ? 'the bank' : 'the drawer');
  const fromNow = heldNow(pickedFrom, fromIsCash);
  const toNow = heldNow(pickedTo, !fromIsCash);
  // The drawer is the side counted at close, so say what it should hold once the move is in.
  const drawerName = fromIsCash ? fromName : toName;
  const drawerAfter = fromIsCash ? (fromNow === null ? null : fromNow - amount) : toNow === null ? null : toNow + amount;

  const submitExpense = async () => {
    if (panel !== 'INCOME' && panel !== 'EXPENSE' && panel !== 'TRANSFER') return;
    const draft =
      panel === 'TRANSFER'
        ? {
            kind: direction,
            amount,
            method: 'CASH' as const,
            category: 'Transfer',
            note: note.trim(),
            ...(pickedFrom && pickedTo ? { accountId: pickedFrom.id, toAccountId: pickedTo.id } : {}),
          }
        : {
            kind: panel,
            amount,
            method: pickedAccount ? (pickedAccount.type === 'CASH' ? ('CASH' as const) : ('CARD' as const)) : method,
            category: category.trim(),
            note: note.trim(),
            ...(txDate && txDate !== today ? { transactionDate: new Date(`${txDate}T12:00:00`).toISOString() } : {}),
            ...(pickedAccount ? { accountId: pickedAccount.id } : {}),
          };
    const ok = await run('expense', () => addExpense(draft), panel === 'INCOME' ? 'Income recorded' : panel === 'EXPENSE' ? 'Expense recorded' : 'Transfer recorded');
    if (!ok) return;
    setPanel(null);
    setAmount(0);
    setCategory('');
    setNote('');
    setTxDate(today);
    setFormKey((k) => k + 1);
    reload();
  };

  /** Dismissing a composer without recording the line. Nothing half-typed survives, so reopening it is a fresh form rather than yesterday's amount. */
  const cancelComposer = () => {
    setPanel(null);
    setAmount(0);
    setCategory('');
    setNote('');
    setTxDate(today);
    setFormKey((k) => k + 1);
  };

  /** Dismissing the close dialog without closing. The counts go back to what the books expect, so reopening it never starts from a half-finished count. */
  const closeDialog = () => {
    setPanel(null);
    setCounted(0);
    setBankCounted(0);
    setAccountCounts({});
    setCloseNote('');
    setFormKey((k) => k + 1);
  };

  const submitClose = async () => {
    const cashTotal = usePerAccountClose ? derivedCashCounted : counted;
    const bankTotal = usePerAccountClose ? derivedBankCounted : bankCounted;
    const ok = await run('close', () => closeLedger(cashTotal, bankTotal, closeNote.trim(), submittedCounts), s.needsOpening ? 'Opening balances saved' : 'Books closed');
    if (!ok) return;
    setPanel(null);
    setCounted(0);
    setBankCounted(0);
    setAccountCounts({});
    setCloseNote('');
    setFormKey((k) => k + 1);
    reload();
  };

  const readout = (diff: number, entered: Minor, expected: Minor, what: string) => (
    <p className={entered === 0 || diff === 0 ? 'text-[13px] text-ink-3' : diff < 0 ? 'text-[13px] font-medium text-berry' : 'text-[13px] font-medium text-ink'}>
      {entered === 0 ? `Expected ${money(expected)}` : diff === 0 ? `${what} matches.` : `${what} ${diff < 0 ? 'short' : 'over'} by ${money(Math.abs(diff))}`}
    </p>
  );

  /** The counting form. `onCancel` is passed only when it is in the dialog: the first-run opening screen has nowhere to go back to. */
  const closeForm = (onCancel?: () => void) => (
    <div className="space-y-3">
      {usePerAccountClose ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {live.map((a) => {
            const expected = expectedByAccount.get(a.id) ?? null;
            const entered = accountCounts[a.id] ?? 0;
            return (
              <div key={a.id} className="space-y-1.5">
                <Field label={a.name} hint={MONEY_ACCOUNT_TYPE_LABEL[a.type]}>
                  <MoneyInput
                    key={`a${a.id}${formKey}`}
                    value={entered || ''}
                    onChange={(v) => setAccountCounts((c) => ({ ...c, [a.id]: v }))}
                    currency={currency}
                  />
                </Field>
                {!s.needsOpening && expected !== null && readout(entered - expected, entered, expected, a.name)}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Field label={s.needsOpening ? 'Cash in the drawer' : 'Counted cash'}>
              <MoneyInput key={`c${formKey}`} value={counted || ''} onChange={setCounted} currency={currency} />
            </Field>
            {!s.needsOpening && readout(variance, counted, s.closingExpected, 'Drawer')}
          </div>
          <div className="space-y-1.5">
            <Field label={s.needsOpening ? 'Bank balance' : 'Bank balance now'} hint={s.needsOpening ? 'Card and online money, as the bank shows it' : undefined}>
              <MoneyInput key={`b${formKey}`} value={bankCounted || ''} onChange={setBankCounted} currency={currency} />
            </Field>
            {!s.needsOpening && readout(bankVariance, bankCounted, s.bankExpected, 'Bank')}
          </div>
        </div>
      )}
      <Field label="Note">
        <TextInput value={closeNote} onChange={setCloseNote} maxLength={300} placeholder="Optional" />
      </Field>
      <div className={onCancel ? 'flex flex-wrap items-center justify-end gap-3 pt-1' : undefined}>
        {onCancel && (
          <button type="button" className={ADMIN_GHOST} onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="button"
          className={ADMIN_PRIMARY}
          disabled={busy || (s.needsOpening && (usePerAccountClose ? derivedCashCounted + derivedBankCounted : counted + bankCounted) <= 0)}
          onClick={submitClose}
        >
          {s.needsOpening ? 'Open the day' : 'Close & start next period'}
        </button>
      </div>
    </div>
  );

  if (s.needsOpening) {
    return (
      <>
        <div className="animate-rise">
          <PageTitle title="Daybook" subtitle="Start with what is in the drawer and the bank — every sale, expense and transfer after it is tracked line by line, against both." />
        </div>
        <Panel title="Open the day" className="max-w-md animate-rise [animation-delay:80ms]">
          {closeForm()}
        </Panel>
      </>
    );
  }

  return (
    <>
      <div className="animate-rise">
        <PageTitle
          title="Daybook"
          subtitle={s.periodStart ? `This period · opened ${relativeTime(s.periodStart)}` : undefined}
          action={
            <>
            {COMPOSERS.map(({ key, label, idle, on }) => (
              <button
                key={key}
                type="button"
                aria-pressed={panel === key}
                className={cx(ADMIN_BTN, 'ring-1 ring-inset transition-colors', panel === key ? on : idle)}
                onClick={() => setPanel(panel === key ? null : key)}
              >
                {label}
              </button>
            ))}
            <Link to="transactions" className={ADMIN_QUIET}>
              Transactions by day
            </Link>
            <Link to="closes" className={ADMIN_QUIET}>
              Past closes
            </Link>
            {s.closedToday ? (
              <span className="px-2 text-[12.5px] text-ink-3">Closed today at {s.periodStart ? clockTime(s.periodStart) : ''}</span>
            ) : (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={panel === 'close'}
                className={ADMIN_PRIMARY}
                onClick={() => {
                  // Start from what the books say; the cashier only edits if the real count differs.
                  setCounted(s.closingExpected);
                  setBankCounted(s.bankExpected);
                  const initial: Record<string, Minor> = {};
                  for (const a of live) {
                    const expected = expectedByAccount.get(a.id);
                    if (expected !== null && expected !== undefined) initial[a.id] = expected;
                  }
                  setAccountCounts(initial);
                  setFormKey((k) => k + 1);
                  setPanel('close');
                }}
              >
                Close today's book…
              </button>
            )}
            {s.canReopen && can(staff.role, 'ledger:reopen') && (
              <Confirm
                label="Reopen last close"
                question="Reopen it? Anything recorded since joins that period."
                confirmLabel="Reopen"
                disabled={busy}
                onConfirm={() =>
                  run('reopen', reopenLedger, 'Last close reopened').then((ok) => {
                    if (ok) {
                      setPanel(null);
                      reload();
                    }
                  })
                }
              />
            )}
            </>
          }
        />
      </div>

      {panel === 'TRANSFER' && (
        <LedgerDialog wide title="Move money" hint="Move money between your drawer and the bank. Your total stays the same." onClose={cancelComposer}>
          <div className="space-y-4">
            <Segmented label="Direction" value={direction} onChange={setDirection} options={DIRECTIONS} />
            {/* The whole move on one line: where it leaves, how much, where it lands, and what each side holds after. */}
            <div className="grid gap-4 sm:grid-cols-[1fr_11rem_1fr] sm:items-start sm:gap-5">
              <TransferEnd side="from" amount={amount} now={fromNow} money={money} name={fromName}>
                {transferFromList.length > 0 && (
                  <Select
                    aria-label="From account"
                    value={pickedFrom?.id ?? ''}
                    onChange={setFromAccountId}
                    options={transferFromList.map((a) => ({ value: a.id, label: `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]}` }))}
                  />
                )}
              </TransferEnd>
              <div className="flex flex-col gap-2">
                <Field label="Amount">
                  <MoneyInput key={`t${formKey}`} value={amount || ''} onChange={setAmount} currency={currency} />
                </Field>
                <div aria-hidden className="flex items-center justify-center text-flame-2 sm:justify-start">
                  <span className={cx('money-flow hidden h-0.5 flex-1 sm:block', amount > 0 && 'is-moving')} />
                  <ChevronRight size={18} className="-ml-1 rotate-90 sm:rotate-0" />
                </div>
              </div>
              <TransferEnd side="to" amount={amount} now={toNow} money={money} name={toName}>
                {transferToList.length > 0 && (
                  <Select
                    aria-label="To account"
                    value={pickedTo?.id ?? ''}
                    onChange={setToAccountId}
                    options={transferToList.map((a) => ({ value: a.id, label: `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]}` }))}
                  />
                )}
              </TransferEnd>
            </div>
            {amount > 0 && (
              <div className="space-y-2 border-t border-hairline pt-3 text-[13px] leading-relaxed text-ink-2">
                <p aria-live="polite">
                  <b className="font-semibold text-ink tnum">{money(amount)}</b> leaves {fromName} and goes into {toName}. Your total money stays the same, so it isn't counted as income or spending.
                  {drawerAfter !== null && (
                    <>
                      {' '}At close, count <b className="font-semibold text-ink tnum">{money(drawerAfter)}</b> in {drawerName}.
                    </>
                  )}
                </p>
                {fromNow !== null && amount > fromNow && (
                  <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] leading-snug text-amber-900">
                    {fromName} should only have {money(Math.max(0, fromNow))} right now. Check the amount before you move it.
                  </p>
                )}
              </div>
            )}
            <Field label="Note">
              <TextInput value={note} onChange={setNote} maxLength={300} placeholder="Optional" />
            </Field>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button type="button" className={ADMIN_GHOST} onClick={cancelComposer}>
                Cancel
              </button>
              <button type="button" className={ADMIN_PRIMARY} disabled={busy || amount <= 0} onClick={submitExpense}>
                Record transfer
              </button>
            </div>
          </div>
        </LedgerDialog>
      )}

      {(panel === 'INCOME' || panel === 'EXPENSE') && (
        <LedgerDialog
          title={panel === 'INCOME' ? 'Add income' : 'Add expense'}
          hint="Money in that isn't a table sale, or money out. It lands on the tape as the next line."
          onClose={cancelComposer}
        >
          <div className="space-y-3">
            {/* Category leads; the rest of the form follows what it is. Stock is first in the list
                and turns this into a purchase that goes through inventory, not a bare line on the tape. */}
            <Field label={panel === 'INCOME' ? 'What is this money for?' : 'What did you spend on?'}>
              <Select
                value={category}
                onChange={setCategory}
                maxLength={60}
                allowNew
                placeholder="Choose a category"
                options={CATEGORY_HINTS[panel].map((c) => ({ value: c, label: c === 'Stock' ? 'Stock or Ingredients' : c }))}
              />
            </Field>
            {category.trim() && (
              <>
                <Field label={isStockExpense ? 'Bill total (optional)' : 'Amount'}>
                  <MoneyInput key={`e${formKey}${panel}`} value={amount || ''} onChange={setAmount} currency={currency} />
                </Field>
                {isStockExpense ? (
                  <div className="grid gap-2 rounded-lg bg-surface-2/60 px-3 py-2.5 ring-1 ring-hairline ring-inset">
                    <p className="text-[12.5px] text-ink-3">
                      Next, choose what you bought. We'll add it to your stock and save the expense.{' '}
                      <button type="button" className="underline underline-offset-2" onClick={() => setCategory('Supplies')}>
                        Not an ingredient? Save as a normal expense
                      </button>
                    </p>
                    {(suppliers.data?.length ?? 0) > 0 && (
                      <Field label="Buy from supplier">
                        <Select value={buySupplier || suppliers.data![0].name} onChange={setBuySupplier} options={suppliers.data!.map((s) => ({ value: s.name, label: s.name }))} />
                      </Field>
                    )}
                  </div>
                ) : (
                  // A stock purchase asks for its own date, account and credit in the purchase sheet; everything else asks here.
                  <>
                    <Field label="Note">
                      <TextInput value={note} onChange={setNote} maxLength={300} placeholder="Optional" />
                    </Field>
                    <Field label="Transaction date" hint="When it actually happened. Leave as today unless logging a missed entry.">
                      <DatePicker value={txDate} onChange={setTxDate} max={today} clearable={false} />
                    </Field>
                    {isPastDate && (
                      <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] leading-snug text-amber-900">
                        {isBeforeLastClose
                          ? "This day is already closed. It will show on that day's reports, but it will also change today's cash count."
                          : "This is a past date. It will show on that day's reports."}
                      </p>
                    )}
                    {live.length > 0 ? (
                      <Field label={panel === 'INCOME' ? 'Into account' : 'From account'}>
                        <Select
                          value={pickedAccount?.id ?? ''}
                          onChange={setAccountId}
                          options={live.map((a) => ({ value: a.id, label: `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]}` }))}
                        />
                      </Field>
                    ) : (
                      <Segmented label={panel === 'INCOME' ? 'Received as' : 'Paid with'} value={method} onChange={setMethod} options={METHODS} />
                    )}
                  </>
                )}
              </>
            )}
            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <button type="button" className={ADMIN_GHOST} onClick={cancelComposer}>
                Cancel
              </button>
              <button type="button" className={ADMIN_PRIMARY} disabled={busy || !category.trim() || (!isStockExpense && amount <= 0)} onClick={isStockExpense ? () => setBuying(true) : submitExpense}>
                {panel === 'INCOME' ? 'Add income' : isStockExpense ? 'Next' : 'Add expense'}
              </button>
            </div>
          </div>
        </LedgerDialog>
      )}

      {buying && (
        <PurchaseDialog
          supplier={buySupplier || suppliers.data?.[0]?.name || ''}
          currency={currency}
          cost={amount}
          arrivedOn={txDate}
          onClose={() => setBuying(false)}
          onSaved={() => {
            reload();
            cancelComposer();
          }}
        />
      )}

      {panel === 'close' && (
        <LedgerDialog title="Close today's book" hint="Count the drawer and read the bank balance to end this period. The next one opens with what you enter." onClose={closeDialog}>
          {closeForm(closeDialog)}
        </LedgerDialog>
      )}

      <div className={cx('animate-rise [animation-delay:80ms]', DOCKET_CARD)}>
        {entries.loading && !entries.data ? (
          <Loading label="Reading the tape…" />
        ) : (
          <div className="overflow-x-auto">
            <div className={tapeAccounts.length > 0 ? 'lg:min-w-fit' : undefined}>
              <TapeHeader balances accounts={tapeAccounts} />
              <ol>
              {tape.map(({ entry: e, cash, bank, accountBalances }, i) => (
                <li key={e.id} className="animate-rise" style={{ animationDelay: `${160 + Math.min(i, 10) * 40}ms` }}>
                  {i > 0 && <Perforation />}
                  <TapeLine
                    entry={e}
                    cash={cash}
                    bank={bank}
                    accounts={tapeAccounts}
                    accountBalances={accountBalances}
                    money={money}
                    busy={busy}
                    onRemove={() => run(`del${e.id}`, () => deleteExpense(e.id), 'Line removed').then((ok) => ok && reload())}
                  />
                </li>
              ))}
              {tape.length === 1 && (
                <li>
                  <Perforation />
                  <p className="px-4 py-6 text-[13px] text-docket-inksoft sm:px-6">Nothing yet. Sales land here as tables are settled; add income, expenses or a transfer below.</p>
                </li>
              )}
              </ol>
            </div>
          </div>
        )}

        <Perforation thick />
        <dl className="grid grid-cols-1 gap-y-3 px-4 pt-4 sm:grid-cols-3 sm:gap-x-6 sm:px-6">
          <Total label="Total in" tone="in" value={money(totalIn)} active={flow === 'in'} onClick={() => setFlow(flow === 'in' ? null : 'in')} />
          <Total label="Total out" tone="out" value={money(totalOut)} active={flow === 'out'} onClick={() => setFlow(flow === 'out' ? null : 'out')} />
          <Total label="Net" value={money(totalIn - totalOut)} />
        </dl>
        <div className="py-3">
          <Perforation />
        </div>
        {periodAccounts.length > 0 ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2.5 px-4 text-[13px] sm:gap-x-8 sm:px-6">
            {periodAccounts.map((a) => (
              <div key={a.accountId} className="min-w-0">
                <dt className="truncate font-semibold text-docket-ink">{a.name}</dt>
                <dd className="text-[12px] whitespace-nowrap tnum">
                  <span className="text-mint-ink">+{money(a.receipts)}</span> <span className="text-docket-inksoft">·</span> <span className="text-berry">−{money(a.payments)}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <dl className="flex flex-wrap gap-x-6 gap-y-1.5 px-4 text-[13px] sm:gap-x-8 sm:px-6">
            <Sum tone="in" label="Cash in" value={money(s.cashSales + s.cashIncome)} />
            <Sum tone="out" label="Cash out" value={money(s.cashExpenses)} />
            <Sum tone="in" label="Bank in" value={money(s.cardSales + s.cardIncome)} />
            <Sum tone="out" label="Bank out" value={money(s.cardExpenses)} />
          </dl>
        )}
        <div className="mt-3">
          <Perforation />
        </div>
        <dl className="grid gap-y-1 px-4 pt-3 text-[13.5px] sm:px-6">
          <Held label="Opened with" value={money(s.opening + s.bankOpening)} />
          {periodAccounts.length > 0 ? (
            periodAccounts.map((a) => (
              <Held key={a.accountId} label={a.name} value={a.closing === null ? 'Not counted' : money(a.closing)} />
            ))
          ) : (
            <>
              <Held label="Drawer should hold" value={money(s.closingExpected)} />
              <Held label="Bank should hold" value={money(s.bankExpected)} />
            </>
          )}
        </dl>
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-4 sm:px-6">
          <span className="font-display text-[13px] font-bold tracking-[0.1em] uppercase">Total on hand</span>
          <span className="font-display text-[24px] leading-none font-black tnum sm:text-[30px]">{money(s.closingExpected + s.bankExpected)}</span>
        </div>
      </div>

      {flow && <FlowDialog flow={flow} lines={flowLines} total={flow === 'in' ? totalIn : totalOut} money={money} onClose={() => setFlow(null)} />}

    </>
  );
}

/**
 * Writing to the books, in a dialog rather than a panel unrolled below the tape. Each of these asks for money and a
 * reason and then changes what the day holds, so it takes the screen while it is being answered: the tape behind it
 * stays the thing being read against, instead of something the form pushes off the bottom.
 */
function LedgerDialog({ title, hint, onClose, children, wide }: { title: string; hint: string; onClose: () => void; children: ReactNode; /** Room for a side-by-side layout, like the transfer's from → to row. */ wide?: boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // The parent passes a fresh onClose every render, so the key listener reads it through a ref and focus is taken once.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    // Straight into the first typing field. Not a dropdown: focusing one opens its menu, and the category should wait to be chosen.
    const returnTo = document.activeElement as HTMLElement | null;
    (panel.current?.querySelector<HTMLElement>('input:not([role="combobox"])') ?? panel.current)?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      returnTo?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <div
        ref={panel}
        tabIndex={-1}
        className={cx('animate-pop max-h-[88vh] w-full overflow-y-auto', wide ? 'max-w-2xl' : 'max-w-lg', 'rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset outline-none sm:p-6')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="font-display text-[20px] leading-tight font-black">
              {title}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-3">{hint}</p>
          </div>
          <button type="button" aria-label="Close" className={`${ADMIN_TINY} shrink-0 text-ink-3 hover:text-ink`} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

/** The clock time, with the date above it when the line isn't from today. */
export function Stamp({ at }: { at: string }) {
  const d = new Date(at);
  const past = d.toDateString() !== new Date().toDateString();
  return (
    <>
      {past && <span className="block text-[11px] font-medium opacity-80">{d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>}
      {clockTime(at)}
    </>
  );
}

export function Total({ label, value, active, onClick, tone }: { label: string; value: string; active?: boolean; onClick?: () => void; tone?: 'in' | 'out' }) {
  const body = (
    <>
      <dt className="text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">{label}</dt>
      <dd className={cx('font-display mt-0.5 text-[18px] font-black tnum sm:text-[20px]', tone === 'in' && 'text-mint-ink', tone === 'out' && 'text-berry')}>{value}</dd>
      {onClick && <span className="mt-0.5 block text-[12px] text-docket-inksoft underline underline-offset-2">See breakdown</span>}
    </>
  );
  if (!onClick) return <div>{body}</div>;
  return (
    <button type="button" aria-haspopup="dialog" onClick={onClick} className={`-mx-2 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-docket-line/40 ${active ? 'bg-docket-line/40' : ''}`}>
      {body}
    </button>
  );
}

/** A pie slice from `start` to `end` radians (0 = 12 o'clock, clockwise) as an SVG path; a full turn is a circle. */
function slicePath(start: number, end: number): string {
  const C = 100;
  const R = 92;
  if (end - start >= Math.PI * 2 - 1e-6) return `M${C} ${C - R}A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}Z`;
  const pt = (a: number) => `${C + R * Math.sin(a)} ${C - R * Math.cos(a)}`;
  return `M${C} ${C}L${pt(start)}A${R} ${R} 0 ${end - start > Math.PI ? 1 : 0} 1 ${pt(end)}Z`;
}

/**
 * One side of the period in a dialog: a pie of where it came from or went, with the legend that
 * names and sizes every slice. The transactions behind it are one click further, not shown up front.
 */
export function FlowDialog({ flow, lines, total, money, onClose }: { flow: Flow; lines: LedgerEntry[]; total: Minor; money: (v: Minor) => string; onClose: () => void }) {
  const groups = breakdown(lines);
  const [hot, setHot] = useState<number | null>(null);
  const [showTx, setShowTx] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const history = [...lines].reverse();
  const noun = flow === 'in' ? 'money in' : 'spending';
  const colorOf = (i: number) => SLICE_COLORS[i] ?? OTHER_COLOR;

  // The parent passes a fresh onClose every render, so the key listener reads it through a ref and focus is taken once.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const slices = groups.map((g, i) => {
    const start = (groups.slice(0, i).reduce((n, x) => n + x.total, 0) / Math.max(1, total)) * Math.PI * 2;
    return { g, i, d: slicePath(start, start + (g.total / Math.max(1, total)) * Math.PI * 2) };
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <div
        className="animate-pop max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-label={flow === 'in' ? 'Total in breakdown' : 'Total out breakdown'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold text-ink-3">{flow === 'in' ? 'Total in' : 'Total out'}</h2>
            <p className="font-display text-[32px] leading-tight font-black tnum">{money(total)}</p>
            <p className="text-[12.5px] text-ink-3">
              {lines.length} {lines.length === 1 ? 'line' : 'lines'} this period
            </p>
          </div>
          <button ref={closeRef} type="button" aria-label="Close" className={`${ADMIN_TINY} text-ink-3 hover:text-ink`} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {groups.length === 0 ? (
          <p className="py-10 text-center text-[13.5px] text-ink-3">No {noun} this period yet.</p>
        ) : (
          <div className="mt-4 grid items-center gap-5 sm:grid-cols-[11rem_1fr]">
            <svg viewBox="0 0 200 200" role="img" aria-label={`${noun} by source`} className="mx-auto w-44 sm:w-full">
              {slices.map(({ g, i, d }) => (
                <path
                  key={g.name}
                  d={d}
                  fill={colorOf(i)}
                  stroke="var(--color-surface)"
                  strokeWidth={2}
                  strokeLinejoin="round"
                  opacity={hot === null || hot === i ? 1 : 0.35}
                  className="transition-opacity duration-150"
                  onMouseEnter={() => setHot(i)}
                  onMouseLeave={() => setHot(null)}
                >
                  <title>{`${g.name}: ${money(g.total)} (${Math.round((g.total / total) * 100)}%)`}</title>
                </path>
              ))}
            </svg>
            <ul className="grid gap-1">
              {groups.map((g, i) => (
                <li
                  key={g.name}
                  className={`grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2.5 rounded-lg px-2 py-1.5 text-[13.5px] transition-colors ${hot === i ? 'bg-surface-2' : ''}`}
                  onMouseEnter={() => setHot(i)}
                  onMouseLeave={() => setHot(null)}
                >
                  <span className="size-2.5 translate-y-px rounded-[3px]" style={{ background: colorOf(i) }} aria-hidden />
                  <span className="min-w-0 truncate" title={g.name}>
                    {g.name}
                    <span className="ml-1.5 text-[12px] text-ink-4">×{g.count}</span>
                  </span>
                  <span className="text-right font-semibold tnum">
                    {money(g.total)}
                    <span className="ml-2 text-[12px] font-normal text-ink-3">{Math.round((g.total / total) * 100)}%</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {lines.length > 0 && (
          <div className="mt-5 border-t border-hairline pt-4">
            <button type="button" aria-expanded={showTx} className={ADMIN_GHOST} onClick={() => setShowTx((v) => !v)}>
              {showTx ? 'Hide transactions' : `See transactions (${lines.length})`}
            </button>
            {showTx && (
              <ol className="mt-3 max-h-72 divide-y divide-hairline overflow-y-auto">
                {history.map((e) => (
                  <li key={e.id} className="grid grid-cols-[3.75rem_1fr_auto] items-baseline gap-x-3 py-2.5 text-[13.5px]">
                    <time className="text-[12.5px] font-semibold text-ink-3 tnum" dateTime={e.at}>
                      <Stamp at={e.at} />
                    </time>
                    <div className="min-w-0">
                      <div className="truncate font-medium">{e.label}</div>
                      <div className="truncate text-[12px] text-ink-3">{[e.accountName ?? (e.method === 'CASH' ? 'Cash' : 'Bank'), e.detail].filter(Boolean).join(' · ')}</div>
                    </div>
                    <span className="font-semibold tnum">
                      {flow === 'in' ? '+' : '−'}
                      {money(e.amount)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** One end of a transfer: which account, what it holds now, and what it will hold once the money has moved. */
function TransferEnd({ side, name, now, amount, money, children }: { side: 'from' | 'to'; name: string; now: Minor | null; amount: Minor; money: (v: Minor) => string; children?: ReactNode }) {
  const delta = side === 'from' ? -amount : amount;
  const after = now === null ? null : now + delta;
  return (
    <div className="min-w-0">
      <Field label={side === 'from' ? 'From' : 'To'}>
        {children ?? <p className="py-2 text-[15px] font-semibold capitalize">{name.replace(/^the /, '')}</p>}
      </Field>
      <dl className="mt-3 space-y-1.5 text-[13px]">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-3">Has now</dt>
          <dd className="font-semibold tnum text-ink-2">{now === null ? 'Not known' : money(now)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ink-3">After</dt>
          <dd className="text-right">
            <span className={cx('font-display block text-[20px] leading-tight font-black tnum transition-colors', amount > 0 ? 'text-ink' : 'text-ink-3')}>
              {after === null ? (amount > 0 ? `${side === 'from' ? '−' : '+'}${money(amount)}` : '—') : money(after)}
            </span>
            {amount > 0 && after !== null && (
              <span className={cx('block text-[12px] font-semibold tnum', side === 'from' ? 'text-berry' : 'text-mint-ink')}>
                {side === 'from' ? '−' : '+'}
                {money(amount)}
              </span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function Sum({ label, value, tone }: { label: string; value: string; tone?: 'in' | 'out' }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <dt className="text-docket-inksoft">{label}</dt>
      <dd className={cx('font-semibold tnum', tone === 'in' && 'text-mint-ink', tone === 'out' && 'text-berry')}>{value}</dd>
    </div>
  );
}

function Held({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-docket-inksoft">{label}</dt>
      <dd className="font-semibold tnum">{value}</dd>
    </div>
  );
}

export interface TapeAccount {
  id: string;
  name: string;
}

/** Desktop columns for the tape and its header: time, line, amount, then one column per account (or Drawer + Bank fallback) when balances are shown. */
const tapeCols = (balances: boolean, accountCount: number) =>
  !balances
    ? 'lg:grid-cols-[4.5rem_minmax(0,1fr)_9rem]'
    : accountCount > 0
      ? 'lg:grid-cols-[4.5rem_minmax(12rem,1fr)_9rem_repeat(var(--acct-cols),8.5rem)]'
      : 'lg:grid-cols-[4.5rem_minmax(0,1fr)_9rem_8.5rem_8.5rem]';

export function TapeHeader({ balances, accounts = [] }: { balances: boolean; accounts?: TapeAccount[] }) {
  const showAccounts = balances && accounts.length > 0;
  return (
    <div
      style={showAccounts ? ({ '--acct-cols': accounts.length } as CSSProperties) : undefined}
      className={cx('hidden gap-x-3 px-4 pt-4 pb-2 text-[10px] font-bold tracking-[0.1em] text-docket-inksoft uppercase sm:px-6 lg:grid', tapeCols(balances, accounts.length))}
    >
      <span>Time</span>
      <span>Line</span>
      <span className="text-right">Amount</span>
      {balances &&
        (showAccounts ? (
          accounts.map((a) => (
            <span key={a.id} className="truncate text-right" title={a.name}>
              {a.name}
            </span>
          ))
        ) : (
          <>
            <span className="text-right">Drawer</span>
            <span className="text-right">Bank</span>
          </>
        ))}
    </div>
  );
}

export function TapeLine({
  entry: e,
  cash,
  bank,
  accounts = [],
  accountBalances,
  money,
  busy,
  onRemove,
  readOnly,
}: {
  entry: LedgerEntry;
  /** Running balances after this line; absent when the window has no known starting point. */
  cash?: Minor;
  bank?: Minor;
  accounts?: TapeAccount[];
  accountBalances?: Record<string, Minor | null>;
  money: (v: Minor) => string;
  busy: boolean;
  onRemove?: () => void;
  readOnly?: boolean;
}) {
  const opening = e.kind === 'opening';
  const expense = e.kind === 'expense' || e.kind === 'refund';
  const transfer = e.kind === 'transfer';
  const removable = !readOnly && (expense || e.kind === 'income' || transfer) && !e.locked;
  const showAccounts = accounts.length > 0 && accountBalances !== undefined;
  const balances = showAccounts || cash !== undefined || bank !== undefined;
  // Where the money went — implied for the opening and for a transfer, whose label already says it.
  const via = opening || transfer ? '' : e.accountName ?? (e.method === 'CASH' ? 'Cash' : 'Bank');
  const detail = opening ? '' : [
    via,
    e.reference ? `Ref ${e.reference}` : '',
    e.detail,
    e.sourceType === 'DELIVERY_SETTLEMENT' ? 'Delivery settlement' : e.sourceType === 'SUPPLIER_PAYMENT' ? 'Supplier payment' : e.kind === 'refund' ? 'Refund' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div
      style={showAccounts ? ({ '--acct-cols': accounts.length } as CSSProperties) : undefined}
      className={cx(
        'grid grid-cols-[3.75rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-0.5 px-4 py-3.5 sm:px-6 lg:items-baseline',
        opening && 'border-l-[3px] border-flame bg-docket-line/30 pl-[13px] sm:pl-[21px]',
        tapeCols(balances, showAccounts ? accounts.length : 0),
      )}
    >
      <time className="text-[12.5px] font-semibold whitespace-nowrap text-docket-inksoft tnum lg:col-start-1 lg:row-start-1" dateTime={e.at}>
        <Stamp at={e.at} />
      </time>
      <div className="min-w-0 lg:col-start-2 lg:row-start-1">
        {opening && <div className="text-[10.5px] font-bold tracking-[0.12em] text-flame-3 uppercase">Day opened</div>}
        <div className={opening ? 'font-display text-[16px] font-black' : 'text-[14.5px] font-semibold'}>{e.label}</div>
        {(detail || removable || (e.sourceType === 'PAYMENT' && e.sourceId)) && (
          <div className="text-[12.5px] text-docket-inksoft">
            {detail}
            {e.sourceType === 'PAYMENT' && e.sourceId && (
              <Link to={`/admin/sales?sale=${e.sourceId}`} className={`${detail ? 'ml-2 ' : ''}font-semibold underline underline-offset-2 hover:text-docket-ink`}>
                Sale
              </Link>
            )}
            {removable && (
              <button type="button" disabled={busy} onClick={onRemove} className={`${detail ? 'ml-2 ' : ''}font-semibold underline underline-offset-2 hover:text-berry disabled:opacity-50`}>
                Remove
              </button>
            )}
          </div>
        )}
      </div>
      <span
        className={cx(
          'col-start-3 row-start-1 text-right text-[15px] font-bold whitespace-nowrap tnum lg:col-start-3',
          expense ? 'text-berry' : !opening && !transfer && 'text-mint-ink',
        )}
      >
        {opening || transfer ? '' : expense ? '−' : '+'}
        {money(e.amount)}
      </span>
      {balances &&
        (showAccounts ? (
          accounts.map((a) => {
            const val = accountBalances?.[a.id];
            const delta = !opening ? (e.accountDeltas?.[a.id] ?? 0) : 0;
            return (
              <span
                key={a.id}
                className={cx(
                  'col-span-2 col-start-2 text-[12px] tnum lg:col-span-1 lg:col-start-auto lg:row-start-1 lg:whitespace-nowrap lg:text-right',
                  delta > 0 ? 'font-semibold text-mint-ink' : delta < 0 ? 'font-semibold text-berry' : 'text-docket-inksoft',
                )}
              >
                <span className="lg:hidden">{`${a.name} `}</span>
                {val === undefined || val === null ? '—' : money(val)}
              </span>
            );
          })
        ) : (
          <>
            <span
              className={cx(
                'col-span-2 col-start-2 row-start-3 text-[12px] tnum lg:col-span-1 lg:col-start-4 lg:row-start-1 lg:text-right',
                !opening && e.cashDelta > 0 ? 'font-semibold text-mint-ink' : !opening && e.cashDelta < 0 ? 'font-semibold text-berry' : 'text-docket-inksoft',
              )}
            >
              <span className="lg:hidden">{cash === undefined ? '' : 'Drawer '}</span>
              {cash === undefined ? '' : money(cash)}
            </span>
            <span
              className={cx(
                'col-span-2 col-start-2 row-start-4 text-[12px] tnum lg:col-span-1 lg:col-start-5 lg:row-start-1 lg:text-right',
                !opening && e.bankDelta > 0 ? 'font-semibold text-mint-ink' : !opening && e.bankDelta < 0 ? 'font-semibold text-berry' : 'text-docket-inksoft',
              )}
            >
              <span className="lg:hidden">{bank === undefined ? '' : 'Bank '}</span>
              {bank === undefined ? '' : money(bank)}
            </span>
          </>
        ))}
    </div>
  );
}
