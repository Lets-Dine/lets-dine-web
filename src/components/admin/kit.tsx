import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { isPlanError } from '../../api/subscription';
import { APPROVAL_INVALID, APPROVAL_REQUIRED, askForApproval, setApproval } from '../../api/approval';
import type { ApprovalDetails, ApprovalGrant } from '../../api/approval';
import { ApiError } from '../../api/store';
import { formatMoney, symbolFor } from '../../domain/money';
import type { Minor, OrderStatus } from '../../domain/types';
import { haptic } from '../../platform/haptics';
import { useToast } from '../../state/ToastContext';
import { BTN, DISPLAY, cx } from '../ui';
import { Cooking } from '../Cooking';
import { Alert, Check, ChevronDown, ChevronRight, X } from '../icons';

/**
 * The dashboard's vocabulary. It shares the diner app's palette and easings —
 * same restaurant, same brand — but not its proportions: this is a tool used
 * for a whole shift, so it is denser, squarer and quieter, and it leads with
 * numbers rather than photographs.
 */

export const PANEL = 'rounded-2xl bg-docket-surface text-docket-ink ring-1 ring-hairline ring-inset';
export const PANEL_ACCENT = 'rounded-2xl bg-surface ring-1.5 ring-flame/20 ring-inset shadow-sm';
export const PANEL_SUBTLE = 'rounded-2xl bg-surface-2/40 ring-1 ring-hairline ring-inset';
export const PAD = 'p-4 sm:p-5';

export const ADMIN_BTN = `${BTN} h-10 px-4 text-[14px]`;
export const ADMIN_PRIMARY = `${ADMIN_BTN} bg-flame text-white shadow-flame`;
export const ADMIN_GHOST = `${ADMIN_BTN} bg-surface-2 text-ink ring-1 ring-hairline ring-inset`;
export const ADMIN_QUIET = `${ADMIN_BTN} text-ink-3 hover:text-ink`;
export const ADMIN_DANGER = `${ADMIN_BTN} bg-berry/14 text-berry ring-1 ring-berry/30 ring-inset`;
export const ADMIN_TINY =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-semibold transition-move ' +
  'active:scale-95 disabled:pointer-events-none disabled:opacity-35';

export const INPUT_BOX =
  'w-full rounded-xl bg-surface-2 px-3.5 py-2.5 text-[14.5px] text-ink outline-none ring-1 ring-hairline ring-inset ' +
  'placeholder:text-ink-4 focus:ring-[1.5px] focus:ring-flame-2/40 transition-[box-shadow] duration-150';

export const LABEL = 'block text-[12px] uppercase tracking-[0.08em] text-ink-2 font-bold';

