import { useEffect, useId, useRef, useState } from 'react';
import type { Restaurant } from '../../domain/types';
import { useToast } from '../../state/ToastContext';
import { RestaurantMark } from '../RestaurantMark';
import { ChevronDown, Download, Star } from '../icons';
import { DISPLAY, cx } from '../ui';
import { QrImage, downloadSlip, printSlips } from './QrCard';
import type { SlipContent } from './QrCard';

/**
 * The restaurant's name in the dashboard frame, opening a small card with what a manager reaches
 * for when someone asks "what's your link?" — the public homepage URL and its code, ready to copy,
 * print or save. The code carries the same slug-only URL as the restaurant's public homepage.
 */
export function RestaurantCard({
  restaurant,
  fallbackName,
  className,
  nameClassName,
  align = 'left',
  tile = false,
  compact = false,
}: {
  restaurant: Restaurant | undefined;
  fallbackName: string;
  className?: string;
  nameClassName?: string;
  align?: 'left' | 'right';
  /** A framed tile with a chevron, so it reads as something that opens. */
  tile?: boolean;
  /** Just the logo, for the collapsed sidebar rail. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const name = restaurant?.name ?? fallbackName;
  if (!restaurant) return <div className={cx(className, nameClassName)}>{name}</div>;

  const url = `${window.location.origin}/r/${restaurant.slug}`;
  const slip: SlipContent = { title: restaurant.name, hint: 'Scan to see our menu and order', url, logoUrl: restaurant.logoUrl || undefined };

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch {
      toast('Could not copy. Select the link and copy it by hand.', '⚠️');
    }
  }

  return (
    <div ref={root} className={cx('relative', className)}>
      <button
        type="button"
        title="Restaurant info and QR"
        aria-label={compact ? `${name}, restaurant info and QR` : undefined}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        className={cx('group flex w-full min-w-0 items-center gap-2 text-left', compact && 'justify-center', tile ? cx('rounded-lg transition-colors hover:bg-surface-2/70', compact ? 'p-1' : 'p-2') : 'rounded-lg')}
      >
        <RestaurantMark name={name} logoUrl={restaurant.logoUrl} className={tile ? 'size-9 text-[16px]' : 'size-8 text-[15px]'} />
        {!compact && <span className={cx('min-w-0 truncate', nameClassName)}>{name}</span>}
        {compact ? null : tile ? (
          <ChevronDown size={15} className={cx('ml-auto shrink-0 text-ink-4 transition-[transform,color] duration-200 ease-out-quart group-hover:text-ink-2', open && 'rotate-180')} />
        ) : (
          <ChevronDown size={16} className={cx('shrink-0 text-ink-4 transition-transform group-hover:text-flame-3', open && 'rotate-180')} />
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={`${name} profile`}
          className={cx(
            'absolute top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl bg-surface-2 p-4 shadow-xl shadow-black/30 ring-1 ring-hairline ring-inset',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          <div className="flex items-center gap-3">
            <RestaurantMark name={name} logoUrl={restaurant.logoUrl} className="size-14 text-[24px]" />
            <div className="min-w-0">
              <p className={cx(DISPLAY, 'text-[22px] leading-tight text-balance')}>{restaurant.name}</p>
              {restaurant.tagline && <p className="mt-0.5 text-[13px] text-ink-3">{restaurant.tagline}</p>}
            </div>
          </div>
          {restaurant.avgRating != null && restaurant.ratingCount > 0 && (
            <p className="mt-2 flex items-center gap-1 text-[12.5px] font-semibold text-ink-2 tnum">
              <Star size={13} className="text-gold" />
              {restaurant.avgRating.toFixed(1)}
              <span className="font-normal text-ink-4">· {restaurant.ratingCount} ratings</span>
            </p>
          )}

          <div className="mx-auto mt-4 size-44 overflow-hidden rounded-xl p-2 ring-1 ring-hairline ring-inset bg-paper">
            <QrImage value={url} logoUrl={restaurant.logoUrl || undefined} />
          </div>

          <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">Restaurant link</p>
          <p className="mt-0.5 break-all text-[12.5px] text-ink-2 select-all">{url}</p>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void copy()}
              className="h-10 rounded-xl bg-flame text-[13px] font-bold text-white transition-transform active:translate-y-px"
            >
              Copy link
            </button>
            <button
              type="button"
              onClick={() => printSlips([slip], restaurant.name, 'restaurant QR') || toast('Allow pop-ups to print.', '⚠️')}
              className="h-10 rounded-xl bg-surface text-[13px] font-bold text-ink ring-1 ring-hairline ring-inset transition-transform active:translate-y-px"
            >
              Print QR
            </button>
          </div>
          <div className="mt-2 flex justify-center gap-4">
            <button
              type="button"
              onClick={() => downloadSlip(slip, restaurant.name)}
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-3 hover:text-ink"
            >
              <Download size={14} />
              Download
            </button>
            <a href={url} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-ink-3 hover:text-ink">
              Open page
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
