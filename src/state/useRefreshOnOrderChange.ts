import { useEffect, useMemo, useRef } from 'react';
import type { Order } from '../domain/types';

/** Today's figures are aggregate queries on the server: a minute behind is fine, re-running them on every plate served is not. */
const MIN_GAP_MS = 60_000;

/**
 * Re-reads figures that are computed on the server (today's revenue, what is selling) whenever an order arrives,
 * completes or is cancelled. Waits a beat so a burst (a whole table paid together) triggers one read, not a dozen,
 * and reads at most once a minute. The page's own load
 * counts as the first read, so the queue arriving just after it doesn't read again.
 */
export function useRefreshOnOrderChange(orders: Order[], reload: () => void, delayMs = 1500) {
  // Which orders are open, nothing more. The figures this feeds count only completed and cancelled orders and how many
  // were placed, so they move only when an order arrives or leaves the open set — never on a status step or a dish
  // being served. Sorted, and blind to the rest of each order, because a socket payload and a fresh list read can
  // describe the same open orders slightly differently (a reconnect's re-read is no change at all).
  const stamp = useMemo(
    () =>
      orders
        .filter((o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED')
        .map((o) => o.id)
        .sort()
        .join('|'),
    [orders],
  );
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