export function Panel({
  title,
  hint,
  action,
  children,
  className,
  bare = false,
  variant = 'default',
}: {
  title?: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Skip the inner padding when the panel holds its own rows or a table. */
  bare?: boolean;
  variant?: 'default' | 'accent' | 'subtle';
}) {
  const variantClass = variant === 'accent' ? PANEL_ACCENT : variant === 'subtle' ? PANEL_SUBTLE : PANEL;
  return (
    <section className={cx(variantClass, className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {title && <h2 className="truncate text-[15px] font-semibold tracking-tight">{title}</h2>}
            {hint && <p className="mt-0.5 truncate text-[12.5px] text-ink-3">{hint}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      <div className={bare ? '' : PAD}>{children}</div>
    </section>
  );
}

/** Same look as `Panel`, but the whole thing is a native `<details>` disclosure — no JS state needed. */
export function CollapsiblePanel({
  title,
  hint,
  action,
  children,
  className,
  bare = false,
  variant = 'default',
  defaultOpen = false,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bare?: boolean;
  variant?: 'default' | 'accent' | 'subtle';
  defaultOpen?: boolean;
}) {
  const variantClass = variant === 'accent' ? PANEL_ACCENT : variant === 'subtle' ? PANEL_SUBTLE : PANEL;
  return (
    <details className={cx(variantClass, 'group', className)} open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="shrink-0 text-ink-4 transition-transform duration-150 group-open:rotate-90" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold tracking-tight">{title}</h2>
          {hint && <p className="mt-0.5 text-wrap text-[12.5px] text-ink-3">{hint}</p>}
        </div>
        {action && (
          <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
            {action}
          </div>
        )}
      </summary>
      <div className={cx('border-t border-hairline', bare ? '' : PAD)}>{children}</div>
    </details>
  );
}

/** `purpose` is the page's job in a few words, set in stronger type ahead of the longer `subtitle`. */
export function PageTitle({ title, purpose, subtitle, action }: { title: string; purpose?: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className={cx(DISPLAY, 'text-[26px] sm:text-[30px]')}>{title}</h1>
        {(purpose || subtitle) && (
          <p className="mt-1 max-w-[68ch] text-[13.5px] leading-relaxed text-ink-3">
            {purpose && <span className="font-semibold text-ink">{purpose}</span>} {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}

/* ── Numbers ───────────────────────────────────────────────────────── */

export function StatTile({
  label,
  value,
  sub,
  change,
  emphasis = false,
  variant = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  /** Fraction, where 0.12 is +12%. Null means there is nothing to compare to. */
  change?: number | null;
  emphasis?: boolean;
  variant?: 'default' | 'primary' | 'subtle';
}) {
  const baseClass = variant === 'subtle' ? PANEL_SUBTLE : variant === 'primary' ? PANEL_ACCENT : PANEL;
  return (
    <div className={cx(baseClass, 'px-4 py-3.5', emphasis && 'bg-flame-dim')}>
      <div className="text-[11.5px] font-semibold uppercase tracking-[0.09em] text-ink-4">{label}</div>
      <div className={cx(DISPLAY, 'mt-1.5 text-[24px] tnum sm:text-[27px]')}>{value}</div>
      <div className="mt-1 flex items-center gap-2 text-[12.5px]">
        {change !== undefined && <Change value={change} />}
        {sub && <span className="truncate text-ink-3">{sub}</span>}
      </div>
    </div>
  );
}

export function Change({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className="text-ink-4">no prior figure</span>;
  const rounded = Math.round(value * 100);
  if (rounded === 0) return <span className="text-ink-4">level</span>;
  const up = rounded > 0;
  return (
    <span className={cx('font-semibold tnum', up ? 'text-mint' : 'text-berry')}>
      {up ? '▲' : '▼'} {Math.abs(rounded)}%
    </span>
  );
}

export function Money({ value, currency, className }: { value: Minor; currency: string; className?: string }) {
  return <span className={cx('tnum', className)}>{formatMoney(value, currency)}</span>;
}

/**
 * A dashed tear line across a docket surface (`bg-docket-surface`) — plain
 * between rows, or carrying a torn-off section label. Shared by every screen
 * styled as a printed slip (Payments' ledger, the menu board), so the roll
 * reads the same wherever it shows up.
 */
export function Perforation({ label, thick = false }: { label?: string; thick?: boolean }) {
  if (!label) {
    return <div className={cx('mx-6 border-t border-dashed border-docket-line', thick && 'border-t-2')} />;
  }
  return (
    <div className="relative my-1 flex items-center px-6">
      <div className="h-0 flex-1 border-t border-dashed border-docket-line" />
      <span className="shrink-0 px-3 text-[10px] font-bold tracking-[0.14em] text-docket-inksoft uppercase">{label}</span>
      <div className="h-0 flex-1 border-t border-dashed border-docket-line" />
    </div>
  );
}

/** The rounded slip a docket-styled listing (Payments' ledger, the audit log) renders each section in. */
export const DOCKET_CARD = 'overflow-hidden rounded-[28px] bg-docket-surface text-docket-ink ring-1 ring-docket-line';

/** A docket slip with a display-face heading: the section container for pages that read as one printed ticket per topic. */
export function DocketSection({
  title,
  hint,
  action,
  children,
  className,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx(DOCKET_CARD, className)}>
      <header className="flex items-start justify-between gap-4 px-6 pt-6">
        <div className="min-w-0">
          <h2 className={cx(DISPLAY, 'text-[21px]')}>{title}</h2>
          {hint && <p className="mt-1 max-w-[60ch] text-[13.5px] leading-relaxed text-docket-inksoft">{hint}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
      <div className="px-6 pt-5 pb-6">{children}</div>
    </section>
  );
}

/** Small status pill: "Main", "Disabled", "Working here". */
export function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' | 'flame' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 ring-inset',
        tone === 'warn' && 'bg-berry/10 text-berry ring-berry/25',
        tone === 'flame' && 'bg-flame/12 text-flame-2 ring-flame/25',
        tone === 'plain' && 'bg-surface-2 text-docket-inksoft ring-docket-line',
      )}
    >
      {children}
    </span>
  );
}

/** One figure in a docket ledger's header stats row — the count, the average, the flagged total. */
export function LedgerStat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="px-3 py-4 text-center">
      <div className="text-[10px] font-bold tracking-[0.1em] text-docket-inksoft uppercase">{label}</div>
      <div className="font-display mt-1 text-[18px] font-black tnum">{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-docket-inksoft">{sub}</div>}
    </div>
  );
}

/** Groups rows sharing a calendar day — payments in the till ledger, orders in a table's own history. */
export function dayKey(iso: string): string {
  return new Date(iso).toDateString();
}

/** "Today"/"Yesterday" while recent, the full weekday and date once it isn't. */
export function dayLabel(iso: string): string {
  const at = new Date(iso);
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return at.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

/**
 * Buckets rows into day-groups in the order they're given — callers that want newest-day-first
 * (every listing that uses this so far) sort `rows` newest-first before calling.
 */
export function groupByDay<T>(rows: T[], createdAt: (row: T) => string): T[][] {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = dayKey(createdAt(row));
    const bucket = map.get(key);
    if (bucket) bucket.push(row);
    else map.set(key, [row]);
  }
  return [...map.values()];
}

/** One day's worth of rows in a docket listing — a torn-paper card with a count against its date. */
export function DocketDaySection({
  label,
  count,
  itemLabel,
  children,
}: {
  label: string;
  count: number;
  itemLabel: string;
  children: ReactNode;
}) {
  return (
    <div className={DOCKET_CARD}>
      <div className="flex items-baseline justify-between gap-3 px-6 pt-5 pb-4">
        <h3 className="font-display text-[18px] font-black tracking-tight">{label}</h3>
        <span className="shrink-0 text-[11px] font-bold tracking-wide text-docket-inksoft uppercase">
          {count} {itemLabel}
          {count === 1 ? '' : 's'}
        </span>
      </div>
      <Perforation />
      {children}
    </div>
  );
}

/** The empty/no-matches card for a docket listing, styled as the roll itself rather than a generic panel. */
export function DocketEmpty({ icon, title, message }: { icon: ReactNode; title: string; message: string }) {
  return (
    <div className={DOCKET_CARD}>
      <div className="grid justify-items-center gap-2 px-6 py-14 text-center">
        {icon}
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        <p className="max-w-[38ch] text-[13px] leading-relaxed text-docket-inksoft">{message}</p>
      </div>
    </div>
  );
}

/* ── Status ────────────────────────────────────────────────────────── */

const STATUS_STYLE: Record<OrderStatus, string> = {
  PENDING: 'bg-flame-3/18 text-pending-ink',
  ACCEPTED: 'bg-gold/15 text-gold-ink',
  PREPARING: 'bg-pass/16 text-pass',
  READY: 'bg-mint/16 text-mint-ink',
  OUT_FOR_DELIVERY: 'bg-mint/16 text-mint-ink',
  SETTLE: 'bg-flame-2/18 text-flame-1',
  UNPAID: 'bg-flame-2/18 text-flame-1',
  COMPLETED: 'bg-mint/28 text-mint-ink',
  CANCELLED: 'bg-berry/14 text-berry-ink',
};

export function StatusPill({ status, label }: { status: OrderStatus; label: string }) {
  return (
    <span
      className={cx(
        'inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-2 text-[10px] font-bold uppercase tracking-wider',
        STATUS_STYLE[status],
      )}
    >
      {label}
    </span>
  );
}

/* ── Form fields ───────────────────────────────────────────────────── */

export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  hint?: string;
  /** Replaces the hint, in the error colour. */
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cx('block', className)}>
      <span className={LABEL}>{label}</span>
      <span className="mt-1.5 block">{children}</span>
      {error ? (
        <span role="alert" className="mt-1.5 block text-[12px] text-berry-ink">{error}</span>
      ) : (
        hint && <span className="mt-1.5 block text-[12px] text-ink-4">{hint}</span>
      )}
    </label>
  );
}

