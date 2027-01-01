import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { X } from '../icons';
import { cx } from '../ui';
import { ADMIN_QUIET } from './kit';

/**
 * The centred frame the money dialogs share (buy, pay out, set balance): a short decision with the page behind it as context. Backdrop, ✕,
 * Cancel and Esc all close through the native dialog, which then calls `onClose`.
 */
export function DialogShell({
  id,
  title,
  sub,
  wide,
  onClose,
  onSubmit,
  actions,
  children,
}: {
  id: string;
  title: string;
  sub: ReactNode;
  /** Room for a two-column row of fields. */ wide?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  // Back closes the dialog, not the page behind it: open pushes an entry of its own, Back pops it, and any other
  // close drops it again, so the next Back reaches the page. The push waits a tick: React's dev double mount runs
  // mount → cleanup → mount in one go, and an immediate push/back pair there left a stray entry that swallowed a Back.
  useEffect(() => {
    let pushed = false;
    let popped = false;
    const t = window.setTimeout(() => {
      window.history.pushState(window.history.state, '');
      pushed = true;
    });
    const pop = () => {
      popped = true;
      ref.current?.close();
    };
    window.addEventListener('popstate', pop);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', pop);
      if (pushed && !popped) window.history.back();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className={cx(
        'm-auto max-h-[calc(100dvh-2rem)] overflow-hidden rounded-3xl bg-surface p-0 text-ink shadow-deep ring-1 ring-hairline-strong outline-none',
        wide ? 'w-[min(38rem,calc(100vw-2rem))]' : 'w-[min(32rem,calc(100vw-2rem))]',
        'backdrop:bg-black/55 backdrop:backdrop-blur-[2px]',
        'transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] starting:scale-95 starting:opacity-0 motion-reduce:starting:scale-100',
      )}
    >
      <form
        className="flex max-h-[calc(100dvh-2rem)] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <header className="flex items-start justify-between gap-3 px-6 pt-6">
          <div className="min-w-0">
            <h2 id={id} className="text-[20px] font-semibold tracking-tight">
              {title}
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-3">{sub}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={(e) => e.currentTarget.closest('dialog')?.close()}
            className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3 ring-1 ring-hairline ring-inset transition-move hover:text-ink active:scale-90"
          >
            <X size={16} />
          </button>
        </header>
        <div className="grid gap-5 overflow-y-auto px-6 pt-5 pb-2">{children}</div>
        <footer className="flex items-center justify-end gap-2 border-t border-hairline px-6 py-4">{actions}</footer>
      </form>
    </dialog>
  );
}

/** Closes the dialog it sits in, which then tells the page through `onClose`. */
export function DialogCancel({ children = 'Cancel', className }: { children?: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={(e) => e.currentTarget.closest('dialog')?.close()} className={cx(ADMIN_QUIET, className)}>
      {children}
    </button>
  );
}

/** One line of "what will happen": an icon, what it is, and the figure. */
export function Effect({ icon, tint, label, children }: { icon: ReactNode; tint: string; label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg', tint)} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink-2">{label}</span>
      <span className="shrink-0 text-right tnum">{children}</span>
    </div>
  );
}
