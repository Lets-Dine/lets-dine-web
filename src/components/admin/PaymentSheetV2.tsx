import { useEffect, useId, useMemo, useState } from 'react';
import { AnimatedMoney } from './AnimatedMoney';
import { flowOf } from '../../api/moneyAccounts';
import type { MoneyAccount, PaymentMethodConfig } from '../../api/moneyAccounts';
import { STATUS_LABEL } from '../../domain/orderStatus';
import type { Dish } from '../../domain/types';
import { formatMoney, symbolFor } from '../../domain/money';
import {
  Bank,
  CalendarDays,
  Check,
  ChevronRight,
  Contact,
  Layers,
  MethodKindIcon,
  Minus,
  Notes,
  Plus,
  Printer,
  Receipt,
  Sliders,
  Sparkle,
  Ticket,
  Wallet,
  X,
} from '../icons';
import { DISPLAY, cx } from '../ui';
import { Select } from './kit';
import { QrImage } from './QrCard';
import type {
  BillSubject,
  CommittedBill,
  DraftLine,
  SplitBillRow,
  SplitTenderRow,
} from './PaymentSheet';
import { CustomerPickerModal, DishList, PickerModal } from './PaymentSheet';

export type V2PayMode = 'single' | 'split' | 'credit';

export interface PaymentSheetV2Props {
  table: BillSubject;
  currency: string;
  openOrderCount: number;
  elapsedMinutes: number;
  busy: boolean;
  step: 'bill' | 'qr' | 'done';
  // Switch back to classic
  onSwitchClassic: () => void;
  onClose: () => void;
  onPrintBill: () => void;
  onPrintReceipt: () => void;
  onEndSession: () => void;

  // Bill & split-by-item
  draftLines: DraftLine[];
  canSplit: boolean;
  inSplit: boolean;
  hasPaidShares: boolean;
  onToggleSplit: () => void;
  splitRows: SplitBillRow[];
  paidRows: SplitBillRow[];
  paidBefore: number;
  unbilledAfter: number;
  unitsLeft: number;
  takenUnits: number;
  onSelectAllSplit: () => void;
  onClearSplit: () => void;
  onSetTake: (itemId: string, qty: number) => void;
  hasItems: boolean;
  canTake: boolean;

  // Editing items
  editing: boolean;
  setEditing: (next: boolean) => void;
  adding: boolean;
  setAdding: (next: boolean) => void;
  canEdit: boolean;
  dishes: Dish[];
  pendingAdds: string[];
  hasPendingEdits: boolean;
  onAddDish: (dishId: string) => void;
  onRemoveDraftLine: (line: DraftLine) => void;
  onRemoveSplitRow?: (orderId: string, itemId: string) => void;
  onAddSplitDish?: (dishId: string) => void;

  // Totals & adjustments
  subtotal: number;
  appliedDiscount: number;
  discountText: string;
  onDiscountChange: (raw: string) => void;
  onDiscountBlur: () => void;
  onSetDiscountMinor: (minor: number) => void;
  canDiscount: boolean;
  pointsDiscount: number;
  redeemPoints: number;
  maxPoints: number;
  pointsValue: number;
  pointsText: string;
  onPointsChange: (raw: string) => void;
  onPointsMax: () => void;
  serviceCharge: number;
  tax: number;
  total: number;

  // Customer
  customerId: string | null;
  customerName: string | null;
  onPickCustomer: (c: { id: string; name: string } | null) => void;

  // VAT buyer invoice
  showVatBuyer: boolean;
  defaultBuyer: string;
  buyerName: string;
  setBuyerName: (v: string) => void;
  buyerPan: string;
  setBuyerPan: (v: string) => void;
  buyerBad: boolean;

  // Payment methods & accounts
  enabledMethods: PaymentMethodConfig[];
  methodsError: boolean;
  eligibleAccounts: (m: PaymentMethodConfig | null | undefined) => MoneyAccount[];
  selectedMethod: PaymentMethodConfig | null;
  onSelectMethod: (m: PaymentMethodConfig) => void;
  overrideAccountId: string | null;
  setOverrideAccountId: (id: string | null) => void;

  // Payment mode (single / split / credit)
  payMode: V2PayMode;
  setPayMode: (mode: V2PayMode) => void;

  // Split tender
  splitTenders: SplitTenderRow[];
  onUpdateSplitTender: (id: string, patch: Partial<SplitTenderRow>) => void;
  onFillSplitTender: (id: string) => void;
  onAddSplitTender: () => void;
  onRemoveSplitTender: (id: string) => void;

  // Credit
  paidNow: number;
  paidNowText: string;
  onPaidNowChange: (raw: string) => void;
  paidNowConfig: PaymentMethodConfig | null;
  onSelectPaidNowConfig: (id: string) => void;
  dueInDays: number | null;
  setDueInDays: (d: number | null) => void;

  // Actions
  onSubmitSingle: () => void;
  onSubmitSplit: () => void;
  onSubmitCredit: () => void;
  onCustomerQr?: (next: { url: string; amount: number } | null) => void;

  // Dynamic QR / Done
  qrPayload: string | null;
  qrProgress: boolean;
  qrAutoMs: number;
  onCancelQr: () => void;
  onForceCompleteQr: () => void;
  doneSummary: {
    committed: CommittedBill;
    methodLabel: string;
    total: number;
  } | null;
}

/** Suggest clean cash notes above `total` (in minor units) for one-tap change calculation. */
export function cashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const major = Math.ceil(total / 100);
  const steps = [100, 500, 1000, 2000, 5000];
  const out: number[] = [];
  for (const s of steps) {
    const rounded = Math.ceil(major / s) * s;
    const minor = rounded * 100;
    if (minor > total && !out.includes(minor)) out.push(minor);
    if (out.length >= 3) break;
  }
  return out;
}