export function TextInput({
  value,
  onChange,
  className,
  placeholder,
  maxLength,
  type = 'text',
  autoFocus,
  disabled,
  inputMode,
  autoComplete,
}: {
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  maxLength?: number;
  type?: 'text' | 'email' | 'password' | 'tel';
  autoFocus?: boolean;
  disabled?: boolean;
  inputMode?: 'numeric' | 'tel' | 'email' | 'text';
  autoComplete?: string;
}) {
  return (
    <input
      className={cx(INPUT_BOX, className)}
      value={value}
      type={type}
      placeholder={placeholder}
      maxLength={maxLength}
      autoFocus={autoFocus}
      disabled={disabled}
      inputMode={inputMode}
      autoComplete={autoComplete}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
    />
  );
}

export function TextArea({
  value,
  onChange,
  rows = 3,
  maxLength,
  placeholder,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (next: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  'aria-label'?: string;
}) {
  return (
    <textarea
      aria-label={ariaLabel}
      className={cx(INPUT_BOX, 'resize-y leading-relaxed')}
      value={value}
      rows={rows}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

type SelectPlace = { left: number; width: number; top?: number; bottom?: number };

export function Select<T extends string>({
  value,
  onChange,
  options,
  disabled,
  className,
  placeholder,
  allowNew,
  maxLength,
  autoFocus,
  'aria-label': ariaLabel,
}: {
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  /** Lets a typed value that isn't in `options` be picked as-is. */
  allowNew?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  'aria-label'?: string;
}) {
  const listId = useId();
  const box = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<SelectPlace>({ left: 0, width: 0 });
  const selected = options.find((option) => option.value === value);
  const shownLabel = selected?.label ?? (allowNew ? value : '');
  const raw = (query ?? '').trim();
  const typed = raw.toLowerCase();
  const matches = typed ? options.filter((option) => option.label.toLowerCase().includes(typed)) : options;
  const shown =
    allowNew && raw && !options.some((option) => option.label.toLowerCase() === typed)
      ? [...matches, { value: raw as T, label: `Use “${raw}”` }]
      : matches;
  const cursor = shown.length ? Math.min(active, shown.length - 1) : 0;

  function locate() {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    const above = window.innerHeight - rect.bottom < 220 && rect.top > 220;
    setPlace({
      left: rect.left,
      width: rect.width,
      top: above ? undefined : rect.bottom + 6,
      bottom: above ? window.innerHeight - rect.top + 6 : undefined,
    });
  }

  function openAt(index: number) {
    locate();
    setActive(index < 0 ? 0 : index);
    setOpen(true);
  }

  // The click that opens the menu shouldn't drop a caret on mouseup and undo the selection made on open.
  const keepSelection = useRef(false);

  /** Open on the current value with its text selected, so typing replaces it. Not for opening by typing. */
  function openSelected() {
    openAt(options.findIndex((option) => option.value === value));
    requestAnimationFrame(() => box.current?.select());
  }

  function pick(next: T) {
    onChange(next);
    setQuery(null);
    setOpen(false);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return openSelected();
      const next = e.key === 'ArrowDown' ? Math.min(shown.length - 1, cursor + 1) : Math.max(0, cursor - 1);
      setActive(next);
      menu.current?.children[next]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && shown[cursor]) pick(shown[cursor].value);
      else if (!open) openSelected();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setQuery(null);
      setOpen(false);
    }
  }

  // Not the `autoFocus` attribute: the browser focuses during mount, before `box` is attached, so `onFocus` would
  // open the menu with nothing to measure and it would sit at zero width. Focusing after mount opens it in place.
  useEffect(() => {
    if (!autoFocus) return;
    box.current?.focus();
    // A field inside a section that is still rising in has moved by the time the entrance ends; measure again.
    const settle = setTimeout(() => box.current && document.activeElement === box.current && locate(), 520);
    return () => clearTimeout(settle);
  }, [autoFocus]);

  useLayoutEffect(() => {
    const list = menu.current;
    if (!open || !list) return;
    list.showPopover();
    const follow = () => locate();
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (box.current?.contains(target) || list.contains(target)) return;
      setQuery(null);
      setOpen(false);
    };
    window.addEventListener('resize', follow);
    window.addEventListener('scroll', follow, true);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('resize', follow);
      window.removeEventListener('scroll', follow, true);
      document.removeEventListener('pointerdown', outside, true);
      if (list.matches(':popover-open')) list.hidePopover();
    };
  }, [open]);

  return (
    <span className={cx('relative block w-full', disabled && 'opacity-50', className)}>
      <input
        ref={box}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[cursor] ? `${listId}-${cursor}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        className={cx(INPUT_BOX, 'cursor-text pr-10 hover:bg-surface-3 disabled:cursor-not-allowed', className)}
        value={query ?? shownLabel}
        placeholder={shownLabel || placeholder || 'Choose'}
        maxLength={maxLength}
        onMouseDown={() => {
          if (open) return;
          keepSelection.current = true;
          openSelected();
        }}
        onMouseUp={(e) => {
          if (!keepSelection.current) return;
          keepSelection.current = false;
          e.preventDefault();
        }}
        onFocus={() => {
          if (!open) openSelected();
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          if (!open) openAt(0);
        }}
        onKeyDown={onKey}
      />
      <span className={cx('pointer-events-none absolute inset-y-0 right-3 flex items-center text-ink-4 transition-[color,transform] duration-150', open && 'rotate-180 text-flame-2')}>
        <ChevronDown size={16} />
      </span>
      {open && (
        <div
          ref={menu}
          id={listId}
          popover="manual"
          role="listbox"
          aria-label={ariaLabel}
          style={{ top: place.top ?? 'auto', bottom: place.bottom ?? 'auto', left: place.left, width: place.width, right: 'auto', height: 'auto', margin: 0 }}
          className="max-h-64 overflow-y-auto rounded-xl border-0 bg-surface p-1 text-ink shadow-lift ring-1 ring-hairline ring-inset animate-swap"
        >
          {shown.length === 0 ? (
            <p className="px-3 py-2 text-[13.5px] text-ink-3">No matches</p>
          ) : shown.map((option, index) => (
            <div
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onMouseEnter={() => setActive(index)}
              onClick={(e) => {
                e.stopPropagation();
                pick(option.value);
              }}
              className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-[14px]', index === cursor && 'bg-surface-2')}
            >
              <Check size={14} className={option.value === value ? 'shrink-0 text-flame-2' : 'invisible'} />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
            </div>
          ))}
        </div>
      )}
    </span>
  );
}

/**
 * Prices are entered in whole currency and stored in minor units. The
 * conversion happens once, here, so no screen ever holds a float price.
 */
export function MoneyInput({
  value,
  onChange,
  currency,
}: {
  value: Minor | "";
  onChange: (next: Minor) => void;
  currency: string;
}) {
  const [text, setText] = useState(() => value ? (value / 100).toFixed(2) : '');
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[13.5px] font-semibold text-ink-4">
        {symbolFor(currency)}
      </span>
      <input
        className={cx(INPUT_BOX, 'pl-12 tnum')}
        value={text ?? ''}
        inputMode="decimal"
        placeholder="0.00"
        onChange={(e) => {
          const next = e.target.value.replace(/[^0-9.]/g, '');
          setText(next);
          const parsed = Number.parseFloat(next);
          if (Number.isFinite(parsed)) onChange(Math.round(parsed * 100));
          else if (next === '') onChange(0);
        }}
        onBlur={() => setText(value ? (value / 100).toFixed(2) : '')}
      />
    </span>
  );
}

/** A whole-number field. Quantities are integers of the base unit, so there is nothing to round. */
export function IntInput({ value, onChange, placeholder }: { value: number | ''; onChange: (next: number | '') => void; placeholder?: string }) {
  return (
    <input
      className={cx(INPUT_BOX, 'tnum')}
      inputMode="numeric"
      value={value}
      placeholder={placeholder ?? '0'}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '');
        onChange(digits === '' ? '' : Number.parseInt(digits, 10));
      }}
    />
  );
}

export function PercentInput({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  return (
    <span className="relative block">
      <input
        className={cx(INPUT_BOX, 'pr-9 tnum')}
        value={value ?? ''}
        placeholder="0.00"
        inputMode="decimal"
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ''))}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13.5px] font-semibold text-ink-4">
        %
      </span>
    </span>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        haptic.select();
        onChange(!checked);
      }}
      className={cx(
        'flex w-full items-center justify-between gap-4 rounded-xl px-1 py-2 text-left transition-move',
        'disabled:pointer-events-none disabled:opacity-40',
      )}
    >
      <span className="min-w-0">
        <span className="block text-[14.5px] font-semibold">{label}</span>
        {hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{hint}</span>}
      </span>
      <span
        className={cx(
          'relative h-6.5 w-11 shrink-0 rounded-full transition-colors duration-200 ease-out-quart',
          checked ? 'bg-flame' : 'bg-surface-3',
        )}
        aria-hidden
      >
        <span
          className={cx(
            'absolute top-1 size-4.5 rounded-full shadow-lift transition-move duration-200',
            // `ink` is dark brown in the light theme, which sinks into the orange track; white holds in both themes.
            checked ? 'left-5.5 bg-white' : 'left-1 bg-ink',
          )}
        />
      </span>
    </button>
  );
}

/** A row of choices with one pill that glides to the selected one. Each choice is as wide as its label; the pill is measured, not computed. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  fill = false,
}: {
  value: T;
  onChange: (next: T) => void;
  options: readonly { value: T; label: string }[];
  label: string;
  /** Stretch to the container instead of sizing to the labels. */
  fill?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const selected = options.findIndex((o) => o.value === value);
  // Callers pass fresh arrays each render; only a change in the labels themselves should re-measure.
  const labels = options.map((o) => o.label).join('\u0000');

  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const measure = () => {
      const on = el.children[selected + 1] as HTMLElement | undefined; // child 0 is the pill
      setBox((prev) => {
        const next = on ? { left: on.offsetLeft, width: on.offsetWidth } : null;
        return prev && next && prev.left === next.left && prev.width === next.width ? prev : next;
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    [...el.children].forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [selected, labels]);

  // The scroller wraps a track as wide as its labels, so the pill is placed against the track, not the visible window.
  return (
    <div className={cx('no-scrollbar min-w-0 max-w-full overflow-x-auto rounded-full bg-surface-2 ring-1 ring-hairline ring-inset', fill ? 'block w-full' : 'inline-block align-middle')}>
      <div ref={track} role="tablist" aria-label={label} className="relative flex w-max min-w-full p-1">
        <span
          aria-hidden
          className={cx('absolute inset-y-1 left-0 rounded-full bg-flame shadow-flame transition-[transform,width] duration-400 ease-spring', !box && 'opacity-0')}
          style={box ? { width: box.width, transform: `translateX(${box.left}px)` } : undefined}
        />
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                haptic.tick();
                onChange(o.value);
              }}
              className={cx('relative h-9 whitespace-nowrap px-3.5 text-[13px] font-semibold transition-colors duration-200', fill && 'flex-auto', on ? 'text-white' : 'text-ink-3 hover:text-ink')}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Destructive actions ───────────────────────────────────────────── */

/**
 * Irreversible things ask twice, with the safe answer first — the same bargain
 * the diner side strikes when cancelling an order. Reversible things do not ask
 * at all; they get an undo in the toast instead.
 *
 * The question opens as a modal <dialog> pinned over the button that asked it:
 * everything else sits behind the backdrop and can't be touched until it is
 * answered. Esc or a backdrop click keeps.
 */
export function Confirm({
  label,
  question,
  confirmLabel,
  onConfirm,
  className,
  disabled = false,
  tone = 'default',
}: {
  label: ReactNode;
  question: string;
  confirmLabel: string;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
  /** 'paper' swaps the asking chip to the docket palette — for a control that lives on a `bg-docket-surface`, which the dashboard's own ink/surface tokens don't track. */
  tone?: 'default' | 'paper';
}) {
  const [asking, setAsking] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  const paper = tone === 'paper';

  // Pinned over the trigger, on its line, and kept inside the viewport: a trigger on the right half grows leftward, like the row it sits in.
  // It follows the trigger if the page scrolls or resizes underneath.
  useLayoutEffect(() => {
    const d = box.current;
    const t = trigger.current;
    if (!asking || !d || !t) return;
    if (!d.open) d.showModal();
    const place = () => {
      const r = t.getBoundingClientRect();
      // offset* ignore the entry animation's scale, so the placement is for the chip's settled size.
      const { offsetWidth: width, offsetHeight: height } = d;
      const left = r.left + r.width / 2 > window.innerWidth / 2 ? r.right - width : r.left;
      d.style.left = `${Math.max(8, Math.min(left, window.innerWidth - width - 8))}px`;
      d.style.top = `${Math.max(8, Math.min(r.top + (r.height - height) / 2, window.innerHeight - height - 8))}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [asking]);

  // Closing through the dialog hands focus back to the trigger; `onClose` then unmounts it.
  const keep = () => box.current?.close();

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        className={cx(ADMIN_TINY, paper ? 'text-docket-inksoft hover:text-docket-berry' : 'text-ink-3 hover:text-berry', className)}
        onClick={() => {
          haptic.warn();
          setAsking(true);
        }}
      >
        {label}
      </button>
      {asking &&
        createPortal(
          <dialog
            ref={box}
            aria-label={question}
            // React bubbles a portal's events up the component tree, so a Confirm inside a sheet's <dialog> would close that sheet too.
            onClose={(e) => {
              e.stopPropagation();
              setAsking(false);
            }}
            onCancel={(e) => e.stopPropagation()}
            // Only a click outside the chip is the backdrop; one on the chip's own padding targets the dialog too.
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              if (e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) keep();
            }}
            className={cx(
              'animate-pop fixed inset-auto m-0 flex max-w-[calc(100vw-16px)] items-center gap-1.5 rounded-lg py-1 pl-2.5 pr-1 shadow-deep ring-1 ring-inset outline-none backdrop:bg-black/55 backdrop:backdrop-blur-[2px]',
              paper ? 'bg-docket-surface ring-docket-line' : 'bg-surface-2 ring-hairline',
            )}
          >
            <span className={cx('text-[12.5px]', paper ? 'text-docket-ink' : 'text-ink-2')}>{question}</span>
            {/* First in order, so showModal puts focus on the safe answer. */}
            <button type="button" className={cx(ADMIN_TINY, 'shrink-0', paper ? 'text-docket-ink' : 'text-ink-3')} onClick={keep}>
              <X size={13} /> Keep
            </button>
            <button
              type="button"
              className={cx(ADMIN_TINY, 'shrink-0', paper ? 'bg-docket-berry/16 text-docket-berry' : 'bg-berry/16 text-berry')}
              onClick={() => {
                keep();
                onConfirm();
              }}
            >
              <Check size={13} /> {confirmLabel}
            </button>
          </dialog>,
          document.body,
        )}
    </>
  );
}

