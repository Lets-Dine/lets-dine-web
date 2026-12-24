import { useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAsync } from '../../state/useAsync';
import { IS_LIVE_API } from '../../api/http';
import { reopenDeliveryOrder, stepBackDelivery } from '../../api/live-admin';
import { branchKeyOf, completeDelivery, fetchAssignmentForOrder, settleDelivery } from '../../api/delivery';
import { acceptOrder, advanceDeliveryOrder, advanceOrderItem, deliverOrder, rejectOrder } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import { ADVANCE_LABEL, DELIVERY_ADVANCE_LABEL, ITEM_ADVANCE_LABEL, canCancelOrder, unpaidTotal } from '../../domain/orderStatus';
import type { ItemStatus, Order, OrderItem, OrderStatus } from '../../domain/types';
import { useAuth, useStaff } from '../../state/AuthContext';
import { cx } from '../ui';
import { RupeeCoin } from '../icons';
import { DispatchSheet, HandoverSheet, SettleOrderSheet } from './deliveryFlow';
import { Confirm, useCommand } from './kit';
import { BULK_DONE, nextBulkStage } from './OrderLines';

/** The status colour of an order's one next move, so the button is the colour of where the order is heading. */
export const ACCENT_BUTTON: Record<OrderStatus, string> = {
  PENDING: 'bg-flame-2/14 text-flame-1 ring-1 ring-flame-2/35 ring-inset hover:bg-flame-2/22',
  ACCEPTED: 'bg-gold/14 text-gold-ink ring-1 ring-gold/35 ring-inset hover:bg-gold/22',
  PREPARING: 'bg-pass/14 text-pass-ink ring-1 ring-pass/35 ring-inset hover:bg-pass/22',
  READY: 'bg-mint/14 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22',
  OUT_FOR_DELIVERY: 'bg-mint/14 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22',
  SETTLE: 'bg-flame-2/14 text-flame-1 ring-1 ring-flame-2/35 ring-inset hover:bg-flame-2/22',
  UNPAID: 'bg-mint/14 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22',
  COMPLETED: 'bg-ink-4/14 text-ink-3 ring-1 ring-ink-4/35 ring-inset hover:bg-ink-4/22',
  CANCELLED: 'bg-berry/14 text-berry-ink ring-1 ring-berry/35 ring-inset hover:bg-berry/22',
};

/**
 * A ticket card opens its order's page wherever it is clicked, except on a control (button, link,
 * field) — those keep their own job. Clicks that bubble up from a portal (a sheet or confirm popover
 * opened by one of the card's buttons) sit outside the card's DOM and are ignored too.
 */
export function useOpenOrderPage(order: Pick<Order, 'id'>) {
  const navigate = useNavigate();
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      const target = e.target as HTMLElement;
      if (!e.currentTarget.contains(target) || target.closest('button, a, input, select, textarea, label, [role="button"]')) return;
      navigate(`/admin/orders/${order.id}`);
    },
  };
}

/**
 * The whole-order moves, shared by the pass card and the order sheet so a ticket offers exactly the
 * same next step wherever it is opened: accept, start/plate/serve a whole stage, dispatch, mark
 * delivered, settle a delivery, take a floor payment, or cancel. The caller places the pieces —
 * `move` and `cancel` are the buttons, `sheets` must be rendered once somewhere in the tree.
 */
