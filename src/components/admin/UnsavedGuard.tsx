import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBlocker, useNavigate } from 'react-router-dom';
import { ADMIN_GHOST, ADMIN_PRIMARY } from './kit';

/**
 * Warns before unsaved edits are lost: in-app navigation gets a dialog, and closing or reloading
 * the tab gets the browser's own prompt (which can't be restyled). Render `dialog` once.
 * `leave` and `skip` are for the page's own exits — a save that moves on, an explicit "Leave" —
 * which have already settled the question and must not ask again.
 */
export function useUnsavedGuard(dirty: boolean): { dialog: ReactNode; leave: (to: string) => void; skip: () => void } {
  const navigate = useNavigate();
  const skipped = useRef(false);
  const blocker = useBlocker(() => dirty && !skipped.current);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const skip = () => {
    skipped.current = true;
  };

  // Portalled so an animated (transformed) page wrapper can't turn `fixed` into "pinned to the page".
  const dialog =
    blocker.state === 'blocked' ? createPortal(
      <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" role="presentation" onClick={blocker.reset}>
        <div
          className="animate-pop w-full max-w-sm rounded-3xl bg-surface p-5 text-ink shadow-deep ring-1 ring-hairline ring-inset sm:p-6"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="unsaved-title"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 id="unsaved-title" className="font-display text-[20px] leading-tight font-black">
            Leave without saving?
          </h2>
          <p className="mt-1.5 text-[13.5px] text-ink-3">You have changes that haven't been saved. If you leave now, they'll be lost.</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={ADMIN_GHOST} onClick={blocker.proceed}>
              Discard changes
            </button>
            <button type="button" autoFocus className={ADMIN_PRIMARY} onClick={blocker.reset}>
              Keep editing
            </button>
          </div>
        </div>
      </div>,
      document.body,
    ) : null;

  return {
    dialog,
    skip,
    leave: (to) => {
      skip();
      navigate(to);
    },
  };
}
