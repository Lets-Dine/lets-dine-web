import { useEffect, useMemo, useRef } from 'react';
import type { Order } from '../domain/types';

/** Today's figures are aggregate queries on the server: a minute behind is fine, re-running them on every plate served is not. */
const MIN_GAP_MS = 60_000;

/**
 * Re-reads figures that are computed on the server (today's revenue, what is selling) whenever the live order list
 * changes — a status moving, an item being served, an order arriving. Waits a beat so a burst of changes (a whole
 * table's items served together) triggers one read, not a dozen, and reads at most once a minute. The page's own load
 * counts as the first read, so the queue arriving just after it doesn't read again.
 */
export function useRefreshOnOrderChange(orders: Order[], reload: () => void, delayMs = 1500) {
  const stamp = useMemo(() => orders.map((o) => `${o.id}:${o.status}:${o.items.map((i) => i.status).join(',')}`).join('|'), [orders]);
  const first = useRef(true);
  const lastRead = useRef(0);
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });

  useEffect(() => {
    if (first.current) {
      first.current = false;
      lastRead.current = Date.now();
      return;
    }
    const wait = Math.max(delayMs, lastRead.current + MIN_GAP_MS - Date.now());
    const timer = setTimeout(() => {
      lastRead.current = Date.now();
      latest.current();
    }, wait);
    return () => clearTimeout(timer);
  }, [stamp, delayMs]);
}