export function useOrderMoves(
  order: Order,
  {
    onApply,
    onResync,
    onTakePayment,
    paid,
  }: { onApply: (order: Order) => void; onResync: () => void; onTakePayment?: (order: Order) => void; paid?: Map<string, number> },
  {
    moveClass,
    cancelLabel = 'Cancel',
    solid = false,
  }: {
    moveClass: string;
    cancelLabel?: string;
    /** The move as the page's one solid flame control (the order page), instead of a tint in the status colour (cards, sheet). */
    solid?: boolean;
  },
) {
  const staff = useStaff();
  const { allows } = useAuth();
  const { pending, run } = useCommand();
  /** Which delivery sheet is up: choosing a courier before the ticket goes out, or recording the cash when it lands. */
  const [sheet, setSheet] = useState<'dispatch' | 'handover' | 'settle' | null>(null);

  const live = allows('orders:advance') && order.status !== 'COMPLETED' && order.status !== 'CANCELLED';
  const bulk = nextBulkStage(order);
  const isDelivery = order.orderType === 'DELIVERY';
  // The two manual delivery steps only ever apply once the kitchen side is done — a delivery
  // ticket with items still cooking uses the same accept/advance-item controls as dine-in.
  const canDispatch = isDelivery && order.status === 'READY' && allows('orders:advance');
  const canMarkDelivered = isDelivery && order.status === 'OUT_FOR_DELIVERY' && allows('orders:advance');
  const canSettleDelivery = isDelivery && order.status === 'SETTLE' && allows('orders:advance');
  const assignment = useAsync(
    () => (isDelivery && order.status !== 'PENDING' ? fetchAssignmentForOrder(order.id) : Promise.resolve(null)),
    [order.id, order.status, isDelivery],
  );
  const courierRun = assignment.data;

  const apply = (key: string, action: () => Promise<Order>, success?: string) =>
    void run(key, async () => onApply(await action()), success).then((ok) => {
      if (!ok) onResync();
    });

  const advanceAll = (stage: ItemStatus, items: OrderItem[]) =>
    void run(
      `bulk:${order.id}`,
      async () => {
        let latest = order;
        for (const item of items) latest = await advanceOrderItem(staff, order.id, item.id, stage);
        onApply(latest);
      },
      `${items.length === 1 ? '1 dish' : `${items.length} dishes`} ${BULK_DONE[stage]}`,
    ).then((ok) => {
      if (!ok) onResync();
    });

  const SOLID = 'bg-flame text-white shadow-flame ring-0 hover:brightness-110';
  const button = cx(moveClass, 'justify-center', solid ? SOLID : ACCENT_BUTTON[order.status]);
  const busy = pending !== null;

  const move: ReactNode =
    order.status === 'PENDING' && allows('orders:advance') ? (
      <button type="button" disabled={busy} className={button} onClick={() => apply(order.id, () => acceptOrder(staff, order.id, 'PENDING'), `${order.reference} accepted`)}>
        {pending === order.id ? 'Working…' : ADVANCE_LABEL.PENDING}
      </button>
    ) : bulk && live ? (
      <button type="button" disabled={busy} className={button} onClick={() => advanceAll(bulk.stage, bulk.items)}>
        {pending === `bulk:${order.id}` ? 'Working…' : `${ITEM_ADVANCE_LABEL[bulk.stage]}${bulk.items.length > 1 ? ` all ${bulk.items.length}` : ''}`}
      </button>
    ) : canDispatch ? (
      <button type="button" disabled={busy} className={button} onClick={() => setSheet('dispatch')}>
        {pending === order.id ? 'Working…' : DELIVERY_ADVANCE_LABEL.READY}
      </button>
    ) : canMarkDelivered ? (
      <button
        type="button"
        disabled={busy}
        className={button}
        onClick={() =>
          courierRun && courierRun.status === 'ASSIGNED' && courierRun.cashToCollect > 0
            ? setSheet('handover')
            : apply(
                order.id,
                async () => {
                  await completeDelivery(order.id, 0);
                  return deliverOrder(staff, order.id);
                },
                `${order.reference} delivered`,
              )
        }
      >
        {pending === order.id ? 'Working…' : DELIVERY_ADVANCE_LABEL.OUT_FOR_DELIVERY}
      </button>
    ) : canSettleDelivery ? (
      <button type="button" disabled={busy} className={button} onClick={() => setSheet('settle')}>
        {DELIVERY_ADVANCE_LABEL.SETTLE} · {formatMoney(order.total, order.currency)}
      </button>
    ) : order.status === 'UNPAID' && onTakePayment && live ? (
      <button
        type="button"
        disabled={busy}
        className={cx(moveClass, 'justify-center gap-1.5', solid ? SOLID : 'bg-mint/14 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22')}
        onClick={() => onTakePayment(order)}
      >
        <RupeeCoin size={16} /> {order.tableId ? 'Pay this order' : 'Take payment'}
        {/* A closed pass card hasn't read what split shares already paid, so a table order's remainder shows once it opens (and in the sheet). */}
        {order.tableId && !paid ? null : <> · {formatMoney(paid ? unpaidTotal(order, paid) : order.total, order.currency)}</>}
      </button>
    ) : null;

  const pay: ReactNode =
    onTakePayment && live && !isDelivery && !order.paidAt && order.status !== 'PENDING' && order.status !== 'UNPAID' ? (
      <button
        type="button"
        disabled={busy}
        title={order.tableId ? 'Pay this order' : 'Take payment'}
        aria-label={order.tableId ? 'Pay this order' : 'Take payment'}
        className={cx(moveClass, 'flex-none gap-1.5 bg-mint/14 px-3 text-mint-ink ring-1 ring-mint/35 ring-inset hover:bg-mint/22')}
        onClick={() => onTakePayment(order)}
      >
        <RupeeCoin size={16} />
        <span>Pay</span>
      </button>
    ) : null;

  // Until it is settled, a delivery can go back a step: delivered was a mis-tap, or it came back to the kitchen. Settling takes money, so
  // that one is not undone here.
  const backLabel = order.status === 'SETTLE' ? 'Not delivered yet' : 'Bring back from delivery';
  // A manager can undo a settlement that was booked wrongly: it is refunded in full and the order returns to settle, to be corrected and settled again.
  const reopen: ReactNode =
    isDelivery && IS_LIVE_API && order.status === 'COMPLETED' && allows('ledger:manage') ? (
      <Confirm
        label="Reopen settlement"
        question="Refund what was collected in full and return it to settle? You can then correct the discount and settle it again."
        confirmLabel="Reopen"
        disabled={busy}
        onConfirm={() => {
          const reason = window.prompt('Why is this settlement being reopened?', 'Corrected after settlement');
          if (!reason || reason.trim().length < 3) return;
          apply(`reopen:${order.id}`, async () => {
            const reopened = await reopenDeliveryOrder(order.id, reason.trim());
            assignment.reload();
            return reopened;
          }, `${order.reference} reopened for settlement`);
        }}
      />
    ) : null;
  const back: ReactNode =
    isDelivery && IS_LIVE_API && !order.paidAt && (order.status === 'OUT_FOR_DELIVERY' || order.status === 'SETTLE') && allows('orders:advance') ? (
      <Confirm
        label={backLabel}
        question={order.status === 'SETTLE' ? 'Mark it out for delivery again? The cash recorded from the courier is cleared.' : 'Bring it back to ready? The courier is taken off it.'}
        confirmLabel={order.status === 'SETTLE' ? 'Not delivered' : 'Bring it back'}
        disabled={busy}
        onConfirm={() =>
          apply(
            `back:${order.id}`,
            async () => {
              const stepped = await stepBackDelivery(order.id);
              assignment.reload();
              return stepped;
            },
            order.status === 'SETTLE' ? `${order.reference} is out for delivery again` : `${order.reference} is back at ready`,
          )
        }
      />
    ) : null;

  const cancel: ReactNode =
    canCancelOrder(order) && allows('orders:cancel') ? (
      <Confirm
        label={cancelLabel}
        question="Cancel this order?"
        confirmLabel="Cancel it"
        disabled={busy}
        onConfirm={() => apply(order.id, () => rejectOrder(staff, order.id, 'Cancelled from the dashboard'), `${order.reference} cancelled`)}
      />
    ) : null;

  const sheets: ReactNode = (
    <>
      {sheet === 'dispatch' && (
        <DispatchSheet
          branchId={branchKeyOf(staff)}
          order={order}
          discountable={IS_LIVE_API && !assignment.loading && courierRun?.status !== 'ASSIGNED'}
          onDiscounted={onApply}
          onClose={() => setSheet(null)}
          onDispatch={async () => {
            try {
              onApply(await advanceDeliveryOrder(staff, order.id, 'READY'));
              assignment.reload();
            } catch (error) {
              onResync();
              throw error;
            }
          }}
        />
      )}
      {sheet === 'handover' && courierRun && (
        <HandoverSheet
          order={order}
          run={courierRun}
          onClose={() => setSheet(null)}
          onDelivered={async () => {
            try {
              onApply(await deliverOrder(staff, order.id));
              assignment.reload();
            } catch (error) {
              onResync();
              throw error;
            }
          }}
        />
      )}
      {sheet === 'settle' && (
        <SettleOrderSheet
          order={order}
          run={courierRun}
          canPayFee={allows('ledger:manage')}
          onClose={() => setSheet(null)}
          onSettle={async (input) => {
            try {
              onApply(await settleDelivery(staff, branchKeyOf(staff), order, input));
              assignment.reload();
            } catch (error) {
              onResync();
              throw error;
            }
          }}
        />
      )}
    </>
  );

  return { move, pay, back: back ?? reopen, cancel, sheets, courierRun, courierLoading: assignment.loading, live };
}
