import { useCallback, useEffect, useId, useRef } from 'react';
import type { ToggleEvent } from 'react';
import { Help } from '../icons';

const WIDTH = 256;
const EDGE = 16;
const GAP = 8;

/**
 * A small "?" beside a label that explains it in plain words. Hover shows it on a mouse; a click or tap toggles it;
 * tapping elsewhere, Esc or scrolling closes it. A real button driving a native popover, so it sits in the top layer
 * (never clipped by a scrolling panel), keyboard and screen readers get it for free, and iOS opens it on tap.
 * Goes beside a heading, not inside it, so the explanation is not read as part of the heading's name.
 */
export function HelpTip({ label, text }: { label: string; text: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const viaMouse = useRef(false);

  const isOpen = () => tip.current?.matches(':popover-open') ?? false;
  // One stable function, so the scroll listener added on open is the same one removed on close.
  const hide = useCallback(() => {
    if (tip.current?.matches(':popover-open')) tip.current.hidePopover();
  }, []);
  useEffect(() => () => window.removeEventListener('scroll', hide, true), [hide]);

  // Below the "?", lined up with it, kept inside the viewport.
  const place = () => {
    const el = tip.current;
    const r = button.current?.getBoundingClientRect();
    if (!el || !r) return;
    const width = Math.min(WIDTH, window.innerWidth - EDGE * 2);
    el.style.width = `${width}px`;
    el.style.left = `${Math.min(Math.max(EDGE, r.left - 12), window.innerWidth - width - EDGE)}px`;
    el.style.top = `${r.bottom + GAP}px`;
  };

  const onToggle = (e: ToggleEvent<HTMLDivElement>) => {
    const el = tip.current;
    const r = button.current?.getBoundingClientRect();
    if (e.newState !== 'open') {
      window.removeEventListener('scroll', hide, true);
      return;
    }
    if (!el || !r) return;
    // Now it has a height: flip above when it would run off the bottom.
    if (r.bottom + GAP + el.offsetHeight > window.innerHeight - GAP) el.style.top = `${Math.max(GAP, r.top - GAP - el.offsetHeight)}px`;
    // Fixed in place, so it would drift off its label on scroll: close instead.
    window.addEventListener('scroll', hide, { capture: true, passive: true });
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-label={`What does “${label}” mean?`}
        onPointerDown={(e) => {
          viaMouse.current = e.pointerType === 'mouse';
        }}
        onClick={(e) => {
          // Hovering already opened it; a mouse click should not toggle it straight back shut. A keyboard
          // press (detail 0) always toggles, whatever pointer was used before.
          if (viaMouse.current && e.detail > 0 && isOpen()) e.preventDefault();
        }}
        // Hover is for a real mouse only: a tap fires enter/leave too, which would open and shut it around the click.
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse' || isOpen()) return;
          place();
          tip.current?.showPopover();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') hide();
        }}
        className="inline-grid size-7 shrink-0 cursor-help place-items-center rounded-full text-ink-4 transition-colors hover:text-ink-2 focus-visible:text-ink-2 focus-visible:outline-2 focus-visible:outline-flame-1"
      >
        <Help size={15} />
      </button>
      <div
        ref={tip}
        id={id}
        popover="auto"
        role="tooltip"
        onBeforeToggle={(e) => {
          if (e.newState === 'open') place();
        }}
        onToggle={onToggle}
        className="m-0 rounded-xl bg-surface-3 px-3.5 py-2.5 text-left font-sans text-[13.5px] leading-snug font-semibold text-ink shadow-[0_1px_2px_rgb(0_0_0/0.2),0_16px_32px_-12px_rgb(0_0_0/0.55)] ring-1 ring-hairline-strong ring-inset [inset:auto] open:animate-tip-in motion-reduce:open:animate-none"
      >
        <span className="mb-1 flex items-center gap-1.5 text-[11.5px] leading-tight tracking-wide text-ink-3">
          <span aria-hidden className="size-1.5 rounded-full bg-flame shadow-[0_0_8px_rgb(255_110_50/0.7)]" />
          {label}
        </span>
        {text}
      </div>
    </>
  );
}
