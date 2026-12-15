import { createPortal } from 'react-dom';
import { Check } from '../icons';
import { cx } from '../ui';
import { ADMIN_GHOST, ADMIN_PRIMARY } from './kit';

/**
 * The floating save bar of an editor page: it only exists while there is something to save (or just was), and says so.
 * Same bar as on a person's or a branch's page, so Save and Discard are always in the same place.
 */
export function SaveBar({
  dirty,
  justSaved,
  busy,
  canSave,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  justSaved: boolean;
  busy: boolean;
  canSave: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  // Portalled: a page's entrance animation leaves a transform on its wrapper, which would pin `fixed` to the page, not the screen.
  return createPortal(
    <div
      className={cx(
        'fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 transition-[transform,opacity] duration-500 ease-spring motion-reduce:transition-none',
        dirty || justSaved || busy ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-8 opacity-0',
      )}
    >
      <div role="status" className="flex w-full max-w-lg items-center gap-3 rounded-full bg-surface-2/90 py-2 pr-2 pl-5 shadow-deep ring-1 ring-hairline-strong ring-inset backdrop-blur-xl">
        <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate text-[13.5px] text-ink-2">
          <span aria-hidden className={cx('size-2 shrink-0 rounded-full', justSaved ? 'bg-mint' : 'animate-breathe bg-gold')} />
          {justSaved ? 'Saved' : 'Unsaved changes'}
        </span>
        <button type="button" className={cx(ADMIN_GHOST, 'h-9 px-3.5')} disabled={busy || !dirty} onClick={onDiscard}>
          Discard
        </button>
        <button type="button" className={cx(ADMIN_PRIMARY, 'relative h-9 overflow-hidden px-4')} disabled={!canSave && !justSaved} onClick={onSave}>
          <span aria-hidden className={cx('absolute inset-0 origin-left bg-mint transition-transform duration-500 ease-out-quart motion-reduce:transition-none', justSaved ? 'scale-x-100' : 'scale-x-0')} />
          <span className="relative inline-flex items-center gap-1.5">
            {justSaved ? (
              <>
                <Check size={15} /> Saved
              </>
            ) : busy ? (
              'Saving…'
            ) : (
              'Save'
            )}
          </span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
