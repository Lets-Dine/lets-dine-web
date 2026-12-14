/** Long enough that a quick tab switch, which keeps the socket and its live events, costs no refetch. */
export const RETURN_REFETCH_AFTER_MS = 30_000;

/**
 * Calls `fn` when the tab comes back after being hidden for at least `minAwayMs`. A short trip away needs no
 * refetch: the socket stays up and its events still arrive, and if it did drop, its own rejoin resyncs.
 */
export function onReturnAfter(minAwayMs: number, fn: () => void): () => void {
  let hiddenAt = document.hidden ? Date.now() : 0;
  const handler = () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt >= minAwayMs) fn();
  };
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}
