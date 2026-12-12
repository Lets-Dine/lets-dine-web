import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { playNewOrderSound } from '../platform/sound';

/** A single chime is easy to miss; while something still waits it sounds again at this pace. */
const REPEAT_MS = 45_000;

/**
 * Keeps nagging until the queue is dealt with: re-sounds the new-order alert and puts the count in the tab title
 * ("(3) Orders") so it shows from another tab. Stops the moment `count` reaches zero.
 */
export function useUnseenAlert(count: number, sound = true) {
  const { pathname } = useLocation();
  const waiting = count > 0;

  useEffect(() => {
    if (!waiting || !sound) return;
    const id = setInterval(playNewOrderSound, REPEAT_MS);
    return () => clearInterval(id);
  }, [waiting, sound]);

  // Re-runs on navigation too: the new page sets its own title first, then this prefixes it.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, '');
    document.title = waiting ? `(${count}) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [count, waiting, pathname]);
}
