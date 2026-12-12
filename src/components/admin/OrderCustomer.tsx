import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { setOrderCustomer } from '../../api/staff';
import type { Order } from '../../domain/types';
import { useStaff } from '../../state/AuthContext';
import { X } from '../icons';
import { cx } from '../ui';
import { Avatar } from './Avatar';
import { PosCustomer } from './PosCustomer';
import type { SeatedCustomer } from './SeatCustomer';
import type { Guest } from './PosCustomer';

/**
 * Who an order is for, on one line: their name (to their profile) and phone (to call), with Change and Remove while the
 * order is still open. No one yet, or Change pressed, opens the same search the till uses. The server upserts a new
 * guest by phone, and at a table moves the whole visit — said once, after the change lands, instead of as standing text.
 */
export function OrderCustomer({ order, onApply, editable, newTab }: { order: Order; onApply: (order: Order) => void; editable: boolean; newTab?: boolean }) {
  const staff = useStaff();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const visit = Boolean(order.tableId) && !order.floorName;
  const name = order.customerName;
  const has = Boolean(order.customerId || name);

  useEffect(() => {
    if (!applied) return;
    const id = setTimeout(() => setApplied(null), 5000);
    return () => clearTimeout(id);
  }, [applied]);

  const change = (guest: Guest | null) => {
    setBusy(true);
    setError(null);
    setApplied(null);
    setOrderCustomer(staff, order.id, guest)
      .then((next) => {
        onApply(next);
        if (visit) setApplied(guest ? `${guest.name} is now on every open order of this visit.` : 'Customer taken off every open order of this visit.');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not change the customer.'))
      .finally(() => {
        setBusy(false);
        setChanging(false);
      });
  };

  if (!editable && !has) return null;
  const picking = editable && (!has || changing);

  return (
    <div className="min-w-0">
      {picking ? (
        <PosCustomer key={changing ? 'change' : 'add'} value={null} defaultOpen={changing} onClose={() => setChanging(false)} onChange={change} disabled={busy} />
      ) : (
        <CustomerRow
          name={name}
          phone={order.customerPhone}
          href={order.customerId ? `/admin/customers/${order.customerId}` : undefined}
          newTab={newTab}
          busy={busy}
          onChange={editable ? () => setChanging(true) : undefined}
          onRemove={editable ? () => change(null) : undefined}
        />
      )}
      {error && (
        <p role="alert" className="mt-1 text-[12.5px] font-semibold text-berry-ink">
          {error}
        </p>
      )}
      {applied && (
        <p role="status" className="mt-1 text-[12.5px] text-ink-3">
          {applied}
        </p>
      )}
    </div>
  );
}

/** One customer on one line: name (to their profile), phone (to call), and Change / Remove when the caller allows them. */
export function CustomerRow({
  name,
  phone,
  href,
  newTab,
  busy,
  onChange,
  onRemove,
}: {
  name: string | null | undefined;
  phone?: string | null;
  href?: string;
  newTab?: boolean;
  busy?: boolean;
  onChange?: () => void;
  onRemove?: () => void;
}) {
  const label = name ?? 'Customer';
  return (
    <div className={cx('flex min-h-10 items-center gap-2.5 transition-opacity', busy && 'pointer-events-none opacity-60')}>
      <Avatar name={name ?? '?'} className="size-7 text-[12px]" />
      <span className="min-w-0 flex-1 truncate">
        {href ? (
          <Link to={href} target={newTab ? '_blank' : undefined} rel={newTab ? 'noreferrer' : undefined} className="text-[14.5px] font-semibold text-ink hover:text-flame-1 hover:underline">
            {label}
          </Link>
        ) : (
          <span className="text-[14.5px] font-semibold text-ink">{label}</span>
        )}
        {phone && (
          <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="ml-2.5 text-[13px] text-ink-3 tnum hover:text-flame-1 hover:underline">
            {phone}
          </a>
        )}
      </span>
      {onChange && (
        <button type="button" onClick={onChange} className="h-9 rounded-lg px-2.5 text-[13.5px] font-semibold text-flame-3 transition-colors hover:bg-surface-3">
          Change
        </button>
      )}
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label="Remove customer" className="grid size-9 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-surface-3 hover:text-ink">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * A table that is seated but has no order yet: nothing server-side to change, so who it is for is kept in the browser
 * (see `rememberSeatedCustomer`) and goes onto the first order. Same line and same search as an order's customer.
 */
export function SeatedGuest({ value, onChange }: { value: SeatedCustomer | null; onChange: (customer: SeatedCustomer | null) => void }) {
  const [changing, setChanging] = useState(false);
  if (!value || changing) {
    return (
      <PosCustomer
        key={changing ? 'change' : 'add'}
        value={null}
        defaultOpen={changing}
        onClose={() => setChanging(false)}
        onChange={(g) => {
          onChange(g ? { id: g.id, name: g.name, phone: g.phone } : null);
          setChanging(false);
        }}
      />
    );
  }
  return <CustomerRow name={value.name} phone={value.phone} onChange={() => setChanging(true)} onRemove={() => onChange(null)} />;
}
