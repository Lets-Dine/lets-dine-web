import { useEffect, useRef } from 'react';

/**
 * Calls `refresh` when the clock passes `at` (an ISO time, or null for never): a scheduled offer has just started or stopped,
 * so the prices on screen are about to be wrong. Also checks when the tab comes back, because a sleeping phone's timers don't fire.
 */
export function useRefreshAt(at: string | null | undefined, refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => {
    latest.current = refresh;
  });

  useEffect(() => {
    if (!at) return;
    const due = new Date(at).getTime();
    // A second of slack past the boundary, and never a tight loop if this device's clock disagrees with the server's.
    const timer = setTimeout(() => latest.current(), Math.max(due - Date.now() + 1000, 5000));
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() >= due) latest.current();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [at]);
}
