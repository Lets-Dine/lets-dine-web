import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IS_LIVE_API } from '../../api/http';
import { addItemsToOrder, addItemsToTable, fetchOrder, listAudit, listPayments, listTables, moveOrderItem, reprintKitchenTickets } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import { STATUS_LABEL, billableItems, canChangeCustomer, focusMap, unpaidTotal } from '../../domain/orderStatus';
import type { AuditEntry, Order, OrderItem, OrderStatus, Payment } from '../../domain/types';
import type { DeliveryAssignment } from '../../domain/delivery';
import { ChevronDown, ChevronLeft, Contact, Plus, Printer, RupeeCoin, X } from '../../components/icons';
import { QuantityStepper } from '../../components/Bits';
import { DishOptionsDialog } from '../../components/admin/DishOptionsDialog';
import { DishTilePicker, LineNote, useTicketDraft } from '../../components/admin/DishTilePicker';
import { MapLink } from '../../components/admin/MapLink';
import { CourierTag } from '../../components/admin/delivery';
import { TORN_ENDS } from '../../components/admin/docket';
import { ADMIN_GHOST, ADMIN_PRIMARY, Loading, Segmented, Select, useCommand } from '../../components/admin/kit';
import { DISCOUNTABLE, DeliveryDiscount } from '../../components/admin/DeliveryDiscount';
import { FocusRibbon, ItemRow, useBilledQuantities } from '../../components/admin/OrderLines';
import { OrderRounds, Perforation, Slip } from '../../components/admin/OrderRounds';
import { useOrderMoves } from '../../components/admin/OrderMoves';
import { stagesFor, stamp } from '../../components/admin/OrderSheet';
import { printOrderSlip } from '../../components/admin/orderSlip';
import { printReceipt } from '../../components/admin/receipt';
import { PayOrderHost } from '../../components/admin/PayOrderHost';
import { useCanPayTableOrder } from '../../components/admin/TablePaySheet';
import { usePayingOrder } from '../../components/admin/usePayingOrder';
import { DISPLAY, cx } from '../../components/ui';
import { relativeTime } from '../../components/time';
import { useAuth, useStaff } from '../../state/AuthContext';
import { OrderCustomer } from '../../components/admin/OrderCustomer';
import { useToast } from '../../state/ToastContext';
import { useAsync } from '../../state/useAsync';
import { useNow } from '../../state/useNow';
import { usePaymentMethods } from '../../state/queries';
import { flowOf } from '../../api/moneyAccounts';
import { useDashboard } from './AdminLayout';

/**
 * One order as a page of its own, laid out the way the kitchen holds it: a command strip that says once where the
 * order stands and what it is waiting on, its KOT/BOT slips clipped to a rail (each dish worked on its own slip), and
 * the bill as one till roll beside them. Dishes live only on the slips; money lives only on the roll.
 */
