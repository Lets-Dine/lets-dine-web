import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { addOrderItem, fetchOrder, listPayments, reprintKitchenTickets } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import { STATUS_LABEL, billableItems, canChangeCustomer, focusMap, itemStatusSummary, unpaidTotal } from '../../domain/orderStatus';
import type { Order, Payment } from '../../domain/types';
import { Contact, Plus, Printer, RupeeCoin } from '../../components/icons';
import { DishOptionsDialog } from '../../components/admin/DishOptionsDialog';
import { DishTilePicker, LineNote, useTicketDraft } from '../../components/admin/DishTilePicker';
import { MapLink } from '../../components/admin/MapLink';
import { CourierTag } from '../../components/admin/delivery';
import { ADMIN_GHOST, ADMIN_PRIMARY, Loading, StatusPill, useCommand } from '../../components/admin/kit';
import { FocusRibbon, Progress, useBilledQuantities } from '../../components/admin/OrderLines';
import { OrderRounds } from '../../components/admin/OrderRounds';
import { useOrderMoves } from '../../components/admin/OrderMoves';
import { Line, Section, stagesFor, stamp } from '../../components/admin/OrderSheet';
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
import { useDashboard } from './AdminLayout';

/**
 * One order as a page of its own: the same reading order as the quick sheet (what is on it, who it is for,
 * the bill, the timeline) with the move the order is waiting on pinned under it. Linked from the sheet and the pass.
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

function Page({ order, onApply, onResync }: { order: Order; onApply: (o: Order) => void; onResync: () => void }) {
  const now = useNow(15_000);
  const { menu } = useDashboard();
  const payAtTable = useCanPayTableOrder(order);
  const paidQty = useBilledQuantities(order, true);
  const { setPayingId, payingOrder } = usePayingOrder([order]);
  const { allows } = useAuth();
  const push = useToast();
  const [printOpen, setPrintOpen] = useState(false);
  // Dishes lined up for this table, sent to the kitchen together — nothing exists server-side until then.
  const [pickingDish, setPickingDish] = useState(false);
  const { draft, setDraft, configuring, setConfiguring, add: addToDraft, pick: pickDish, changeQty, setNote, describe, counts } = useTicketDraft(menu);
  const { busy, run } = useCommand();
  const printRef = useRef<HTMLDivElement>(null);
  // Not a full-screen backdrop: the header's entrance animation makes `fixed` relative to the header, so it only covered that.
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
  const billed = Boolean(order.paidAt) || (order.orderType === 'DELIVERY' && (order.status === 'OUT_FOR_DELIVERY' || order.status === 'SETTLE'));
  const bills = useAsync(
    () => (allows('payments:view') && billed ? listPayments(staff, 0, 10, { sessionId: order.sessionId }).then((p) => p.rows) : Promise.resolve([] as Payment[])),
    [staff, order.sessionId, billed, order.status],
  );
  const { move, cancel, sheets, courierRun, live } = useOrderMoves(
    order,
    {
      onApply,
      onResync,
      onTakePayment: payAtTable ? undefined : () => setPayingId(order.id),
      paid: paidQty,
    },
    {
      moveClass: 'inline-flex h-11 items-center gap-2 rounded-full px-5 text-[15px] font-semibold shadow-lift transition-move active:scale-[0.98] disabled:pointer-events-none disabled:opacity-35',
      cancelLabel: 'Cancel order',
    },
  );
  // The API adds one unit per call and lands on the table's open order, so sending is a sequence.
  const sendDraft = () =>
    void run(
      'add-dishes',
      async () => {
        for (const { dish, qty, variantId, addOnIds, comboChoices, note } of draft)
          for (let i = 0; i < qty; i++)
            await addOrderItem(staff, order.tableId!, dish.id, {
              variantId,
              addOnIds,
              comboChoices,
              customerId: order.customerId ?? undefined,
              note: note.trim() || undefined,
            });
        setDraft([]);
      },
      'Sent to the kitchen',
    ).then(() => onResync());
  const printBill = (bill: Payment) =>
    printReceipt(
      {
        name: order.orderType === 'DELIVERY' ? 'Delivery' : order.orderType === 'PICKUP' ? 'Pick up' : (order.tableName ?? order.floorVisitorName ?? 'Quick sale'),
      },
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
      {
        name: order.tableName ?? order.floorVisitorName ?? (order.orderType === 'DELIVERY' ? 'Delivery' : order.orderType === 'PICKUP' ? 'Pick up' : 'Quick sale'),
      },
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
  const focus = useMemo(() => focusMap([order], now).get(order.id) ?? null, [order, now]);

  const isDelivery = order.orderType === 'DELIVERY';
  const money = (n: number) => formatMoney(n, order.currency);
  const place = isDelivery
    ? order.deliveryCustomerName || 'Guest'
    : order.orderType === 'PICKUP'
      ? 'Pick up'
      : (order.tableName ?? order.floorVisitorName ?? (order.floorName ? 'Floor order' : 'Quick sale'));
  const kind = isDelivery ? 'Delivery' : order.orderType === 'PICKUP' ? 'Pick up' : order.floorName || (order.floorVisitorName ? 'Floor' : 'Dine-in');
  const cancelled = order.status === 'CANCELLED';
  const canAddDishes = live && Boolean(order.tableId) && allows('orders:advance');
  const stages = stagesFor(order);
  const at = Math.max(0, stages.indexOf(order.status));
  const { ready, total } = itemStatusSummary(order);
  const billable = billableItems(order.items);
  const count = (status: string) => billable.filter((i) => i.status === status).reduce((n, i) => n + i.quantity, 0);
  const [waiting, cooking, plated, served] = [count('PENDING'), count('PREPARING'), count('READY'), count('SERVED')];
  const units = waiting + cooking + plated + served;
  const editCustomer = canChangeCustomer(order);
  const guest = isDelivery ? order.deliveryCustomerName : order.customerName;
  const phone = isDelivery ? order.deliveryPhone : order.customerPhone;
  const where = isDelivery ? order.deliveryAddress : [order.floorName, order.floorVisitorName, order.tableName].filter(Boolean).join(' · ');
  const events = [
    { label: 'Placed', at: order.createdAt },
    { label: 'Accepted', at: order.acceptedAt },
    { label: 'Paid', at: order.paidAt },
    { label: 'Completed', at: order.completedAt },
    { label: 'Cancelled', at: order.cancelledAt },
  ].filter((e): e is { label: string; at: string } => Boolean(e.at));

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link to="/admin/orders" className="mb-4 inline-flex animate-rise items-center gap-1 text-[13px] font-semibold text-ink-3 hover:text-ink">
        ← Orders
      </Link>

      <header className="relative z-20 mb-6 flex animate-rise flex-wrap items-end justify-between gap-x-6 gap-y-5 [animation-delay:40ms]">
        <div className="min-w-0">
          <h1 className={cx(DISPLAY, 'wrap-break-word text-[clamp(34px,6vw,56px)] leading-none tracking-[-0.03em]')}>
            {order.tableId && order.tableName ? (
              <Link to={`/admin/tables/${order.tableId}`} className="transition-colors hover:text-flame-1">
                {place}
              </Link>
            ) : (
              place
            )}
          </h1>
          <p className="mt-3 text-[15px] text-ink-2 tnum">
            {order.reference} · {kind}, placed {relativeTime(order.createdAt)}
          </p>
          <div className="mt-5 flex items-center gap-3">
            <StatusPill status={order.status} label={STATUS_LABEL[order.status]} />
            {!cancelled && total > 0 && order.acceptedAt && (
              <span className="text-[13px] font-semibold text-ink-3 tnum">
                {ready} of {total} dishes out
              </span>
            )}
          </div>
          {!cancelled && (
            <div
              role="progressbar"
              aria-label="Order stage"
              aria-valuemin={1}
              aria-valuenow={at + 1}
              aria-valuemax={stages.length}
              aria-valuetext={`Stage ${at + 1} of ${stages.length}: ${STATUS_LABEL[order.status]}`}
              className="mt-3 flex max-w-md gap-1.5"
            >
              {stages.map((s, i) => (
                <span
                  key={s}
                  aria-hidden
                  className={cx(
                    'h-1.5 flex-1 rounded-full transition-colors duration-300 ease-out',
                    i <= at ? 'bg-flame-2' : 'bg-ink/12',
                    i === at && order.status !== 'COMPLETED' && 'motion-safe:animate-pulse',
                  )}
                />
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {move}
          {canAddDishes && (
            <button type="button" className={cx(ADMIN_GHOST, 'h-11 gap-2 rounded-full px-5 text-[15px] font-semibold')} onClick={() => setPickingDish(true)}>
              <Plus size={16} />
              Add dishes
            </button>
          )}
          <div className="relative" ref={printRef}>
            <button type="button" aria-label="Print" aria-haspopup="menu" aria-expanded={printOpen} onClick={() => setPrintOpen((o) => !o)} className={cx(ADMIN_GHOST, 'size-11 justify-center !px-0')}>
              <Printer size={18} />
            </button>
            {printOpen && (
              <>
                <div role="menu" className="absolute right-0 z-50 mt-2 w-64 rounded-2xl bg-surface p-2 shadow-xl ring-1 ring-hairline ring-inset">
                  {[
                    { label: 'Order slip', run: () => printOrderSlip(order) },
                    {
                      label: 'Kitchen tickets',
                      run: () =>
                        reprintKitchenTickets(order.id).then(
                          () => push('Kitchen tickets sent to the printer', '🖨️'),
                          (e: Error) => push(e.message, '⚠️'),
                        ),
                    },
                    ...(order.status === 'CANCELLED'
                      ? []
                      : [
                          {
                            label: 'Bill (order total)',
                            run: printRunningBill,
                          },
                        ]),
                    ...(bills.data ?? []).map((bill) => ({
                      label: bill.invoiceNumber != null && bill.fiscalYear ? `Invoice ${bill.invoiceNumber} · ${bill.fiscalYear}` : 'Bill',
                      run: () => printBill(bill),
                    })),
                  ].map((o) => (
                    <button
                      key={o.label}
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
                </div>
              </>
            )}
          </div>
          {cancel}
        </div>
      </header>

      {focus && <FocusRibbon focus={focus} className="mb-4 animate-rise rounded-xl px-3.5 py-2.5" />}

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="grid gap-4">
          {(where || guest || phone || order.customerId || editCustomer || (isDelivery && (order.deliveryNote || courierRun))) && (
            <section
              aria-label={isDelivery ? 'Deliver to' : 'Guest'}
              className={cx('animate-rise rounded-2xl bg-surface-2/50 ring-1 ring-hairline ring-inset [animation-delay:60ms]', isDelivery ? 'px-5 py-4 sm:px-6' : 'px-4 py-2.5')}
            >
              {isDelivery ? (
                <dl className="grid gap-x-8 gap-y-3 text-[14px] sm:grid-cols-2">
                  <Line k="Address" v={where} />
                  <Line k="Map" v={<MapLink order={order} />} />
                  {guest && <Line k="Name" v={guest} />}
                  {phone && (
                    <Line
                      k="Phone"
                      v={
                        <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1.5 font-semibold text-flame-1 hover:underline">
                          <Contact size={14} /> {phone}
                        </a>
                      }
                    />
                  )}
                  {order.customerId && (
                    <Line
                      k="Customer"
                      v={
                        <Link to={`/admin/customers/${order.customerId}`} className="font-semibold text-flame-1 hover:underline">
                          View customer
                        </Link>
                      }
                    />
                  )}
                  {order.deliveryNote && <Line k="Note" v={<span className="italic text-gold">“{order.deliveryNote}”</span>} />}
                  {courierRun && (
                    <Line
                      k="Courier"
                      v={
                        <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
                          <CourierTag run={courierRun} />
                          {courierRun.status === 'ASSIGNED' && courierRun.cashToCollect > 0 && <span className="text-[12.5px] text-ink-3">{money(courierRun.cashToCollect)} cash</span>}
                        </span>
                      }
                    />
                  )}
                </dl>
              ) : (
                <div className="flex flex-wrap items-center gap-x-8 gap-y-1">
                  {where && (
                    <p className="flex min-h-10 items-baseline gap-2.5 text-[14.5px]">
                      <span className="text-[12.5px] text-ink-4">Seat</span>
                      <span className="font-semibold">{where}</span>
                    </p>
                  )}
                  <div className="min-w-0 flex-1 basis-72">
                    <OrderCustomer order={order} onApply={onApply} editable={editCustomer} />
                  </div>
                </div>
              )}
            </section>
          )}

          {draft.length > 0 && (
            <section aria-label="Dishes to send" className="animate-rise rounded-2xl bg-flame-2/10 px-5 py-4 ring-1 ring-flame-2/30 ring-inset sm:px-6">
              <ul className="grid gap-2.5 text-[14px]">
                {draft.map((l) => (
                  <li key={l.key}>
                    <div className="flex items-baseline gap-3">
                      <span className="min-w-6 font-bold tnum text-flame-1">{l.qty}×</span>
                      <span className="min-w-0 flex-1 font-semibold">
                        {l.dish.name}
                        {describe(l) && <span className="ml-2 text-[12.5px] font-normal text-ink-3">{describe(l)}</span>}
                      </span>
                      <button type="button" aria-label={`One fewer ${l.dish.name}`} className="px-2 text-ink-3 hover:text-ink" onClick={() => changeQty(l.key, -1)}>
                        −
                      </button>
                    </div>
                    <div className="mt-1.5 pl-9">
                      <LineNote value={l.note} onChange={(note) => setNote(l.key, note)} tone="text-ink-3" />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" disabled={busy} className={cx(ADMIN_PRIMARY, 'rounded-full')} onClick={sendDraft}>
                  {busy ? 'Sending…' : 'Send to kitchen'}
                </button>
                <button type="button" disabled={busy} className={cx(ADMIN_GHOST, 'rounded-full')} onClick={() => setPickingDish(true)}>
                  Add more
                </button>
                <button type="button" disabled={busy} className="px-2 text-[13px] font-semibold text-ink-3 hover:text-ink" onClick={() => setDraft([])}>
                  Clear
                </button>
              </div>
            </section>
          )}

          <OrderRounds order={order} now={now} canEdit={live} paid={paidQty} onApply={onApply} onResync={onResync} />

          <Section delay={160} title="Timeline">
            <ol className="grid gap-2.5 text-[14px]">
              {events.map((e) => (
                <li key={e.label} className="flex items-baseline gap-3">
                  <span className={cx('size-1.5 shrink-0 -translate-y-px rounded-full', e.label === 'Cancelled' ? 'bg-berry' : 'bg-ink-4')} aria-hidden />
                  <span className="font-semibold">{e.label}</span>
                  <span className="ml-auto text-right text-ink-3 tnum">{stamp(e.at)}</span>
                </li>
              ))}
            </ol>
          </Section>
        </div>

        <aside aria-label="Bill" className="animate-rise rounded-3xl bg-surface-2/50 ring-1 ring-hairline ring-inset [animation-delay:120ms] lg:sticky lg:top-4">
          <div className="px-5 pb-4 pt-5">
            <h2 className="flex items-baseline justify-between gap-3 text-[17px] font-semibold tracking-tight">
              Bill
              {order.paidAt && <span className="text-[12.5px] font-normal text-mint-ink">Paid</span>}
            </h2>
            {!cancelled && units > 0 && (
              <div className="mt-3">
                <Progress order={order} className="rounded-full" />
                <p className="mt-2 text-[12.5px] text-ink-3 tnum">
                  {[waiting > 0 && `${waiting} waiting`, cooking > 0 && `${cooking} cooking`, plated > 0 && `${plated} ready`, served > 0 && `${served} served`].filter(Boolean).join(' · ')}
                </p>
              </div>
            )}
          </div>
          {billable.length > 0 && (
            <ul aria-label="Billed dishes" className="grid gap-1.5 border-t border-hairline px-5 py-4 text-[13.5px]">
              {billable.map((i) => (
                <li key={i.id} className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold tnum text-flame-1">{i.quantity}×</span> {i.dishNameSnapshot}
                    {i.variantNameSnapshot && <span className="text-ink-3"> · {i.variantNameSnapshot}</span>}
                  </span>
                  <span className="shrink-0 text-ink-2 tnum">{money(i.unitPrice * i.quantity)}</span>
                </li>
              ))}
            </ul>
          )}
          <dl className="grid gap-2 border-t border-hairline px-5 py-4 text-[14px]">
            <Line k="Subtotal" v={money(order.subtotal)} />
            {order.serviceCharge > 0 && <Line k="Service charge" v={money(order.serviceCharge)} />}
            {order.tax > 0 && <Line k="Tax" v={money(order.tax)} />}
            {order.deliveryFee > 0 && <Line k="Delivery fee" v={money(order.deliveryFee)} />}
            {order.discount > 0 && <Line k="Discount" v={`−${money(order.discount)}`} />}
          </dl>
          <p className="flex items-baseline justify-between gap-4 border-t border-dashed border-ink/20 px-5 py-4">
            <span className="text-[14px] font-semibold text-ink-2">Total</span>
            <span className={cx(DISPLAY, 'text-[30px] tnum')}>{money(order.total)}</span>
          </p>
          {(bills.data ?? []).map((bill) => (
            <div key={bill.id} className="flex items-center justify-between gap-3 border-t border-hairline px-5 py-3 text-[14px]">
              <span className="font-semibold tnum">
                {bill.invoiceNumber != null && bill.fiscalYear ? `Invoice ${bill.invoiceNumber} · ${bill.fiscalYear}` : 'Bill'}
                {bill.paymentStatus !== 'PAID' && <span className="ml-2 font-normal text-gold">{money(bill.total - bill.paidAmount)} owed</span>}
              </span>
            </div>
          ))}
          {payAtTable && (
            <div className="border-t border-hairline p-4">
              <button
                type="button"
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-mint/14 text-[15px] font-semibold text-mint-ink ring-1 ring-mint/35 ring-inset transition-colors hover:bg-mint/22 active:scale-[0.98]"
                onClick={() => setPayingId(order.id)}
              >
                <RupeeCoin size={16} />
                Pay or split · {formatMoney(unpaidTotal(order, paidQty), order.currency)}
              </button>
            </div>
          )}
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
    </div>
  );
}
