import { useMemo, useRef } from 'react';
import { completeOrderPayment } from '../../api/staff';
import { floorBillSubject } from '../../domain/orderStatus';
import type { Order } from '../../domain/types';
import { useDashboard } from '../../routes/admin/AdminLayout';
import { useStaff } from '../../state/AuthContext';
import { PaymentSheet } from './PaymentSheet';
import { TablePaySheet } from './TablePaySheet';
import { useCommand } from './kit';
import { isOrderable } from './DishOptionsDialog';

/**
 * Takes payment for the one order a screen is paying: a table order opens its table's sheet on this order's
 * lines (the whole tab for staff who can't split); floor and quick-sale orders — and a table order whose visit has
 * ended — are billed on their own.
 * Shared by the Orders pass and the order page.
 */
export function PayOrderHost({ order, onClose, onPaid }: { order: Order | null; onClose: () => void; onPaid: () => void }) {
  const { menu } = useDashboard();
  const staff = useStaff();
  const { pending, run } = useCommand();
  const dishes = useMemo(() => menu.dishes.filter(isOrderable), [menu.dishes]);
  // A table order whose visit has ended can no longer be paid as part of the table's tab; it is billed on its own, like a floor order.
  // Decided once, when this order starts being paid: paying the last share ends the visit, and re-deciding then would drop the
  // table sheet (and its "paid" screen) and open a second, whole-order payment sheet for the same order.
  const route = useRef<{ id: string; table: boolean } | null>(null);
  if (!order) route.current = null;
  else if (route.current?.id !== order.id) route.current = { id: order.id, table: Boolean(order.tableId && !order.sessionEnded) };
  const own = order && !route.current?.table ? order : null;

  return (
    <>
      {order && route.current?.table && <TablePaySheet order={order} onClose={onClose} onPaid={onPaid} />}
      <PaymentSheet
        table={own ? floorBillSubject(own) : null}
        orders={own ? [own] : []}
        dishes={dishes}
        restaurantName={menu.restaurant.name}
        legalName={menu.restaurant.legalName}
        vatPanNumber={menu.restaurant.vatPanNumber}
        vatRegistered={menu.restaurant.vatRegistered}
        serviceChargeRate={menu.restaurant.serviceChargeRate}
        taxRate={menu.restaurant.taxRate}
        pending={pending}
        onClose={onClose}
        onSettle={(changes) => {
          if (!own) return Promise.resolve(false);
          return run(
            own.id,
            () => completeOrderPayment(staff, own, changes.items, changes.method, changes.discount, changes.redeemPoints, changes.customerId, changes.credit, changes.paidNow, changes.dueInDays, changes.paymentMethodConfigId, changes.accountId, changes.tenders),
            `${own.reference} paid up`,
          ).then((ok) => {
            if (ok) onPaid();
            return ok;
          });
        }}
        onEndSession={onClose}
        onShowQr={onClose}
      />
    </>
  );
}
