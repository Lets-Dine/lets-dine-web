import { useState } from 'react';
import { setDeliveryDiscount } from '../../api/live-admin';
import { formatMoney, symbolFor } from '../../domain/money';
import type { Minor, Order, OrderStatus } from '../../domain/types';
import { useAuth } from '../../state/AuthContext';
import { Plus, Ticket } from '../icons';
import { ADMIN_GHOST, ADMIN_PRIMARY, useCommand } from './kit';
import { cx } from '../ui';

/** Where a delivery can still take a discount: before a courier is handed it, so the cash they collect already carries it. */
export const DISCOUNTABLE: OrderStatus[] = ['PENDING', 'ACCEPTED', 'PREPARING', 'READY'];

/** The shares of the dishes the quick buttons give, the same as the payment sheet's. */
const QUICK = [5, 10, 15];

/**
 * What a delivery will come to with `discount` off its dishes, for showing before it is saved. The rates are read back off the
 * order's own charges; the server recomputes the real total when the discount is saved, and that is the one the courier collects.
 */
export function discountedTotal(order: Pick<Order, 'subtotal' | 'serviceCharge' | 'tax' | 'discount' | 'deliveryFee' | 'total'>, discount: Minor): Minor {
  if (discount === order.discount) return order.total;
  const base = order.subtotal - order.discount;
  const serviceRate = base > 0 ? order.serviceCharge / base : 0;
  const taxRate = base + order.serviceCharge > 0 ? order.tax / (base + order.serviceCharge) : 0;
  const next = Math.max(order.subtotal - discount, 0);
  const service = Math.round(next * serviceRate);
  return next + service + Math.round((next + service) * taxRate) + (order.deliveryFee ?? 0);
}

/**
 * A discount as the payment sheet takes it: 5, 10 or 15% of the dishes in one tap (tap again to clear), or any amount typed.
 * Says when a manager's PIN will be asked for, so nobody is surprised by it. One row where there is room; on a narrow column
 * (the bill roll) the amount drops below the buttons. `onPaper` drops the card and takes the till roll's own inks.
 */
export function DiscountPicker({ subtotal, value, onChange, currency, disabled, onPaper = false }: { subtotal: Minor; value: Minor; onChange: (next: Minor) => void; currency: string; disabled?: boolean; onPaper?: boolean }) {
  const { allows } = useAuth();
  const [text, setText] = useState(() => (value ? (value / 100).toFixed(2) : ''));
  const set = (next: Minor) => {
    setText(next ? (next / 100).toFixed(2) : '');
    onChange(next);
  };
  const over = value > subtotal;
  return (
    <div className="@container grid min-w-0 gap-1.5">
      <div
        className={cx(
          'flex flex-col gap-2.5 @[22rem]:flex-row @[22rem]:items-center @[22rem]:justify-between @[22rem]:gap-2',
          !onPaper && 'rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-hairline ring-inset',
        )}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={cx('grid size-8 shrink-0 place-items-center rounded-full', onPaper ? 'bg-docket-line/60 text-docket-inksoft' : 'bg-surface-2 text-ink-3')}>
            <Ticket size={15} />
          </span>
          <div className="min-w-0">
            <span className={cx('block text-[11.5px] font-medium', onPaper ? 'text-docket-inksoft' : 'text-ink-3')}>Discount {!allows('payments:discount') && '· manager approval'}</span>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {QUICK.map((pct) => {
                const target = Math.round((subtotal * pct) / 100);
                const active = value > 0 && value === target;
                return (
                  <button
                    key={pct}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled || subtotal <= 0}
                    onClick={() => set(active ? 0 : target)}
                    className={cx(
                      'rounded-md px-1.5 py-0.5 text-[11px] font-semibold tnum transition-colors disabled:opacity-40',
                      active ? 'bg-flame text-white' : onPaper ? 'bg-docket-line/60 text-docket-inksoft hover:text-docket-ink' : 'bg-surface-2 text-ink-3 hover:text-ink',
                    )}
                  >
                    {pct}%
                  </button>
                );
              })}
              {value > 0 && (
                <button type="button" disabled={disabled} onClick={() => set(0)} className={cx('rounded-md px-1.5 py-0.5 text-[11px] font-semibold', onPaper ? 'text-docket-inksoft hover:text-docket-ink' : 'text-ink-3 hover:text-ink')}>
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="relative w-full shrink-0 @[22rem]:w-26">
          <span className="sr-only">Discount amount</span>
          <span className={cx('pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12.5px] font-semibold', onPaper ? 'text-docket-inksoft' : 'text-ink-3')}>{symbolFor(currency)}</span>
          <input
            type="text"
            inputMode="decimal"
            value={text}
            placeholder="0.00"
            disabled={disabled}
            aria-invalid={over}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^0-9.]/g, '');
              setText(raw);
              const parsed = Number.parseFloat(raw);
              onChange(Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0);
            }}
            onBlur={() => setText(value ? (value / 100).toFixed(2) : '')}
            className={cx(
              'w-full rounded-xl py-2 pr-2.5 pl-9 text-right text-[13.5px] font-bold tnum ring-1 ring-inset outline-none focus:ring-flame/60 disabled:opacity-40 aria-invalid:ring-berry/60',
              onPaper ? 'bg-docket-surface text-docket-ink ring-docket-line' : 'bg-surface-2 text-ink ring-hairline',
            )}
          />
        </label>
      </div>
      {over && (
        <p role="alert" className="text-[12px] font-semibold text-berry-ink">
          More than the dishes come to ({formatMoney(subtotal, currency)}).
        </p>
      )}
    </div>
  );
}

/**
 * A flat discount on a delivery, set on the bill itself while the order is still in the kitchen. The server works out service
 * charge and tax again on the lower amount, and asks for a manager's PIN when the person here may not give one alone.
 */
export function DeliveryDiscount({ order, onApply }: { order: Order; onApply: (o: Order) => void }) {
  const { pending, run } = useCommand();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(order.discount);
  const money = (n: Minor) => formatMoney(n, order.currency);
  const over = amount > order.subtotal;
  const save = (next: Minor) =>
    void run('discount', async () => onApply(await setDeliveryDiscount(order.id, next)), next > 0 ? `Discount of ${money(next)} saved` : 'Discount removed').then((ok) => ok && setOpen(false));

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => {
          setAmount(order.discount);
          setOpen(true);
        }}
        className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-flame-1 underline-offset-4 hover:underline"
      >
        <Plus size={13} /> {order.discount > 0 ? 'Change discount' : 'Add discount'}
      </button>
    );
  }
  return (
    <form
      className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-2.5 border-t border-dashed border-docket-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!over && amount !== order.discount) save(amount);
      }}
    >
      <DiscountPicker subtotal={order.subtotal} value={amount} onChange={setAmount} currency={order.currency} disabled={pending !== null} onPaper />
      {!over && (
        <p className="text-[12px] leading-snug text-docket-inksoft">
          {amount !== order.discount ? `New total about ${money(discountedTotal(order, amount))}. ` : ''}Taken off the dishes before service charge and tax; the courier collects the new total.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={cx(ADMIN_PRIMARY, 'h-9 px-4 text-[13px]')} disabled={over || amount === order.discount || pending !== null}>
          {pending ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={cx(ADMIN_GHOST, 'h-9 px-4 text-[13px]')} disabled={pending !== null} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
