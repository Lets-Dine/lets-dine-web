import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { listOrdersByCustomer } from '../../api/staff';
import { formatMoney } from '../../domain/money';
import { STATUS_LABEL, billableItems } from '../../domain/orderStatus';
import type { Order } from '../../domain/types';
import { ADMIN_GHOST, DocketDaySection, DocketEmpty, Loading, StatusPill, dayLabel, groupByDay } from '../../components/admin/kit';
import { ChevronLeft, ChevronRight, Receipt } from '../../components/icons';
import { clockTime } from '../../components/time';
import { DISPLAY, cx } from '../../components/ui';
import { useStaff } from '../../state/AuthContext';

const PAGE = 30;

/** Where an order was eaten, named the way the pass names it. */
const whereOf = (o: Order) =>
  o.orderType === 'DELIVERY' ? 'Delivery' : o.orderType === 'PICKUP' ? 'Pick up' : (o.tableName ?? (o.floorName ? 'Floor order' : 'Quick sale'));

/** Every order one customer has placed, newest first, a page at a time; each opens its own order page. */
export function CustomerOrders() {
  const { id = '' } = useParams();
  const staff = useStaff();
  const passed = (useLocation().state as { name?: string } | null)?.name;
  const [orders, setOrders] = useState<Order[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // A page that resolves after the customer changed belongs to someone else: drop it.
  const current = useRef(id);
  const load = (offset: number) => {
    const forId = id;
    setLoading(true);
    setError(null);
    listOrdersByCustomer(staff, forId, offset, PAGE)
      .then((page) => {
        if (current.current !== forId) return;
        // Offset paging on a live list can repeat a row when a new order lands between pages.
        setOrders((cur) => (offset === 0 ? page.rows : [...cur, ...page.rows.filter((r) => !cur.some((c) => c.id === r.id))]));
        setCount(page.count);
      })
      .catch((e: Error) => current.current === forId && setError(e.message))
      .finally(() => current.current === forId && setLoading(false));
  };
  // Reload only when the customer changes; `load` is recreated every render.
  useEffect(() => {
    current.current = id;
    setOrders([]);
    setCount(0);
    load(0);
  }, [id]);

  const name = passed ?? orders.find((o) => o.customerName)?.customerName ?? null;
  const first = name?.split(/\s+/)[0];
  const currency = orders[0]?.currency ?? '';
  const spent = orders.filter((o) => o.status !== 'CANCELLED').reduce((sum, o) => sum + o.total, 0);
  const days = groupByDay(orders, (o) => o.createdAt);

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <Link to={`/admin/customers/${id}`} className="mb-4 inline-flex items-center gap-1 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ChevronLeft size={15} /> {name ?? 'Customer'}
      </Link>
      <h1 className={cx(DISPLAY, 'animate-rise text-[clamp(32px,5vw,48px)] leading-none tracking-[-0.03em]')}>{first ? `${first}'s orders` : 'Order history'}</h1>
      <p className="mt-3 text-[15px] text-ink-2" aria-live="polite">
        {orders.length === 0 ? ' ' : orders.length < count ? `Showing the latest ${orders.length} of ${count}` : `${count} order${count === 1 ? '' : 's'} · ${formatMoney(spent, currency)} all told`}
      </p>

      <div className="mt-8 grid gap-4">
        {orders.length === 0 && loading ? (
          <Loading label="Pulling their orders…" />
        ) : orders.length === 0 && error ? (
          <DocketEmpty icon={<Receipt size={28} className="text-docket-inksoft/70" />} title="Couldn't load their orders" message={error} />
        ) : orders.length === 0 ? (
          <DocketEmpty icon={<Receipt size={28} className="text-docket-inksoft/70" />} title="No orders yet" message="Orders placed under this customer's phone number will collect here." />
        ) : (
          days.map((day) => (
            <DocketDaySection key={day[0].id} label={dayLabel(day[0].createdAt)} count={day.length} itemLabel="order">
              {day.map((o) => (
                <OrderStub key={o.id} order={o} />
              ))}
            </DocketDaySection>
          ))
        )}
      </div>

      {orders.length > 0 && (orders.length < count || error) && (
        <div className="mt-6 flex flex-col items-center gap-2">
          {error && <p role="alert" className="text-[13.5px] text-berry-ink">Couldn't load more: {error}</p>}
          <button type="button" className={ADMIN_GHOST} disabled={loading} onClick={() => load(orders.length)}>
            {loading ? 'Loading…' : error ? 'Try again' : 'Show older orders'}
          </button>
        </div>
      )}
    </div>
  );
}

function OrderStub({ order: o }: { order: Order }) {
  const lines = billableItems(o.items);
  return (
    <Link
      to={`/admin/orders/${o.id}`}
      className="group flex items-center gap-3.5 border-t border-dashed border-docket-line px-6 py-4 transition-colors first-of-type:border-t-0 hover:bg-docket-line/35 focus-visible:bg-docket-line/35 focus-visible:outline-none"
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <b className="text-[14px] font-bold">{whereOf(o)}</b>
          {o.reference && <span className="text-[11px] text-docket-inksoft tnum">#{o.reference}</span>}
          <span className="text-[11px] text-docket-inksoft tnum">{clockTime(o.createdAt)}</span>
        </span>
        <span className="mt-0.5 block truncate text-[12.5px] text-docket-inksoft">{(lines.length ? lines : o.items).map((i) => `${i.quantity}× ${i.dishNameSnapshot}`).join(', ')}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className={cx('font-display text-[16px] font-black tnum', o.status === 'CANCELLED' && 'text-docket-inksoft line-through')}>{formatMoney(o.total, o.currency)}</span>
        <StatusPill status={o.status} label={STATUS_LABEL[o.status]} />
      </span>
      <ChevronRight size={16} className="shrink-0 text-docket-inksoft/60 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