export function PaymentSheetV2(p: PaymentSheetV2Props) {
  const { busy, adding, onClose, onCustomerQr, step, payMode, total, paidNow } = p;
  const [mobilePane, setMobilePane] = useState<'bill' | 'pay'>('bill');
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [vatOpen, setVatOpen] = useState(false);
  const [cashInput, setCashInput] = useState<{ tableId: string; text: string }>({ tableId: p.table.id, text: '' });
  const cashTenderedText = cashInput.tableId === p.table.id ? cashInput.text : '';
  const setCashTenderedText = (text: string) => setCashInput({ tableId: p.table.id, text });
  const pointsId = useId();

  // Escape closes the fullscreen modal unless busy or a sub-modal is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (busy || adding || customerModalOpen) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, adding, customerModalOpen, onClose]);

  const selectedMethod = p.selectedMethod ?? p.enabledMethods[0] ?? null;
  const selectedFlow = selectedMethod ? flowOf(selectedMethod.kind) : 'cash';
  const selectedAccounts = p.eligibleAccounts(selectedMethod);
  const showSingleAccountOverride = Boolean(selectedMethod?.allowAccountOverride && selectedAccounts.length > 1);
  const staticQrUrl = selectedMethod?.kind === 'STATIC_QR' ? selectedMethod.qrImageUrl ?? null : null;

  const cashTenderedMinor = useMemo(() => {
    const parsed = Number.parseFloat(cashTenderedText);
    return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
  }, [cashTenderedText]);
  const changeDue = cashTenderedMinor > 0 ? cashTenderedMinor - p.total : 0;
  const quickCash = useMemo(() => cashSuggestions(p.total), [p.total]);

  const splitAllocated = p.splitTenders.reduce((sum, r) => sum + r.amount, 0);
  const splitRemaining = p.total - splitAllocated;
  const canSubmitSplit =
    !p.busy &&
    !p.buyerBad &&
    p.canTake &&
    splitRemaining === 0 &&
    p.splitTenders.length >= 2 &&
    p.splitTenders.every((r) => r.amount > 0 && p.enabledMethods.some((m) => m.id === r.configId));

  const paidNowIsQr = p.paidNowConfig ? flowOf(p.paidNowConfig.kind) === 'qr' : false;
  const paidNowQrUrl = paidNowIsQr ? p.paidNowConfig?.qrImageUrl ?? null : null;

  // Drive customer-facing QR display while static QR or credit paid-now QR is active in V2
  useEffect(() => {
    if (!onCustomerQr) return;
    if (step === 'bill' && payMode === 'single' && staticQrUrl && total > 0) {
      onCustomerQr({ url: staticQrUrl, amount: total });
      return () => onCustomerQr(null);
    }
    if (step === 'bill' && payMode === 'credit' && paidNowQrUrl && paidNow > 0) {
      onCustomerQr({ url: paidNowQrUrl, amount: paidNow });
      return () => onCustomerQr(null);
    }
    onCustomerQr(null);
  }, [onCustomerQr, step, payMode, staticQrUrl, paidNowQrUrl, total, paidNow]);

  const itemCount = p.inSplit
    ? p.splitRows.reduce((sum, r) => sum + r.left, 0)
    : p.draftLines.reduce((sum, l) => sum + l.quantity, 0);

  const sym = symbolFor(p.currency);
  const fmt = (v: number) => formatMoney(v, p.currency);

  const canSplitTender = p.enabledMethods.length >= 2 && p.total > 1;
  const effectiveVatOpen = vatOpen || Boolean(p.buyerName.trim() || p.buyerPan);

  // Fullscreen header shared across all states
  const header = (
    <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-hairline bg-surface px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className={cx(DISPLAY, 'truncate text-[22px] sm:text-[24px] leading-none font-bold text-ink')}>
              {p.table.name}
            </h2>
            {p.inSplit && (
              <span className="shrink-0 rounded-full bg-flame/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-flame-2 ring-1 ring-flame/30 ring-inset">
                Split bill
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-[12.5px] text-ink-3">
            {p.openOrderCount} open order{p.openOrderCount === 1 ? '' : 's'} · {p.elapsedMinutes}m elapsed
            {p.table.capacity !== undefined && ` · ${p.table.capacity} seat${p.table.capacity === 1 ? '' : 's'}`}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {/* Preview <-> Classic Switcher */}
        <div
          role="group"
          aria-label="Payment sheet layout"
          className="inline-flex items-center rounded-full bg-surface-2 p-0.5 ring-1 ring-hairline ring-inset"
        >
          <button
            type="button"
            disabled={p.busy}
            onClick={p.onSwitchClassic}
            className="rounded-full px-2.5 py-1 text-[12px] font-semibold text-ink-3 transition-colors hover:text-ink disabled:opacity-40 sm:px-3"
          >
            Classic
          </button>
          <span className="rounded-full bg-ink px-2.5 py-1 text-[12px] font-semibold text-bg sm:px-3">
            New preview
          </span>
        </div>

        {p.step === 'bill' && (
          <button
            type="button"
            disabled={!p.canTake}
            onClick={p.onPrintBill}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-[13px] font-semibold text-ink-2 ring-1 ring-hairline ring-inset transition-colors hover:bg-surface-3 hover:text-ink disabled:opacity-40"
          >
            <Printer size={15} />
            <span className="hidden sm:inline">Print bill</span>
          </button>
        )}

        <button
          type="button"
          aria-label="Close payment sheet"
          disabled={p.busy}
          onClick={p.onClose}
          className="grid size-9 place-items-center rounded-full bg-surface-2 text-ink-2 ring-1 ring-hairline ring-inset transition-colors hover:bg-surface-3 hover:text-ink disabled:opacity-40"
        >
          <X size={16} />
        </button>
      </div>
    </header>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-x-hidden bg-bg text-ink"
      role="dialog"
      aria-modal="true"
      aria-label={`${p.table.name} payment`}
    >
      {header}

      {/* Dynamic QR wait state */}
      {p.step === 'qr' && p.qrPayload && (
        <div className="flex flex-1 flex-col items-center justify-center gap-6 overflow-y-auto p-6 text-center">
          <div className="w-full max-w-sm rounded-3xl bg-surface p-6 ring-1 ring-hairline ring-inset shadow-warm">
            <p className="text-[13px] font-medium text-ink-3">{p.table.name} · Dynamic QR</p>
            <p className={cx(DISPLAY, 'mt-1 text-[36px] leading-none font-bold tnum text-ink')}>
              {fmt(p.total)}
            </p>
            <div className="mx-auto mt-5 size-60 overflow-hidden rounded-2xl bg-white p-3">
              <QrImage value={p.qrPayload} className="size-full" />
            </div>
            <div className="mt-5 flex items-center justify-center gap-2 text-[13px] font-medium text-ink-2">
              <span className="size-2 shrink-0 rounded-full bg-flame animate-breathe" aria-hidden />
              Waiting for customer scan…
            </div>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full bg-flame transition-[width] ease-linear"
                style={{ width: p.qrProgress ? '100%' : '0%', transitionDuration: `${p.qrAutoMs}ms` }}
              />
            </div>
            <div className="mt-6 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={p.busy}
                onClick={p.onCancelQr}
                className="h-11 rounded-xl bg-surface-2 text-[13.5px] font-semibold text-ink-2 ring-1 ring-hairline ring-inset hover:bg-surface-3 hover:text-ink disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={p.busy}
                onClick={p.onForceCompleteQr}
                className="h-11 rounded-xl bg-flame text-[13.5px] font-semibold text-white shadow-flame disabled:opacity-40"
              >
                {p.busy ? 'Confirming…' : 'Mark paid now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment completed state */}
      {p.step === 'done' && p.doneSummary && (
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="w-full max-w-md rounded-3xl bg-surface p-7 text-center ring-1 ring-hairline ring-inset shadow-warm">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-mint/15 text-mint-ink ring-1 ring-mint/30 ring-inset">
              <Check size={30} />
            </span>
            <h3 className={cx(DISPLAY, 'mt-4 text-[28px] leading-tight font-bold text-ink')}>
              Payment recorded
            </h3>
            <p className="mt-1.5 text-[14px] text-ink-3">{p.doneSummary.methodLabel}</p>
            <p className={cx(DISPLAY, 'mt-4 text-[40px] leading-none font-bold tnum text-ink')}>
              {fmt(p.doneSummary.total)}
            </p>

            {p.doneSummary.committed.customerName && (
              <p className="mt-3 text-[13px] text-ink-3">
                Billed to <span className="font-semibold text-ink-2">{p.doneSummary.committed.customerName}</span>
              </p>
            )}

            <div className="mt-7 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={p.onPrintReceipt}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-surface-2 px-4 text-[14px] font-semibold text-ink ring-1 ring-hairline ring-inset transition-colors hover:bg-surface-3"
              >
                <Printer size={16} />
                Print receipt
              </button>
              <button
                type="button"
                onClick={p.onClose}
                className="inline-flex h-12 items-center justify-center rounded-2xl bg-flame px-4 text-[14px] font-semibold text-white shadow-flame transition-move active:scale-[0.98]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main unified fullscreen workspace */}
      {p.step === 'bill' && (
        <>
          {/* Mobile pane switcher (< lg) */}
          <div className="flex shrink-0 border-b border-hairline bg-surface px-4 py-2 lg:hidden">
            <div className="grid w-full grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 ring-1 ring-hairline ring-inset">
              <button
                type="button"
                onClick={() => setMobilePane('bill')}
                className={cx(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-semibold transition-colors',
                  mobilePane === 'bill' ? 'bg-surface text-ink shadow-xs' : 'text-ink-3',
                )}
              >
                <Receipt size={14} />
                <span>Bill ({itemCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('pay')}
                className={cx(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-[13px] font-semibold transition-colors tnum',
                  mobilePane === 'pay' ? 'bg-surface text-ink shadow-xs' : 'text-ink-3',
                )}
              >
                <Wallet size={14} />
                <span>Pay · {fmt(p.total)}</span>
              </button>
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_27rem] xl:grid-cols-[minmax(0,1.15fr)_31rem]">
            {/* ── LEFT PANE: BILL & ADJUSTMENTS ──────────────────────────── */}
            <section
              aria-label="Bill items and adjustments"
              className={cx(
                'flex min-h-0 min-w-0 flex-col bg-bg',
                mobilePane === 'pay' && 'hidden lg:flex',
              )}
            >
              {/* Sub-toolbar */}
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-6">
                <div className="flex items-center gap-2.5">
                  <span className="text-[14px] font-semibold text-ink">
                    {p.inSplit ? 'Select items for this share' : 'Order items'}
                  </span>
                  <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-semibold tnum text-ink-3">
                    {itemCount}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {p.canSplit && (p.inSplit || p.hasItems) && !p.hasPaidShares && (
                    <button
                      type="button"
                      disabled={p.busy || p.hasPendingEdits}
                      onClick={p.onToggleSplit}
                      className={cx(
                        'inline-flex h-8.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-40',
                        p.inSplit
                          ? 'bg-flame/15 text-flame-2 ring-flame/35'
                          : 'bg-surface-2 text-ink-2 ring-hairline hover:bg-surface-3 hover:text-ink',
                      )}
                    >
                      <Layers size={13.5} />
                      <span>{p.inSplit ? 'Bill whole table' : 'Split by item'}</span>
                    </button>
                  )}

                  {p.hasItems && p.canEdit && (
                    <button
                      type="button"
                      disabled={p.busy}
                      aria-pressed={p.editing}
                      onClick={() => {
                        p.setEditing(!p.editing);
                        p.setAdding(false);
                      }}
                      className={cx(
                        'inline-flex h-8.5 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-40',
                        p.editing
                          ? 'bg-ink text-bg ring-ink'
                          : 'bg-surface-2 text-ink-2 ring-hairline hover:bg-surface-3 hover:text-ink',
                      )}
                    >
                      {p.editing ? <Check size={13.5} /> : <Sliders size={13.5} />}
                      <span>{p.editing ? 'Done editing' : 'Edit items'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Scrollable items area */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
                {/* Split-by-item summary banner */}
                {p.inSplit && (
                  <div className="mb-4 rounded-2xl bg-surface p-3.5 ring-1 ring-hairline ring-inset">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-ink">
                        {p.unitsLeft} unbilled item{p.unitsLeft === 1 ? '' : 's'} remaining
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={p.busy || p.unitsLeft === 0}
                          onClick={p.onSelectAllSplit}
                          className="rounded-full bg-surface-2 px-3 py-1 text-[12px] font-semibold text-ink-2 hover:text-ink disabled:opacity-40"
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          disabled={p.busy || p.takenUnits === 0}
                          onClick={p.onClearSplit}
                          className="rounded-full bg-surface-2 px-3 py-1 text-[12px] font-semibold text-ink-2 hover:text-ink disabled:opacity-40"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-[12px]">
                      <div className="rounded-xl bg-surface-2 px-3 py-2">
                        <dt className="text-ink-3">Already paid</dt>
                        <dd className="mt-0.5 text-[14px] font-bold tnum text-mint-ink">
                          <AnimatedMoney value={p.paidBefore} currency={p.currency} />
                        </dd>
                      </div>
                      <div className="rounded-xl bg-flame/12 px-3 py-2 ring-1 ring-flame/35 ring-inset">
                        <dt className="text-ink-2">This share</dt>
                        <dd className="mt-0.5 text-[14px] font-bold tnum text-ink">
                          <AnimatedMoney value={p.subtotal} currency={p.currency} />
                        </dd>
                      </div>
                      <div className="rounded-xl bg-surface-2 px-3 py-2">
                        <dt className="text-ink-3">Left after</dt>
                        <dd className="mt-0.5 text-[14px] font-bold tnum text-ink">
                          <AnimatedMoney value={p.unbilledAfter} currency={p.currency} />
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* Empty bill state */}
                {!p.hasItems && (
                  <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 text-center">
                    <p className="text-[15px] font-medium text-ink-2">No items on this bill</p>
                    <p className="max-w-xs text-[13px] text-ink-3">
                      All items have been settled or removed. You can close out this table session.
                    </p>
                    <button
                      type="button"
                      disabled={p.busy}
                      onClick={p.onEndSession}
                      className="mt-1 h-10 rounded-full bg-surface-2 px-5 text-[13.5px] font-semibold text-ink ring-1 ring-hairline ring-inset hover:bg-surface-3 disabled:opacity-40"
                    >
                      {p.table.capacity !== undefined ? 'End table session' : 'Close'}
                    </button>
                  </div>
                )}

                {/* Split-by-item rows */}
                {p.hasItems && p.inSplit && (
                  <ul className="space-y-2">
                    {p.splitRows.map((row) => {
                      const picked = row.taken > 0;
                      const toggle = () => p.onSetTake(row.id, picked ? 0 : row.left);
                      return (
                        <li
                          key={row.id}
                          className={cx(
                            'flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-2xl px-3 py-3 ring-1 ring-inset transition-colors sm:flex-nowrap sm:gap-3 sm:px-3.5',
                            picked
                              ? 'bg-flame/10 ring-flame/40'
                              : 'bg-surface ring-hairline hover:bg-surface-2/60',
                          )}
                        >
                          <button
                            type="button"
                            disabled={p.busy}
                            role="checkbox"
                            aria-checked={picked}
                            aria-label={`${picked ? 'Remove' : 'Add'} ${row.name} ${picked ? 'from' : 'to'} this share`}
                            onClick={toggle}
                            className={cx(
                              'grid size-6 shrink-0 place-items-center rounded-md ring-1 ring-inset transition-colors disabled:opacity-40',
                              picked
                                ? 'bg-flame text-white ring-flame'
                                : 'bg-surface-2 text-transparent ring-hairline-strong',
                            )}
                          >
                            <Check size={14} />
                          </button>

                          <button
                            type="button"
                            disabled={p.busy}
                            onClick={toggle}
                            className="min-w-0 flex-1 text-left"
                          >
                            <span className="block truncate text-[14.5px] font-semibold text-ink">
                              {row.name}
                            </span>
                            <span className="mt-0.5 block text-[12.5px] text-ink-3 tnum">
                              {fmt(row.unitPrice)} each
                              {row.paid > 0 && (
                                <span className="ml-2 font-medium text-mint-ink">
                                  · {row.paid} of {row.quantity} paid
                                </span>
                              )}
                            </span>
                          </button>

                          {p.editing && p.onRemoveSplitRow && p.onAddSplitDish ? (
                            <span className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                disabled={p.busy || row.paid > 0}
                                aria-label={`Remove one ${row.name}`}
                                onClick={() => p.onRemoveSplitRow!(row.orderId, row.id)}
                                className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset disabled:opacity-35"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="w-7 text-center text-[14px] font-bold tnum text-ink">
                                {row.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={p.busy}
                                aria-label={`Add one ${row.name}`}
                                onClick={() => p.onAddSplitDish!(row.dishId)}
                                className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset disabled:opacity-35"
                              >
                                <Plus size={14} />
                              </button>
                            </span>
                          ) : (
                            row.left > 1 && (
                              <span className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={p.busy || row.taken === 0}
                                  aria-label={`Take one fewer ${row.name}`}
                                  onClick={() => p.onSetTake(row.id, row.taken - 1)}
                                  className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset disabled:opacity-35"
                                >
                                  <Minus size={14} />
                                </button>
                                <span className="w-11 text-center leading-tight">
                                  <span className="block text-[14px] font-bold tnum text-ink">{row.taken}</span>
                                  <span className="block text-[11px] text-ink-3">of {row.left}</span>
                                </span>
                                <button
                                  type="button"
                                  disabled={p.busy || row.taken >= row.left}
                                  aria-label={`Take one more ${row.name}`}
                                  onClick={() => p.onSetTake(row.id, row.taken + 1)}
                                  className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset disabled:opacity-35"
                                >
                                  <Plus size={14} />
                                </button>
                              </span>
                            )
                          )}

                          <span
                            className={cx(
                              'ml-auto shrink-0 text-right text-[14px] font-bold tnum sm:ml-0 sm:w-22 sm:text-[14.5px]',
                              picked ? 'text-ink' : 'text-ink-3',
                            )}
                          >
                            {fmt(row.unitPrice * (picked ? row.taken : row.left))}
                          </span>
                        </li>
                      );
                    })}

                    {p.paidRows
                      .filter((r) => r.left === 0)
                      .map((row) => (
                        <li
                          key={row.id}
                          className="flex items-center gap-3 rounded-2xl bg-mint/8 px-3.5 py-2.5 text-[13.5px] text-ink-3"
                        >
                          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-mint/20 text-mint-ink">
                            <Check size={13} />
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            <span className="tnum">{row.quantity}×</span> {row.name}
                          </span>
                          <span className="shrink-0 text-[12px] font-semibold text-mint-ink">Paid</span>
                          <span className="w-22 shrink-0 text-right tnum">{fmt(row.unitPrice * row.quantity)}</span>
                        </li>
                      ))}
                  </ul>
                )}

                {/* Whole-bill rows */}
                {p.hasItems && !p.inSplit && (
                  <ul className="divide-y divide-hairline">
                    {p.draftLines.map((line) => (
                      <li key={line.rowId} className="flex items-center justify-between gap-4 py-3.5">
                        <div className="flex min-w-0 items-start gap-3">
                          {!p.editing && (
                            <span className="mt-0.5 inline-flex h-6 min-w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 px-1.5 text-[12.5px] font-bold tnum text-ink-2 ring-1 ring-hairline ring-inset">
                              {line.quantity}×
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-[14.5px] font-semibold text-ink">
                                {line.dishNameSnapshot}
                              </span>
                              {!line.served && (
                                <span className="rounded-full bg-flame/15 px-2 py-0.5 text-[11px] font-semibold text-flame-2">
                                  {STATUS_LABEL[line.orderStatus]}
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[12.5px] text-ink-3 tnum">
                              {fmt(line.unitPrice)} each
                              {line.notes && <span className="ml-2 italic text-ink-3">“{line.notes}”</span>}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3">
                          {p.editing && (
                            <span className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={p.busy}
                                aria-label={`Remove one ${line.dishNameSnapshot}`}
                                onClick={() => p.onRemoveDraftLine(line)}
                                className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset hover:bg-surface-3 disabled:opacity-40"
                              >
                                <Minus size={14} />
                              </button>
                              <span className="w-7 text-center text-[14px] font-bold tnum text-ink">
                                {line.quantity}
                              </span>
                              <button
                                type="button"
                                disabled={p.busy}
                                aria-label={`Add one ${line.dishNameSnapshot}`}
                                onClick={() => p.onAddDish(line.dishId)}
                                className="grid size-8 place-items-center rounded-full bg-surface-2 text-ink ring-1 ring-hairline ring-inset hover:bg-surface-3 disabled:opacity-40"
                              >
                                <Plus size={14} />
                              </button>
                            </span>
                          )}
                          <span className="w-24 text-right text-[14.5px] font-bold tnum text-ink">
                            {fmt(line.total)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {p.editing && p.canEdit && (
                  <button
                    type="button"
                    disabled={p.busy}
                    onClick={() => p.setAdding(true)}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-hairline-strong py-3 text-[13.5px] font-semibold text-ink-2 transition-colors hover:bg-surface hover:text-ink disabled:opacity-40"
                  >
                    <Plus size={15} />
                    Add dish from menu
                  </button>
                )}
              </div>

              {/* Pinned Adjustments & Customer Bar at bottom of Left Pane */}
              {p.hasItems && (
                <div className="shrink-0 border-t border-hairline bg-surface/60 px-4 py-3.5 sm:px-6">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {/* Customer */}
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-hairline ring-inset">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3">
                          <Contact size={15} />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-[11.5px] font-medium text-ink-3">Customer</span>
                          <span className="block truncate text-[13.5px] font-semibold text-ink">
                            {p.customerName ?? 'Walk-in guest'}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={p.busy}
                        onClick={() => setCustomerModalOpen(true)}
                        className="shrink-0 rounded-full bg-surface-2 px-3 py-1.5 text-[12px] font-semibold text-ink-2 ring-1 ring-hairline ring-inset hover:bg-surface-3 hover:text-ink disabled:opacity-40"
                      >
                        {p.customerName ? 'Change' : 'Attach'}
                      </button>
                    </div>

                    {/* Discount */}
                    <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-hairline ring-inset">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3">
                          <Ticket size={15} />
                        </span>
                        <div className="min-w-0">
                          <span className="block text-[11.5px] font-medium text-ink-3">
                            Discount {!p.canDiscount && '· manager approval'}
                          </span>
                          <div className="mt-1 flex items-center gap-1">
                            {[5, 10, 15].map((pct) => {
                              const target = Math.round((p.subtotal * pct) / 100);
                              const active = p.appliedDiscount > 0 && p.appliedDiscount === target;
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  disabled={p.busy || p.subtotal <= 0}
                                  onClick={() => p.onSetDiscountMinor(active ? 0 : target)}
                                  className={cx(
                                    'rounded-md px-1.5 py-0.5 text-[11px] font-semibold tnum transition-colors disabled:opacity-40',
                                    active
                                      ? 'bg-flame text-white'
                                      : 'bg-surface-2 text-ink-3 hover:text-ink',
                                  )}
                                >
                                  {pct}%
                                </button>
                              );
                            })}
                            {p.appliedDiscount > 0 && (
                              <button
                                type="button"
                                disabled={p.busy}
                                onClick={() => p.onSetDiscountMinor(0)}
                                className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-ink-3 hover:text-ink"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                      <label className="relative w-24 shrink-0 sm:w-26">
                        <span className="sr-only">Discount amount</span>
                        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12.5px] font-semibold text-ink-3">
                          {sym}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={p.discountText}
                          placeholder="0.00"
                          disabled={p.busy}
                          onChange={(e) => p.onDiscountChange(e.target.value)}
                          onBlur={p.onDiscountBlur}
                          className="w-full rounded-xl bg-surface-2 py-2 pr-2.5 pl-7 text-right text-[13.5px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60 disabled:opacity-40"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Loyalty Points row (only when customer has redeemable points) */}
                  {p.maxPoints > 0 && (
                    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-hairline ring-inset">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-gold-ink">
                          <Sparkle size={15} />
                        </span>
                        <label htmlFor={pointsId} className="min-w-0">
                          <span className="block text-[13px] font-semibold text-ink">Redeem loyalty points</span>
                          <span className="block text-[12px] text-ink-3 tnum">
                            Up to {p.maxPoints} pts · {fmt(p.pointsValue)} each
                          </span>
                        </label>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={p.busy || p.redeemPoints === p.maxPoints}
                          onClick={p.onPointsMax}
                          className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-[12px] font-semibold text-flame-2 hover:bg-surface-3 disabled:opacity-40"
                        >
                          Use max
                        </button>
                        <input
                          id={pointsId}
                          type="text"
                          inputMode="numeric"
                          value={p.pointsText === '' ? '' : String(p.redeemPoints)}
                          placeholder="0"
                          disabled={p.busy}
                          onChange={(e) => p.onPointsChange(e.target.value)}
                          className="w-20 rounded-xl bg-surface-2 px-3 py-1.5 text-right text-[13.5px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60 disabled:opacity-40"
                        />
                      </div>
                    </div>
                  )}

                  {/* Mobile quick jump to Pay pane */}
                  <div className="mt-3 lg:hidden">
                    <button
                      type="button"
                      disabled={!p.canTake}
                      onClick={() => setMobilePane('pay')}
                      className="flex h-12 w-full items-center justify-between rounded-2xl bg-flame px-5 text-[15px] font-bold text-white shadow-flame disabled:opacity-40"
                    >
                      <span>Continue to payment</span>
                      <span className="inline-flex items-center gap-1 tnum">
                        {fmt(p.total)}
                        <ChevronRight size={17} />
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* ── RIGHT PANE: PAYMENT REGISTER ───────────────────────────── */}
            <aside
              aria-label="Payment register"
              className={cx(
                'flex min-h-0 min-w-0 flex-col border-l border-hairline bg-surface',
                mobilePane === 'bill' && 'hidden lg:flex',
              )}
            >
              {/* Top: Crisp Total Breakdown */}
              <div className="shrink-0 border-b border-hairline px-5 py-4 sm:px-6">
                <dl className="space-y-1.5 text-[13px] text-ink-3">
                  <div className="flex items-baseline justify-between">
                    <dt>{p.inSplit ? 'Share subtotal' : 'Subtotal'}</dt>
                    <dd className="tnum text-ink-2">{fmt(p.subtotal)}</dd>
                  </div>
                  {p.appliedDiscount > 0 && (
                    <div className="flex items-baseline justify-between text-mint-ink">
                      <dt>Discount</dt>
                      <dd className="tnum font-medium">−{fmt(p.appliedDiscount)}</dd>
                    </div>
                  )}
                  {p.pointsDiscount > 0 && (
                    <div className="flex items-baseline justify-between text-mint-ink">
                      <dt>{p.redeemPoints} loyalty pts</dt>
                      <dd className="tnum font-medium">−{fmt(p.pointsDiscount)}</dd>
                    </div>
                  )}
                  {p.serviceCharge > 0 && (
                    <div className="flex items-baseline justify-between">
                      <dt>Service charge</dt>
                      <dd className="tnum text-ink-2">{fmt(p.serviceCharge)}</dd>
                    </div>
                  )}
                  {p.tax > 0 && (
                    <div className="flex items-baseline justify-between">
                      <dt>Tax</dt>
                      <dd className="tnum text-ink-2">{fmt(p.tax)}</dd>
                    </div>
                  )}
                </dl>

                <div className="mt-3.5 flex items-baseline justify-between gap-3 border-t border-hairline pt-3.5">
                  <span className="text-[14px] font-semibold text-ink-2">
                    {p.inSplit ? 'Share total' : 'Total due'}
                  </span>
                  <span className={cx(DISPLAY, 'text-[34px] leading-none font-bold tnum text-ink')}>
                    <AnimatedMoney value={p.total} currency={p.currency} />
                  </span>
                </div>
              </div>

              {/* Middle: Scrollable Payment Controls */}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
                {/* Payment mode segmented control */}
                <div
                  role="tablist"
                  aria-label="Settlement type"
                  className={cx(
                    'grid gap-1 rounded-2xl bg-surface-2 p-1 ring-1 ring-hairline ring-inset',
                    canSplitTender ? 'grid-cols-3' : 'grid-cols-2',
                  )}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={p.payMode === 'single'}
                    disabled={p.busy}
                    onClick={() => p.setPayMode('single')}
                    className={cx(
                      'inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition-colors',
                      p.payMode === 'single' ? 'bg-surface text-ink shadow-xs ring-1 ring-hairline' : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    <Wallet size={14} />
                    <span>Single</span>
                  </button>
                  {canSplitTender && (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={p.payMode === 'split'}
                      disabled={p.busy}
                      onClick={() => p.setPayMode('split')}
                      className={cx(
                        'inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition-colors',
                        p.payMode === 'split' ? 'bg-surface text-ink shadow-xs ring-1 ring-hairline' : 'text-ink-3 hover:text-ink',
                      )}
                    >
                      <Layers size={14} />
                      <span>Split</span>
                    </button>
                  )}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={p.payMode === 'credit'}
                    disabled={p.busy}
                    onClick={() => p.setPayMode('credit')}
                    className={cx(
                      'inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition-colors',
                      p.payMode === 'credit' ? 'bg-surface text-ink shadow-xs ring-1 ring-hairline' : 'text-ink-3 hover:text-ink',
                    )}
                  >
                    <CalendarDays size={14} />
                    <span>Partial / Credit</span>
                  </button>
                </div>

                {/* ── SINGLE PAYMENT MODE ──────────────────────────────── */}
                {p.payMode === 'single' && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <p className="mb-2.5 text-[12.5px] font-semibold text-ink-3">Payment method</p>
                      {p.methodsError && (
                        <p className="mb-2 text-[13px] text-berry-ink">
                          Couldn't load payment methods. Try again in a moment.
                        </p>
                      )}
                      <div className="grid grid-cols-2 gap-2">
                        {p.enabledMethods.map((m) => {
                          const active = selectedMethod?.id === m.id;
                          const accentIcon =
                            m.kind === 'CASH'
                              ? 'text-mint-ink'
                              : m.kind === 'DYNAMIC_QR' || m.kind === 'STATIC_QR'
                                ? 'text-pass'
                                : 'text-gold-ink';
                          return (
                            <button
                              key={m.id}
                              type="button"
                              disabled={p.busy}
                              aria-pressed={active}
                              onClick={() => p.onSelectMethod(m)}
                              className={cx(
                                'flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-left text-[13.5px] font-semibold ring-1 ring-inset transition-all active:scale-[0.98] disabled:opacity-40',
                                active
                                  ? 'bg-ink text-bg ring-ink'
                                  : 'bg-surface-2 text-ink ring-hairline hover:bg-surface-3 hover:ring-hairline-strong',
                              )}
                            >
                              <span className={cx('shrink-0', active ? 'text-bg' : accentIcon)}>
                                <MethodKindIcon kind={m.kind} size={17} />
                              </span>
                              <span className="min-w-0 flex-1 truncate">{m.name}</span>
                              {active && <Check size={14} className="shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Account override */}
                    {showSingleAccountOverride && selectedMethod && (
                      <div>
                        <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-3">
                          <Bank size={13.5} />
                          <span>Deposit into account</span>
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {selectedAccounts.map((a) => {
                            const active = (p.overrideAccountId ?? selectedMethod.accountId) === a.id;
                            return (
                              <button
                                key={a.id}
                                type="button"
                                disabled={p.busy}
                                aria-pressed={active}
                                onClick={() => p.setOverrideAccountId(a.id)}
                                className={cx(
                                  'rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-40',
                                  active
                                    ? 'bg-ink text-bg ring-ink'
                                    : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink',
                                )}
                              >
                                {a.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Inline Static QR preview */}
                    {staticQrUrl && (
                      <div className="flex flex-col items-center rounded-2xl bg-surface-2 p-4 text-center ring-1 ring-hairline ring-inset">
                        <img
                          src={staticQrUrl}
                          alt={`${selectedMethod?.name ?? 'Payment'} QR`}
                          className="size-44 rounded-xl bg-white object-contain p-2.5"
                        />
                        <p className="mt-2.5 text-[12.5px] text-ink-3">
                          Customer scans <span className="font-semibold text-ink-2">{selectedMethod?.name}</span>, then confirm payment below.
                        </p>
                      </div>
                    )}

                    {/* Cash received / Change due helper */}
                    {selectedFlow === 'cash' && p.total > 0 && (
                      <div className="rounded-2xl bg-surface-2 p-3.5 ring-1 ring-hairline ring-inset">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-2">
                            <Notes size={14} className="text-mint-ink" />
                            Change calculator
                          </span>
                          <span className="text-[11.5px] text-ink-3">Cash tendered</span>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <label className="relative min-w-0 flex-1">
                            <span className="sr-only">Cash received</span>
                            <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] font-semibold text-ink-3">
                              {sym}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={cashTenderedText}
                              placeholder={(p.total / 100).toFixed(2)}
                              disabled={p.busy}
                              onChange={(e) => setCashTenderedText(e.target.value.replace(/[^0-9.]/g, ''))}
                              className="w-full rounded-xl bg-surface py-2 pr-3 pl-8 text-right text-[14px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60"
                            />
                          </label>
                          {cashTenderedText && (
                            <button
                              type="button"
                              onClick={() => setCashTenderedText('')}
                              className="rounded-xl bg-surface px-2.5 py-2 text-[12px] font-semibold text-ink-3 ring-1 ring-hairline hover:text-ink"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCashTenderedText((p.total / 100).toFixed(2))}
                            className="rounded-lg bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink-2 ring-1 ring-hairline hover:text-ink"
                          >
                            Exact
                          </button>
                          {quickCash.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setCashTenderedText((amt / 100).toFixed(0))}
                              className="rounded-lg bg-surface px-2.5 py-1 text-[12px] font-semibold tnum text-ink-2 ring-1 ring-hairline hover:text-ink"
                            >
                              {fmt(amt)}
                            </button>
                          ))}
                        </div>
                        {cashTenderedMinor > 0 && (
                          <div className="mt-3 flex items-baseline justify-between border-t border-hairline pt-2.5 text-[13px]">
                            <span className="font-medium text-ink-3">
                              {changeDue >= 0 ? 'Change to return' : 'Short by'}
                            </span>
                            <span
                              className={cx(
                                'text-[16px] font-bold tnum',
                                changeDue >= 0 ? 'text-mint-ink' : 'text-berry-ink',
                              )}
                            >
                              {fmt(Math.abs(changeDue))}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* ── SPLIT TENDER MODE ────────────────────────────────── */}
                {p.payMode === 'split' && (
                  <div className="mt-4 space-y-3">
                    {p.splitTenders.map((row, idx) => {
                      const cfg = p.enabledMethods.find((m) => m.id === row.configId) ?? p.enabledMethods[0];
                      const eligible = p.eligibleAccounts(cfg);
                      const showAccounts = Boolean(cfg?.allowAccountOverride && eligible.length > 1);
                      return (
                        <div
                          key={row.id}
                          className="space-y-2 rounded-2xl bg-surface-2 p-3 ring-1 ring-hairline ring-inset"
                        >
                          <div className="flex items-center gap-2">
                            <Select
                              aria-label={`Payment method ${idx + 1}`}
                              disabled={p.busy}
                              value={row.configId}
                              onChange={(next) => p.onUpdateSplitTender(row.id, { configId: next, accountId: null })}
                              options={p.enabledMethods.map((m) => ({ value: m.id, label: m.name }))}
                              className="min-w-0 flex-1"
                            />
                            <label className="relative w-28 shrink-0">
                              <span className="sr-only">Amount for tender {idx + 1}</span>
                              <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12px] font-semibold text-ink-3">
                                {sym}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.text}
                                placeholder="0.00"
                                disabled={p.busy}
                                onChange={(e) => {
                                  const next = e.target.value.replace(/[^0-9.]/g, '');
                                  const cents = Math.max(0, Math.round((Number.parseFloat(next) || 0) * 100));
                                  p.onUpdateSplitTender(row.id, { text: next, amount: cents });
                                }}
                                onBlur={() =>
                                  p.onUpdateSplitTender(row.id, {
                                    text: row.amount > 0 ? (row.amount / 100).toFixed(2) : '',
                                  })
                                }
                                className="w-full rounded-xl bg-surface py-2 pr-2.5 pl-6.5 text-right text-[13.5px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60"
                              />
                            </label>
                            {splitRemaining > 0 && (
                              <button
                                type="button"
                                disabled={p.busy}
                                onClick={() => p.onFillSplitTender(row.id)}
                                className="shrink-0 rounded-xl bg-surface px-2.5 py-2 text-[11.5px] font-semibold text-flame-2 ring-1 ring-hairline hover:bg-surface-3"
                              >
                                Fill
                              </button>
                            )}
                            {p.splitTenders.length > 2 && (
                              <button
                                type="button"
                                disabled={p.busy}
                                aria-label={`Remove payment method ${idx + 1}`}
                                onClick={() => p.onRemoveSplitTender(row.id)}
                                className="grid size-8 shrink-0 place-items-center rounded-xl bg-surface text-ink-3 ring-1 ring-hairline hover:text-ink"
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>
                          {showAccounts && cfg && (
                            <Select
                              aria-label={`Account for tender ${idx + 1}`}
                              disabled={p.busy}
                              value={row.accountId ?? cfg.accountId}
                              onChange={(next) => p.onUpdateSplitTender(row.id, { accountId: next })}
                              options={eligible.map((a) => ({ value: a.id, label: `Into: ${a.name}` }))}
                            />
                          )}
                        </div>
                      );
                    })}

                    {p.splitTenders.length < 10 && (
                      <button
                        type="button"
                        disabled={p.busy}
                        onClick={p.onAddSplitTender}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-hairline-strong py-2.5 text-[12.5px] font-semibold text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                      >
                        <Plus size={14} /> Add another method
                      </button>
                    )}

                    <dl className="space-y-1.5 rounded-2xl bg-surface-2 px-3.5 py-3 text-[13px] ring-1 ring-hairline ring-inset">
                      <div className="flex items-baseline justify-between">
                        <dt className="text-ink-3">Allocated</dt>
                        <dd className="font-bold tnum text-ink">{fmt(splitAllocated)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <dt className="text-ink-3">{splitRemaining < 0 ? 'Over by' : 'Remaining'}</dt>
                        <dd
                          className={cx(
                            'font-bold tnum',
                            splitRemaining === 0 ? 'text-mint-ink' : 'text-flame-2',
                          )}
                        >
                          {fmt(Math.abs(splitRemaining))}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {/* ── CREDIT / PAY LATER MODE ──────────────────────────── */}
                {p.payMode === 'credit' && (
                  <div className="mt-4 space-y-4">
                    {!p.customerId ? (
                      <div className="rounded-2xl bg-surface-2 p-4 text-center ring-1 ring-hairline ring-inset">
                        <p className="text-[14px] font-semibold text-ink">Customer required for credit</p>
                        <p className="mt-1 text-[12.5px] text-ink-3">
                          Attach a customer account so the balance is tracked under their name.
                        </p>
                        <button
                          type="button"
                          onClick={() => setCustomerModalOpen(true)}
                          className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-semibold text-bg"
                        >
                          <Contact size={14} />
                          Attach customer
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[13px] ring-1 ring-hairline ring-inset">
                          <div className="min-w-0">
                            <span className="block text-[11.5px] font-medium text-ink-3">Crediting to</span>
                            <span className="block truncate font-semibold text-ink">{p.customerName ?? 'Customer'}</span>
                          </div>
                          <button
                            type="button"
                            disabled={p.busy}
                            onClick={() => setCustomerModalOpen(true)}
                            className="shrink-0 rounded-full bg-surface px-3 py-1.5 text-[12px] font-semibold text-ink-2 ring-1 ring-hairline ring-inset hover:text-ink disabled:opacity-40"
                          >
                            Change
                          </button>
                        </div>

                        <div>
                          <label className="block text-[12.5px] font-semibold text-ink-3">
                            Paid now (leave blank to credit full amount)
                          </label>
                          <div className="relative mt-1.5">
                            <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[13px] font-semibold text-ink-3">
                              {sym}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={p.paidNowText}
                              placeholder="0.00"
                              disabled={p.busy}
                              onChange={(e) => p.onPaidNowChange(e.target.value)}
                              className="w-full rounded-xl bg-surface-2 py-2.5 pr-3 pl-8.5 text-[14px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60"
                            />
                          </div>
                          {p.total > 1 && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {[25, 50, 75].map((pct) => {
                                const amt = Math.min(Math.round((p.total * pct) / 100), p.total - 1);
                                const active = p.paidNow === amt && amt > 0;
                                return (
                                  <button
                                    key={pct}
                                    type="button"
                                    disabled={p.busy}
                                    onClick={() => p.onPaidNowChange((amt / 100).toFixed(2))}
                                    className={cx(
                                      'rounded-lg px-2.5 py-1 text-[12px] font-semibold tnum ring-1 ring-inset transition-colors',
                                      active
                                        ? 'bg-ink text-bg ring-ink'
                                        : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink',
                                    )}
                                  >
                                    {pct}% ({fmt(amt)})
                                  </button>
                                );
                              })}
                              {p.paidNow > 0 && (
                                <button
                                  type="button"
                                  disabled={p.busy}
                                  onClick={() => p.onPaidNowChange('')}
                                  className="rounded-lg bg-surface-2 px-2.5 py-1 text-[12px] font-semibold text-ink-3 ring-1 ring-hairline hover:text-ink"
                                >
                                  All credit
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div>
                          <p className="mb-2 text-[12.5px] font-semibold text-ink-3">Paid now via</p>
                          <div className="grid grid-cols-2 gap-2">
                            {p.enabledMethods.map((m) => {
                              const on = p.paidNowConfig?.id === m.id;
                              const accentIcon =
                                m.kind === 'CASH'
                                  ? 'text-mint-ink'
                                  : m.kind === 'DYNAMIC_QR' || m.kind === 'STATIC_QR'
                                    ? 'text-pass'
                                    : 'text-gold-ink';
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  disabled={p.busy}
                                  aria-pressed={on}
                                  onClick={() => {
                                    p.onSelectPaidNowConfig(m.id);
                                    const eligible = p.eligibleAccounts(m);
                                    p.setOverrideAccountId(m.allowAccountOverride && eligible.length > 1 ? m.accountId : null);
                                  }}
                                  className={cx(
                                    'flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-40',
                                    on
                                      ? 'bg-ink text-bg ring-ink'
                                      : 'bg-surface-2 text-ink ring-hairline hover:bg-surface-3',
                                  )}
                                >
                                  <span className={cx('shrink-0', on ? 'text-bg' : accentIcon)}>
                                    <MethodKindIcon kind={m.kind} size={15} />
                                  </span>
                                  <span className="min-w-0 flex-1 truncate">{m.name}</span>
                                  {on && <Check size={13} className="shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {p.paidNow > 0 && p.paidNowConfig?.allowAccountOverride && p.eligibleAccounts(p.paidNowConfig).length > 1 && (
                          <div>
                            <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-ink-3">
                              <Bank size={13.5} />
                              <span>Deposit into account</span>
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {p.eligibleAccounts(p.paidNowConfig).map((a) => {
                                const active = (p.overrideAccountId ?? p.paidNowConfig!.accountId) === a.id;
                                return (
                                  <button
                                    key={a.id}
                                    type="button"
                                    disabled={p.busy}
                                    aria-pressed={active}
                                    onClick={() => p.setOverrideAccountId(a.id)}
                                    className={cx(
                                      'rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors disabled:opacity-40',
                                      active
                                        ? 'bg-ink text-bg ring-ink'
                                        : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink',
                                    )}
                                  >
                                    {a.name}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {paidNowQrUrl && p.paidNow > 0 && (
                          <div className="flex justify-center rounded-2xl bg-surface-2 p-3 ring-1 ring-hairline ring-inset">
                            <img src={paidNowQrUrl} alt="Payment QR" className="size-36 rounded-xl bg-white object-contain p-2" />
                          </div>
                        )}

                        <div>
                          <p className="mb-2 text-[12.5px] font-semibold text-ink-3">Balance due</p>
                          <div className="flex flex-wrap gap-1.5">
                            {([7, 14, 30, null] as const).map((d) => {
                              const on = p.dueInDays === d;
                              return (
                                <button
                                  key={String(d)}
                                  type="button"
                                  disabled={p.busy}
                                  onClick={() => p.setDueInDays(d)}
                                  className={cx(
                                    'rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors',
                                    on
                                      ? 'bg-ink text-bg ring-ink'
                                      : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink',
                                  )}
                                >
                                  {d === null ? 'No due date' : `In ${d} days`}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <dl className="space-y-1.5 rounded-2xl bg-surface-2 px-3.5 py-3 text-[13px] ring-1 ring-hairline ring-inset">
                          <div className="flex items-baseline justify-between">
                            <dt className="text-ink-3">
                              Paid now{p.paidNow > 0 && p.paidNowConfig ? ` · ${p.paidNowConfig.name}` : ''}
                            </dt>
                            <dd className="font-bold tnum text-ink">{fmt(p.paidNow)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between">
                            <dt className="text-ink-3">Left on credit</dt>
                            <dd className="font-bold tnum text-flame-2">
                              {fmt(Math.max(0, p.total - p.paidNow))}
                            </dd>
                          </div>
                        </dl>
                      </>
                    )}
                  </div>
                )}

                {/* Optional VAT Buyer Invoice (collapsed until needed) */}
                {p.showVatBuyer && (
                  <div className="mt-5 border-t border-hairline pt-4">
                    <button
                      type="button"
                      onClick={() => setVatOpen((o) => !o)}
                      className="flex w-full items-center justify-between text-[12.5px] font-semibold text-ink-3 hover:text-ink"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Receipt size={14} />
                        Tax invoice buyer details (optional)
                      </span>
                      <span className="text-[12px] text-flame-2">{effectiveVatOpen ? 'Hide' : 'Add PAN'}</span>
                    </button>
                    {effectiveVatOpen && (
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          aria-label="Buyer name"
                          value={p.buyerName}
                          placeholder={p.defaultBuyer ? `Buyer: ${p.defaultBuyer}` : 'Buyer name'}
                          maxLength={120}
                          disabled={p.busy}
                          onChange={(e) => p.setBuyerName(e.target.value)}
                          className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] font-medium text-ink ring-1 ring-hairline ring-inset outline-none placeholder:text-ink-4 focus:ring-flame/60"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label="Buyer PAN"
                          aria-invalid={p.buyerBad}
                          value={p.buyerPan}
                          placeholder="9-digit PAN"
                          disabled={p.busy}
                          onChange={(e) => p.setBuyerPan(e.target.value.replace(/\D/g, '').slice(0, 9))}
                          className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] font-medium tnum text-ink ring-1 ring-hairline ring-inset outline-none placeholder:text-ink-4 focus:ring-flame/60"
                        />
                        {p.buyerBad && (
                          <p className="col-span-2 text-[12px] text-berry-ink">
                            A PAN requires the buyer's name and exactly 9 digits.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pinned Primary Action Bar */}
              <div className="shrink-0 border-t border-hairline bg-surface px-5 py-4 sm:px-6">
                {p.payMode === 'single' && (
                  <button
                    type="button"
                    disabled={p.busy || p.buyerBad || !p.canTake || !selectedMethod}
                    onClick={p.onSubmitSingle}
                    className="flex h-13.5 w-full items-center justify-center gap-2 rounded-2xl bg-flame px-5 text-[15px] font-bold text-white shadow-flame transition-move active:scale-[0.985] disabled:pointer-events-none disabled:opacity-40"
                  >
                    {p.busy
                      ? 'Recording payment…'
                      : !p.canTake
                        ? p.inSplit
                          ? 'Select items to pay'
                          : 'No items to pay'
                        : !selectedMethod
                          ? 'Choose a payment method'
                          : staticQrUrl
                            ? `Mark ${fmt(p.total)} paid · ${selectedMethod.name}`
                            : `Collect ${fmt(p.total)} · ${selectedMethod.name}`}
                  </button>
                )}

                {p.payMode === 'split' && (
                  <button
                    type="button"
                    disabled={!canSubmitSplit}
                    onClick={p.onSubmitSplit}
                    className="flex h-13.5 w-full items-center justify-center gap-2 rounded-2xl bg-flame px-5 text-[15px] font-bold text-white shadow-flame transition-move active:scale-[0.985] disabled:pointer-events-none disabled:opacity-40"
                  >
                    {p.busy
                      ? 'Recording payment…'
                      : splitRemaining === 0
                        ? `Collect split · ${fmt(p.total)}`
                        : splitRemaining > 0
                          ? `${fmt(splitRemaining)} left to assign`
                          : `Over by ${fmt(-splitRemaining)}`}
                  </button>
                )}

                {p.payMode === 'credit' && (
                  <button
                    type="button"
                    disabled={p.busy || p.buyerBad || !p.canTake || !p.customerId}
                    onClick={p.onSubmitCredit}
                    className="flex h-13.5 w-full items-center justify-center gap-2 rounded-2xl bg-flame px-5 text-[15px] font-bold text-white shadow-flame transition-move active:scale-[0.985] disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Receipt size={17} />
                    <span>
                      {p.busy
                        ? 'Recording credit…'
                        : !p.customerId
                          ? 'Attach a customer first'
                          : p.paidNow > 0
                            ? `Take ${fmt(p.paidNow)} + ${fmt(Math.max(0, p.total - p.paidNow))} credit`
                            : `Put ${fmt(p.total)} on credit`}
                    </span>
                  </button>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      {/* Sub-modals for adding dishes & picking customer */}
      {p.adding && (
        <PickerModal title="Add items" onClose={() => p.setAdding(false)}>
          <DishList
            dishes={p.dishes}
            added={p.pendingAdds}
            disabled={p.busy}
            onAdd={p.inSplit && p.onAddSplitDish ? p.onAddSplitDish : p.onAddDish}
            onDone={() => p.setAdding(false)}
          />
        </PickerModal>
      )}

      {customerModalOpen && (
        <CustomerPickerModal
          name={p.customerName}
          onPick={(c) => {
            p.onPickCustomer(c);
            setCustomerModalOpen(false);
          }}
          onClose={() => setCustomerModalOpen(false)}
        />
      )}
    </div>
  );
}