/* ── Running a mutation ────────────────────────────────────────────── */

/**
 * Every dashboard action is the same three lines: disable the control, call
 * the API, say what happened. A rejected call is never silent — the server owns
 * the rules, so its refusal is the message worth showing.
 */
export function useCommand() {
  const push = useToast();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);

  const run = useCallback(
    async (key: string, action: () => Promise<unknown>, success?: string, onError?: (message: string) => void): Promise<boolean> => {
      setPending(key);
      try {
        // A payment the person at the till may not make alone comes back asking for a manager. Ask, then try the same thing
        // again with their PIN; a wrong PIN asks again. Giving up is not a failure, so it shows nothing.
        let grant: ApprovalGrant | null = null;
        for (;;) {
          try {
            setApproval(grant);
            await action();
            break;
          } catch (error) {
            const refused = error instanceof ApiError && grant !== null && error.key === APPROVAL_INVALID;
            const needed = error instanceof ApiError && error.key === APPROVAL_REQUIRED;
            if (!refused && !needed) throw error;
            const detail = (error.details ?? {}) as ApprovalDetails & { reasons?: string[] };
            grant = await askForApproval({ reasons: detail.reasons ?? [], details: detail, note: refused ? error.message : undefined });
            if (!grant) return false;
          } finally {
            setApproval(null);
          }
        }
        if (success) {
          haptic.success();
          push(success);
        }
        return true;
      } catch (error) {
        haptic.warn();
        const message = error instanceof ApiError ? error.message : 'That did not go through. Try again.';
        // A form that shows the failure itself asks for it here, so it stays up long enough to read.
        if (onError) onError(message);
        // A refusal because of the plan (a limit, a locked feature, a restriction) has an answer on the Plan page.
        else if (isPlanError(error)) push(message, <Alert size={16} />, { label: 'See plan', onAction: () => navigate('/admin/plan') });
        else push(message, '⚠️');
        return false;
      } finally {
        setPending(null);
      }
    },
    [push, navigate],
  );

  return { pending, busy: pending !== null, run };
}