export function OrderDetail() {
  const { orderId = '' } = useParams();
  const staff = useStaff();
  const { orders, applyOrder, reloadOrders } = useDashboard();
  const fetched = useAsync(() => fetchOrder(staff, orderId), [staff, orderId]);
  // Open orders live in the dashboard (pushed updates land there); a finished one only comes from the fetch.
  const [local, setLocal] = useState<Order | null>(null);
  const current = orders.find((o) => o.id === orderId) ?? (local?.id === orderId ? local : null) ?? fetched.data;
  // Only the by-id read carries the tickets, so lay them over whichever copy is showing.
  const order = current && fetched.data?.id === current.id && fetched.data.tickets ? { ...current, tickets: fetched.data.tickets } : current;
  // The slips only come with the by-id read, so read again whenever the order moves (accepted, a dish added, a status pushed).
  const { reload } = fetched;
  useEffect(() => {
    if (current?.updatedAt) reload();
  }, [current?.updatedAt, reload]);

  if (!order) {
    if (fetched.loading) return <Loading label="Reading the order…" />;
    return (
      <div className="animate-rise rounded-3xl bg-surface px-6 py-14 text-center ring-1 ring-hairline ring-inset">
        <h1 className={cx(DISPLAY, 'text-[24px]')}>Order not found</h1>
        <p className="mx-auto mt-3 max-w-[44ch] text-[14.5px] text-ink-3">It may belong to another branch, or the link is out of date.</p>
        <Link to="/admin/orders" className={cx(ADMIN_GHOST, 'mt-6 inline-flex')}>
          Back to orders
        </Link>
      </div>
    );
  }
  return (
    <Page
      order={order}
      onApply={(o) => {
        setLocal(o);
        applyOrder(o);
      }}
      onResync={() => {
        // The copy kept from an earlier move predates this (a payment, say); drop it so the fresh fetch is what shows.
        setLocal(null);
        reloadOrders();
        fetched.reload();
      }}
    />
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * A stage's name on the line is its status name, except the first stop, stamped with when it was placed, and a delivery's
 * settle stop, which it reaches the moment the courier hands the food over (settling is the step after it).
 */
type StopKey = OrderStatus | 'SERVED';

const STOP_LABEL: Partial<Record<StopKey, string>> = { PENDING: 'Placed', SETTLE: 'Delivered', SERVED: 'Served' };

interface Stop {
  key: StopKey;
  label: string;
  at: string | null;
  state: 'done' | 'now' | 'next' | 'void';
  dishes?: { name: string; at: string }[];
}

const STOP_COLOR: Record<StopKey, { solid: string; ring: string; line: string }> = {
  PENDING: { solid: 'bg-flame-3', ring: 'ring-flame-3/45', line: 'bg-flame-3/50' },
  ACCEPTED: { solid: 'bg-gold', ring: 'ring-gold/45', line: 'bg-gold/50' },
  PREPARING: { solid: 'bg-pass', ring: 'ring-pass/45', line: 'bg-pass/50' },
  READY: { solid: 'bg-mint', ring: 'ring-mint/45', line: 'bg-mint/50' },
  SERVED: { solid: 'bg-mint', ring: 'ring-mint/45', line: 'bg-mint/50' },
  OUT_FOR_DELIVERY: { solid: 'bg-mint', ring: 'ring-mint/45', line: 'bg-mint/50' },
  SETTLE: { solid: 'bg-flame-2', ring: 'ring-flame-2/45', line: 'bg-flame-2/50' },
  UNPAID: { solid: 'bg-flame-2', ring: 'ring-flame-2/45', line: 'bg-flame-2/50' },
  COMPLETED: { solid: 'bg-mint', ring: 'ring-mint/45', line: 'bg-mint/50' },
  CANCELLED: { solid: 'bg-berry', ring: 'ring-berry/45', line: 'bg-berry/50' },
};

/** The stops this order passes through, stamped with a time where the order (or a delivery's courier run) records one. */
function stopsOf(order: Order, run: DeliveryAssignment | null): Stop[] {
  if (order.status === 'CANCELLED')
    return [
      { key: 'PENDING', label: 'Placed', at: order.createdAt, state: 'done' as const },
      ...(order.acceptedAt ? [{ key: 'ACCEPTED' as const, label: 'Accepted', at: order.acceptedAt, state: 'done' as const }] : []),
      { key: 'CANCELLED', label: 'Cancelled', at: order.cancelledAt, state: 'void' as const },
    ];
  const base = stagesFor(order);
  const live = order.items.filter((i) => i.status !== 'CANCELLED');
  const dishTimes = (field: 'createdAt' | 'preparingAt' | 'readyAt' | 'servedAt') => {
    const rows = live.flatMap((i) => (i[field] ? [{ name: i.dishNameSnapshot, at: i[field]! }] : []));
    const avg = rows.length ? new Date(Math.round(rows.reduce((sum, r) => sum + Date.parse(r.at), 0) / rows.length)).toISOString() : null;
    return { rows, avg };
  };
  const placed = dishTimes('createdAt');
  const prep = dishTimes('preparingAt');
  const ready = dishTimes('readyAt');
  const served = dishTimes('servedAt');
  // Dine-in table orders skip UNPAID, so insert a Served stop after READY to show when dishes were served.
  const stages: StopKey[] =
    order.orderType !== 'DELIVERY' && !base.includes('UNPAID')
      ? base.flatMap((s): StopKey[] => (s === 'READY' ? ['READY', 'SERVED'] : [s]))
      : base;
  const at = Math.max(0, stages.indexOf(order.status));
  const times: Partial<Record<StopKey, string | null>> = {
    PENDING: order.createdAt,
    ACCEPTED: order.acceptedAt,
    PREPARING: prep.avg,
    READY: ready.avg,
    SERVED: served.avg,
    OUT_FOR_DELIVERY: run?.assignedAt ?? null,
    SETTLE: run?.deliveredAt ?? null,
    UNPAID: served.avg,
    COMPLETED: order.completedAt,
  };
  const dishesByStop: Partial<Record<StopKey, { name: string; at: string }[]>> = {
    PENDING: placed.rows,
    PREPARING: prep.rows,
    READY: ready.rows,
    SERVED: served.rows,
    UNPAID: served.rows,
  };
  const allServed = live.length > 0 && live.every((i) => i.status === 'SERVED');
  return stages.map((s, i) => ({
    key: s,
    label: STOP_LABEL[s] ?? STATUS_LABEL[s as OrderStatus],
    at: times[s] ?? null,
    dishes: dishesByStop[s],
    state: i < at || (i === at && s === 'COMPLETED') || (s === 'SERVED' && allServed) ? 'done' : i === at ? 'now' : 'next',
  }));
}

/**
 * Where the order is on its way, said once: one compact horizontal line of color-coded stops, each stamped with its time
 * where the order records one. Tap or hover any dot to reveal its stage and time.
 */
function StageLine({ order, run }: { order: Order; run: DeliveryAssignment | null }) {
  const stops = stopsOf(order, run);
  const [openKey, setOpenKey] = useState<StopKey | null>(null);
  const railRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (!openKey) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !railRef.current?.contains(e.target as Node)) setOpenKey(null);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [openKey]);

  return (
    <ol ref={railRef} aria-label="Order stages" className="grid" style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>
      {stops.map((s, i) => {
        const now = s.state === 'now';
        const open = openKey === s.key;
        const tone = STOP_COLOR[s.key];
        const speaks = now || s.state === 'void' || (order.status === 'COMPLETED' && i === stops.length - 1);
        const align = i === 0 ? 'left-0' : i === stops.length - 1 ? 'right-0' : 'left-2 -translate-x-1/2';
        return (
          <li key={s.key} aria-current={now ? 'step' : undefined} className="relative min-w-0 pt-6">
            {i < stops.length - 1 && (
              <span aria-hidden className={cx('absolute left-4 right-0 top-[7px] h-0.5 rounded-full', s.state === 'done' ? tone.line : 'bg-ink/12')} />
            )}
            <button
              type="button"
              aria-label={`${s.label}${s.at ? `, ${clock(s.at)}` : ''}${now ? ', current stage' : ''}`}
              aria-expanded={open}
              onClick={() => setOpenKey((k) => (k === s.key ? null : s.key))}
              className="group absolute -left-2.5 -top-2.5 z-10 grid size-9 place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-flame-2"
            >
              <span
                aria-hidden
                className={cx(
                  'grid size-4 place-items-center rounded-full transition-transform group-hover:scale-110',
                  s.state === 'done' && cx(tone.solid, 'text-white'),
                  s.state === 'next' && cx('bg-surface ring-2 ring-inset', tone.ring),
                  s.state === 'void' && cx(tone.solid, 'text-white'),
                  now && cx(tone.solid, 'ring-4 ring-ink/10'),
                )}
              >
                {now && <span className="size-1.5 animate-breathe rounded-full bg-white" />}
                {s.state === 'done' && (
                  <svg viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 6.2 5 8.7 9.5 3.5" />
                  </svg>
                )}
              </span>
              <span
                role="tooltip"
                className={cx(
                  'pointer-events-none absolute bottom-full mb-1 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-left text-[11.5px] font-medium text-surface shadow-lift transition-opacity',
                  align,
                  open ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
                )}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span>{s.label}</span>
                  {s.at && <span className="font-mono text-[10.5px] opacity-75 tnum">{clock(s.at)}</span>}
                </span>
                {s.dishes && s.dishes.length > 0 && (
                  <span className="mt-1 flex flex-col gap-0.5 border-t border-surface/15 pt-1">
                    {s.dishes.map((d, idx) => (
                      <span key={`${d.name}-${idx}`} className="flex items-baseline justify-between gap-3 text-[11px] font-normal opacity-85">
                        <span className="max-w-[160px] truncate">{d.name}</span>
                        <span className="font-mono text-[10.5px] opacity-75 tnum">{clock(d.at)}</span>
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </button>
            <p
              className={cx(
                'truncate pr-2 text-[12.5px] font-semibold',
                now ? 'text-ink' : s.state === 'void' ? 'text-berry-ink' : s.state === 'done' ? 'text-ink-2' : 'text-ink-4',
                !speaks && 'max-sm:sr-only',
              )}
            >
              {s.label}
            </p>
            {s.at && <p className="mt-0.5 truncate font-mono text-[10.5px] text-ink-4 tnum sm:text-[11.5px]">{clock(s.at)}</p>}
          </li>
        );
      })}
    </ol>
  );
}

/** A label on the till roll and its figure, the figure in the till's own type. */
function TapeLine({ k, v, strong = false }: { k: ReactNode; v: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={cx(strong ? 'font-semibold text-docket-ink' : 'text-docket-inksoft')}>{k}</dt>
      <dd className={cx('font-mono tnum', strong && 'font-bold')}>{v}</dd>
    </div>
  );
}

function Page({ order, onApply, onResync }: { order: Order; onApply: (o: Order) => void; onResync: () => void }) {
  const now = useNow(15_000);
  const { menu } = useDashboard();
  const payAtTable = useCanPayTableOrder(order);
  const paidQty = useBilledQuantities(order, true);
  const { setPayingId, payingOrder } = usePayingOrder([order]);
  const { allows } = useAuth();
  const push = useToast();
  const [printOpen, setPrintOpen] = useState(false);
  const [view, setView] = useState<'dishes' | 'kot'>('dishes');
  const [movingItem, setMovingItem] = useState<OrderItem | null>(null);
  const [moveItemTableId, setMoveItemTableId] = useState('');
  const [moveItemQty, setMoveItemQty] = useState(1);
  // Dishes lined up for this table, sent to the kitchen together — nothing exists server-side until then.
  const [pickingDish, setPickingDish] = useState(false);
  const { draft, setDraft, configuring, setConfiguring, add: addToDraft, pick: pickDish, changeQty, setNote, describe, counts } = useTicketDraft(menu);
  const { pending, busy, run } = useCommand();
  const printRef = useRef<HTMLDivElement>(null);
  // No backdrop: a press anywhere outside the menu, or Escape, closes it. On phones it opens as a sheet above the tab bar.
  useEffect(() => {
    if (!printOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !printRef.current?.contains(e.target as Node)) setPrintOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [printOpen]);
  const staff = useStaff();
  // The bills this order's visit produced — paying raises the invoice, so ask once it is paid. A delivery's cash-on-delivery
  // bill opens when it goes out, before anyone has paid it, so ask from then on.
  // A split-by-item share is a bill too, long before the order is fully paid.
  const anyShare = [...paidQty.values()].some((q) => q > 0);
  const billed = Boolean(order.paidAt) || anyShare || (order.orderType === 'DELIVERY' && (order.status === 'OUT_FOR_DELIVERY' || order.status === 'SETTLE'));
  const bills = useAsync(
    () => (allows('payments:view') && billed ? listPayments(staff, 0, 50, { sessionId: order.sessionId }).then((p) => p.rows) : Promise.resolve([] as Payment[])),
    [staff, order.sessionId, billed, order.status, order.updatedAt],
  );
  // Who removed, discounted, cancelled or refunded what on this order — for whoever may read the audit log.
  const billIds = (bills.data ?? []).map((p) => p.id).join(',');
  const activity = useAsync(
    () =>
      allows('audit:view')
        ? listAudit(staff, 50, 0, [`Order ${order.reference}`, `Session ${order.sessionId}`, ...(billIds ? billIds.split(',').map((id) => `Payment ${id}`) : [])]).then((page) => page.rows)
        : Promise.resolve([] as AuditEntry[]),
    [staff, order.reference, order.sessionId, billIds, order.updatedAt],
  );
  const { move, back, cancel, sheets, courierRun, courierLoading, live } = useOrderMoves(
    order,
    {
      onApply,
      onResync,
      onTakePayment: payAtTable ? undefined : () => setPayingId(order.id),
      paid: paidQty,
    },
    {
      moveClass:
        'inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-semibold transition-move active:scale-[0.98] disabled:pointer-events-none disabled:opacity-35',
      cancelLabel: 'Cancel order',
      // A round being written owns the page's one solid button ("Send to kitchen"); the move steps back to a tint meanwhile.
      solid: draft.length === 0,
    },
  );
    const sendDraft = () =>
    void run(
      'add-dishes',
      async () => {
        // One call for the whole round, so the kitchen gets a single KOT.
        const lines = draft.map(({ dish, qty, variantId, addOnIds, comboChoices, note }) => ({
          dishId: dish.id,
          quantity: qty,
          options: { variantId, addOnIds, comboChoices, customerId: addsToOrder ? undefined : (order.customerId ?? undefined), note: note.trim() || undefined },
        }));
        await (addsToOrder ? addItemsToOrder(order.id, lines) : addItemsToTable(staff, order.tableId!, lines));
        setDraft([]);
      },
      'Sent to the kitchen',
    ).then(() => onResync());
  const printBill = (bill: Payment) =>
    printReceipt(
      { name: receiptName },
      bill.items.map((i) => ({
        dishNameSnapshot: i.dishNameSnapshot,
        quantity: i.quantity,
        total: i.unitPrice * i.quantity,
      })),
      {
        currency: bill.currency,
        subtotal: bill.subtotal,
        serviceCharge: bill.serviceCharge,
        tax: bill.tax,
        discount: bill.discount,
        total: bill.total,
      },
      menu.restaurant,
      // Nothing collected yet (a delivery bill still out with the courier): no "Paid by" line to print.
      bill.paidAmount > 0 ? { method: bill.method, takenBy: bill.createdByName } : undefined,
      bill.customerName,
      bill,
    );
  // The guest asks for the bill, before or after paying: print what the order totals to.
  const printRunningBill = () =>
    printReceipt(
      { name: receiptName },
      billableItems(order.items).map((i) => ({
        dishNameSnapshot: i.dishNameSnapshot,
        quantity: i.quantity,
        total: i.unitPrice * i.quantity,
      })),
      {
        currency: order.currency,
        subtotal: order.subtotal,
        serviceCharge: order.serviceCharge,
        tax: order.tax,
        discount: order.discount,
        total: order.total,
      },
      menu.restaurant,
      undefined,
      order.customerName,
    );
  const isMovableOrder = IS_LIVE_API && order.orderType === 'DINE_IN' && Boolean(order.tableId) && live && !order.paidAt;
  const tables = useAsync(() => (isMovableOrder ? listTables(staff) : Promise.resolve([])), [staff, isMovableOrder]);
  const moveTargets = useMemo(
    () =>
      (tables.data ?? [])
        .filter((t) => t.id !== order.tableId && t.isActive)
        .map((t) => ({ value: t.id, label: t.currentSessionId ? `${t.name} · busy` : t.name })),
    [tables.data, order.tableId],
  );
  const canMoveItem = (item: OrderItem) =>
    isMovableOrder &&
    moveTargets.length > 0 &&
    item.status !== 'CANCELLED' &&
    (paidQty.get(item.id) ?? 0) === 0 &&
    (item.status === 'PENDING' ? allows('orders:advance') : allows('orders:cancel'));

  const openMoveItem = (item: OrderItem) => {
    setMovingItem(item);
    setMoveItemTableId(moveTargets[0]?.value ?? '');
    setMoveItemQty(item.quantity);
  };

  const confirmMoveItem = () => {
    if (!movingItem || !moveItemTableId) return;
    const item = movingItem;
    const target = tables.data?.find((t) => t.id === moveItemTableId);
    const qty = item.status === 'PENDING' ? moveItemQty : item.quantity;
    void run(
      `move:${item.id}`,
      async () => {
        const res = await moveOrderItem(order.id, item.id, moveItemTableId, qty < item.quantity ? qty : undefined);
        onApply(res.sourceOrder);
        setMovingItem(null);
      },
      `Moved ${qty}× ${item.dishNameSnapshot} to ${target?.name ?? 'table'}`,
    ).then((ok) => {
      if (ok) onResync();
    });
  };

  const focus = useMemo(() => focusMap([order], now).get(order.id) ?? null, [order, now]);

  const isDelivery = order.orderType === 'DELIVERY';
  const isPickup = order.orderType === 'PICKUP';
  const onFloor = Boolean(order.floorName || order.floorVisitorName);
  // Rung up at the counter: no table, no floor spot, not going anywhere.
  const isQuick = !isDelivery && !isPickup && !order.tableId && !onFloor;
  const money = (n: number) => formatMoney(n, order.currency);
  const guest = isDelivery ? order.deliveryCustomerName : order.customerName;
  const phone = isDelivery ? order.deliveryPhone : order.customerPhone;
  // The heading is where the food goes: the table or the floor spot, else whoever it is for (a delivery, a pick-up, a
  // named quick sale), else what kind of order it is.
  const kind = isDelivery ? 'Delivery' : isPickup ? 'Pick up' : isQuick ? 'Quick sale' : order.floorName || (onFloor ? 'Floor' : 'Dine-in');
  const place = order.tableName ?? order.floorVisitorName ?? (onFloor ? 'Floor order' : guest || kind);
  // The seat, minus whatever the heading and the kind already said.
  const seat = isDelivery ? '' : [order.floorName, order.floorVisitorName, order.tableName].filter((s) => s && s !== place && s !== kind).join(' · ');
  const courierName = courierRun ? (courierRun.riderName ?? courierRun.partnerName ?? 'the courier') : null;
  // What a printed bill is headed with: where it went, else what kind of order it is (the guest prints on its own line).
  const receiptName = order.tableName ?? order.floorVisitorName ?? kind;
  const cancelled = order.status === 'CANCELLED';
  // Pick-up and delivery have no table: dishes go on the order itself, until it is out, paid or billed.
  const addsToOrder =
    IS_LIVE_API && (isPickup || isDelivery) && !order.paidAt && ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'].includes(order.status);
  const canAddDishes = live && (Boolean(order.tableId) || addsToOrder) && allows('orders:advance');
  // Counted in plates, as the bill counts them: four of one dish is four plates.
  const billable = billableItems(order.items);
  const dishCount = billable.reduce((n, i) => n + i.quantity, 0);
  const outCount = billable.filter((i) => i.status === 'READY' || i.status === 'SERVED').reduce((n, i) => n + i.quantity, 0);
  const editCustomer = canChangeCustomer(order);
  const due = cancelled || order.paidAt ? 0 : anyShare ? unpaidTotal(order, paidQty) : order.total;
  const payments = [...(bills.data ?? [])].sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt));

  // Paying a table order on its own: the order's next move when nothing else is waiting, otherwise it waits at the foot of the bill.
  const payButton = (big: boolean) => (
    <button
      type="button"
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-move active:scale-[0.98]',
        big ? 'h-12 bg-flame px-6 text-[15px] text-white shadow-flame hover:brightness-110' : 'h-11 w-full bg-mint/14 px-5 text-[14px] text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22',
      )}
      onClick={() => setPayingId(order.id)}
    >
      <RupeeCoin size={16} />
      <span>
        <span className="sm:hidden">Pay</span>
        <span className="max-sm:hidden">Pay or split</span> · {money(due)}
      </span>
    </button>
  );
  const canPayHere = payAtTable && !order.paidAt;
  const nextMove = move ?? (canPayHere ? payButton(true) : null);

  // The stage line names the status; this line only adds what it can't show. Money is said by the bill and the pay control.
  // Once the food has left the kitchen, the line says who has it and what is owed on it instead of counting plates.
  const held = courierRun?.status === 'DELIVERED' ? (courierRun.cashCollected ?? 0) : 0; // unrecorded: say nothing about it
  const sentence =
    order.status === 'PENDING'
      ? 'Waiting for someone to accept it'
      : order.status === 'OUT_FOR_DELIVERY' && courierRun
        ? `On the way with ${courierName}`
        : order.status === 'SETTLE' && held > 0
          ? `${money(held)} with ${courierName} until it is settled`
          : isPickup && order.status === 'READY'
            ? `Waiting for ${guest || 'the guest'} to collect it`
            : !cancelled && order.acceptedAt && dishCount > 0 && order.status !== 'COMPLETED' && order.status !== 'OUT_FOR_DELIVERY' && order.status !== 'SETTLE'
              ? `${outCount} of ${dishCount} ${dishCount === 1 ? 'plate' : 'plates'} out of the kitchen`
              : null;

  const prints = [
    { key: 'slip', label: 'Order slip', run: () => printOrderSlip(order) },
    {
      key: 'kot',
      label: 'Kitchen tickets',
      run: () =>
        reprintKitchenTickets(order.id).then(
          () => push('Kitchen tickets sent to the printer', '🖨️'),
          (e: Error) => push(e.message, '⚠️'),
        ),
    },
    ...(cancelled ? [] : [{ key: 'bill', label: 'Bill (order total)', run: printRunningBill }]),
    ...payments.map((bill) => ({
      key: bill.id,
      label: bill.invoiceNumber != null && bill.fiscalYear ? `Invoice ${bill.invoiceNumber} · ${bill.fiscalYear}` : 'Bill',
      run: () => printBill(bill),
    })),
  ];

  const draftBody = (inSlip: boolean) => (
    <>
      <ul className={cx('grid gap-3 text-[14px]', inSlip ? 'px-5 pt-3' : 'mt-3')}>
        {draft.map((l) => (
          <li key={l.key}>
            <div className="flex items-baseline gap-3">
              <span className="min-w-6 font-bold tnum text-flame-1">{l.qty}×</span>
              <span className="min-w-0 flex-1 font-semibold">
                {l.dish.name}
                {describe(l) && (
                  <span className={cx('mt-0.5 block text-[12.5px] font-normal', inSlip ? 'text-docket-inksoft' : 'text-ink-3')}>
                    {describe(l)}
                  </span>
                )}
              </span>
              <button
                type="button"
                aria-label={`One fewer ${l.dish.name}`}
                className={cx(
                  'grid size-8 shrink-0 place-items-center rounded-lg ring-1 ring-inset transition-colors',
                  inSlip ? 'text-docket-inksoft ring-docket-line hover:text-docket-ink' : 'text-ink-3 ring-hairline hover:text-ink',
                )}
                onClick={() => changeQty(l.key, -1)}
              >
                <span aria-hidden className="h-0.5 w-3 rounded-full bg-current" />
              </button>
            </div>
            <div className="mt-1.5 pl-9">
              <LineNote value={l.note} onChange={(note) => setNote(l.key, note)} tone={inSlip ? 'text-docket-inksoft' : 'text-ink-3'} />
            </div>
          </li>
        ))}
      </ul>
      <div className={cx('mt-4 flex flex-wrap items-center gap-2', inSlip && 'px-5')}>
        <button type="button" disabled={busy} className={cx(ADMIN_PRIMARY, 'rounded-full')} onClick={sendDraft}>
          {busy ? 'Sending…' : 'Send to kitchen'}
        </button>
        <button type="button" disabled={busy} className={cx(ADMIN_GHOST, 'rounded-full')} onClick={() => setPickingDish(true)}>
          Add more
        </button>
        <button
          type="button"
          disabled={busy}
          className={cx('px-2 text-[13px] font-semibold', inSlip ? 'text-docket-inksoft hover:text-docket-ink' : 'text-ink-3 hover:text-ink')}
          onClick={() => setDraft([])}
        >
          Clear
        </button>
      </div>
    </>
  );

  const draftSlip =
    draft.length > 0 ? (
      <Slip label="New round, not sent" loose={!busy} edge="border-flame-2/55">
        <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
          <h3 className="text-[16px] font-semibold">New round</h3>
          <span className="text-[12px] font-semibold text-flame-1">{busy ? 'Sending…' : 'Not sent'}</span>
        </header>
        <Perforation />
        {draftBody(true)}
      </Slip>
    ) : null;

  const ticketCount = (order.tickets ?? []).length;
  const orderedItems = useMemo(
    () => [
      ...order.items.filter((i) => i.status !== 'CANCELLED'),
      ...order.items.filter((i) => i.status === 'CANCELLED'),
    ],
    [order.items],
  );

  // A pick-up always says who collects it, even if that is "no name taken": it is how the counter hands the right bag over.
  const hasGuestBand = isDelivery || isPickup || Boolean(order.customerId || guest || phone || editCustomer);
  const noGuest = isPickup && !order.customerId && !guest && !editCustomer;

  return (
    <div className="mx-auto w-full max-w-[1320px]">
      <Link to="/admin/orders" className="group mb-5 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft size={15} className="transition-transform group-hover:-translate-x-0.5" />
        Orders
      </Link>

      {/* The command strip: where it is, where it stands, the one thing it is waiting on. */}
      <header className={cx('relative mb-10 border-b border-hairline pb-7', printOpen ? 'z-50' : 'z-20')}>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
          <div className="min-w-0 max-w-full">
            <h1 className={cx(DISPLAY, 'wrap-break-word text-[clamp(38px,6vw,64px)] leading-[0.95] tracking-[-0.035em]', cancelled && 'text-ink-3')}>
              {order.tableId && order.tableName ? (
                <Link to={`/admin/tables/${order.tableId}`} className="transition-colors hover:text-flame-1">
                  {place}
                </Link>
              ) : (
                place
              )}
            </h1>
            <p className="mt-3 text-[14px] text-ink-3 tnum">
              <span className="font-mono text-ink-2">{order.reference}</span>
              {kind !== place && ` · ${kind}`}
              {seat && ` · ${seat}`} · placed {clock(order.createdAt)}, {relativeTime(order.createdAt)} by{' '}
              <span className="text-ink-2">{order.createdByName ?? 'the guest'}</span>
            </p>
            {sentence && <p className="mt-4 text-[clamp(17px,2vw,20px)] font-medium leading-snug text-ink-2 tnum">{sentence}</p>}
            {focus && <FocusRibbon focus={focus} className="mt-3 inline-flex rounded-full px-3 py-1.5" />}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            {nextMove}
            {back}
            {canPayHere && move && <div className="lg:hidden">{payButton(false)}</div>}
            {canAddDishes && (
              <button type="button" className={cx(ADMIN_GHOST, 'h-11 gap-2 rounded-full px-4 text-[14px] font-semibold')} onClick={() => setPickingDish(true)}>
                <Plus size={16} />
                Add dishes
              </button>
            )}
            <div className="relative" ref={printRef}>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={printOpen}
                onClick={() => setPrintOpen((o) => !o)}
                className={cx(ADMIN_GHOST, 'h-11 gap-2 rounded-full px-4 text-[14px] font-semibold')}
              >
                <Printer size={16} />
                Print{cancel ? ' & more' : ''}
                <ChevronDown size={14} className={cx('text-ink-3 transition-transform duration-200', printOpen && 'rotate-180')} />
              </button>
              {printOpen && (
                <div
                  role="menu"
                  className="z-50 animate-menu-in rounded-2xl bg-surface p-2 shadow-deep ring-1 ring-hairline ring-inset max-sm:fixed max-sm:inset-x-4 max-sm:bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] max-sm:max-h-[60dvh] max-sm:overflow-y-auto sm:absolute sm:right-0 sm:mt-2 sm:w-64"
                >
                  {prints.map((o, i) => (
                    <button
                      key={o.key}
                      autoFocus={i === 0}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setPrintOpen(false);
                        void o.run();
                      }}
                      className="flex w-full rounded-lg px-3 py-2.5 text-left text-[13.5px] font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                    >
                      {o.label}
                    </button>
                  ))}
                  {cancel && <div className="mt-1 border-t border-hairline px-1 pt-2">{cancel}</div>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-8">
          <StageLine order={order} run={courierRun ?? null} />
        </div>
      </header>

      <div className="grid items-start gap-x-10 gap-y-12 lg:grid-cols-[minmax(0,1fr)_364px]">
        <div className="grid min-w-0 gap-10">
          {hasGuestBand && (
            <section aria-label={isDelivery ? 'Deliver to' : 'Guest'}>
              {isDelivery ? (
                <dl className="grid gap-x-10 gap-y-4 text-[14px] sm:grid-cols-2 xl:grid-cols-3">
                  <Fact
                    k="Deliver to"
                    v={
                      order.deliveryAddress && (
                        <>
                          {order.deliveryAddress}
                          <MapLink order={order} className="mt-1 block" />
                        </>
                      )
                    }
                  />
                  {phone && (
                    <Fact
                      k="Phone"
                      v={
                        <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 font-semibold text-flame-1 underline-offset-4 hover:underline">
                          <Contact size={14} /> {phone}
                        </a>
                      }
                    />
                  )}
                  {order.customerId && (
                    <Fact
                      k="Customer"
                      v={
                        <Link to={`/admin/customers/${order.customerId}`} className="font-semibold text-flame-1 underline-offset-4 hover:underline">
                          View customer
                        </Link>
                      }
                    />
                  )}
                  {courierRun && (
                    <Fact
                      k="Courier"
                      v={
                        <>
                          <CourierTag run={courierRun} />
                          {courierRun.courierFee > 0 && <span className="mt-1 block text-[12.5px] text-ink-3 tnum">Courier fee {money(courierRun.courierFee)}</span>}
                        </>
                      }
                    />
                  )}
                  {courierRun && <Fact k={courierRun.status === 'DELIVERED' ? 'Collected at the door' : 'At the door'} v={<DoorCash run={courierRun} money={money} />} />}
                  {order.deliveryNote && <Fact k="Note" v={<span className="italic text-gold-ink">“{order.deliveryNote}”</span>} />}
                </dl>
              ) : noGuest ? (
                <p className="text-[14px] text-ink-3">
                  {live && !cancelled ? `No name taken for this pick-up. Hand it over by the reference, ${order.reference}.` : 'No name was taken for this pick-up.'}
                </p>
              ) : (
                <OrderCustomer order={order} onApply={onApply} editable={editCustomer} />
              )}
            </section>
          )}

          <section aria-label={view === 'dishes' ? 'Dishes' : 'Kitchen slips'} className="grid gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5">
                <h2 className={cx(DISPLAY, 'text-[22px] leading-none')}>
                  {view === 'dishes' ? 'Dishes' : 'KOT slips'}
                </h2>
                {dishCount > 0 && (
                  <span className="text-[13px] font-medium text-ink-3 tnum">
                    {dishCount} {dishCount === 1 ? 'plate' : 'plates'}
                  </span>
                )}
              </div>
              <Segmented
                value={view}
                onChange={setView}
                label="Order view"
                options={[
                  { value: 'dishes', label: 'Dishes' },
                  { value: 'kot', label: ticketCount > 0 ? `KOT (${ticketCount})` : 'KOT' },
                ]}
              />
            </div>

            {view === 'dishes' ? (
              <div className="grid gap-4">
                {draft.length > 0 && (
                  <div className="rounded-2xl border border-dashed border-flame-2/55 bg-surface p-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="text-[15px] font-semibold text-ink">New round</h3>
                      <span className="text-[12px] font-semibold text-flame-1">{busy ? 'Sending…' : 'Not sent'}</span>
                    </div>
                    {draftBody(false)}
                  </div>
                )}
                {orderedItems.length === 0 ? (
                  draft.length === 0 && (
                    <p className="rounded-2xl border border-dashed border-hairline-strong px-6 py-12 text-center text-[14px] text-ink-3">
                      Nothing on this order yet.
                    </p>
                  )
                ) : (
                  <ul className="divide-y divide-hairline rounded-2xl bg-surface px-5 py-1 ring-1 ring-hairline ring-inset">
                    {orderedItems.map((item) => (
                      <ItemRow
                        key={item.id}
                        order={order}
                        item={item}
                        now={now}
                        canEdit={live}
                        paid={paidQty.get(item.id)}
                        onMove={canMoveItem(item) ? () => openMoveItem(item) : undefined}
                        onApply={onApply}
                        onResync={onResync}
                      />
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <OrderRounds
                order={order}
                now={now}
                canEdit={live}
                paid={paidQty}
                lead={draftSlip}
                onMoveItem={(item) => (canMoveItem(item) ? () => openMoveItem(item) : undefined)}
                onApply={onApply}
                onResync={onResync}
              />
            )}
          </section>

          {activity.data && activity.data.length > 0 && (
            <section aria-label="Activity" className="grid gap-4">
              <h2 className={cx(DISPLAY, 'text-[22px] leading-none')}>Activity</h2>
              <ul className="divide-y divide-hairline rounded-2xl bg-surface px-5 py-1 ring-1 ring-hairline ring-inset">
                {activity.data.map((entry) => (
                  <ActivityRow key={entry.id} entry={entry} />
                ))}
              </ul>
            </section>
          )}
        </div>

        {/* The bill, as one length of till roll: what it comes to, what has been paid against it, and what is left. */}
        <aside aria-label="Bill" className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:px-3 lg:pb-8 lg:[scrollbar-width:thin]">
          <div className="drop-shadow-slip">
            <div className="bg-docket-surface px-6 pb-9 pt-10 text-docket-ink" style={TORN_ENDS}>
              <header className="text-center">
                <p className={cx(DISPLAY, 'text-[19px]')}>{menu.restaurant.name}</p>
                <p className="mt-1.5 font-mono text-[11.5px] text-docket-inksoft tnum">
                  {order.reference} · {new Date(order.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}
                </p>
              </header>

              <Perforation className="mx-0 my-5" />
              <dl className={cx('grid gap-2 text-[13.5px]', cancelled && 'line-through decoration-docket-inksoft/60')}>
                <TapeLine k={`Dishes${dishCount ? ` (${dishCount})` : ''}`} v={money(order.subtotal)} />
                {order.serviceCharge > 0 && <TapeLine k="Service charge" v={money(order.serviceCharge)} />}
                {order.tax > 0 && <TapeLine k="Tax" v={money(order.tax)} />}
                {order.deliveryFee > 0 && <TapeLine k="Delivery fee" v={money(order.deliveryFee)} />}
                {order.discount > 0 && <TapeLine k="Discount" v={`−${money(order.discount)}`} />}
              </dl>
              <Perforation className="mx-0 my-4 border-t-2" />
              <dl className={cx('grid gap-1.5 text-[15px]', cancelled && 'line-through decoration-docket-inksoft/60')}>
                <TapeLine k="Total" v={money(order.total)} strong />
                {anyShare && !order.paidAt && !cancelled && <TapeLine k="Split billed" v={`−${money(order.total - due)}`} />}
              </dl>
              {/* Before it goes out: the courier's cash to collect and the bill opened at dispatch are taken from this total. */}
              {isDelivery && live && IS_LIVE_API && (DISCOUNTABLE.includes(order.status) || (order.status === 'SETTLE' && allows('ledger:manage'))) && !courierLoading && courierRun?.status !== 'ASSIGNED' && (
                <DeliveryDiscount order={order} onApply={onApply} />
              )}

              {payments.length > 0 && (
                <ul aria-label="Payments" className="mt-5 grid gap-4 border-t border-dashed border-docket-line pt-5">
                  {order.tableId && <li className="text-[12.5px] font-semibold text-docket-inksoft">Payments on this table’s visit</li>}
                  {payments.map((bill, i) => {
                    const isSplit = payments.length > 1 || anyShare;
                    const label = isSplit
                      ? payments.length > 1
                        ? `Split ${i + 1} of ${payments.length}`
                        : 'Split payment'
                      : 'Payment';
                    return (
                      <li key={bill.id} className="text-[13.5px]">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="font-semibold">{label}</span>
                          <span className="font-mono font-bold tnum">{money(bill.total)}</span>
                        </div>
                        <p className="mt-0.5 text-[12.5px] text-docket-inksoft">{[bill.method, clock(bill.createdAt), bill.customerName].filter(Boolean).join(' · ')}</p>
                        {bill.discount > 0 && <p className="mt-0.5 font-mono text-[12px] text-docket-mint tnum">Discount −{money(bill.discount)}</p>}
                        {bill.paymentStatus !== 'PAID' && <p className="mt-0.5 text-[12.5px] font-semibold text-gold-ink">{money(bill.total - bill.paidAmount)} still owed</p>}
                        {bill.items.length > 0 && isSplit && (
                          <p className="mt-0.5 text-[12px] leading-snug text-docket-inksoft">{bill.items.map((it) => `${it.quantity}× ${it.dishNameSnapshot}`).join(', ')}</p>
                        )}
                        <button
                          type="button"
                          onClick={() => printBill(bill)}
                          className="mt-1.5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-flame-1 underline-offset-4 hover:underline"
                        >
                          <Printer size={13} />
                          {bill.invoiceNumber != null && bill.fiscalYear ? `Invoice ${bill.invoiceNumber} · ${bill.fiscalYear}` : 'Print bill'}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-6 border-t border-dashed border-docket-line pt-6 text-center">
                {cancelled ? (
                  <span className="inline-flex h-11 animate-stamp items-center rounded-md border-[3px] border-current px-4 font-mono text-[18px] font-bold uppercase tracking-[0.2em] text-docket-berry">
                    Void
                  </span>
                ) : order.paidAt ? (
                  <>
                    <span className="inline-flex h-11 animate-stamp items-center rounded-md border-[3px] border-current px-4 font-mono text-[18px] font-bold uppercase tracking-[0.2em] text-docket-mint">
                      Paid
                    </span>
                    <p className="mt-3 font-mono text-[11.5px] text-docket-inksoft tnum">{stamp(order.paidAt)}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[13px] font-semibold text-docket-inksoft">{anyShare ? 'Still to pay' : 'To pay'}</p>
                    <p className={cx(DISPLAY, 'mt-1 text-[44px] leading-none tracking-[-0.03em] text-flame-1 tnum')}>{money(due)}</p>
                    {anyShare && <p className="mt-2 text-[12.5px] text-docket-inksoft tnum">of {money(order.total)}</p>}
                  </>
                )}
              </div>
              {canPayHere && move && <div className="mt-6">{payButton(false)}</div>}
            </div>
          </div>
        </aside>
      </div>

      {pickingDish && (
        <DishTilePicker
          menu={menu}
          busy={busy}
          counts={counts}
          lines={draft}
          describe={describe}
          total={0}
          onPick={pickDish}
          onQty={changeQty}
          // Escape belongs to the options dialog while it is open.
          onDone={() => !configuring && setPickingDish(false)}
        />
      )}
      {configuring && (
        <DishOptionsDialog
          dish={configuring}
          menu={menu}
          onClose={() => setConfiguring(null)}
          onAdd={(sel) => {
            addToDraft(configuring, sel);
            setConfiguring(null);
          }}
        />
      )}
      {sheets}
      <PayOrderHost order={payingOrder} onClose={() => setPayingId(null)} onPaid={onResync} />
      {movingItem && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Move dish to another table"
        >
          <div className="w-full max-w-md rounded-3xl bg-surface p-6 shadow-2xl ring-1 ring-hairline">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className={cx(DISPLAY, 'text-[20px]')}>Move dish</h2>
                <p className="mt-1 text-[13.5px] text-ink-3">
                  {movingItem.quantity}× {movingItem.dishNameSnapshot} from {order.tableName ?? 'this table'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMovingItem(null)}
                className="grid size-8 place-items-center rounded-full text-ink-4 hover:bg-surface-2 hover:text-ink"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-5 grid gap-4">
              {movingItem.status === 'PENDING' && movingItem.quantity > 1 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-ink-2">Quantity to move</span>
                  <QuantityStepper
                    value={moveItemQty}
                    onChange={(n) => setMoveItemQty(Math.max(1, Math.min(movingItem.quantity, n)))}
                    size="sm"
                    min={1}
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[13px] font-medium text-ink-2">Destination table</label>
                <Select
                  value={moveItemTableId}
                  onChange={setMoveItemTableId}
                  options={moveTargets}
                  placeholder="Pick a table…"
                />
              </div>

              {movingItem.status !== 'PENDING' && (
                <p className="text-[12.5px] leading-relaxed text-ink-3">
                  Already {movingItem.status.toLowerCase()} — moves the whole line without re-printing a kitchen ticket.
                </p>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button type="button" className={ADMIN_GHOST} disabled={busy} onClick={() => setMovingItem(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={ADMIN_PRIMARY}
                disabled={busy || !moveItemTableId}
                onClick={confirmMoveItem}
              >
                {pending === `move:${movingItem.id}` ? 'Moving…' : 'Move dish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The cash side of a courier run. Out: what the courier is to take at the door, or that nothing is owed. Delivered: what
 * actually came back and how the guest paid, with any gap against what was expected said plainly.
 */
function DoorCash({ run, money }: { run: DeliveryAssignment; money: (n: number) => string }) {
  const methods = usePaymentMethods();
  if (run.status === 'ASSIGNED') {
    return run.cashToCollect > 0 ? <span className="tnum">Collect {money(run.cashToCollect)}</span> : <span>Nothing for the courier to collect</span>;
  }
  const chosen = run.paymentMethodConfigId ? (methods.data?.find((m) => m.id === run.paymentMethodConfigId) ?? null) : null;
  // A card or QR payment at the door goes straight to the restaurant, never through the courier, and the whole bill is
  // booked to it (the courier's cash stays 0). A method that can't be looked up here (no access, since removed) with no
  // cash recorded is the same case.
  const nonCash = chosen ? flowOf(chosen.kind) !== 'cash' : Boolean(run.paymentMethodConfigId) && !run.cashCollected;
  if (nonCash) {
    return (
      <>
        <span className="tnum">
          {money(run.cashToCollect)}
          {chosen && <span className="font-normal text-ink-3"> · {chosen.name}</span>}
        </span>
        <span className="mt-1 block text-[12.5px] text-ink-3">Paid straight to the restaurant, not through the courier</span>
      </>
    );
  }
  // Null is not zero: the amount was never recorded, so no figure and no gap is claimed.
  if (run.cashCollected === null) return <span className="text-ink-3">Not recorded</span>;
  const collected = run.cashCollected;
  const method = chosen?.name ?? null;
  // A gap only means something against cash the courier was meant to collect.
  const gap = run.cashToCollect > 0 ? collected - run.cashToCollect : 0;
  if (run.cashToCollect === 0 && collected === 0) return <span>Nothing collected by the courier</span>;
  return (
    <>
      <span className="tnum">
        {money(collected)}
        {method && <span className="font-normal text-ink-3"> · {method}</span>}
      </span>
      {gap !== 0 && (
        <span className={cx('mt-1 block text-[12.5px] font-semibold tnum', gap < 0 ? 'text-berry-ink' : 'text-gold-ink')}>
          {money(Math.abs(gap))} {gap < 0 ? 'short of' : 'over'} the {money(run.cashToCollect)} expected
        </span>
      )}
    </>
  );
}

/** One fact about where the order goes: a small label over its value. */
function Fact({ k, v }: { k: string; v: ReactNode }) {
  if (!v) return null;
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-ink-4">{k}</dt>
      <dd className="mt-1 font-medium wrap-break-word text-ink">{v}</dd>
    </div>
  );
}

/** One audit entry on this order: who did it, what, and when — the name is the point. */
function ActivityRow({ entry }: { entry: AuditEntry }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-3">
      <span className="text-[13.5px] font-semibold text-ink">{entry.actorName}</span>
      <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink-4">{entry.action.replace(/_/g, ' ')}</span>
      <span
        className="ml-auto whitespace-nowrap text-[12px] text-ink-4 tnum"
        title={new Date(entry.at).toLocaleString('en-GB', { hour12: true })}
      >
        {relativeTime(entry.at)}
      </span>
      {entry.detail && <span className="basis-full text-[13px] leading-snug text-ink-3">{entry.detail}</span>}
    </li>
  );
}
