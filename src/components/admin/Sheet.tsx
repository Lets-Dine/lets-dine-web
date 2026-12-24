import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { DISPLAY, cx } from '../ui';
import { ChevronLeft, X } from '../icons';
import { ADMIN_PRIMARY } from './kit';
import { useDiscardBack } from './useDiscardBack';

/** The sheet's one action, pinned to the bottom so it never scrolls out of reach on a phone. */
export const SHEET_FOOT =
  'sticky bottom-0 z-10 -mx-5 mt-1 flex items-center gap-2 border-t border-hairline bg-surface px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]';
export const FOOT_PRIMARY = cx(ADMIN_PRIMARY, 'h-11 flex-1 text-[15px]');

/**
 * A native <dialog> (focus trap, Esc, backdrop) that slides up on phones and in from the right on wider
 * screens, and leaves the same way. Every way of closing (button, backdrop, Esc) goes through `close`,
 * which plays the exit before the dialog shuts. Same frame as the stock sheets on `admin/Inventory`.
 */
export function Sheet({ label, onClose, wide, holdBack = true, children }: { label: string; onClose: () => void; wide?: boolean; /** False for a sheet that navigates away: the held history entry would be popped back over the new page. */ holdBack?: boolean; children: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useDiscardBack(holdBack);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  const close = () => {
    const el = ref.current;
    if (!el || !el.open || el.hasAttribute('data-closing')) return;
    el.setAttribute('data-closing', '');
    window.setTimeout(() => el.close(), 200);
  };
  return (
    <dialog
      ref={ref}
      // A dialog nested inside this one (a sub-sheet) fires the same events, and React bubbles them up.
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        close();
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
      aria-label={label}
      className={cx(
        'sheet fixed m-0 flex max-h-none flex-col overflow-hidden bg-surface p-0 text-ink shadow-deep outline-none backdrop:bg-black/55 backdrop:backdrop-blur-[2px]',
        'inset-x-0 bottom-0 top-auto max-h-[92dvh] w-full max-w-none rounded-t-3xl',
        'sm:inset-y-0 sm:left-auto sm:right-0 sm:top-0 sm:h-dvh sm:max-h-none sm:rounded-none sm:rounded-l-3xl',
        wide ? 'sm:w-[min(720px,100vw)]' : 'sm:w-[460px]',
      )}
    >
      {children(close)}
    </dialog>
  );
}

/**
 * A fixed fullscreen workspace for a short stepped flow (same frame as PaymentSheetV2): header with title, back and close,
 * progress dots when there is more than one step, the body, and a sticky thumb-zone footer. Esc closes unless busy.
 */
export function FullScreenModal({
  label,
  title,
  subtitle,
  step = 0,
  steps = 1,
  busy = false,
  onBack,
  onClose,
  footer,
  children,
}: {
  label: string;
  title: string;
  subtitle?: string;
  /** Zero-based position among `steps`; dots show only when there is more than one. */
  step?: number;
  steps?: number;
  busy?: boolean;
  /** Shown as a back arrow when set (any step after the first). */
  onBack?: () => void;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);
  const btn = 'grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3 ring-1 ring-hairline ring-inset transition-move hover:text-ink active:scale-90';
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-x-hidden bg-bg text-ink" role="dialog" aria-modal="true" aria-label={label}>
      <header className="flex items-center gap-3 border-b border-hairline px-5 py-3">
        {onBack && (
          <button type="button" aria-label="Back" onClick={onBack} disabled={busy} className={btn}>
            <ChevronLeft size={18} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h2 className={cx(DISPLAY, 'truncate text-[20px]')}>{title}</h2>
          {subtitle && <p className="truncate text-[12.5px] text-ink-3">{subtitle}</p>}
        </div>
        {steps > 1 && (
          <div className="flex gap-1.5" role="img" aria-label={`Step ${step + 1} of ${steps}`}>
            {Array.from({ length: steps }, (_, i) => (
              <span key={i} className={cx('size-2 rounded-full', i <= step ? 'bg-flame-2' : 'bg-hairline')} />
            ))}
          </div>
        )}
        <button type="button" aria-label="Close" onClick={onClose} disabled={busy} className={btn}>
          <X size={16} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-xl content-start gap-4 px-5 py-5">{children}</div>
      </div>
      {footer && (
        <footer className="border-t border-hairline bg-surface px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex w-full max-w-xl items-center gap-2">{footer}</div>
        </footer>
      )}
    </div>
  );
}
