import { useEffect } from 'react';

/**
 * While a sheet or modal is open, the browser's back button does nothing: it pushes a history entry of
 * its own and puts it back whenever it is popped, so the page behind cannot be left by accident with
 * a half-filled form. Closing drops that entry again. The copied state keeps the router's
 * own bookkeeping intact.
 */
export function useDiscardBack(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const hold = () => window.history.pushState(window.history.state, '');
    // A tick late: React's dev double mount runs mount → cleanup → mount in one go, and an immediate
    // push/back pair there left a stray entry behind, so the Back after closing did nothing.
    let held = false;
    const t = window.setTimeout(() => {
      hold();
      held = true;
      window.addEventListener('popstate', hold);
    });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', hold);
      if (held) window.history.back();
    };
  }, [enabled]);
}
