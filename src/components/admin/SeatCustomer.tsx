import { useEffect, useState } from 'react';
import { listCustomers } from '../../api/customers';
import { useAsync } from '../../state/useAsync';
import { Search } from '../icons';
import { cx } from '../ui';
import { Avatar } from './Avatar';
import { ADMIN_PRIMARY } from './kit';

export interface SeatedCustomer {
  /** Missing for a guest typed in after seating: they are saved with the first order (see `TableDetailV2`). */
  id?: string;
  name: string;
  phone?: string;
}

/** Who a table was seated for. Nothing is stored on the visit: the id rides along with its first order, as the new-order flow does with a guest. */
const KEY = (sessionId: string) => `seated-for:${sessionId}`;
export function rememberSeatedCustomer(sessionId: string, customer: SeatedCustomer | undefined) {
  try {
    if (customer) sessionStorage.setItem(KEY(sessionId), JSON.stringify(customer));
    else sessionStorage.removeItem(KEY(sessionId));
  } catch {
    // Private mode: the order simply isn't pre-assigned.
  }
}
export function readSeatedCustomer(sessionId: string | null | undefined): SeatedCustomer | null {
  if (!sessionId) return null;
  try {
    const raw = sessionStorage.getItem(KEY(sessionId));
    return raw ? (JSON.parse(raw) as SeatedCustomer) : null;
  } catch {
    return null;
  }
}

/**
 * Shown after "Seat this table", in place of its button: most tables are walk-ins, so seating without anyone is the
 * main action, and a regular is one tap on a short list (recent visitors first, narrowing as you type) so their orders
 * and points land on them from the first dish. Either choice seats the table; Cancel seats nobody.
 */
export function SeatCustomer({ onSeat, onClose }: { onSeat: (customer?: SeatedCustomer) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(id);
  }, [q]);
  const found = useAsync(() => listCustomers({ q: debounced, limit: 4 }), [debounced]);
  const rows = found.data?.rows ?? [];

  return (
    <div className="mx-auto mt-7 grid w-full max-w-sm animate-rise gap-2 text-left" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <label className="relative block">
        <span className="sr-only">Search customers by name or phone</span>
        <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-4" />
        <input
          autoFocus
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Seat for a regular? Name or phone"
          className="h-11 w-full rounded-xl bg-surface-2 pr-3 pl-10 text-[14.5px] text-ink outline-none ring-1 ring-hairline ring-inset placeholder:text-ink-4 focus:ring-[1.5px] focus:ring-flame-2/50"
        />
      </label>

      {rows.length > 0 && (
        <ul className="divide-y divide-hairline overflow-hidden rounded-xl bg-surface-2 ring-1 ring-hairline ring-inset">
          {rows.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onSeat({ id: c.id, name: c.name })} className="flex h-11 w-full items-center gap-2.5 px-3 text-left transition-colors hover:bg-surface-3 focus-visible:bg-surface-3 focus-visible:outline-none">
                <Avatar name={c.name} className="size-6 text-[11px]" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{c.name}</span>
                <span className="shrink-0 text-[12.5px] text-ink-3 tnum">{c.phone}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.data && rows.length === 0 && debounced.trim() !== '' && <p className="px-1 text-[13px] text-ink-3">Nobody matches that.</p>}
      {found.error && <p className="px-1 text-[13px] text-berry-ink">Couldn’t search just now. You can still seat the table.</p>}

      <div className="mt-1 flex items-center gap-2">
        <button type="button" onClick={() => onSeat()} className={cx(ADMIN_PRIMARY, 'h-11 flex-1 px-5 text-[14.5px]')}>
          Seat without a customer
        </button>
        <button type="button" onClick={onClose} className="h-11 rounded-full px-4 text-[14px] font-semibold text-ink-3 transition-colors hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
