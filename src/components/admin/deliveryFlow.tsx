import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { IS_LIVE_API } from '../../api/http';
import { assignDelivery, completeDelivery, fetchDispatchBook } from '../../api/delivery';
import type { DispatchDraft, SettleOrderInput } from '../../api/delivery';
import { flowOf } from '../../api/moneyAccounts';
import { setDeliveryDiscount } from '../../api/live-admin';
import { formatMoney, symbolFor } from '../../domain/money';
import { RIDER_KIND_LABEL, partnerFee, partnerTerms, riderFee, riderTerms } from '../../domain/delivery';
import type { DeliveryAssignment, DeliveryData } from '../../domain/delivery';
import type { Minor, Order } from '../../domain/types';
import { useAsync } from '../../state/useAsync';
import { useActiveMoneyAccounts, useEnabledPaymentMethods, usePaymentMethods } from '../../state/queries';
import { DISPLAY, cx } from '../ui';
import { CalendarDays, Check, ChevronLeft, Layers, MethodKindIcon, Notes, Plus, Wallet, X } from '../icons';
import { ADMIN_GHOST, ADMIN_PRIMARY, Field, MoneyInput, Segmented, Select, useCommand } from './kit';
import { MapLink } from './MapLink';
import { DiscountPicker, discountedTotal } from './DeliveryDiscount';
import { Chip, Monogram } from './delivery';
import { useDiscardBack } from './useDiscardBack';
import { cashSuggestions } from './PaymentSheetV2';

/*
 * The three money moments of a delivery, each on ONE screen: Dispatch (who carries it, what they collect), Delivered (how the
 * customer paid at the door), Settle (square the bill and the courier). Every screen leads with the figure that matters, asks
 * one thing at a time as it reveals, and says in a line above the button exactly what will happen when it is pressed.
 */

/* ── Shared frame ──────────────────────────────────────────────────── */

const PRIMARY = cx(ADMIN_PRIMARY, 'h-12 w-full text-[15.5px]');
const CHIP =
  'inline-flex h-8 items-center rounded-full bg-surface-2 px-3 text-[12.5px] font-semibold text-ink-2 ring-1 ring-hairline ring-inset transition-[background-color,transform] duration-150 hover:bg-surface-3 active:scale-95';