/* ── Odds and ends ─────────────────────────────────────────────────── */

export function Empty({
  emoji,
  image,
  title,
  message,
  action,
}: {
  emoji?: string;
  image?: string;
  title: string;
  message: string;
  action?: ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-2 px-4 py-12 text-center">
      {image ? (
        <img src={image} alt="" className="mb-1 h-36 w-36 object-contain" />
      ) : emoji ? (
        <div className="text-3xl" aria-hidden>
          {emoji}
        </div>
      ) : null}
      <h3 className="text-[15.5px] font-semibold tracking-tight">{title}</h3>
      <p className="max-w-[40ch] text-[13px] leading-relaxed text-ink-3">{message}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Row({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div style={style} className={cx('flex items-center gap-3 border-b border-hairline px-4 py-3 last:border-0 sm:px-5', className)}>
      {children}
    </div>
  );
}

/** Centred in the page area by default; `compact` keeps it inline for sheets, modals and panels. */
export function Loading({ label = 'Loading…', compact }: { label?: string; compact?: boolean }) {
  return (
    <div role="status" className={cx('grid place-items-center content-center gap-3 text-[13px] text-ink-3', compact ? 'py-16' : 'min-h-[60vh]')}>
      <Cooking />
      {label}
    </div>
  );
}

/** A read-only figure with its unit, used across analytics tables. */
export function Metric({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div>
      <div className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-4">{label}</div>
      <div className={cx('mt-0.5 text-[15px] font-semibold tnum', tone === 'good' && 'text-mint', tone === 'bad' && 'text-berry')}>
        {value}
      </div>
    </div>
  );
}
