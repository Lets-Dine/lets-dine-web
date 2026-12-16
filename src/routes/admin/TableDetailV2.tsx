import { OrderCustomer, SeatedGuest } from '../../components/admin/OrderCustomer';
import { SeatCustomer, readSeatedCustomer, rememberSeatedCustomer } from '../../components/admin/SeatCustomer';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { isTableOpen } from '../../api/admin';
import { IS_LIVE_API } from '../../api/http';
import {
  addOrderItem,
  completePayment,
  endTableSession,
  fetchBilledItems,
  fetchOrdersBySession,
  listTables,
  mergeTableSession,
  moveOrderItem,
  regenerateQr,
  rejectOrder,
  setOrderCustomer,
  setTableActive,
  startTableSession,
  updateTable,
} from '../../api/staff';
import { STATUS_LABEL, canCancelOrder, canChangeCustomer } from '../../domain/orderStatus';
import { useAuth, useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useToast } from '../../state/ToastContext';
import { useNow } from '../../state/useNow';
import { relativeTime } from '../../components/time';
import { QrDialog, printSingleQr, tableUrl } from '../../components/admin/QrCard';
import { PaymentSheet } from '../../components/admin/PaymentSheet';
import type { DiningTable, Order, OrderItem } from '../../domain/types';
import { DishOptionsDialog, isOrderable } from '../../components/admin/DishOptionsDialog';
import { ItemRow, Progress } from '../../components/admin/OrderLines';
import { DishTilePicker, LineNote, useTicketDraft } from '../../components/admin/DishTilePicker';
import { useCountUp } from '../../components/admin/profile';
import { formatMoney } from '../../domain/money';
import { ADMIN_GHOST, ADMIN_PRIMARY, ADMIN_TINY, Confirm, Empty, Loading, Select, StatusPill, useCommand } from '../../components/admin/kit';
import { Check, ChevronLeft, Plus, Receipt, RupeeCoin, X } from '../../components/icons';
import { QuantityStepper, SessionCode } from '../../components/Bits';
import { DISPLAY, cx } from '../../components/ui';
import { haptic } from '../../platform/haptics';
import { isOccupied, RenameForm } from './Tables';
import { useDashboard } from './AdminLayout';

/*
 * Table detail, take two.
 *
 * Same handlers as `TableDetail` — seat, order on a diner's behalf, bill, end the
 * visit, QR, rename, disable — arranged by how a shift actually uses them: what is
 * happening at the table first (add to it, see its rounds), the table's own
 * housekeeping off to the side in one quiet column.
 */

