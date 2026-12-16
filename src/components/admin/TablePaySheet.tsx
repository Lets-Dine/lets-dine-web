import { useMemo } from 'react';
import { IS_LIVE_API } from '../../api/http';
import { addOrderItem, completePayment, endTableSession, fetchBilledItems, fetchOrdersBySession, removeOrderItem } from '../../api/staff';
import type { Order } from '../../domain/types';
import { useAuth, useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from '../../routes/admin/AdminLayout';
import { useCommand } from './kit';
import { PaymentSheet } from './PaymentSheet';
import type { CustomerPayQr } from './PaymentSheet';
import { isOrderable } from './DishOptionsDialog';

/**
 * Paying one table order without leaving the page it was opened from. It rides on split
 * billing — the order's lines come up already taken as one share — so it is live tables
 * only and manager-only, like the split itself.
 */
function eligible(order: Order, canSplit: boolean): boolean {
  return IS_LIVE_API && Boolean(order.tableId) && !order.sessionEnded && order.status !== 'CANCELLED' && order.status !== 'COMPLETED' && canSplit;
}

/** Whether "Pay this order" should show: a table order with at least one line no share has paid yet. */
export function useCanPayTableOrder(order: Order): boolean {
  const { allows } = useAuth();
  const ok = eligible(order, allows('payments:split'));
  const billed = useAsync(() => (ok ? fetchBilledItems(order.sessionId) : Promise.resolve(null)), [order.sessionId, ok]);
  if (!ok || !billed.data) return false;
  const paid = new Map(billed.data.map((b) => [b.orderItemId, b.quantity]));
  return order.items.some((i) => i.status !== 'CANCELLED' && i.quantity > (paid.get(i.id) ?? 0));
}

/** The split-bill sheet for `order`'s table visit, opened on that order's lines (or, with `wholeVisit`, on everything not yet paid). Mount it only while paying. */
export function TablePaySheet({
  order,
  onClose,
  onPaid,
  wholeVisit = false,
  onCustomerQr,
}: {
  order: Order;
  onClose: () => void;
  onPaid: () => void;
  wholeVisit?: boolean;
  onCustomerQr?: (next: CustomerPayQr | null) => void;
}) {
  const staff = useStaff();
  const { allows } = useAuth();
  const { menu, applyOrder } = useDashboard();
  const { pending, run } = useCommand();
  const visit = useAsync(() => fetchOrdersBySession(staff, order.sessionId), [staff, order.sessionId]);
  const billed = useAsync(() => fetchBilledItems(order.sessionId), [order.sessionId]);
  const dishes = useMemo(() => menu.dishes.filter(isOrderable), [menu.dishes]);

  // The sheet picks its starting selection when it mounts, so it waits for the visit and its paid lines.
  if (!visit.data || !billed.data) return null;
  const table = { id: order.tableId!, name: order.tableName ?? 'Table', qrToken: order.tableId! };
  const settled = () => {
    onPaid();
    visit.reload();
    billed.reload();
  };

  // Adding or removing a dish answers with that order, and leaves what was already paid as it was: no lists to read again.
  const patchVisit = (next: Order) => {
    applyOrder(next);
    visit.set((list) => list && (list.some((o) => o.id === next.id) ? list.map((o) => (o.id === next.id ? next : o)) : [...list, next]));
    return true;
  };
  const edit = (key: string, action: () => Promise<Order>) => {
    let next: Order;
    return run(key, async () => {
      next = await action();
    }).then((ok) => (ok ? patchVisit(next) : ok));
  };

  return (
    <PaymentSheet
      table={table}
      orders={visit.data}
      dishes={dishes}
      restaurantName={menu.restaurant.name}
      legalName={menu.restaurant.legalName}
      vatPanNumber={menu.restaurant.vatPanNumber}
      vatRegistered={menu.restaurant.vatRegistered}
      serviceChargeRate={menu.restaurant.serviceChargeRate}
      taxRate={menu.restaurant.taxRate}
      pending={pending}
      billed={billed.data}
      payOrderId={wholeVisit ? undefined : order.id}
      onClose={onClose}
      onSettle={(c) =>
        run(
          table.id,
          () => completePayment(staff, order.sessionId, c.items, c.method, c.discount, c.endSession, c.redeemPoints, c.customerId, c.credit, c.paidNow, c.dueInDays, c.split, c.shareId, c.paymentMethodConfigId, c.accountId, c.tenders),
          c.split ? 'Share paid' : `${table.name} paid up`,
        ).then((ok) => {
          if (ok) settled();
          return ok;
        })
      }
      onEndSession={() => {
        // Ending a visit is a tables permission the till role may not have: for them this button only closes the sheet.
        if (!allows('tables:edit')) return onClose();
        void run(table.id, () => endTableSession(staff, table.id), `${table.name}'s visit ended`).then((ok) => {
          if (!ok) return;
          settled();
          onClose();
        });
      }}
      onShowQr={onClose}
      // A share names saved order lines, so here a change is saved to the order at once (the whole-bill sheet keeps it as a draft).
      editItems={{
        add: (dishId) => edit(`add:${dishId}`, () => addOrderItem(staff, order.tableId!, dishId)),
        remove: (orderId, itemId) => edit(`rm:${itemId}`, () => removeOrderItem(staff, orderId, itemId)),
      }}
      onCustomerQr={onCustomerQr}
    />
  );
}