/** Fullscreen on a phone, a centred slip on a desk. Esc closes unless a save is in flight. */
function Frame({
  label,
  title,
  busy = false,
  onClose,
  footer,
  children,
}: {
  label: string;
  title: string;
  busy?: boolean;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  // Like the payment sheet: Back does nothing while this is open, and the page behind does not scroll.
  useDiscardBack();
  useEffect(() => {
    const was = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = was;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  // Rendered on the page itself, not inside the order card that opened it: a card's transforms and clipping would trap it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-bg text-ink sm:items-center sm:justify-center sm:bg-black/60 sm:p-6 sm:backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={label}>
      <div className="flex min-h-0 flex-1 flex-col bg-bg sm:max-h-[min(860px,100%)] sm:w-[480px] sm:flex-none sm:overflow-hidden sm:rounded-[28px] sm:shadow-deep sm:ring-1 sm:ring-hairline-strong sm:ring-inset">
        <header className="flex items-center justify-between gap-3 px-5 pt-4">
          <h2 className="truncate text-[14px] font-semibold text-ink-3">{title}</h2>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3 ring-1 ring-hairline ring-inset transition-[transform,color] hover:text-ink active:scale-90">
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid content-start gap-6 px-5 pt-3 pb-6">{children}</div>
        </div>
        <footer className="grid gap-2.5 border-t border-hairline bg-surface px-5 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{footer}</footer>
      </div>
    </div>,
    document.body,
  );
}

/** The figure the screen is about, in the display face, with one sentence of who and where. */
function Figure({ value, task, children }: { value: string; /** What this screen is for, in one plain sentence. */ task: string; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <p className="text-[18px] font-semibold leading-snug text-balance">{task}</p>
      <p key={value} className={cx(DISPLAY, 'animate-swap text-[48px] leading-none tnum')}>{value}</p>
      <p className="text-[14px] leading-snug text-ink-3">{children}</p>
    </div>
  );
}

/** A titled part of the slip, torn off from the one above by a dashed line. */
function Block({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid gap-3 border-t border-dashed border-hairline-strong pt-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[16px] font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Height-animated reveal; collapsed content stays out of the tab order. */
function Expand({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={cx('grid transition-[grid-template-rows,opacity] duration-300 ease-out-quart', open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')} inert={!open}>
      <div className="min-h-0 overflow-hidden">
        <div className="grid gap-4 pt-1 pb-1">{children}</div>
      </div>
    </div>
  );
}

function Line({ k, v, strong = false }: { k: string; v: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-[14px]">
      <dt className="text-ink-3">{k}</dt>
      <dd className={cx('text-right tnum', strong ? 'text-[17px] font-semibold' : 'font-medium')}>{v}</dd>
    </div>
  );
}

/** The one sentence above the button: what happens when it is pressed. */
function Consequence({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' | 'good' }) {
  return (
    <p role="status" className={cx('text-center text-[13.5px] leading-snug', tone === 'warn' ? 'text-gold-ink' : tone === 'good' ? 'text-mint-ink' : 'text-ink-3')}>
      {children}
    </p>
  );
}

function StaticQr({ url, name, amount }: { url: string; name: string; amount: string }) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-surface-2 p-4 text-center ring-1 ring-hairline ring-inset">
      <img src={url} alt={`${name} QR`} className="size-56 rounded-2xl bg-white object-contain p-3" />
      <p className="mt-3 text-[13.5px] text-ink-3">
        Customer scans <span className="font-semibold text-ink-2">{name}</span> and pays <span className="font-semibold text-ink-2 tnum">{amount}</span>.
      </p>
    </div>
  );
}

const first = (name: string | null | undefined, fallback = 'The courier') => name?.split(' ')[0] || fallback;

/* ── 1 · Dispatch ──────────────────────────────────────────────────── */

type Choice = { kind: 'RIDER' | 'PARTNER'; id: string };

export function DispatchSheet({
  branchId,
  order,
  discountable = false,
  onDiscounted,
  onClose,
  onDispatch,
}: {
  branchId: string;
  order: Order;
  discountable?: boolean;
  onDiscounted?: (order: Order) => void;
  onClose: () => void;
  /** `null` dispatches with no courier recorded — the ticket still moves. */
  onDispatch: (draft: DispatchDraft | null) => Promise<unknown>;
}) {
  const { pending, busy, run } = useCommand();
  const book = useAsync(() => fetchDispatchBook(branchId), [branchId]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [fee, setFee] = useState<Minor>(0);
  const [feeKey, setFeeKey] = useState(0);
  const [cash, setCash] = useState(true);
  const [discount, setDiscount] = useState<Minor>(order.discount);
  const [discOpen, setDiscOpen] = useState(order.discount > 0);
  // True while the fee is the one their terms give, so it can follow the total; typing a fee takes it over.
  const [feeAuto, setFeeAuto] = useState(true);
  const discountChanged = discountable && discount !== order.discount;
  const total = discountChanged ? discountedTotal(order, discount) : order.total;

  const data: DeliveryData = book.data ?? { partners: [], riders: [], assignments: [], settlements: [] };
  const riders = data.riders.filter((r) => r.isActive);
  const partners = data.partners.filter((p) => p.isActive);
  const rider = choice?.kind === 'RIDER' ? (riders.find((r) => r.id === choice.id) ?? null) : null;
  const partner = choice?.kind === 'PARTNER' ? (partners.find((p) => p.id === choice.id) ?? null) : null;
  const ridersPartner = rider?.partnerId ? (data.partners.find((p) => p.id === rider.partnerId) ?? null) : null;
  const carrier = partner ?? ridersPartner;
  const collects = carrier ? carrier.collectsCash : true;
  const cashDue = cash && collects ? order.total : 0;
  const currency = order.currency;
  const money = (m: Minor) => formatMoney(m, currency);
  const busyRuns = (kind: 'RIDER' | 'PARTNER', id: string) => data.assignments.filter((a) => a.status === 'ASSIGNED' && (kind === 'RIDER' ? a.riderId === id : a.partnerId === id)).length;

  const termsFee = (next: Choice, on: Minor) => {
    const r = next.kind === 'RIDER' ? riders.find((x) => x.id === next.id) : null;
    const p = next.kind === 'PARTNER' ? partners.find((x) => x.id === next.id) : null;
    const viaPartner = r?.partnerId ? data.partners.find((x) => x.id === r.partnerId) : null;
    return p ? partnerFee(p, on) : viaPartner ? partnerFee(viaPartner, on) : r ? riderFee(r) : 0;
  };
  const choose = (next: Choice) => {
    setChoice(next);
    setFee(termsFee(next, total));
    setFeeAuto(true);
    setFeeKey((k) => k + 1);
  };
  const changeDiscount = (next: Minor) => {
    setDiscount(next);
    if (!choice || !feeAuto) return;
    setFee(termsFee(choice, discountable && next !== order.discount ? discountedTotal(order, next) : order.total));
    setFeeKey((k) => k + 1);
  };

  // The discount is saved first, so the cash to collect (and a fee that follows the total) come from the server's own total.
  const submit = (draft: DispatchDraft | null) => {
    void run(
      'dispatch',
      async () => {
        let sent = order;
        if (discountChanged) {
          sent = await setDeliveryDiscount(order.id, discount);
          onDiscounted?.(sent);
        }
        if (draft) {
          await assignDelivery(branchId, sent, {
            ...draft,
            cashToCollect: draft.cashToCollect > 0 ? sent.total : 0,
            courierFee: feeAuto && choice ? termsFee(choice, sent.total) : draft.courierFee,
          });
        }
        await onDispatch(draft);
      },
      `${order.reference} out for delivery`,
    );
    onClose();
  };

  const nobody = book.data && riders.length === 0 && partners.length === 0;
  const courierName = rider?.name ?? partner?.name ?? '';
  const overDiscount = discount > order.subtotal;
  const who = first(courierName);

  return (
    <Frame
      label={`Dispatch ${order.reference}`}
      title={`Send out ${order.reference}`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Consequence>
            {!choice
              ? 'Pick a delivery person to continue.'
              : cashDue > 0
                ? `${who} will collect ${money(total)} from the customer. You pay ${who} ${money(fee)} for this delivery.`
                : `The customer has already paid, so ${who} collects nothing. You pay ${who} ${money(fee)} for this delivery.`}
          </Consequence>
          <button
            type="button"
            disabled={busy || !choice || overDiscount}
            className={PRIMARY}
            onClick={() => submit({ riderId: rider?.id ?? null, partnerId: partner?.id ?? null, courierFee: fee, cashToCollect: cashDue })}
          >
            {pending === 'dispatch' ? 'Sending…' : choice ? `Send out with ${who}` : 'Send out for delivery'}
          </button>
          <button type="button" disabled={busy || overDiscount} className="mx-auto h-8 rounded-full px-3 text-[13px] font-semibold text-ink-3 hover:text-ink disabled:opacity-40" onClick={() => submit(null)}>
            Send without choosing anyone
          </button>
        </>
      }
    >
      <Figure value={money(total)} task={`Choose who will deliver ${order.reference}.`}>
        Order total · {order.deliveryCustomerName || 'Guest'} · {order.deliveryAddress || 'No address on file'}
      </Figure>
      <MapLink order={order} />

      <Block title="Who will deliver it?">
        {book.loading && !book.data ? (
          <div className="grid gap-2" role="status" aria-label="Loading couriers">
            {[0, 1, 2].map((i) => (
              <div key={i} className="shimmer-bg animate-shimmer h-[60px] rounded-2xl" style={{ opacity: 1 - i * 0.2 }} />
            ))}
          </div>
        ) : nobody ? (
          <div className="grid justify-items-start gap-2 rounded-2xl bg-surface-2/60 p-4 ring-1 ring-hairline ring-inset">
            <p className="text-[14px] font-semibold">No riders or partners yet</p>
            <p className="text-[13px] leading-relaxed text-ink-3">Add the people who deliver for this branch and you can hand orders to them here, with their fee and the cash they collect tracked for you.</p>
            <Link to="/admin/delivery" className={cx(ADMIN_GHOST, 'mt-1 h-9 text-[13px]')}>
              Add a rider or partner
            </Link>
          </div>
        ) : (
          <fieldset className="grid gap-2">
            <legend className="sr-only">Who is taking it</legend>
            {partners.map((p) => (
              <CourierRow key={p.id} name={p.name} sub={`Partner · ${partnerTerms(p, money)}`} runs={busyRuns('PARTNER', p.id)} checked={choice?.kind === 'PARTNER' && choice.id === p.id} onPick={() => choose({ kind: 'PARTNER', id: p.id })} />
            ))}
            {riders.map((r) => (
              <CourierRow
                key={r.id}
                name={r.name}
                sub={`${r.partnerId ? `Rides for ${data.partners.find((p) => p.id === r.partnerId)?.name ?? 'a partner'}` : RIDER_KIND_LABEL[r.kind]} · ${riderTerms(r, money)}`}
                runs={busyRuns('RIDER', r.id)}
                checked={choice?.kind === 'RIDER' && choice.id === r.id}
                onPick={() => choose({ kind: 'RIDER', id: r.id })}
              />
            ))}
          </fieldset>
        )}
      </Block>

      <Expand open={!!choice}>
        <Block title={`Money for ${who}`}>
          {collects ? (
            <div className="grid gap-2">
              <span className="text-[13.5px] font-semibold text-ink-2">Does the customer pay when it arrives?</span>
              <Segmented
                fill
                label="Payment at the door"
                value={cash ? 'cash' : 'paid'}
                onChange={(v) => setCash(v === 'cash')}
                options={[
                  { value: 'cash', label: 'Yes, pays cash' },
                  { value: 'paid', label: 'No, already paid' },
                ]}
              />
            </div>
          ) : (
            <p className="text-[13px] leading-snug text-ink-3">{carrier?.name} does not collect cash from customers, so the customer must already have paid.</p>
          )}
          <Field label={`What you pay ${who} for this delivery`} hint={feeAuto ? 'Filled in from their usual rate. Change it if today is different.' : undefined}>
            <MoneyInput
              key={feeKey}
              value={fee}
              onChange={(next) => {
                setFee(next);
                setFeeAuto(false);
              }}
              currency={currency}
            />
          </Field>
          {!feeAuto && choice && (
            <button
              type="button"
              className="justify-self-start text-[13px] font-semibold text-flame-2 hover:underline"
              onClick={() => {
                setFee(termsFee(choice, total));
                setFeeAuto(true);
                setFeeKey((k) => k + 1);
              }}
            >
              Use their usual rate ({money(termsFee(choice, total))})
            </button>
          )}
          {discountable &&
            (discOpen ? (
              <DiscountPicker subtotal={order.subtotal} value={discount} onChange={changeDiscount} currency={currency} disabled={busy} />
            ) : (
              <button type="button" className="justify-self-start text-[13px] font-semibold text-flame-2 hover:underline" onClick={() => setDiscOpen(true)}>
                Give the customer a discount
              </button>
            ))}
        </Block>
      </Expand>
    </Frame>
  );
}

function CourierRow({ name, sub, runs, checked, onPick }: { name: string; sub: string; runs: number; checked: boolean; onPick: () => void }) {
  return (
    <label
      className={cx(
        'flex cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 ring-inset transition-[background-color,box-shadow,transform] duration-200 active:scale-[0.985]',
        checked ? 'bg-flame/10 ring-2 ring-flame-2/70' : 'bg-surface-2/50 ring-hairline hover:bg-surface-2',
      )}
    >
      <input type="radio" name="courier" checked={checked} onChange={onPick} className="peer sr-only" />
      <Monogram name={name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{name}</span>
        <span className="block truncate text-[12.5px] text-ink-3">{sub}</span>
      </span>
      {runs > 0 && <Chip tone="mint">{runs} out</Chip>}
      <span className={cx('grid size-6 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-200', checked ? 'scale-100 bg-flame-2 text-white' : 'scale-90 bg-surface-3 text-transparent')} aria-hidden>
        <Check size={13} />
      </span>
    </label>
  );
}

/* ── 2 · Delivered ─────────────────────────────────────────────────── */

type PayMode = 'single' | 'split' | 'partial';
interface SplitRow {
  key: number;
  methodId: string;
  text: string;
  amount: Minor;
}
const toMinor = (text: string): Minor => {
  const n = Number.parseFloat(text);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100)) : 0;
};

/** The same three ways to take payment as the payment sheet: Single, Split across methods, Partial / Credit. */
export function HandoverSheet({
  order,
  run: assignment,
  onClose,
  onDelivered,
}: {
  order: Order;
  run: DeliveryAssignment;
  onClose: () => void;
  onDelivered: () => Promise<unknown>;
}) {
  const { pending, busy, run } = useCommand();
  const due = assignment.cashToCollect;
  const [mode, setMode] = useState<PayMode>('single');
  const [tendered, setTendered] = useState('');
  const [methodId, setMethodId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [rows, setRows] = useState<SplitRow[]>([{ key: 1, methodId: '', text: '', amount: 0 }]);
  const [nextKey, setNextKey] = useState(2);
  const [paidNowText, setPaidNowText] = useState('');
  const [partialMethodId, setPartialMethodId] = useState('');
  const methods = useEnabledPaymentMethods();
  const accounts = useActiveMoneyAccounts().data ?? [];
  // Only a run that was to take payment at the door has one to record; one paid up front has nothing to pick.
  const list = due > 0 ? (methods.data ?? []) : [];
  const byId = (id: string) => list.find((m) => m.id === id) ?? null;
  const isCash = (id: string) => {
    const m = byId(id);
    return !m || flowOf(m.kind) === 'cash';
  };
  const currency = order.currency;
  const money = (m: Minor) => formatMoney(m, currency);
  const sym = symbolFor(currency);
  const canLater = !!order.customerId;
  const courier = assignment.riderName ?? assignment.partnerName ?? 'The courier';
  const who = first(courier);
  const customer = order.deliveryCustomerName || 'the customer';
  const tabs = list.length > 0;

  // Single: one method, the whole bill. Nothing is preselected: the cashier says how the customer paid.
  const picked = byId(methodId);
  const choosing = list.length > 0 && !picked;
  const viaRider = !picked || flowOf(picked.kind) === 'cash';
  const takesCash = due > 0 && !choosing && viaRider;
  // What the customer handed over. Left empty it means the exact amount; more than the bill is change they get back.
  const handedMinor = toMinor(tendered);
  const changeDue = handedMinor > 0 ? handedMinor - due : 0;
  const singleCash = viaRider ? (handedMinor > 0 ? Math.min(handedMinor, due) : due) : 0;
  const overridable = picked?.allowAccountOverride ?? false;
  const fits = picked ? accounts.filter((a) => (flowOf(picked.kind) === 'cash') === (a.type === 'CASH')) : [];
  const showAccounts = overridable && fits.length > 1;
  const activeAccount = accountId || picked?.accountId || '';
  const qrUrl = picked?.kind === 'STATIC_QR' ? (picked.qrImageUrl ?? null) : null;
  const quick = cashSuggestions(due);

  // Split: several methods, each with its own amount; whatever is left is paid later.
  const allocated = rows.reduce((n, r) => n + r.amount, 0);
  const splitRemaining = due - allocated;
  const splitRows = rows.filter((r) => r.amount > 0);
  const splitOk = splitRows.length > 0 && splitRows.every((r) => r.methodId) && splitRemaining >= 0 && (splitRemaining === 0 || canLater);

  // Partial / credit: part now through one method, the rest owed by the customer.
  const paidNow = toMinor(paidNowText);
  const partialRemaining = due - paidNow;
  const partialOk = canLater && paidNow < due && (paidNow === 0 || !!byId(partialMethodId));

  // One plan for all three: the cash the courier carries, the method it was in, and what went to the restaurant directly.
  const parts: { id: string; amount: Minor }[] = mode === 'split' ? splitRows.map((r) => ({ id: r.methodId, amount: r.amount })) : mode === 'partial' && paidNow > 0 ? [{ id: partialMethodId, amount: paidNow }] : [];
  const cashParts = parts.filter((x) => isCash(x.id));
  const direct = parts.filter((x) => !isCash(x.id)).map((x) => ({ paymentMethodConfigId: x.id, amount: x.amount }));
  const cashMinor = mode === 'single' ? singleCash : Math.min(cashParts.reduce((n, x) => n + x.amount, 0), due);
  const remainder = mode === 'single' ? 0 : mode === 'split' ? Math.max(splitRemaining, 0) : Math.max(partialRemaining, 0);
  const valid = mode === 'single' ? !choosing : mode === 'split' ? splitOk : partialOk;

  const submit = () => {
    void run(
      'deliver',
      async () => {
        if (mode === 'single') await completeDelivery(order.id, singleCash, picked?.id, overridable && accountId ? accountId : undefined);
        else await completeDelivery(order.id, cashMinor, cashParts[0]?.id, undefined, direct);
        await onDelivered();
      },
      `${order.reference} delivered`,
    );
    onClose();
  };

  const tile = (on: boolean) =>
    cx(
      'flex items-center gap-2.5 rounded-2xl px-3.5 py-3 text-left text-[13.5px] font-semibold ring-1 ring-inset transition-[background-color,box-shadow,transform] duration-150 active:scale-[0.98] disabled:opacity-40',
      on ? 'bg-ink text-bg ring-ink' : 'bg-surface-2 text-ink ring-hairline hover:bg-surface-3 hover:ring-hairline-strong',
    );
  const pill = (on: boolean) =>
    cx('rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ring-inset transition-colors', on ? 'bg-ink text-bg ring-ink' : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink');
  const chip = 'rounded-lg bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink-2 ring-1 ring-hairline hover:text-ink';
  const tab = (on: boolean) => cx('inline-flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition-colors', on ? 'bg-surface text-ink shadow-xs ring-1 ring-hairline' : 'text-ink-3 hover:text-ink');
  const amountBox = 'w-full rounded-xl bg-surface-2 py-2.5 pr-3 pl-8.5 text-[14px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60';

  const methodTiles = (value: string, onPick: (id: string) => void) => (
    <div role="group" aria-label="Paid by" className="grid grid-cols-2 gap-2">
      {list.map((m) => {
        const on = value === m.id;
        const accent = m.kind === 'CASH' ? 'text-mint-ink' : m.kind === 'DYNAMIC_QR' || m.kind === 'STATIC_QR' ? 'text-pass' : 'text-gold-ink';
        return (
          <button key={m.id} type="button" disabled={busy} aria-pressed={on} onClick={() => onPick(m.id)} className={tile(on)}>
            <span className={cx('shrink-0', on ? 'text-bg' : accent)}>
              <MethodKindIcon kind={m.kind} size={17} />
            </span>
            <span className="min-w-0 flex-1 truncate">{m.name}</span>
            {on && <Check size={14} className="shrink-0" />}
          </button>
        );
      })}
    </div>
  );

  const consequence = !valid
    ? mode === 'single'
      ? 'Choose how the customer paid to continue.'
      : mode === 'split'
        ? splitRemaining < 0
          ? `The payments are ${money(-splitRemaining)} more than the bill.`
          : splitRemaining > 0 && !canLater
            ? `${money(splitRemaining)} is not covered, and this order has no customer saved to owe it.`
            : 'Add at least one payment to continue.'
        : !canLater
          ? 'Partial payment needs a customer saved on the order.'
          : paidNow >= due
            ? 'That is the whole bill. Use Single instead.'
            : 'Choose how the first part was paid.'
    : due === 0
      ? `The customer paid earlier, so ${who} has no money to bring back.`
      : remainder > 0
        ? `${money(remainder)} is saved as money ${customer} still owes.${cashMinor > 0 ? ` ${who} brings back ${money(cashMinor)}.` : ''}`
        : cashMinor > 0
          ? `${who} is carrying ${money(cashMinor)} and will bring it back to you.`
          : `That payment reached the restaurant directly, so ${who} has no money to bring back.`;

  return (
    <Frame
      label={`Delivered ${order.reference}`}
      title={`Mark ${order.reference} delivered`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Consequence tone={valid ? 'plain' : 'warn'}>{consequence}</Consequence>
          <button type="button" disabled={busy || !valid} className={PRIMARY} onClick={submit}>
            {pending === 'deliver' ? 'Saving…' : 'Mark as delivered'}
          </button>
        </>
      }
    >
      <Figure value={money(due)} task={`${order.reference} reached the customer. Tell us how they paid.`}>
        {due > 0 ? `${order.deliveryCustomerName || 'The customer'} had to pay this when it arrived.` : `${order.deliveryCustomerName || 'The customer'} already paid, so nothing is due.`}
      </Figure>

      {due > 0 && (
        <Block title="Payment">
          {tabs && (
            <div role="tablist" aria-label="Settlement type" className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1 ring-1 ring-hairline ring-inset">
              <button type="button" role="tab" aria-selected={mode === 'single'} disabled={busy} onClick={() => setMode('single')} className={tab(mode === 'single')}>
                <Wallet size={14} />
                <span>Single</span>
              </button>
              <button type="button" role="tab" aria-selected={mode === 'split'} disabled={busy} onClick={() => setMode('split')} className={tab(mode === 'split')}>
                <Layers size={14} />
                <span>Split</span>
              </button>
              <button type="button" role="tab" aria-selected={mode === 'partial'} disabled={busy} onClick={() => setMode('partial')} className={tab(mode === 'partial')}>
                <CalendarDays size={14} />
                <span>Partial / Credit</span>
              </button>
            </div>
          )}

          {mode === 'single' && (
            <>
              {list.length > 0 && (
                <div>
                  <p className="mb-2.5 text-[12.5px] font-semibold text-ink-3">Payment method</p>
                  {methodTiles(methodId, (id) => {
                    setMethodId(id);
                    setAccountId('');
                  })}
                </div>
              )}

              {showAccounts && picked && (
                <div>
                  <p className="mb-2 text-[12.5px] font-semibold text-ink-3">Deposit into account</p>
                  <div className="flex flex-wrap gap-1.5">
                    {fits.map((a) => (
                      <button key={a.id} type="button" disabled={busy} aria-pressed={activeAccount === a.id} onClick={() => setAccountId(a.id)} className={pill(activeAccount === a.id)}>
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {qrUrl && picked && (
                <div className="flex flex-col items-center rounded-2xl bg-surface-2 p-4 text-center ring-1 ring-hairline ring-inset">
                  <img src={qrUrl} alt={`${picked.name} QR`} className="size-44 rounded-xl bg-white object-contain p-2.5" />
                  <p className="mt-2.5 text-[12.5px] text-ink-3">
                    Customer scans <span className="font-semibold text-ink-2">{picked.name}</span>, then mark it delivered below.
                  </p>
                </div>
              )}

              {picked && !viaRider && !qrUrl && <p className="rounded-2xl bg-surface-2 p-4 text-[14px] leading-snug text-ink-3 ring-1 ring-hairline ring-inset">Paid by {picked.name}. The money went to the restaurant, so there is no cash to count.</p>}

              {takesCash && (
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
                      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] font-semibold text-ink-3">{sym}</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={tendered}
                        placeholder={(due / 100).toFixed(2)}
                        disabled={busy}
                        onChange={(e) => setTendered(e.target.value.replace(/[^0-9.]/g, ''))}
                        className="w-full rounded-xl bg-surface py-2 pr-3 pl-8 text-right text-[14px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60"
                      />
                    </label>
                    {tendered && (
                      <button type="button" onClick={() => setTendered('')} className="rounded-xl bg-surface px-2.5 py-2 text-[12px] font-semibold text-ink-3 ring-1 ring-hairline hover:text-ink">
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setTendered((due / 100).toFixed(2))} className={chip}>
                      Exact
                    </button>
                    {quick.map((amt) => (
                      <button key={amt} type="button" onClick={() => setTendered((amt / 100).toFixed(0))} className={cx(chip, 'tnum')}>
                        {money(amt)}
                      </button>
                    ))}
                  </div>
                  {handedMinor > 0 && (
                    <div className="mt-3 flex items-baseline justify-between border-t border-hairline pt-2.5 text-[13px]">
                      <span className="font-medium text-ink-3">{changeDue >= 0 ? `Change ${who} returns` : 'Short by'}</span>
                      <span className={cx('text-[16px] font-bold tnum', changeDue >= 0 ? 'text-mint-ink' : 'text-berry-ink')}>{money(Math.abs(changeDue))}</span>
                    </div>
                  )}
                  {changeDue < 0 && <p className="mt-2 text-[12.5px] leading-snug text-ink-3">We will save {money(singleCash)} as received.</p>}
                </div>
              )}
            </>
          )}

          {mode === 'split' && (
            <div className="space-y-3">
              {rows.map((row, idx) => (
                <div key={row.key} className="flex animate-rise items-center gap-2 rounded-2xl bg-surface-2 p-3 ring-1 ring-hairline ring-inset">
                  <Select
                    aria-label={`Payment method ${idx + 1}`}
                    disabled={busy}
                    value={row.methodId}
                    onChange={(next) => setRows((all) => all.map((r) => (r.key === row.key ? { ...r, methodId: next } : r)))}
                    options={[{ value: '', label: 'Choose method' }, ...list.map((m) => ({ value: m.id, label: m.name }))]}
                    className="min-w-0 flex-1"
                  />
                  <label className="relative w-28 shrink-0">
                    <span className="sr-only">Amount for payment {idx + 1}</span>
                    <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12px] font-semibold text-ink-3">{sym}</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={row.text}
                      placeholder="0.00"
                      disabled={busy}
                      onChange={(e) => {
                        const text = e.target.value.replace(/[^0-9.]/g, '');
                        setRows((all) => all.map((r) => (r.key === row.key ? { ...r, text, amount: toMinor(text) } : r)));
                      }}
                      onBlur={() => setRows((all) => all.map((r) => (r.key === row.key ? { ...r, text: r.amount > 0 ? (r.amount / 100).toFixed(2) : '' } : r)))}
                      className="w-full rounded-xl bg-surface py-2 pr-2.5 pl-6.5 text-right text-[13.5px] font-bold tnum text-ink ring-1 ring-hairline ring-inset outline-none focus:ring-flame/60"
                    />
                  </label>
                  {splitRemaining > 0 && (
                    <button type="button" disabled={busy} onClick={() => setRows((all) => all.map((r) => (r.key === row.key ? { ...r, amount: r.amount + splitRemaining, text: ((r.amount + splitRemaining) / 100).toFixed(2) } : r)))} className="shrink-0 rounded-xl bg-surface px-2.5 py-2 text-[11.5px] font-semibold text-flame-2 ring-1 ring-hairline hover:bg-surface-3">
                      Fill
                    </button>
                  )}
                  {rows.length > 1 && (
                    <button type="button" disabled={busy} aria-label={`Remove payment ${idx + 1}`} onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))} className="grid size-8 shrink-0 place-items-center rounded-xl bg-surface text-ink-3 ring-1 ring-hairline hover:text-ink">
                      <X size={13} />
                    </button>
                  )}
                </div>
              ))}
              {rows.length < 10 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRows((all) => [...all, { key: nextKey, methodId: '', text: '', amount: 0 }]);
                    setNextKey(nextKey + 1);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-hairline-strong py-2.5 text-[12.5px] font-semibold text-ink-3 hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                >
                  <Plus size={14} /> Add another method
                </button>
              )}
              <dl className="space-y-1.5 rounded-2xl bg-surface-2 px-3.5 py-3 text-[13px] ring-1 ring-hairline ring-inset">
                <div className="flex items-baseline justify-between">
                  <dt className="text-ink-3">Allocated</dt>
                  <dd className="font-bold tnum text-ink">{money(allocated)}</dd>
                </div>
                <div className="flex items-baseline justify-between">
                  <dt className="text-ink-3">{splitRemaining < 0 ? 'Over by' : canLater ? 'Left to pay later' : 'Remaining'}</dt>
                  <dd className={cx('font-bold tnum', splitRemaining === 0 ? 'text-mint-ink' : splitRemaining < 0 ? 'text-berry-ink' : 'text-flame-2')}>{money(Math.abs(splitRemaining))}</dd>
                </div>
              </dl>
              <p className="text-[12.5px] leading-snug text-ink-3">Cash goes to {who} to carry back. Other methods are recorded as paid to the restaurant. Anything left is saved as money {customer} still owes.</p>
            </div>
          )}

          {mode === 'partial' && (
            <div className="space-y-4">
              {!canLater ? (
                <div className="rounded-2xl bg-surface-2 p-4 text-center ring-1 ring-hairline ring-inset">
                  <p className="text-[14px] font-semibold text-ink">Customer required for credit</p>
                  <p className="mt-1 text-[12.5px] text-ink-3">Save a customer on this order so what they owe is tracked under their name.</p>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[13px] ring-1 ring-hairline ring-inset">
                    <span className="block text-[11.5px] font-medium text-ink-3">Crediting to</span>
                    <span className="block truncate font-semibold text-ink">{order.deliveryCustomerName || 'Customer'}</span>
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-ink-3" htmlFor="paid-now">
                      Paid now (leave blank to credit the full amount)
                    </label>
                    <div className="relative mt-1.5">
                      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[13px] font-semibold text-ink-3">{sym}</span>
                      <input id="paid-now" type="text" inputMode="decimal" value={paidNowText} placeholder="0.00" disabled={busy} onChange={(e) => setPaidNowText(e.target.value.replace(/[^0-9.]/g, ''))} className={amountBox} />
                    </div>
                    {due > 1 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {[25, 50, 75].map((pct) => {
                          const amt = Math.min(Math.round((due * pct) / 100), due - 1);
                          const active = paidNow === amt && amt > 0;
                          return (
                            <button key={pct} type="button" disabled={busy} onClick={() => setPaidNowText((amt / 100).toFixed(2))} className={cx('rounded-lg px-2.5 py-1 text-[12px] font-semibold tnum ring-1 ring-inset transition-colors', active ? 'bg-ink text-bg ring-ink' : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink')}>
                              {pct}% ({money(amt)})
                            </button>
                          );
                        })}
                        {paidNow > 0 && (
                          <button type="button" disabled={busy} onClick={() => setPaidNowText('')} className="rounded-lg bg-surface-2 px-2.5 py-1 text-[12px] font-semibold text-ink-3 ring-1 ring-hairline hover:text-ink">
                            All credit
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <Expand open={paidNow > 0}>
                    <div>
                      <p className="mb-2 text-[12.5px] font-semibold text-ink-3">Paid now via</p>
                      {methodTiles(partialMethodId, setPartialMethodId)}
                    </div>
                  </Expand>
                  <dl className="space-y-1.5 rounded-2xl bg-surface-2 px-3.5 py-3 text-[13px] ring-1 ring-hairline ring-inset">
                    <div className="flex items-baseline justify-between">
                      <dt className="text-ink-3">Paid now</dt>
                      <dd className="font-bold tnum text-ink">{money(Math.min(paidNow, due))}</dd>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <dt className="text-ink-3">{customer} still owes</dt>
                      <dd className="font-bold tnum text-flame-2">{money(Math.max(partialRemaining, 0))}</dd>
                    </div>
                  </dl>
                </>
              )}
            </div>
          )}
        </Block>
      )}
    </Frame>
  );
}

/* ── 3 · Settle ────────────────────────────────────────────────────── */

interface PayLine {
  key: number;
  method: string;
  amount: Minor;
}
const PLAIN_CASH = '__cash';

export function SettleOrderSheet({
  order,
  run,
  canPayFee,
  onClose,
  onSettle,
}: {
  order: Order;
  /** The courier's delivered run, or null if the order went out with nobody recorded. */
  run: DeliveryAssignment | null;
  canPayFee: boolean;
  onClose: () => void;
  onSettle: (input: SettleOrderInput) => Promise<unknown>;
}) {
  const { pending, busy, run: command } = useCommand();
  const fee = run?.courierFee ?? 0;
  const cash = run?.cashCollected ?? 0;
  const methods = usePaymentMethods();
  const enabled = useEnabledPaymentMethods();
  // What the customer paid with, as picked when the run was marked delivered. A card or QR payment never went through the rider.
  const chosen = methods.data?.find((m) => m.id === run?.paymentMethodConfigId) ?? null;
  const viaRider = !chosen || flowOf(chosen.kind) === 'cash';
  const paidUpFront = run !== null && run.cashToCollect === 0;
  const settled = run !== null && (paidUpFront || (chosen !== null && !viaRider));
  const currency = order.currency;
  const money = (m: Minor) => formatMoney(m, currency);
  const courier = run ? (run.riderName ?? run.partnerName ?? 'the courier') : null;
  const who = first(courier, 'They');
  // Live, the cashier can add what came in besides the courier's cash; the offline demo keeps its one-step settle.
  const rich = IS_LIVE_API && !settled;

  const courierCash = run && viaRider && !paidUpFront ? Math.min(cash, order.total) : 0;
  const cashMethod = (enabled.data ?? []).find((m) => flowOf(m.kind) === 'cash');
  const methodOptions = [...(cashMethod ? [] : [{ value: PLAIN_CASH, label: 'Cash' }]), ...(enabled.data ?? []).map((m) => ({ value: m.id, label: m.name }))];
  const cashValue = cashMethod?.id ?? PLAIN_CASH;
  // With no courier the cashier says how it was paid; the starting point is all of it in cash.
  // What the customer already paid at the door (set on the Delivered step) is a fact: shown, never editable. Only payments added here are.
  const atDoor = rich ? (run?.splitTenders ?? []) : [];
  const atDoorTotal = atDoor.reduce((sum, t) => sum + t.amount, 0);
  const [lines, setLines] = useState<PayLine[]>(() => (rich && !run ? [{ key: 1, method: cashValue, amount: order.total }] : []));
  const [nextKey, setNextKey] = useState(2);
  const listed = lines.reduce((sum, l) => sum + l.amount, 0);
  const unpaid = Math.max(order.total - courierCash - atDoorTotal - listed, 0);
  const paidSoFar = order.total - unpaid;
  const over = courierCash + atDoorTotal + listed > order.total;
  const noCustomer = rich && unpaid > 0 && !order.customerId;
  const emptyLine = lines.some((l) => l.amount <= 0);
  const qrLine = lines.map((l) => enabled.data?.find((m) => m.id === l.method)).find((m) => m?.kind === 'STATIC_QR' && m.qrImageUrl);

  const [handed, setHanded] = useState<Minor>(cash);
  const [handedKey, setHandedKey] = useState(0);
  const keeping = Math.max(cash - handed, 0);
  const [payFee, setPayFee] = useState(false);
  const accounts = useActiveMoneyAccounts().data ?? [];
  const [feeAccountId, setFeeAccountId] = useState('');
  // The account the fee comes out of: the one picked, else the default cash account, else the first one set up.
  const feeAccount = accounts.find((a) => a.id === feeAccountId) ?? accounts.find((a) => a.isDefault && a.type === 'CASH') ?? accounts.find((a) => a.type === 'CASH') ?? accounts[0] ?? null;
  const feeMethod: 'CASH' | 'BANK' = feeAccount && feeAccount.type !== 'CASH' ? 'BANK' : 'CASH';
  const [billOpen, setBillOpen] = useState(false);
  const [done, setDone] = useState(false);

  const setLine = (key: number, patch: Partial<PayLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () => {
    setLines((all) => [...all, { key: nextKey, method: cashValue === PLAIN_CASH && enabled.data?.[0] ? enabled.data[0].id : cashValue, amount: unpaid }]);
    setNextKey(nextKey + 1);
  };

  const hasCourierBlock = !!run && (cash > 0 || fee > 0);
  const payBlocked = rich && (over || noCustomer || emptyLine);
  const onCredit = rich && unpaid > 0 && !noCustomer;
  const paying = payFee && fee > 0;
  const customer = order.deliveryCustomerName || 'the customer';

  const submit = async () => {
    const ok = await command(
      'settle',
      () =>
        onSettle({
          payFee: paying,
          feeMethod,
          payFromAccountId: payFee && feeAccount ? feeAccount.id : undefined,
          tenders:
            rich && (atDoor.length > 0 || lines.length > 0)
              ? [
                  ...atDoor.map((t) => (t.paymentMethodConfigId ? { paymentMethodConfigId: t.paymentMethodConfigId, amount: t.amount } : { method: t.method ?? ('CASH' as const), amount: t.amount })),
                  ...lines.map((l) => (l.method === PLAIN_CASH ? { method: 'CASH' as const, amount: l.amount } : { paymentMethodConfigId: l.method, amount: l.amount })),
                ]
              : undefined,
          cashHandedOver: rich && cash > 0 && handed < cash ? handed : undefined,
        }),
      `${order.reference} settled`,
    );
    if (ok) setDone(true);
  };

  if (done) {
    return (
      <Frame
        label={`${order.reference} finished`}
        title={`${order.reference} finished`}
        onClose={onClose}
        footer={
          <button type="button" className={PRIMARY} onClick={onClose} autoFocus>
            Done
          </button>
        }
      >
        <div className="grid justify-items-center gap-3 pt-8 text-center">
          <span className="grid size-16 animate-pop place-items-center rounded-full bg-mint/15 text-mint-ink ring-1 ring-mint/30 ring-inset">
            <Check size={28} />
          </span>
          <h3 className={cx(DISPLAY, 'animate-rise text-[28px] leading-tight')}>Order finished</h3>
          <p className="text-[14px] text-ink-3">{order.reference} is closed. Here is what was recorded.</p>
        </div>
        <dl className="animate-rise divide-y divide-hairline border-y border-dashed border-hairline-strong [animation-delay:120ms]">
          <Line k="Received from customer" v={money(order.total - (rich ? unpaid : 0))} strong />
          {onCredit && <Line k={`${customer} still owes`} v={money(unpaid)} />}
          {run && cash > 0 && <Line k={`Cash ${who} handed to you`} v={money(rich ? handed : cash)} />}
          {fee > 0 && <Line k={`Delivery pay for ${who}`} v={paying ? `${money(fee)} paid now` : `${money(fee)} to pay later`} />}
        </dl>
      </Frame>
    );
  }

  return (
    <Frame
      label={`Settle ${order.reference}`}
      title={`Finish ${order.reference}`}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <Consequence tone={payBlocked ? 'warn' : unpaid > 0 ? 'warn' : 'good'}>
            {over
              ? 'The payments add up to more than the bill. Lower one of them.'
              : noCustomer
                ? `${money(unpaid)} is still unpaid, and this order has no customer saved, so it has to be paid now.`
                : onCredit
                  ? `${money(unpaid)} is not paid yet. It will be saved as money ${customer} still owes.`
                  : 'Everything is paid. Finishing closes this order.'}
          </Consequence>
          <button type="button" disabled={busy || payBlocked} className={PRIMARY} onClick={() => void submit()}>
            {pending === 'settle' ? 'Finishing…' : onCredit ? `Finish · ${money(unpaid)} still owed` : 'Finish order'}
          </button>
        </>
      }
    >
      <Figure value={money(order.total)} task={`${order.reference} is delivered. Check the money, then finish.`}>
        Bill total · {order.deliveryCustomerName || 'Guest'}
        {order.deliveryPhone ? ` · ${order.deliveryPhone}` : ''} · {order.deliveryAddress || 'No address on file'}
      </Figure>

      <div className="-mt-3 grid gap-2">
        <button type="button" aria-expanded={billOpen} onClick={() => setBillOpen(!billOpen)} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2/50 px-4 py-3 text-left text-[14px] ring-1 ring-hairline ring-inset transition-colors hover:bg-surface-2">
          <span className="font-semibold">
            {order.items.reduce((n, i) => n + i.quantity, 0)} items
            <span className="font-normal text-ink-3"> · see the bill</span>
          </span>
          <ChevronLeft size={16} className={cx('text-ink-3 transition-transform duration-200', billOpen ? 'rotate-90' : '-rotate-90')} />
        </button>
        <Expand open={billOpen}>
          <ul className="divide-y divide-hairline">
            {order.items.map((i) => (
              <li key={i.id} className="flex items-baseline justify-between gap-3 py-2 text-[14px]">
                <span className="min-w-0 truncate">
                  <span className="tnum text-ink-3">{i.quantity} × </span>
                  {i.dishNameSnapshot}
                </span>
                <span className="tnum text-ink-2">{money(i.unitPrice * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className="divide-y divide-hairline border-t border-hairline">
            {order.discount > 0 && <Line k="Discount" v={`− ${money(order.discount)}`} />}
            {order.deliveryFee > 0 && <Line k="Delivery" v={money(order.deliveryFee)} />}
            <Line k="Total" v={money(order.total)} strong />
          </dl>
          <MapLink order={order} />
        </Expand>
      </div>

      <Block title="Did the customer pay?" aside={rich ? <span className="text-[13px] text-ink-3 tnum">{unpaid > 0 ? `${money(unpaid)} still to pay` : 'All paid'}</span> : undefined}>
        {!rich ? (
          <div className="flex items-center gap-3 rounded-2xl bg-mint/10 px-4 py-3.5 text-[14px] ring-1 ring-mint/25 ring-inset">
            <span className="grid size-7 place-items-center rounded-full bg-mint/20 text-mint-ink">
              <Check size={14} />
            </span>
            <span>{paidUpFront ? 'Yes, the customer paid before delivery.' : chosen ? `Yes, paid by ${chosen.name}. The money went to the restaurant.` : `Yes, ${who} collected the cash.`}</span>
          </div>
        ) : (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label="Paid so far" aria-valuemin={0} aria-valuemax={order.total} aria-valuenow={Math.min(paidSoFar, order.total)}>
              <div className={cx('h-full rounded-full transition-[width,background-color] duration-500 ease-out-quart', over ? 'bg-berry' : unpaid === 0 ? 'bg-mint' : 'bg-flame-2')} style={{ width: `${order.total > 0 ? Math.min(100, (paidSoFar / order.total) * 100) : 0}%` }} />
            </div>
            {(courierCash > 0 || atDoor.length > 0) && (
              <div className="grid gap-2 rounded-2xl bg-mint/8 p-3 ring-1 ring-mint/20 ring-inset">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-mint-ink">
                  <Check size={14} />
                  Already paid at the door
                </p>
                <ul className="divide-y divide-hairline text-[14px]">
                  {courierCash > 0 && (
                    <li className="flex items-baseline justify-between gap-3 py-2">
                      <span className="text-ink-2">
                        Cash <span className="text-ink-3">· collected by {who}</span>
                      </span>
                      <span className="font-semibold tnum">{money(courierCash)}</span>
                    </li>
                  )}
                  {atDoor.map((t, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-3 py-2">
                      <span className="text-ink-2">
                        {methods.data?.find((m) => m.id === t.paymentMethodConfigId)?.name ?? 'Cash'} <span className="text-ink-3">· paid to the restaurant</span>
                      </span>
                      <span className="font-semibold tnum">{money(t.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(unpaid > 0 || lines.length > 0) && <p className="text-[13px] font-semibold text-ink-2">{courierCash > 0 || atDoor.length > 0 ? 'Paying the rest now' : 'Payments'}</p>}
            <ul className="grid gap-2">
              {lines.map((l) => (
                <li key={l.key} className="grid animate-rise grid-cols-[minmax(0,1fr)_9rem_auto] items-center gap-2">
                  <Select aria-label="Payment method" value={l.method} onChange={(m) => setLine(l.key, { method: m })} options={methodOptions} />
                  <MoneyInput value={l.amount || ''} onChange={(n) => setLine(l.key, { amount: n })} currency={currency} />
                  <button type="button" aria-label="Remove payment" className="grid size-9 place-items-center rounded-full text-ink-4 transition-[background-color,color] hover:bg-surface-2 hover:text-ink" onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
                    <X size={15} />
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={addLine} disabled={unpaid === 0} className="inline-flex h-9 items-center gap-1.5 justify-self-start rounded-full px-3 text-[13.5px] font-semibold text-flame-2 transition-colors hover:bg-surface-2 disabled:opacity-40">
              + Add another payment
            </button>
            {qrLine?.qrImageUrl && <StaticQr url={qrLine.qrImageUrl} name={qrLine.name} amount={money(lines.find((l) => l.method === qrLine.id)?.amount ?? unpaid)} />}
            {onCredit && (
              <div className="flex animate-rise items-center justify-between gap-3 rounded-2xl bg-gold/12 px-4 py-3 text-[14px] ring-1 ring-gold/25 ring-inset">
                <span className="text-gold-ink">Pay later: {customer} still owes</span>
                <span className="font-semibold text-gold-ink tnum">{money(unpaid)}</span>
              </div>
            )}
          </>
        )}
      </Block>

      {hasCourierBlock && run && courier && (
        <Block title={`Cash and pay for ${who}`} aside={run.riderName && run.partnerName ? <span className="text-[12.5px] text-ink-4">via {run.partnerName}</span> : undefined}>
          <div className="flex items-center gap-2.5">
            <Monogram name={courier} size="sm" />
            <span className="text-[15px] font-semibold">{courier}</span>
          </div>

          {cash > 0 && (
            <div className="grid gap-2">
              <span className="text-[13.5px] font-semibold text-ink-2">
                How much cash is {who} handing to you now? <span className="font-normal text-ink-3">({who} collected {money(cash)})</span>
              </span>
              {rich ? (
                <>
                  <MoneyInput key={handedKey} value={handed || ''} onChange={(n) => setHanded(Math.min(n, cash))} currency={currency} />
                  {handed !== cash && (
                    <button
                      type="button"
                      className={cx(CHIP, 'justify-self-start')}
                      onClick={() => {
                        setHanded(cash);
                        setHandedKey((k) => k + 1);
                      }}
                    >
                      All of it ({money(cash)})
                    </button>
                  )}
                </>
              ) : (
                <span className="text-[17px] font-semibold tnum">{money(cash)}</span>
              )}
              {keeping > 0 && <p className="text-[12.5px] leading-snug text-gold-ink">{who} is still carrying {money(keeping)}. We will keep a note so you can collect it later.</p>}
            </div>
          )}

          {fee > 0 && (
            <div className="grid gap-3">
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="text-ink-2">Delivery pay for {who}</span>
                <span className="font-semibold tnum">{money(fee)}</span>
              </div>
              {canPayFee ? (
                <>
                  <Segmented
                    fill
                    label="Fee"
                    value={payFee ? 'now' : 'owed'}
                    onChange={(v) => setPayFee(v === 'now')}
                    options={[
                      { value: 'owed', label: 'Pay later' },
                      { value: 'now', label: `Pay ${who} now` },
                    ]}
                  />
                  <Expand open={payFee}>
                    {accounts.length > 0 ? (
                      <fieldset className="grid gap-2">
                        <legend className="mb-1 text-[13.5px] font-semibold text-ink-2">Pay {who} from which account?</legend>
                        {accounts.map((a) => {
                          const on = feeAccount?.id === a.id;
                          return (
                            <label key={a.id} className={cx('flex cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 ring-inset transition-[background-color,box-shadow] duration-200', on ? 'bg-flame/10 ring-2 ring-flame-2/70' : 'bg-surface-2/50 ring-hairline hover:bg-surface-2')}>
                              <input type="radio" name="fee-account" checked={on} onChange={() => setFeeAccountId(a.id)} className="sr-only" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[14.5px] font-semibold">{a.name}</span>
                                <span className="block text-[12.5px] text-ink-3">{a.type === 'CASH' ? 'Cash' : a.type === 'BANK' ? 'Bank' : 'Wallet'}</span>
                              </span>
                              <span className={cx('grid size-6 shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-200', on ? 'scale-100 bg-flame-2 text-white' : 'scale-90 bg-surface-3 text-transparent')} aria-hidden>
                                <Check size={13} />
                              </span>
                            </label>
                          );
                        })}
                      </fieldset>
                    ) : (
                      <p className="text-[12.5px] leading-snug text-ink-3">No money accounts are set up yet, so this is paid from the cash drawer.</p>
                    )}
                  </Expand>
                </>
              ) : (
                <p className="text-[12.5px] leading-snug text-ink-3">To be paid later. A manager can pay it from {who}&apos;s page.</p>
              )}
            </div>
          )}
        </Block>
      )}
    </Frame>
  );
}