const TABLE_POLL_MS = 8000;

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-hairline py-8 first:border-t-0 first:pt-0">
      <div className="mb-5 flex items-baseline justify-between gap-3">
        <h2 className={cx(DISPLAY, 'text-[24px]')}>{title}</h2>
        {aside && <span className="text-[13px] text-ink-3">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

export function TableDetailV2() {
  const { tableId = '' } = useParams();
  const staff = useStaff();
  const { allows } = useAuth();
  const { menu, reloadOrders, applyOrder, tablesTick } = useDashboard();
  const { pending, busy, run } = useCommand();
  const push = useToast();
  const now = useNow(30_000);

  const tables = useAsync(() => listTables(staff), [staff]);
  const reloadTables = tables.reload;

  // Same live-push-or-poll fallback the floor plan uses — a diner scanning in
  // (or another device settling the bill) has to show up here too.
  useEffect(() => {
    if (IS_LIVE_API) return;
    const timer = setInterval(reloadTables, TABLE_POLL_MS);
    return () => clearInterval(timer);
  }, [reloadTables]);
  useEffect(() => {
    if (tablesTick) reloadTables();
  }, [tablesTick, reloadTables]);

  const table = tables.data?.find((t) => t.id === tableId) ?? null;
  // Who staff seated this table for, if anyone: the visit's first order goes on them. Kept in the browser, so changing it re-renders by hand.
  const [, setSeatedTick] = useState(0);
  const seatedFor = readSeatedCustomer(table?.currentSessionId);
  const editable = allows('tables:edit');
  const navigate = useNavigate();
  const [moveTo, setMoveTo] = useState('');
  const [movingItem, setMovingItem] = useState<{ order: Order; item: OrderItem } | null>(null);
  const [moveItemTableId, setMoveItemTableId] = useState('');
  const [moveItemQty, setMoveItemQty] = useState(1);
  const [choosingCustomer, setChoosingCustomer] = useState(false);
  const canOrder = allows('orders:advance');

  const sessionId = table?.currentSessionId ?? null;
  const visit = useAsync(() => (sessionId ? fetchOrdersBySession(staff, sessionId) : Promise.resolve([])), [sessionId]);
  const billed = useAsync(() => (sessionId ? fetchBilledItems(sessionId) : Promise.resolve(null)), [sessionId]);
  const visitOrders = visit.data ?? [];
  const openCount = visitOrders.filter((o) => isTableOpen(o.status)).length;
  // The order that carries the visit's customer: an open one (changing it moves the whole visit), else the latest one that
  // has a customer, read-only once billed. With neither, the next order is what a change applies to (see `SeatedGuest`).
  const customerOrder = visitOrders.find((o) => isTableOpen(o.status)) ?? [...visitOrders].filter((o) => o.customerId).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
  // Newest round first.
  const orderedVisitOrders = useMemo(() => [...visitOrders].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [visitOrders]);

  const [renaming, setRenaming] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [billing, setBilling] = useState(false);
  // Set when billing was opened from one order's "Pay this order" rather than the table's own button.
  const [payOrderId, setPayOrderId] = useState<string | null>(null);
  const [pickingDish, setPickingDish] = useState(false);
  const [copied, setCopied] = useState(false);
  // Dishes staff are still lining up for the diner — nothing exists server-side until "Place order".
  const {
    draft,
    setDraft,
    configuring,
    setConfiguring,
    add: addToDraft,
    pick: pickDish,
    changeQty,
    setNote,
    describe,
    counts,
    total: draftTotal,
  } = useTicketDraft(menu);
  const shownTotal = useCountUp(draftTotal, 400);

  // Paying one order rides on split billing: live tables only, managers only, and only while it still has an unbilled line.
  const billedQty = new Map((billed.data ?? []).map((b) => [b.orderItemId, b.quantity]));
  const canPayOrder = (order: Order) =>
    billed.data != null &&
    allows('payments:split') &&
    order.status !== 'CANCELLED' &&
    order.items.some((i) => i.status !== 'CANCELLED' && i.quantity > (billedQty.get(i.id) ?? 0));

  // Every action here answers with the table or order it changed, so that is laid over the screen instead of reading the lists again.
  // Only the list read carries the session code, so a response for the same visit keeps the one on screen.
  const patchTable = (next: DiningTable) =>
    tables.set((list) => list?.map((t) => (t.id === next.id ? { ...next, currentSessionToken: t.currentSessionId === next.currentSessionId ? t.currentSessionToken : next.currentSessionToken } : t)) ?? list);
  const patchOrder = (next: Order) => {
    applyOrder(next);
    visit.set((list) => list && (list.some((o) => o.id === next.id) ? list.map((o) => (o.id === next.id ? next : o)) : [next, ...list]));
  };
  const act = <T,>(key: string, action: () => Promise<T>, message: string, apply: (result: T) => void) => {
    let result: T;
    void run(key, async () => {
      result = await action();
    }, message).then((ok) => ok && apply(result));
  };

  // The API adds one unit per call and lands on the table's open order (creating it on the first), so commit is a sequence.
  const placeDraft = () => {
    const unseated = !table?.currentSessionId;
    act(
      'place',
      async () => {
        let last: Order | null = null;
        for (const { dish, qty, variantId, addOnIds, comboChoices, note } of draft)
          for (let i = 0; i < qty; i++)
            last = await addOrderItem(staff, table!.id, dish.id, {
              variantId,
              addOnIds,
              comboChoices,
              customerId: seatedFor?.id,
              note: note.trim() || undefined,
            });
        // A guest typed in after seating has no id yet: the first order exists now, so save them onto it (the server upserts by phone).
        // Saving the customer moves every open order of the visit onto them, so then the whole visit is read again.
        if (last && seatedFor && !seatedFor.id && seatedFor.phone && !last.customerId) {
          last = await setOrderCustomer(staff, last.id, { name: seatedFor.name, phone: seatedFor.phone });
          visit.reload();
        }
        return last;
      },
      'Order placed for the table',
      (last) => {
        if (last) patchOrder(last);
        // The first order opens the visit, and only the table list says which session that is.
        if (unseated) tables.reload();
      },
    );
  };

  const endSession = () => {
    if (!table) return;
    act(table.id, () => endTableSession(staff, table.id), `${table.name}'s visit ended`, (next) => {
      setBilling(false);
      // The session goes with it, and the visit's read follows the session id.
      patchTable(next);
    });
  };

  // Moving a visit onto an occupied table merges the two bills, which is why this says so in the choice itself.
  const moveTargets = (tables.data ?? [])
    .filter((t) => t.id !== table?.id && t.isActive)
    .map((t) => ({
      value: t.id,
      label: isOccupied(t) ? `${t.name} · busy, merge bills` : t.name,
    }));
  const moveVisit = () => {
    if (!table || !moveTo) return;
    const target = tables.data?.find((t) => t.id === moveTo);
    void run(
      table.id,
      () => mergeTableSession(table.id, moveTo),
      `${table.name} ${target && isOccupied(target) ? 'merged into' : 'moved to'} ${target?.name ?? 'the table'}`,
    ).then((ok) => {
      if (!ok) return;
      setMoveTo('');
      setBilling(false);
      tables.reload();
      navigate(`/admin/tables/${moveTo}`);
    });
  };

  const canMoveItem = (order: Order, item: OrderItem) =>
    IS_LIVE_API &&
    moveTargets.length > 0 &&
    isTableOpen(order.status) &&
    !order.paidAt &&
    item.status !== 'CANCELLED' &&
    (billedQty.get(item.id) ?? 0) === 0 &&
    (item.status === 'PENDING' ? allows('orders:advance') : allows('orders:cancel'));

  const openMoveItem = (order: Order, item: OrderItem) => {
    setMovingItem({ order, item });
    setMoveItemTableId(moveTargets[0]?.value ?? '');
    setMoveItemQty(item.quantity);
  };

  const confirmMoveItem = () => {
    if (!movingItem || !moveItemTableId) return;
    const { order, item } = movingItem;
    const target = tables.data?.find((t) => t.id === moveItemTableId);
    const qty = item.status === 'PENDING' ? moveItemQty : item.quantity;
    act(
      `move:${item.id}`,
      () => moveOrderItem(order.id, item.id, moveItemTableId, qty < item.quantity ? qty : undefined),
      `Moved ${qty}× ${item.dishNameSnapshot} to ${target?.name ?? 'table'}`,
      (res) => {
        patchOrder(res.sourceOrder);
        applyOrder(res.targetOrder);
        patchTable(res.targetTable);
        setMovingItem(null);
        billed.reload();
      },
    );
  };

  if (tables.loading && !table) return <Loading label="Opening the table…" />;

  if (!table) {
    return (
      <Empty
        emoji="🔍"
        title="This table doesn't exist"
        message="It may have been renamed or removed. Head back to the floor plan to find it."
        action={
          <Link to="/admin/tables" className={ADMIN_PRIMARY}>
            Back to tables
          </Link>
        }
      />
    );
  }

  const occupied = isOccupied(table);
  const disabled = !table.isActive;
  const url = tableUrl(menu.restaurant.slug, table);
  const menuDishes = menu.dishes.filter(isOrderable);
  const oldest = visitOrders.reduce<string | null>((min, o) => (min === null || o.createdAt < min ? o.createdAt : min), null);
  const elapsedMinutes = oldest ? Math.max(0, Math.floor((now - Date.parse(oldest)) / 60_000)) : 0;
  const draftCount = draft.reduce((n, l) => n + l.qty, 0);

  const copyLink = () => {
    void navigator.clipboard?.writeText(url);
    push('Table link copied');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="w-full">
      <Link to="/admin/tables" className="mb-6 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 transition-colors hover:text-ink">
        <ChevronLeft size={15} /> All tables
      </Link>

      {/* ── Masthead ── */}
      <header className="mb-10 flex animate-rise flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className={cx(DISPLAY, 'wrap-break-word text-[clamp(38px,7vw,64px)] leading-[0.98] tracking-[-0.03em]')}>{table.name}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-ink-3">
            <span className="inline-flex items-center gap-2 font-medium text-ink-2">
              <span
                aria-hidden
                className={cx('size-2.5 rounded-full', disabled ? 'bg-ink-4' : occupied ? 'animate-breathe bg-flame-2' : 'bg-mint')}
              />
              {disabled ? 'Disabled' : occupied ? 'Occupied' : 'Free'}
            </span>
            {occupied && <span className="tnum">{elapsedMinutes}m elapsed</span>}
            <span>
              {table.capacity} seat{table.capacity === 1 ? '' : 's'}
            </span>
          </p>
        </div>
        {occupied && canOrder && (
          <button type="button" className={cx(ADMIN_PRIMARY, 'h-12 gap-2 px-6 text-[15px]')} onClick={() => setBilling(true)}>
            <Receipt size={16} /> Bill / settle
          </button>
        )}
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_16rem]">
        {/* ── What is happening at the table ── */}
        <div className="min-w-0">
          {!occupied ? (
            <div className="animate-rise rounded-3xl bg-surface px-6 py-14 text-center ring-1 ring-hairline ring-inset">
              <h2 className={cx(DISPLAY, 'text-[26px]')}>{disabled ? 'This table is disabled' : 'No one seated here yet'}</h2>
              <p className="mx-auto mt-3 max-w-[44ch] text-[14.5px] leading-relaxed text-ink-3">
                {disabled
                  ? 'Enable it from the panel beside this one before seating anyone.'
                  : canOrder
                    ? "If a diner can't or won't scan the QR themselves, seat them here and place their order on their behalf — the same visit a scan would have started."
                    : 'Ask a manager to seat this table.'}
              </p>
              {canOrder && !disabled && !choosingCustomer && (
                <button
                  type="button"
                  className={cx(ADMIN_PRIMARY, 'mt-7 h-12 px-7 text-[15px]')}
                  disabled={busy}
                  onClick={() => setChoosingCustomer(true)}
                >
                  {pending === 'seat' ? 'Seating…' : 'Seat this table'}
                </button>
              )}
              {choosingCustomer && (
                <SeatCustomer
                  onClose={() => setChoosingCustomer(false)}
                  onSeat={(customer) => {
                    setChoosingCustomer(false);
                    haptic.commit();
                    act(
                      'seat',
                      async () => {
                        const seated = await startTableSession(staff, table.id);
                        rememberSeatedCustomer(seated.currentSessionId ?? '', customer);
                        return seated;
                      },
                      `${table.name} seated`,
                      // A new visit's session code only comes with the list read.
                      () => tables.reload(),
                    );
                  }}
                />
              )}
            </div>
          ) : (
            <>
              {canOrder && (
                <div className="max-w-md">
                  {customerOrder ? (
                    <OrderCustomer order={customerOrder} editable={canChangeCustomer(customerOrder)} onApply={() => visit.reload()} />
                  ) : (
                    <SeatedGuest
                      value={seatedFor}
                      onChange={(c) => {
                        rememberSeatedCustomer(sessionId ?? '', c ?? undefined);
                        setSeatedTick((n) => n + 1);
                      }}
                    />
                  )}
                </div>
              )}
              {canOrder && (
                <Section title="Add to the table" aside={draftCount > 0 ? `${draftCount} on the ticket` : undefined}>
                  <button
                    type="button"
                    onClick={() => setPickingDish(true)}
                    className="group flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl border border-dashed border-hairline-strong text-[14.5px] font-semibold text-ink-2 transition-[color,border-color,background-color] duration-200 hover:border-flame-2/60 hover:bg-flame-2/5 hover:text-ink"
                  >
                    <span className="grid size-6 place-items-center rounded-full bg-flame-2/15 text-flame-1 transition-transform duration-300 ease-spring group-hover:rotate-90">
                      <Plus size={14} />
                    </span>
                    Add a dish for the diner
                  </button>

                  {draft.length > 0 && (
                    <div className="mt-4 animate-rise rounded-2xl bg-surface p-4 ring-1 ring-hairline ring-inset">
                      <ul className="divide-y divide-hairline">
                        {draft.map((line) => {
                          const detail = describe(line);
                          return (
                            <li key={line.key} className="animate-rise py-2.5 first:pt-0">
                             <div className="flex items-center gap-3">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[14.5px] font-semibold">{line.dish.name}</span>
                                {detail && <span className="block truncate text-[12.5px] text-ink-3">{detail}</span>}
                              </span>
                              <QuantityStepper value={line.qty} onChange={(n) => changeQty(line.key, n - line.qty)} size="sm" min={1} />
                              <button
                                type="button"
                                aria-label={`Remove ${line.dish.name}`}
                                onClick={() => changeQty(line.key, -line.qty)}
                                className="grid size-8 place-items-center rounded-full text-ink-4 transition-[color,background-color,scale] hover:bg-surface-2 hover:text-berry active:scale-90"
                              >
                                <X size={15} />
                              </button>
                             </div>
                             <div className="mt-1.5">
                               <LineNote value={line.note} onChange={(note) => setNote(line.key, note)} tone="text-ink-3" />
                             </div>
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-3 flex items-baseline justify-between border-t border-hairline pt-3 text-[13px] text-ink-3">
                        Estimated total
                        <b className="text-[17px] font-bold text-ink tnum">{formatMoney(shownTotal, menu.restaurant.currency)}</b>
                      </p>
                      <div className="mt-4 flex gap-2">
                        <button
                          type="button"
                          className={cx(ADMIN_PRIMARY, 'relative h-11 flex-1 justify-center overflow-hidden')}
                          disabled={busy}
                          onClick={() => {
                            haptic.commit();
                            placeDraft();
                            setDraft([]);
                            setPickingDish(false);
                          }}
                        >
                          <span className="inline-flex items-center gap-2">
                            {pending === 'place' ? 'Placing…' : 'Place order'}
                            <span
                              key={draftCount}
                              className="grid min-w-6 animate-bump place-items-center rounded-full bg-white/20 px-1.5 text-[12.5px] tnum"
                            >
                              {draftCount}
                            </span>
                          </span>
                        </button>
                        <button type="button" className={cx(ADMIN_GHOST, 'h-11')} disabled={busy} onClick={() => setDraft([])}>
                          Discard
                        </button>
                      </div>
                    </div>
                  )}
                </Section>
              )}

              <Section title="This visit" aside={`${openCount} open order${openCount === 1 ? '' : 's'}`}>
                {visit.loading && visitOrders.length === 0 ? (
                  <Loading label="Reading the visit…" />
                ) : visitOrders.length === 0 ? (
                  <p className="text-[14px] leading-relaxed text-ink-3">
                    Nothing ordered yet. Add dishes above, then place the order when the diner is ready.
                  </p>
                ) : (
                  <div className="grid gap-4">
                    {orderedVisitOrders.map((order, i) => (
                      <article
                        key={order.id}
                        className="animate-rise rounded-3xl bg-docket-surface p-5 text-docket-ink ring-1 ring-docket-line sm:p-6"
                        style={{ animationDelay: `${Math.min(i, 8) * 50}ms` }}
                      >
                        <header className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className={cx(DISPLAY, 'text-[16px] tnum')}>{order.reference}</h3>
                            <p className="mt-0.5 text-[12.5px] text-ink-4">
                              {relativeTime(order.createdAt)} · {order.items.length} item
                              {order.items.length === 1 ? '' : 's'}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {canPayOrder(order) && (
                              <button
                                type="button"
                                disabled={busy}
                                className={cx(ADMIN_TINY, 'gap-1.5 bg-mint/14 px-3 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22')}
                                onClick={() => {
                                  setPayOrderId(order.id);
                                  setBilling(true);
                                }}
                              >
                                <RupeeCoin size={15} />
                                Pay this order
                              </button>
                            )}
                            {canCancelOrder(order) && allows('orders:cancel') && (
                              <Confirm
                                label="Cancel order"
                                question="Cancel this order?"
                                confirmLabel="Cancel it"
                                tone="paper"
                                disabled={busy}
                                onConfirm={() =>
                                  act(order.id, () => rejectOrder(staff, order.id, 'Cancelled from the table'), `${order.reference} cancelled`, patchOrder)
                                }
                              />
                            )}
                            <StatusPill status={order.status} label={STATUS_LABEL[order.status]} />
                          </div>
                        </header>
                        <Progress order={order} className="mt-3 rounded-full" />
                        <ul className="mt-2 divide-y divide-hairline">
                          {order.items.map((item) => (
                            <ItemRow key={item.id} order={order} item={item}
                              now={now}
                              canEdit={isTableOpen(order.status) && canOrder}
                              paid={billedQty.get(item.id)}
                              onMove={canMoveItem(order, item) ? () => openMoveItem(order, item) : undefined}
                              onApply={patchOrder}
                              onResync={() => visit.reload()}
                            />
                          ))}
                        </ul>
                      </article>
                    ))}
                  </div>
                )}
              </Section>
            </>
          )}
        </div>

        {/* ── The table itself: quiet housekeeping ── */}
        <aside className="grid content-start gap-8 lg:sticky lg:top-24 lg:self-start">
          {occupied && table.currentSessionToken && (
            <div>
              <h2 className="mb-3 text-[13px] font-semibold text-ink-3">Session code</h2>
              <SessionCode label="Session code" token={table.currentSessionToken} />
              <p className="mt-2 text-[12.5px] leading-snug text-ink-4">What a diner reads back to join from their own phone.</p>
            </div>
          )}

          <div>
            <h2 className="mb-3 text-[13px] font-semibold text-ink-3">QR code</h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={cx(ADMIN_GHOST, 'h-9 px-3.5 text-[13px]')} onClick={() => setShowQr(true)}>
                Show
              </button>
              <button type="button" className={cx(ADMIN_GHOST, 'h-9 gap-1.5 px-3.5 text-[13px]', copied && 'text-mint')} onClick={copyLink}>
                {copied ? (
                  <>
                    <Check size={13} /> Copied
                  </>
                ) : (
                  'Copy link'
                )}
              </button>
              <button
                type="button"
                className={cx(ADMIN_GHOST, 'h-9 px-3.5 text-[13px]')}
                onClick={() => printSingleQr(table, menu.restaurant.name, url, menu.restaurant.logoUrl || undefined)}
              >
                Print
              </button>
            </div>
            {editable && (
              <div className="mt-3">
                <Confirm
                  label="Regenerate code"
                  question="Void the printed code?"
                  confirmLabel="Regenerate"
                  disabled={busy}
                  onConfirm={() => act(table.id, () => regenerateQr(staff, table.id), `${table.name} has a new code — reprint it`, patchTable)}
                />
              </div>
            )}
          </div>

          {editable && (
            <div>
              <h2 className="mb-3 text-[13px] font-semibold text-ink-3">Table settings</h2>
              {renaming ? (
                <div className="animate-rise">
                  <RenameForm
                    table={table}
                    onCancel={() => setRenaming(false)}
                    onSave={(nextName, nextCapacity) => {
                      setRenaming(false);
                      act(
                        table.id,
                        () =>
                          updateTable(staff, table.id, {
                            name: nextName,
                            capacity: nextCapacity,
                          }),
                        'Table updated',
                        patchTable,
                      );
                    }}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-hairline text-[14px] font-semibold">
                  <li>
                    <button
                      type="button"
                      className="flex h-11 w-full items-center text-ink-2 transition-colors hover:text-ink"
                      onClick={() => setRenaming(true)}
                    >
                      Rename / change seats
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      disabled={busy}
                      className="flex h-11 w-full items-center text-ink-2 transition-colors hover:text-ink disabled:opacity-50"
                      onClick={() =>
                        act(
                          table.id,
                          () => setTableActive(staff, table.id, !table.isActive),
                          table.isActive ? `${table.name} disabled` : `${table.name} is seating again`,
                          patchTable,
                        )
                      }
                    >
                      {disabled ? 'Enable table' : 'Disable table'}
                    </button>
                  </li>
                </ul>
              )}
            </div>
          )}

          {occupied && editable && IS_LIVE_API && (
            <div className="border-t border-hairline pt-6">
              <p className="mb-3 text-[12.5px] leading-snug text-ink-4">
                Move this visit to another table. If that table is busy, both bills become one. Not possible once anything has been paid.
              </p>
              <Select
                value={moveTo}
                onChange={setMoveTo}
                options={moveTargets}
                disabled={busy}
                placeholder="Move to…"
                aria-label="Move visit to table"
              />
              {moveTo && (
                <Confirm
                  label="Move"
                  question="Move the visit?"
                  confirmLabel="Move it"
                  disabled={busy}
                  className={cx(ADMIN_TINY, 'mt-2 w-full justify-center ring-1 ring-hairline ring-inset')}
                  onConfirm={moveVisit}
                />
              )}
            </div>
          )}

          {occupied && (
            <div className="border-t border-hairline pt-6">
              <p className="mb-3 text-[12.5px] leading-snug text-ink-4">Ending the visit clears the table for the next party.</p>
              <Confirm
                label="End session"
                question="End the visit with the bill still open?"
                confirmLabel="End it"
                disabled={busy}
                className={cx(ADMIN_TINY, 'w-full justify-center bg-berry/10 text-berry ring-1 ring-berry/25 ring-inset')}
                onConfirm={endSession}
              />
            </div>
          )}
        </aside>
      </div>

      <QrDialog
        table={showQr ? table : null}
        url={url}
        restaurantName={menu.restaurant.name}
        logoUrl={menu.restaurant.logoUrl || undefined}
        onClose={() => setShowQr(false)}
        onCopy={(text) => {
          void navigator.clipboard?.writeText(text);
          push('Table link copied');
        }}
      />

      {pickingDish && (
        <DishTilePicker
          menu={menu}
          busy={busy}
          counts={counts}
          lines={draft}
          describe={describe}
          total={shownTotal}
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
      <PaymentSheet
        table={billing ? table : null}
        orders={visitOrders}
        dishes={menuDishes}
        restaurantName={menu.restaurant.name}
        legalName={menu.restaurant.legalName}
        vatPanNumber={menu.restaurant.vatPanNumber}
        vatRegistered={menu.restaurant.vatRegistered}
        serviceChargeRate={menu.restaurant.serviceChargeRate}
        taxRate={menu.restaurant.taxRate}
        pending={pending}
        billed={billed.data ?? undefined}
        payOrderId={payOrderId}
        onClose={() => {
          setBilling(false);
          setPayOrderId(null);
        }}
        onSettle={(changes) => {
          if (!table.currentSessionId) return Promise.resolve(false);
          const currentSessionId = table.currentSessionId;
          return run(
            table.id,
            () =>
              completePayment(
                staff,
                currentSessionId,
                changes.items,
                changes.method,
                changes.discount,
                changes.endSession,
                changes.redeemPoints,
                changes.customerId,
                changes.credit,
                changes.paidNow,
                changes.dueInDays,
                changes.split,
                changes.shareId,
                changes.paymentMethodConfigId,
                changes.accountId,
                changes.tenders,
              ),
            changes.split ? 'Share paid' : changes.endSession ? `${table.name} paid up and cleared` : `${table.name} paid up`,
          ).then((ok) => {
            if (ok) {
              reloadOrders();
              visit.reload();
              billed.reload();
              if (changes.endSession) tables.reload();
            }
            return ok;
          });
        }}
        onEndSession={endSession}
        onShowQr={() => {
          setBilling(false);
          setShowQr(true);
        }}
      />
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
                  {movingItem.item.quantity}× {movingItem.item.dishNameSnapshot} from {table.name}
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
              {movingItem.item.status === 'PENDING' && movingItem.item.quantity > 1 && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13.5px] font-medium text-ink-2">Quantity to move</span>
                  <QuantityStepper
                    value={moveItemQty}
                    onChange={(n) => setMoveItemQty(Math.max(1, Math.min(movingItem.item.quantity, n)))}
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
                  options={moveTargets.map((t) => ({ value: t.value, label: t.label.replace(' · busy, merge bills', ' · busy') }))}
                  placeholder="Pick a table…"
                />
              </div>

              {movingItem.item.status !== 'PENDING' && (
                <p className="text-[12.5px] leading-relaxed text-ink-3">
                  Already {movingItem.item.status.toLowerCase()} — moves the whole line without re-printing a kitchen ticket.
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
                {pending === `move:${movingItem.item.id}` ? 'Moving…' : 'Move dish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
