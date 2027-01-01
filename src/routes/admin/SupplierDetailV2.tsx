import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { formatQty } from '../../api/inventory';
import { MONEY_ACCOUNT_TYPE_LABEL } from '../../api/moneyAccounts';
import { adjustSupplierBalance, fetchAllSupplierDeliveries, fetchAllSupplierPrices, fetchSupplier, logSupplierIssue, paySupplier, priceLabel, updateSupplier } from '../../api/suppliers';
import type { IngredientPrice, SupplierDelivery, SupplierDetail as Detail } from '../../api/suppliers';
import { ADMIN_GHOST, ADMIN_PRIMARY, ADMIN_QUIET, Empty, Field, Loading, MoneyInput, Segmented, Select, TextInput, useCommand } from '../../components/admin/kit';
import { Avatar } from '../../components/admin/CustomerSheet';
import { PurchaseDialog } from '../../components/admin/PurchaseDialog';
import { ReturnSheet } from '../../components/admin/ReturnSheet';
import { DateRangePicker } from '../../components/admin/DateRangePicker';
import { DialogCancel, DialogShell, Effect } from '../../components/admin/MoneyDialog';
import { compact, niceCeiling } from '../../components/admin/RevenueTrendChart';
import { Tip } from '../../components/admin/Tip';
import { useUnsavedGuard } from '../../components/admin/UnsavedGuard';
import { ArrowUpRight, Bank, Box, Cash, Check, ChevronLeft, Move, Phone, Plus, Ticket, WhatsApp, X } from '../../components/icons';
import { DISPLAY, cx } from '../../components/ui';
import { formatMoney } from '../../domain/money';
import { phoneError } from '../../domain/phone';
import type { Minor, PaymentMethod } from '../../domain/types';
import { useAuth } from '../../state/AuthContext';
import { useMoneyAccounts } from '../../state/queries';
import { useAsync } from '../../state/useAsync';
import { useDashboard } from './AdminLayout';
import { DeliveryTable, ISSUES } from './SupplierDetail';

const day = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dayShort = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
});
const dayLong = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const monthShort = new Intl.DateTimeFormat(undefined, { month: 'short' });
const monthLong = new Intl.DateTimeFormat(undefined, {
  month: 'long',
  year: 'numeric',
});

type Kind = 'today' | 'week' | 'month' | 'year' | 'custom';
/** A preset, or a custom from–to (`YYYY-MM-DD`, both inclusive). */
interface Period {
  kind: Kind;
  from: string;
  to: string;
}
const KINDS: { value: Kind; label: string; previous: string }[] = [
  { value: 'today', label: 'Today', previous: 'yesterday by this time' },
  { value: 'week', label: 'This week', previous: 'last week by this day' },
  { value: 'month', label: 'This month', previous: 'last month by this date' },
  { value: 'year', label: 'This year', previous: 'last year by this date' },
  {
    value: 'custom',
    label: 'Custom range',
    previous: 'the same stretch just before',
  },
];
const kindOf = (k: Kind) => KINDS.find((x) => x.value === k) as (typeof KINDS)[number];
const iso = (d: Date) => d.toLocaleDateString('en-CA');
const fromIso = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d);
};
/** What a caption calls the period: "this month", or the custom dates. */
function periodLabel(p: Period): string {
  if (p.kind !== 'custom') return kindOf(p.kind).label.toLowerCase();
  return p.from === p.to ? day.format(fromIso(p.from)) : `${dayShort.format(fromIso(p.from))} – ${day.format(fromIso(p.to))}`;
}

type Tab = 'profile' | 'finance' | 'activity';
const TABS: { value: Tab; label: string }[] = [
  { value: 'profile', label: 'Profile' },
  { value: 'finance', label: 'Finance' },
  { value: 'activity', label: 'Activity' },
];

/** How many rows the detail endpoint returns for payments, returns and problems. */
const PAGE = 20;

const CARD = 'rounded-3xl bg-surface px-5 py-5 ring-1 ring-hairline ring-inset sm:px-6';
const TITLE = 'text-[16.5px] font-semibold tracking-tight';
const ROW = 'flex items-baseline justify-between gap-3 border-b border-hairline py-2.5 text-[14px] first:pt-0 last:border-0 last:pb-0';
const TH = 'px-3 py-2.5 text-[12.5px] font-semibold text-ink-3 first:pl-4 last:pr-4';
const TD = 'px-3 py-3 first:pl-4 last:pr-4';

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** Opened from a route (`/admin/suppliers/:name?v=2`), or inside `SupplierModal` with `name` and `onClose`. */
export function SupplierDetailV2({ name: given, onClose }: { name?: string; onClose?: () => void } = {}) {
  const { name: routed = '' } = useParams();
  const name = given ?? routed;
  const found = useAsync(() => fetchSupplier(name), [name]);

  if (found.error && !found.loading && !found.data)
    return (
      <Empty
        emoji="⚠️"
        title="Couldn't load this supplier"
        message={found.error.message}
        action={
          <button type="button" className={ADMIN_GHOST} onClick={found.reload}>
            Try again
          </button>
        }
      />
    );
  if (found.loading && found.data?.name.toLowerCase() !== name.toLowerCase()) return <Loading label="Opening their file…" />;
  if (!found.data)
    return (
      <Empty
        emoji="🔍"
        title="Supplier not found"
        message="They may have been removed, or the link is out of date."
        action={
          onClose ? (
            <button type="button" className={ADMIN_GHOST} onClick={onClose}>
              Back to suppliers
            </button>
          ) : (
            <Link to="/admin/suppliers" className={ADMIN_GHOST}>
              Back to suppliers
            </Link>
          )
        }
      />
    );
  return <Page key={found.data.name} item={found.data} reload={found.reload} onClose={onClose} />;
}

/**
 * Any admin page can open a supplier over itself: `?supplier=<name>` in the URL. The layout renders this once, so a
 * `SupplierLink` anywhere opens the same full-screen view. Back closes it; a pasted link opens straight onto it.
 */
export function SupplierModalHost() {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const name = params.get('supplier');
  if (!name) return null;
  // Opened by a click: step back, so Back doesn't reopen it. Opened from a pasted link: just drop it from the URL.
  const close = () =>
    (state as { supplierOpened?: boolean } | null)?.supplierOpened
      ? navigate(-1)
      : setParams(
          (p) => {
            p.delete('supplier');
            p.delete('supplierTab');
            return p;
          },
          { replace: true },
        );
  return <SupplierModal name={name} onClose={close} />;
}

/** A supplier's name that opens their page over the current one, keeping whatever else the URL holds. */
export function SupplierLink({ name, className, children }: { name: string; className?: string; children?: ReactNode }) {
  const { search } = useLocation();
  const next = new URLSearchParams(search);
  next.set('supplier', name);
  next.delete('supplierTab');
  return (
    <Link to={{ search: `?${next}` }} state={{ supplierOpened: true }} className={className}>
      {children ?? name}
    </Link>
  );
}

/**
 * The supplier's page over the list, full screen. A fixed layer rather than a native modal <dialog>: sheets and the
 * adjust dialog open in the top layer above it, toasts (z-90) stay visible, and the page's B/P/A keys keep working.
 * Esc closes it unless a dialog or popover inside has Esc of its own.
 */
export function SupplierModal({ name, onClose }: { name: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const scroll = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = scroll;
      back?.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], :popover-open')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={name} className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-bg text-ink outline-none">
      <div className="mx-auto w-full max-w-[96rem] px-4 pt-5 pb-10 sm:px-8 sm:pt-7">
        <SupplierDetailV2 name={name} onClose={onClose} />
      </div>
    </div>
  );
}

type Open = 'buy' | 'pay' | 'adjust' | null;

function Page({ item, reload, onClose }: { item: Detail; reload: () => void; onClose?: () => void }) {
  const { allows } = useAuth();
  const { menu } = useDashboard();
  const currency = menu.restaurant.currency;
  const canManage = allows('inventory:manage');

  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  // Over another page, its own `?tab=` may already mean something there.
  const tabKey = onClose ? 'supplierTab' : 'tab';
  const tab: Tab = TABS.find((t) => t.value === params.get(tabKey))?.value ?? 'profile';
  // Keeps the history entry's state, which says whether a click opened this (see SupplierModalHost).
  const setTab = (next: Tab) =>
    setParams(
      (p) => {
        p.set(tabKey, next);
        return p;
      },
      { replace: true, state },
    );

  // Refetch only when a buy or a return changed the history, not on a payment, an issue or an edit.
  const history = useAsync(() => fetchAllSupplierDeliveries(item.name), [item.name, item.deliveriesTotal, item.returns[0]?.id]);
  const prices = useAsync(() => fetchAllSupplierPrices(item.name), [item.name, item.deliveriesTotal]);
  const [open, setOpen] = useState<Open>(null);
  const [returning, setReturning] = useState<SupplierDelivery | null>(null);

  // B buys, A adjusts: the same keys the header buttons show. Never while typing or with a sheet up.
  useEffect(() => {
    if (!canManage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase();
      const next: Open = k === 'b' ? 'buy' : k === 'a' ? 'adjust' : null;
      if (!next) return;
      e.preventDefault();
      setOpen(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canManage]);

  const changed = () => {
    setOpen(null);
    reload();
  };

  return (
    <div className="w-full animate-rise">
      <Header item={item} canManage={canManage} currency={currency} onOpen={setOpen} onClose={onClose} />
      <Tabs value={tab} onChange={setTab} />

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-6">
        {tab === 'profile' && (
          <TwoCol
            side={
              <>
                <DetailsCard item={item} canManage={canManage} oldest={history.data?.at(-1)?.receivedAt ?? null} onSaved={reload} />
                <BalanceCard item={item} canManage={canManage} currency={currency} onOpen={setOpen} onMore={() => setTab('finance')} />
                <ProblemsCard item={item} canManage={canManage} preview={3} onLogged={reload} />
              </>
            }
          >
            <History state={history}>{(rows) => <ProfileMain rows={rows} prices={prices.data ?? item.prices} pricesLoading={!prices.data && !prices.error} currency={currency} />}</History>
          </TwoCol>
        )}
        {tab === 'finance' && (
          <TwoCol side={<BalanceCard item={item} canManage={canManage} currency={currency} onOpen={setOpen} full />}>
            <LedgerCard item={item} currency={currency} />
            <ReturnsCard item={item} currency={currency} />
          </TwoCol>
        )}
        {tab === 'activity' && (
          <TwoCol side={<ProblemsCard item={item} canManage={canManage} onLogged={reload} />}>
            <DeliveriesCard item={item} rows={history.data} failed={!!history.error && !history.loading} currency={currency} onReturn={canManage ? setReturning : undefined} />
          </TwoCol>
        )}
      </div>

      {open === 'buy' && <PurchaseDialog supplier={item.name} currency={currency} onClose={() => setOpen(null)} onSaved={reload} />}
      {open === 'pay' && <PayDialog item={item} currency={currency} onClose={() => setOpen(null)} onDone={changed} />}
      {open === 'adjust' && <AdjustDialog item={item} currency={currency} onClose={() => setOpen(null)} onDone={changed} />}
      {returning && <ReturnSheet supplier={item.name} delivery={returning} currency={currency} onClose={() => setReturning(null)} onSaved={reload} />}
    </div>
  );
}

/** A narrow column of facts beside the wide column of figures; stacked, the facts come first. */
function TwoCol({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
      <div className="grid content-start gap-5">{side}</div>
      <div className="grid min-w-0 content-start gap-5">{children}</div>
    </div>
  );
}

function History({
  state,
  children,
}: {
  state: {
    data: SupplierDelivery[] | null;
    error: Error | null;
    loading: boolean;
    reload: () => void;
  };
  children: (rows: SupplierDelivery[]) => ReactNode;
}) {
  if (state.error && !state.loading)
    return (
      <div className={cx(CARD, 'grid place-items-center gap-3 py-16 text-center')}>
        <p className="text-[13.5px] text-ink-3">Their purchase history couldn't be loaded.</p>
        <button type="button" onClick={state.reload} className="text-[13px] font-semibold text-flame-1">
          Try again
        </button>
      </div>
    );
  if (!state.data)
    return (
      <div className={CARD}>
        <Loading label="Adding up their deliveries…" compact />
      </div>
    );
  return <>{children(state.data)}</>;
}

/* ── Header ───────────────────────────────────────────────────────── */

function Header({ item, canManage, currency, onOpen, onClose }: { item: Detail; canManage: boolean; currency: string; onOpen: (o: Open) => void; onClose?: () => void }) {
  const digits = item.phone.replace(/\D/g, '');
  const wa = `https://wa.me/${digits.length === 10 ? '977' + digits : digits}`;
  const back = 'mb-4 inline-flex items-center gap-0.5 text-[13px] font-semibold text-ink-3 hover:text-ink';

  return (
    <header>
      {onClose ? (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-berry/14 px-3.5 text-[13px] font-semibold text-berry-ink ring-1 ring-inset ring-berry/30 hover:bg-berry/22"
          >
            <X size={15} /> Close
          </button>
        </div>
      ) : (
        <Link to="/admin/suppliers" className={cx(back, '-ml-1')}>
          <ChevronLeft size={16} /> Suppliers
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={item.name} size={56} />
          <div className="min-w-0">
            <h1 className={cx(DISPLAY, 'truncate text-[clamp(24px,3vw,30px)] leading-tight tracking-[-0.015em]')}>{item.name}</h1>
            <p className="mt-0.5 text-[14.5px] text-ink-3">
              <BalanceText balance={item.balance} currency={currency} />
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {digits && (
            <>
              <a href={`tel:${digits}`} aria-label={`Call ${item.name}`} className="inline-flex size-10 items-center justify-center rounded-full bg-gold/14 text-gold-ink ring-1 ring-inset ring-gold/30 hover:bg-gold/22">
                <Phone size={16} />
              </a>
              <a href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${item.name}`} className="inline-flex size-10 items-center justify-center rounded-full bg-mint/14 text-mint-ink ring-1 ring-inset ring-mint/30 hover:bg-mint/22">
                <WhatsApp size={16} />
              </a>
              <span className="mx-1 hidden h-6 w-px bg-hairline sm:block" aria-hidden />
            </>
          )}
          {canManage && (
            <>
              <ActionButton label="Adjust balance" keyHint="A" onClick={() => onOpen('adjust')} />
              <ActionButton label="Buy stock" keyHint="B" icon={<Plus size={15} />} primary onClick={() => onOpen('buy')} />
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/** A signed balance in words: positive is to pay, negative is to collect. */
const sideOf = (b: Minor) => (b > 0 ? 'To pay' : b < 0 ? 'To collect' : 'Settled');
const toneOf = (b: Minor) => (b > 0 ? 'text-berry-ink' : b < 0 ? 'text-mint-ink' : 'text-ink');

function BalanceText({ balance, currency }: { balance: Minor; currency: string }) {
  if (balance === 0) return <>Nothing to pay or collect</>;
  return (
    <>
      {sideOf(balance)} <span className={cx('font-semibold tnum', toneOf(balance))}>{formatMoney(Math.abs(balance), currency)}</span>
    </>
  );
}

function ActionButton({ label, keyHint, icon, primary, onClick }: { label: string; keyHint: string; icon?: ReactNode; primary?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-keyshortcuts={keyHint} className={cx(primary ? ADMIN_PRIMARY : ADMIN_GHOST, 'gap-2 pr-2.5')}>
      {icon}
      {label}
      <kbd
        className={cx('hidden h-5 min-w-5 place-items-center rounded-md px-1 font-sans text-[11px] font-semibold sm:grid', primary ? 'bg-white/20 text-white' : 'bg-surface text-ink-4 ring-1 ring-hairline ring-inset')}
      >
        {keyHint}
      </kbd>
    </button>
  );
}

function Tabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: ReactKeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + TABS.length) % TABS.length;
    onChange(TABS[next].value);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label="Supplier" className="no-scrollbar mt-6 flex gap-7 overflow-x-auto border-b border-hairline">
      {TABS.map((t, i) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`tab-${t.value}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={on ? `panel-${t.value}` : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cx('relative -mb-px h-11 shrink-0 text-[14.5px] font-semibold transition-colors', on ? 'text-ink' : 'text-ink-3 hover:text-ink')}
          >
            {t.label}
            <span aria-hidden className={cx('absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-flame-1 transition-transform duration-300 ease-out', on ? 'scale-x-100' : 'scale-x-0')} />
          </button>
        );
      })}
    </div>
  );
}

/* ── Cards ────────────────────────────────────────────────────────── */

function Card({ title, hint, action, children, className }: { title: string; hint?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const id = `card-${title.toLowerCase().replace(/\W+/g, '-')}`;
  return (
    <section aria-labelledby={id} className={cx(CARD, className)}>
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 id={id} className={cx(TITLE, 'flex flex-wrap items-baseline gap-x-2.5')}>
          {title}
          {hint && <span className="text-[12.5px] font-normal tracking-normal text-ink-3">{hint}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function TextButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 rounded-full px-2.5 py-1 text-[13px] font-semibold text-flame-1 transition-move hover:bg-surface-2 active:scale-95">
      {children}
    </button>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-[13.5px] leading-relaxed text-ink-3">{children}</p>;
}

function DetailsCard({ item, canManage, oldest, onSaved }: { item: Detail; canManage: boolean; oldest: string | null; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const issueTotal = ISSUES.reduce((n, i) => n + item.issueCounts[i.kind], 0);
  const rows: [string, string | null][] = [
    ['Phone', item.phone || null],
    ['Note', item.note || null],
    ['Supplying since', oldest ? day.format(new Date(oldest)) : null],
    ['Last delivery', item.lastDeliveryAt ? day.format(new Date(item.lastDeliveryAt)) : null],
    ['Deliveries', item.deliveriesTotal ? String(item.deliveriesTotal) : null],
    [
      'Record',
      issueTotal === 0
        ? 'No problems logged'
        : ISSUES.filter((i) => item.issueCounts[i.kind] > 0)
            .map((i) => `${item.issueCounts[i.kind]} ${i.noun}`)
            .join(' · '),
    ],
  ];

  return (
    <Card title="Supplier details" action={canManage && item.id && !editing && <TextButton onClick={() => setEditing(true)}>Edit</TextButton>}>
      {editing && item.id ? (
        <EditDetails id={item.id} phone={item.phone} note={item.note} onDone={() => setEditing(false)} onSaved={onSaved} />
      ) : (
        <dl className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] gap-x-4 gap-y-3 text-[14px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-3">{k}</dt>
              <dd className={cx('min-w-0 wrap-break-word tnum', v ? 'text-ink' : 'text-ink-4')}>{v ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {item.id === null && (
        <p className="mt-4 border-t border-hairline pt-3 text-[13px] leading-relaxed text-ink-3">
          This name only appears on deliveries.{' '}
          <Link to="/admin/suppliers" className="font-semibold text-flame-1">
            Save it as a supplier
          </Link>{' '}
          to keep a phone number and notes.
        </p>
      )}
    </Card>
  );
}

function EditDetails({ id, phone: startPhone, note: startNote, onDone, onSaved }: { id: string; phone: string; note: string; onDone: () => void; onSaved: () => void }) {
  const { busy, run } = useCommand();
  const [phone, setPhone] = useState(startPhone);
  const [note, setNote] = useState(startNote);
  const dirty = phone.trim() !== startPhone || note.trim() !== startNote;
  const guard = useUnsavedGuard(dirty);
  return (
    <form
      className="grid gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void run('save', () => updateSupplier(id, { phone: phone.trim(), note: note.trim() }), 'Saved').then((ok) => ok && (onSaved(), onDone()));
      }}
    >
      {guard.dialog}
      <Field label="Phone" error={phoneError(phone.trim())}>
        <TextInput value={phone} onChange={setPhone} maxLength={30} type="tel" />
      </Field>
      <Field label="Note">
        <TextInput value={note} onChange={setNote} maxLength={300} placeholder="Delivers before 8am" />
      </Field>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !dirty || !!phoneError(phone.trim())} className={ADMIN_PRIMARY}>
          Save
        </button>
        <button type="button" onClick={onDone} className={ADMIN_QUIET}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function BalanceCard({ item, canManage, currency, onOpen, onMore, full }: { item: Detail; canManage: boolean; currency: string; onOpen: (o: Open) => void; onMore?: () => void; full?: boolean }) {
  const b = item.balance;
  const last = item.payments.find((p) => p.kind === 'PAYMENT');
  // What has come off what was bought on credit: payments both ways, plus adjustments either way.
  const settled = item.credit - b;
  return (
    <Card title="Balance" action={onMore && <TextButton onClick={onMore}>Finance</TextButton>} className={cx(b > 0 && 'bg-berry/[0.06] ring-berry/30', b < 0 && 'bg-mint/[0.07] ring-mint/30')}>
      {b !== 0 && <p className={cx('mb-1.5 text-[13px] font-semibold', toneOf(b))}>{sideOf(b)}</p>}
      <p className={cx(DISPLAY, 'text-[34px] leading-none tnum', toneOf(b))}>{formatMoney(Math.abs(b), currency)}</p>
      <p className="mt-2 text-[13px] text-ink-3">{b > 0 ? 'You owe them.' : b < 0 ? 'They owe you.' : 'All settled. Deliveries “On credit” start a balance.'}</p>

      {full && (
        <dl className="mt-4 grid gap-2 border-t border-hairline pt-4 text-[13.5px]">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-3">Bought on credit, after returns</dt>
            <dd className="tnum">{formatMoney(item.credit, currency)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-ink-3">Paid or adjusted, net</dt>
            <dd className="tnum">
              {settled >= 0 ? '−' : '+'}
              {formatMoney(Math.abs(settled), currency)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-t border-hairline pt-2 font-semibold">
            <dt>{b === 0 ? 'Balance' : sideOf(b)}</dt>
            <dd className={cx('tnum', toneOf(b))}>{formatMoney(Math.abs(b), currency)}</dd>
          </div>
        </dl>
      )}

      {!full && last && (
        <p className="mt-3 text-[13px] text-ink-3">
          Last paid <span className="text-ink-2 tnum">{formatMoney(last.amount, currency)}</span> on {day.format(new Date(last.createdAt))}
        </p>
      )}

      {canManage && (
        <div className="mt-4 flex flex-wrap gap-2">
          {item.owed > 0 && (
            <button type="button" onClick={() => onOpen('pay')} className={ADMIN_PRIMARY}>
              Pay out
            </button>
          )}
          <button type="button" onClick={() => onOpen('adjust')} className={ADMIN_GHOST}>
            Adjust balance
          </button>
        </div>
      )}
    </Card>
  );
}

function ProblemsCard({ item, canManage, preview, onLogged }: { item: Detail; canManage: boolean; preview?: number; onLogged: () => void }) {
  const { busy, run } = useCommand();
  const [all, setAll] = useState(false);
  const shown = preview && !all ? item.issues.slice(0, preview) : item.issues;
  return (
    <Card title="Problems" action={preview && item.issues.length > preview && <TextButton onClick={() => setAll((a) => !a)}>{all ? 'Show less' : 'Show all'}</TextButton>}>
      {canManage && (
        <div className="mb-4 flex flex-wrap gap-2">
          {ISSUES.map((i) => (
            <button
              key={i.kind}
              type="button"
              disabled={busy}
              onClick={() => void run('issue', () => logSupplierIssue({ supplier: item.name, kind: i.kind }), `Noted: ${i.noun}`).then((ok) => ok && onLogged())}
              className={cx(ADMIN_GHOST, 'h-8 px-3 text-[13px]')}
            >
              {i.label}
              {item.issueCounts[i.kind] > 0 && <span className="ml-1 text-ink-3 tnum">{item.issueCounts[i.kind]}</span>}
            </button>
          ))}
        </div>
      )}
      {item.issues.length === 0 ? (
        <Note>Nothing logged. A clean record is worth knowing about.</Note>
      ) : (
        <ul>
          {shown.map((i) => (
            <li key={i.id} className={ROW}>
              <span className="font-semibold">{ISSUES.find((x) => x.kind === i.kind)?.label ?? 'Other'}</span>
              <span className="truncate text-[13px] text-ink-3">
                {day.format(new Date(i.createdAt))}
                {i.createdByName ? ` · ${i.createdByName}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ── Profile: overview, summary, items ────────────────────────────── */

type Unit = 'hour' | 'day' | 'week' | 'month';

interface Bucket {
  start: Date;
  end: Date;
  purchased: Minor;
  returned: Minor;
  discount: Minor;
  count: number;
}

interface ItemLine {
  id: string;
  name: string;
  unit: string;
  qty: number;
  spent: Minor;
  count: number;
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => {
  const x = new Date(d.getFullYear(), d.getMonth() + n, 1, d.getHours(), d.getMinutes());
  // 31 March less a month is the last of February, not 3 March.
  x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
  return x;
};

/** The whole period (a month runs to its last day, even ahead of today) and the slices its bars stand for. */
function frame(p: Period): {
  start: Date;
  end: Date;
  unit: Unit;
  buckets: Bucket[];
} {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const make = (start: Date, end: Date): Bucket => ({
    start,
    end,
    purchased: 0,
    returned: 0,
    discount: 0,
    count: 0,
  });
  const slice = (start: Date, end: Date, step: (d: Date) => Date) => {
    const out: Bucket[] = [];
    for (let s = start; s < end; s = step(s)) out.push(make(s, step(s) < end ? step(s) : end));
    return out;
  };
  if (p.kind === 'today') {
    const end = addDays(today, 1);
    return {
      start: today,
      end,
      unit: 'hour',
      buckets: slice(today, end, (d) => new Date(d.getTime() + 3_600_000)),
    };
  }
  if (p.kind === 'week') {
    // Nepal's week runs Sunday to Saturday.
    const start = addDays(today, -today.getDay());
    const end = addDays(start, 7);
    return {
      start,
      end,
      unit: 'day',
      buckets: slice(start, end, (d) => addDays(d, 1)),
    };
  }
  if (p.kind === 'month') {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    const end = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    return {
      start,
      end,
      unit: 'day',
      buckets: slice(start, end, (d) => addDays(d, 1)),
    };
  }
  if (p.kind === 'year') {
    const start = new Date(today.getFullYear(), 0, 1);
    const end = new Date(today.getFullYear() + 1, 0, 1);
    return {
      start,
      end,
      unit: 'month',
      buckets: slice(start, end, (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)),
    };
  }
  const start = fromIso(p.from);
  const end = addDays(fromIso(p.to), 1);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (days <= 62)
    return {
      start,
      end,
      unit: 'day',
      buckets: slice(start, end, (d) => addDays(d, 1)),
    };
  if (days <= 26 * 7)
    return {
      start,
      end,
      unit: 'week',
      buckets: slice(start, end, (d) => addDays(d, 7)),
    };
  return {
    start,
    end,
    unit: 'month',
    buckets: slice(start, end, (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)),
  };
}

/** Everything one period shows, from the delivery history alone. `rows` are newest first. */
function summarize(rows: SupplierDelivery[], p: Period) {
  const { start, end, unit, buckets } = frame(p);
  const oldest = rows.length ? new Date(rows[rows.length - 1].receivedAt) : null;
  const from = start.getTime();
  const to = end.getTime();
  // The same stretch one period back, up to the same moment, so a month-to-date compares like for like.
  const span = to - from;
  const back = (d: Date) => (p.kind === 'today' ? addDays(d, -1) : p.kind === 'week' ? addDays(d, -7) : p.kind === 'month' ? addMonths(d, -1) : p.kind === 'year' ? addMonths(d, -12) : new Date(d.getTime() - span));
  const upTo = new Date(Math.min(Date.now(), to));
  const prevFrom = back(start).getTime();
  const prevTo = back(upTo).getTime();
  const covered = oldest !== null && oldest.getTime() <= prevFrom;
  let previous = 0;
  const items = new Map<string, ItemLine>();
  for (const d of rows) {
    const t = new Date(d.receivedAt).getTime();
    if (covered && t >= prevFrom && t < prevTo) previous += d.cost ?? 0;
    if (t < from || t >= to) continue;
    const b = buckets.find((x) => t < x.end.getTime());
    if (!b) continue;
    b.purchased += d.cost ?? 0;
    // A return counts on the day of the delivery it came from, not the day it went back.
    b.returned += d.refunded;
    b.discount += d.discount ?? 0;
    b.count += 1;
    const it = items.get(d.ingredientId) ?? {
      id: d.ingredientId,
      name: d.ingredientName,
      unit: d.unit,
      qty: 0,
      spent: 0,
      count: 0,
    };
    it.qty += d.quantity;
    it.spent += d.cost ?? 0;
    it.count += 1;
    items.set(d.ingredientId, it);
  }
  const sum = (k: 'purchased' | 'returned' | 'discount' | 'count') => buckets.reduce((n, b) => n + b[k], 0);
  return {
    unit,
    buckets,
    purchased: sum('purchased'),
    returned: sum('returned'),
    discount: sum('discount'),
    count: sum('count'),
    items: [...items.values()].sort((a, b) => b.spent - a.spent || b.count - a.count),
    previous,
    covered,
  };
}

type Stats = ReturnType<typeof summarize>;

function PeriodPicker({ value, onChange, label }: { value: Period; onChange: (p: Period) => void; label: string }) {
  const pick = (kind: Kind) => {
    if (kind !== 'custom') return onChange({ ...value, kind });
    // A first custom pick starts on the last 30 days, ready to narrow.
    const today = new Date();
    onChange(value.from ? { ...value, kind } : { kind, from: iso(addDays(today, -29)), to: iso(today) });
  };
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {value.kind === 'custom' && (
        <DateRangePicker
          autoOpen
          compact
          clearable={false}
          className="w-60"
          aria-label={`${label}: dates`}
          max={iso(new Date())}
          from={value.from}
          to={value.to}
          onChange={(from, to) => from && to && onChange({ kind: 'custom', from, to })}
        />
      )}
      <Select aria-label={label} value={value.kind} onChange={pick} options={KINDS.map((k) => ({ value: k.value, label: k.label }))} className="w-40" />
    </div>
  );
}

function ProfileMain({ rows, prices, pricesLoading, currency }: { rows: SupplierDelivery[]; prices: IngredientPrice[]; pricesLoading: boolean; currency: string }) {
  const [period, setPeriod] = useState<Period>({
    kind: 'year',
    from: '',
    to: '',
  });
  const [chartPeriod, setChartPeriod] = useState<Period>({
    kind: 'month',
    from: '',
    to: '',
  });
  const stats = useMemo(() => summarize(rows, period), [rows, period]);
  const chart = useMemo(() => summarize(rows, chartPeriod), [rows, chartPeriod]);
  return (
    <>
      <OverviewCard stats={stats} period={period} onPeriod={setPeriod} currency={currency} />
      <SummaryCard key={`${chartPeriod.kind}:${chartPeriod.from}:${chartPeriod.to}`} stats={chart} period={chartPeriod} onPeriod={setChartPeriod} currency={currency} />
      <ItemsCard lines={stats.items} period={period} prices={prices} pricesLoading={pricesLoading} currency={currency} />
    </>
  );
}

function OverviewCard({ stats, period, onPeriod, currency }: { stats: Stats; period: Period; onPeriod: (p: Period) => void; currency: string }) {
  const change = stats.covered && stats.previous > 0 ? Math.round(((stats.purchased - stats.previous) / stats.previous) * 100) : null;
  const share = stats.purchased > 0 ? Math.max(1, Math.round((stats.returned / stats.purchased) * 100)) : 0;
  return (
    <Card title="Purchase overview" action={<PeriodPicker label="Overview period" value={period} onChange={onPeriod} />}>
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Tile icon={<Cash size={15} />} label="Total purchase" value={formatMoney(stats.purchased, currency)}>
          {stats.count} {stats.count === 1 ? 'delivery' : 'deliveries'}
          {change !== null && (
            <>
              {' · '}
              <span className="font-semibold text-ink-2 tnum">{change === 0 ? 'level' : `${change > 0 ? '↑' : '↓'} ${Math.abs(change)}%`}</span>
            </>
          )}
        </Tile>
        <Tile icon={<Ticket size={15} />} label="Total discount" value={formatMoney(stats.discount, currency)}>
          {stats.discount === 0 ? 'None this period' : `${Math.max(1, Math.round((stats.discount / (stats.purchased + stats.discount)) * 100))}% off the price`}
        </Tile>
        <Tile icon={<Move size={15} />} label="Purchase returns" value={formatMoney(stats.returned, currency)}>
          {stats.returned === 0 ? 'Nothing sent back' : `${share}% of purchases`}
        </Tile>
        <Tile icon={<Box size={15} />} label="Items purchased" value={String(stats.items.length)}>
          {stats.items.length ? `${stats.items.length === 1 ? 'kind' : 'kinds'} of stock` : 'None in this period'}
        </Tile>
      </dl>
      {change !== null && <p className="mt-3 text-[12.5px] text-ink-3">Change is against {kindOf(period.kind).previous}.</p>}
    </Card>
  );
}

function Tile({ icon, label, value, children }: { icon: ReactNode; label: string; value: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-2/55 p-4 ring-1 ring-hairline ring-inset">
      <dt className="flex items-center gap-2 text-[14.5px] font-semibold text-ink-2">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface text-flame-1 ring-1 ring-hairline ring-inset" aria-hidden>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </dt>
      <dd className={cx(DISPLAY, 'mt-3 truncate text-[20px] leading-tight tnum')}>{value}</dd>
      <dd className="mt-1 truncate text-[12.5px] text-ink-3">{children}</dd>
    </div>
  );
}

const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });
const weekdayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

function bucketTitle(unit: Unit, b: Bucket): string {
  if (unit === 'hour') return `${hourFmt.format(b.start)} – ${hourFmt.format(b.end)}`;
  if (unit === 'day') return dayLong.format(b.start);
  if (unit === 'week') return `${dayShort.format(b.start)} – ${dayShort.format(addDays(b.end, -1))}`;
  return monthLong.format(b.start);
}

/** Every slot is labelled while they fit (a month shows all its dates); past that, evenly spaced. */
function axisLabel(unit: Unit, b: Bucket, i: number, n: number): string {
  const every = unit === 'day' && n <= 31 ? 1 : unit === 'hour' ? 2 : Math.ceil(n / 16);
  if (i % every !== 0) return '';
  if (unit === 'hour') return String(b.start.getHours());
  if (unit === 'day') return n <= 7 ? `${weekdayFmt.format(b.start)} ${b.start.getDate()}` : String(b.start.getDate());
  if (unit === 'week') return dayShort.format(b.start);
  return b.start.getMonth() === 0 || i === 0 ? `${monthShort.format(b.start)} ’${String(b.start.getFullYear()).slice(2)}` : monthShort.format(b.start);
}

function SummaryCard({ stats, period, onPeriod, currency }: { stats: Stats; period: Period; onPeriod: (p: Period) => void; currency: string }) {
  const { buckets, unit } = stats;
  const [active, setActive] = useState<number | null>(null);
  // The popup keeps its last bar while it fades out, and only glides when it moves from one bar to the next.
  const [last, setLast] = useState(0);
  const [glide, setGlide] = useState(false);
  // Where the popup points: the cursor inside the plot, or a bar's top for keyboard focus.
  const plot = useRef<HTMLDivElement>(null);
  const [pt, setPt] = useState<Point>({ x: 0, y: 0, w: 1, h: 1 });
  const hover = (i: number) => {
    setGlide(active !== null);
    setActive(i);
    setLast(i);
  };
  const focusBar = (i: number) => {
    const r = plot.current?.getBoundingClientRect();
    if (r) setPt({ x: ((i + 0.5) / n) * r.width, y: 8, w: r.width, h: r.height });
    hover(i);
  };
  const [drawn, setDrawn] = useState(false);
  // The one authored moment: bars rise once, and again when the period changes (the parent remounts this).
  useEffect(() => {
    const f = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(f);
  }, []);

  const n = buckets.length;
  const peak = buckets.reduce<{ b: Bucket; i: number } | null>((top, b, i) => (b.purchased > (top?.b.purchased ?? 0) ? { b, i } : top), null);
  const ceiling = peak ? niceCeiling(peak.b.purchased) : 0;
  const ticks = [ceiling, (ceiling * 3) / 4, ceiling / 2, ceiling / 4, 0];
  const gap = n > 20 ? 'gap-px sm:gap-1' : 'gap-1.5 sm:gap-2.5';

  return (
    <Card title="Purchase summary" action={<PeriodPicker label="Chart period" value={period} onChange={onPeriod} />}>
      {!peak ? (
        <p className="grid h-56 place-items-center rounded-2xl bg-surface-2/50 text-[13.5px] text-ink-3">Nothing bought from them {period.kind === 'custom' ? 'in these dates' : periodLabel(period)}.</p>
      ) : (
        <>
          <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-3">
            <span className="flex items-center gap-1.5">
              <span className="size-2 bg-flame-1" aria-hidden />
              Peak <span className="text-ink-2">{bucketTitle(unit, peak.b)}</span> <span className="font-semibold text-ink tnum">{formatMoney(peak.b.purchased, currency)}</span>
            </span>
            {stats.returned > 0 && (
              <span className="flex items-center gap-1.5">
                <span className="size-2 bg-berry" aria-hidden /> Returned
              </span>
            )}
          </p>
          <div className="flex gap-2.5">
            <div className="relative h-56 w-9 shrink-0 text-[12px] tnum text-ink-4" aria-hidden>
              {ticks.map((t, i) => (
                <span key={i} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(i / 4) * 100}%` }}>
                  {compact(t)}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div
                ref={plot}
                className="relative h-56"
                onMouseLeave={() => setActive(null)}
                onMouseMove={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPt({
                    x: e.clientX - r.left,
                    y: e.clientY - r.top,
                    w: r.width,
                    h: r.height,
                  });
                  // From the first move after it appears, the popup trails the cursor instead of jumping.
                  if (active !== null && !glide) setGlide(true);
                }}
              >
                {ticks.map((_, i) => (
                  <div key={i} className={cx('absolute inset-x-0 border-t', i === 4 ? 'border-hairline-strong' : 'border-dashed border-hairline')} style={{ top: `${(i / 4) * 100}%` }} aria-hidden />
                ))}
                <div
                  className={cx('absolute inset-0 grid', gap)}
                  style={{
                    gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
                  }}
                >
                  {buckets.map((b, i) => {
                    const h = (b.purchased / ceiling) * 100;
                    const on = active === i;
                    return (
                      <button
                        key={b.start.getTime()}
                        type="button"
                        tabIndex={b.purchased > 0 ? 0 : -1}
                        onMouseEnter={() => hover(i)}
                        onFocus={(e) => (e.currentTarget.matches(':focus-visible') ? focusBar(i) : hover(i))}
                        onBlur={() => setActive((a) => (a === i ? null : a))}
                        aria-label={`${bucketTitle(unit, b)}: ${formatMoney(b.purchased, currency)} purchased${b.returned ? `, ${formatMoney(b.returned, currency)} returned` : ''}`}
                        className={cx('relative flex h-full items-end outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-flame-1', on && 'bg-flame-1/[0.09]')}
                      >
                        {b.purchased > 0 && (
                          <span
                            className={cx(
                              'relative mx-auto w-full max-w-10 origin-bottom overflow-hidden transition-[transform,background-color] duration-700 ease-out motion-reduce:transition-none',
                              on || (active === null && i === peak.i) ? 'bg-flame-1' : 'bg-flame-2/75',
                              drawn ? 'scale-y-100' : 'scale-y-0',
                            )}
                            style={{
                              height: `${Math.max(h, 1.5)}%`,
                              transitionDelay: drawn ? `${Math.min(i * 16, 400)}ms` : '0ms',
                            }}
                            aria-hidden
                          >
                            {b.returned > 0 && (
                              <span
                                className="absolute inset-x-0 bottom-0 bg-berry"
                                style={{
                                  height: `${Math.min(100, (b.returned / b.purchased) * 100)}%`,
                                }}
                              />
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <BarPopup bucket={buckets[last]} unit={unit} pt={pt} currency={currency} visible={active !== null} glide={glide} />
              </div>
              <div className={cx('mt-2 grid', gap)} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden>
                {buckets.map((b, i) => (
                  <span
                    key={b.start.getTime()}
                    className={cx('text-center whitespace-nowrap tnum', n > 20 ? 'text-[10.5px] max-sm:[&:nth-child(even)]:invisible' : 'text-[12px]', active === i ? 'font-semibold text-ink' : 'text-ink-3')}
                  >
                    {axisLabel(unit, b, i, n)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
      <p className="mt-4 border-t border-hairline pt-3 text-[13px] text-ink-3">
        Total purchases, {periodLabel(period)}: <span className="font-semibold text-ink tnum">{formatMoney(stats.purchased, currency)}</span>
      </p>
    </Card>
  );
}

interface Point {
  x: number;
  y: number;
  /** The plot's size, to keep the popup inside it. */
  w: number;
  h: number;
}

/** Gap between the pointer and the popup, so it never sits under the cursor. */
const NUDGE = 16;
/** Roughly the popup's height, to stop it running off the bottom of the plot. */
const POPUP_H = 76;

/**
 * The hovered bar's figures, trailing the cursor: beside it rather than under it (to the right, or the left once
 * the cursor is past 60% of the way across), and kept inside the plot. With the keyboard it sits at the focused
 * bar's top instead. Decorative for assistive tech: each bar's own label carries the same figures.
 *
 * Three layers so each motion has one owner: the outer one follows (a short ease, so it trails rather than
 * jitters), the middle one swaps sides, the inner one appears (a quick grow with a blur that clears) and leaves
 * (faster, so it never lingers). Reduced motion keeps only the fade and follows without easing.
 */
function BarPopup({ bucket: b, unit, pt, currency, visible, glide }: { bucket: Bucket; unit: Unit; pt: Point; currency: string; visible: boolean; glide: boolean }) {
  const right = pt.x < pt.w * 0.6;
  const x = right ? pt.x + NUDGE : pt.x - NUDGE;
  const y = Math.max(0, Math.min(pt.y - POPUP_H / 2, pt.h - POPUP_H));
  const move = visible && glide ? 'duration-150 ease-out' : 'duration-0';
  return (
    <div aria-hidden className={cx('pointer-events-none absolute top-0 left-0 z-10 transition-transform motion-reduce:transition-none', move)} style={{ transform: `translate3d(${x}px, ${y}px, 0)` }}>
      <div className={cx('transition-transform motion-reduce:transition-none', visible && glide ? 'duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]' : 'duration-0', right ? 'translate-x-0' : '-translate-x-full')}>
        <div
          className={cx(
            'min-w-36 rounded-lg bg-surface-3/95 px-3 py-2 shadow-[0_8px_22px_-8px_rgb(0_0_0/0.5)] ring-1 ring-hairline-strong ring-inset backdrop-blur-sm',
            'transition-[opacity,transform,filter] will-change-transform motion-reduce:scale-100! motion-reduce:translate-y-0! motion-reduce:blur-none!',
            right ? 'origin-left' : 'origin-right',
            visible ? 'translate-y-0 scale-100 opacity-100 blur-none duration-[280ms] ease-[cubic-bezier(0.16,1,0.3,1)]' : 'translate-y-1 scale-[0.88] opacity-0 blur-[3px] duration-[140ms] ease-in',
          )}
        >
          <p className="text-[11.5px] font-semibold whitespace-nowrap text-ink-3">{bucketTitle(unit, b)}</p>
          <p className="mt-0.5 text-[15px] font-semibold whitespace-nowrap text-ink tnum">{formatMoney(b.purchased, currency)}</p>
          <p className="mt-0.5 flex gap-2 text-[11.5px] whitespace-nowrap text-ink-3 tnum">
            <span>{b.count === 0 ? 'No deliveries' : `${b.count} ${b.count === 1 ? 'delivery' : 'deliveries'}`}</span>
            {b.returned > 0 && <span className="text-berry-ink">−{formatMoney(b.returned, currency)} back</span>}
          </p>
        </div>
      </div>
    </div>
  );
}

const ITEMS_PREVIEW = 6;

function ItemsCard({ lines, period, prices, pricesLoading, currency }: { lines: ItemLine[]; period: Period; prices: IngredientPrice[]; pricesLoading: boolean; currency: string }) {
  const [all, setAll] = useState(false);
  const byId = useMemo(() => new Map(prices.map((p) => [p.ingredientId, p])), [prices]);
  const shown = all ? lines : lines.slice(0, ITEMS_PREVIEW);
  return (
    <Card title="Items purchased" hint={periodLabel(period)} action={lines.length > ITEMS_PREVIEW && <TextButton onClick={() => setAll((a) => !a)}>{all ? 'Show less' : `View all ${lines.length}`}</TextButton>}>
      {lines.length === 0 ? (
        <Note>Nothing bought from them in this period.</Note>
      ) : (
        <div className="overflow-x-auto rounded-2xl ring-1 ring-hairline ring-inset">
          <table className="w-full min-w-[560px] border-collapse text-left text-[14px]">
            <thead className="bg-surface-2/60">
              <tr>
                <th className={cx(TH, 'w-10')}>#</th>
                <th className={TH}>Item</th>
                <th className={cx(TH, 'text-right')}>Bought</th>
                <th className={cx(TH, 'text-right')}>Spent</th>
                <th className={cx(TH, 'text-right')}>Latest price</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l, i) => (
                <tr key={l.id} className="border-t border-hairline">
                  <td className={cx(TD, 'text-ink-4 tnum')}>{i + 1}</td>
                  <td className={cx(TD, 'max-w-[14rem] truncate font-semibold')}>
                    {l.name}
                    <span className="ml-1.5 text-[12.5px] font-normal text-ink-3 tnum">×{l.count}</span>
                  </td>
                  <td className={cx(TD, 'text-right whitespace-nowrap tnum')}>{formatQty(l.qty, l.unit)}</td>
                  <td className={cx(TD, 'text-right whitespace-nowrap tnum')}>{l.spent ? formatMoney(l.spent, currency) : <span className="text-ink-4">-</span>}</td>
                  <td className={cx(TD, 'text-right whitespace-nowrap')}>
                    <LatestPrice price={byId.get(l.id)} loading={pricesLoading} currency={currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function LatestPrice({ price: p, loading, currency }: { price: IngredientPrice | undefined; loading: boolean; currency: string }) {
  if (!p) return <span className="text-ink-4">{loading ? '…' : '-'}</span>;
  const now = priceLabel(p.latestUnitCost, p.unit, currency);
  const was = p.previousUnitCost !== null ? priceLabel(p.previousUnitCost, p.unit, currency) : null;
  const moved = was !== null && was !== now && p.changePercent !== null && p.changePercent !== 0;
  const elsewhere = p.cheaper ? priceLabel(p.cheaper.unitCost, p.unit, currency) : null;
  return (
    <span className="inline-flex items-baseline justify-end gap-2 tnum">
      {p.cheaper && elsewhere && elsewhere !== now && (
        <Tip label={p.cheaper.supplier} tip={elsewhere}>
          <span className="rounded-md bg-mint/14 px-1.5 py-0.5 text-[11px] font-bold text-mint-ink">cheaper elsewhere</span>
        </Tip>
      )}
      <span>{now}</span>
      {moved && (
        <Tip label="Previous price" tip={p.previousAt ? `${was} · ${day.format(new Date(p.previousAt))}` : (was ?? '')}>
          <span className={cx('text-[12px] font-bold', (p.changePercent ?? 0) > 0 ? 'text-berry-ink' : 'text-mint-ink')}>
            {(p.changePercent ?? 0) > 0 ? '↑' : '↓'} {Math.abs(p.changePercent ?? 0)}%
          </span>
        </Tip>
      )}
    </span>
  );
}

/* ── Finance ──────────────────────────────────────────────────────── */

function LedgerCard({ item, currency }: { item: Detail; currency: string }) {
  return (
    <Card title="Payments and balance changes" hint={item.payments.length >= PAGE ? `latest ${PAGE}` : undefined}>
      {item.payments.length === 0 ? (
        <Note>None yet. Payments and balance changes show here.</Note>
      ) : (
        <div className="overflow-x-auto rounded-2xl ring-1 ring-hairline ring-inset">
          <table className="w-full min-w-[520px] border-collapse text-left text-[14px]">
            <thead className="bg-surface-2/60">
              <tr>
                <th className={TH}>Date</th>
                <th className={TH}>What</th>
                <th className={TH}>Note</th>
                <th className={cx(TH, 'text-right')}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {item.payments.map((p) => {
                const adjusted = p.kind === 'ADJUSTMENT';
                // Negative moved the balance toward paying.
                const up = p.amount < 0;
                return (
                  <tr key={p.id} className="border-t border-hairline">
                    <td className={cx(TD, 'whitespace-nowrap text-ink-3')}>{day.format(new Date(p.createdAt))}</td>
                    <td className={cx(TD, 'whitespace-nowrap font-semibold')}>
                      {adjusted ? 'Balance changed' : 'Paid out'}
                      {!adjusted && <span className="ml-1.5 text-[12.5px] font-normal text-ink-3">{p.method === 'CASH' ? 'cash' : 'bank'}</span>}
                    </td>
                    <td className={cx(TD, 'max-w-[16rem] truncate text-ink-3')}>{p.note || '—'}</td>
                    <td className={cx(TD, 'text-right whitespace-nowrap font-semibold tnum', adjusted ? 'text-ink-2' : 'text-ink')}>
                      {adjusted && (up ? '+' : '−')}
                      {formatMoney(Math.abs(p.amount), currency)}
                      {adjusted && <span className="block text-[11.5px] font-normal text-ink-3">{up ? 'toward paying' : 'toward collecting'}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function ReturnsCard({ item, currency }: { item: Detail; currency: string }) {
  return (
    <Card title="Returns" hint={item.returns.length >= PAGE ? `latest ${PAGE}` : 'sent back'}>
      {item.returns.length === 0 ? (
        <Note>Nothing sent back. Return stock from a delivery on the Activity tab.</Note>
      ) : (
        <ul>
          {item.returns.map((r) => (
            <li key={r.id} className={ROW}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">
                  {r.ingredientName} <span className="font-normal text-ink-3 tnum">{formatQty(r.quantity, r.unit)}</span>
                </span>
                <span className="block truncate text-[12.5px] text-ink-3">
                  {day.format(new Date(r.createdAt))}
                  {r.note ? ` · ${r.note}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-right tnum">
                {r.amount > 0 ? formatMoney(r.amount, currency) : <span className="text-ink-4">-</span>}
                <span className="block text-[11.5px] text-ink-3">{r.amount === 0 ? 'no refund' : r.owedOffset === r.amount ? 'off what you owe' : r.owedOffset === 0 ? 'money back' : 'part off what you owe'}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ── Activity ─────────────────────────────────────────────────────── */

function DeliveriesCard({ item, rows, failed, currency, onReturn }: { item: Detail; rows: SupplierDelivery[] | null; failed: boolean; currency: string; onReturn?: (d: SupplierDelivery) => void }) {
  const [shown, setShown] = useState(PAGE);
  const all = rows ?? item.deliveriesList;
  return (
    <Card title="Deliveries" hint={item.deliveriesTotal ? `${item.deliveriesTotal} in all` : undefined}>
      {all.length === 0 ? (
        <Note>Nothing delivered yet. Use “Buy stock” above, or pick this supplier when you receive stock on the Stock page.</Note>
      ) : (
        <>
          <DeliveryTable rows={all.slice(0, shown)} currency={currency} onReturn={onReturn} />
          <div className="mt-4 flex items-center justify-between gap-3 border-t border-hairline pt-3 text-[13px] text-ink-3">
            <span className="tnum">
              {Math.min(shown, all.length)} of {rows ? rows.length : item.deliveriesTotal}
            </span>
            {rows && shown < rows.length && <TextButton onClick={() => setShown((s) => s + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</TextButton>}
            {!rows && <span>{failed ? 'Couldn’t load the rest' : 'Loading the rest…'}</span>}
          </div>
        </>
      )}
    </Card>
  );
}

/* ── Dialogs: pay out and adjust ──────────────────────────────────── */

/**
 * Paying a supplier, shown as the two things it does: money leaves an account, and what you owe goes down. The bar
 * shows how much of the debt this payment clears. More than is owed is refused.
 */
function PayDialog({ item, currency, onClose, onDone }: { item: Detail; currency: string; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useCommand();
  const [amount, setAmount] = useState<Minor | ''>('');
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const accounts = useMoneyAccounts();
  const liveAccounts = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const [accountId, setAccountId] = useState('');
  const picked = liveAccounts.find((a) => a.id === accountId) ?? liveAccounts[0] ?? null;
  const [note, setNote] = useState('');
  const owed = item.owed;
  const over = amount !== '' && amount > owed;
  const ready = !!amount && !over;
  const after = ready ? owed - amount : null;
  const share = ready ? amount / owed : 0;
  const cash = picked ? picked.type === 'CASH' : method === 'CASH';
  const from = picked ? picked.name : cash ? 'the cash drawer' : 'the bank';

  const submit = () => {
    if (!ready) return;
    void run(
      'pay',
      () => paySupplier({ supplier: item.name, amount, method: picked ? (cash ? 'CASH' : 'CARD') : method, ...(picked ? { accountId: picked.id } : {}), note: note.trim() }),
      `${formatMoney(amount, currency)} paid to ${item.name}`,
    ).then((ok) => ok && onDone());
  };

  return (
    <DialogShell
      id="pay-title"
      title="Pay out"
      sub={
        <>
          {item.name} · you owe <span className="font-semibold text-berry-ink tnum">{formatMoney(owed, currency)}</span>
        </>
      }
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <DialogCancel />
          <button type="submit" disabled={busy || !ready} className={ADMIN_PRIMARY}>
            {ready ? `Pay ${formatMoney(amount, currency)}` : 'Pay'}
          </button>
        </>
      }
    >
      <div className="grid gap-2">
        <Field label="How much?" error={over ? `You only owe ${formatMoney(owed, currency)}.` : undefined}>
          <MoneyInput value={amount} onChange={setAmount} currency={currency} />
        </Field>
        <button
          type="button"
          onClick={() => setAmount(owed)}
          aria-pressed={amount === owed}
          className={cx(
            'justify-self-start rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ring-inset transition-colors tnum',
            amount === owed ? 'bg-flame-1/10 text-flame-1 ring-flame-1/40' : 'bg-surface-2 text-ink-2 ring-hairline hover:text-ink',
          )}
        >
          All of it · {formatMoney(owed, currency)}
        </button>
      </div>

      {liveAccounts.length > 0 ? (
        <Field label="Pay from">
          <Select value={picked?.id ?? ''} onChange={setAccountId} options={liveAccounts.map((a) => ({ value: a.id, label: `${a.name} · ${MONEY_ACCOUNT_TYPE_LABEL[a.type]}` }))} />
        </Field>
      ) : (
        <Segmented
          label="Pay from"
          fill
          value={method}
          onChange={setMethod}
          options={[
            { value: 'CASH', label: 'Cash' },
            { value: 'CARD', label: 'Bank' },
          ]}
        />
      )}
      <Field label="Note (optional)">
        <TextInput value={note} onChange={setNote} maxLength={200} placeholder="Bill number, cheque…" />
      </Field>

      {/* What will happen, before it happens. */}
      <div className="grid gap-3 rounded-2xl bg-surface-2/60 px-4 py-4 ring-1 ring-hairline ring-inset">
        <Effect icon={cash ? <Cash size={15} /> : <Bank size={15} />} tint="bg-flame-1/12 text-flame-1" label={<>Leaves {from}</>}>
          <span className={cx('font-semibold', ready ? 'text-ink' : 'text-ink-4')}>{ready ? `−${formatMoney(amount, currency)}` : '—'}</span>
        </Effect>
        <Effect icon={<Check size={15} />} tint="bg-mint/14 text-mint-ink" label={<>You will owe {item.name}</>}>
          {after === null ? (
            <span className="font-semibold text-ink-4">—</span>
          ) : (
            <span className="flex items-baseline gap-2">
              <span className="text-[12.5px] text-ink-3 line-through decoration-ink-4">{formatMoney(owed, currency)}</span>
              <span className={cx('font-semibold', after === 0 ? 'text-mint-ink' : 'text-berry-ink')}>{formatMoney(after, currency)}</span>
            </span>
          )}
        </Effect>
        <div className="mt-1">
          <div className="h-2 overflow-hidden rounded-full bg-berry/15" aria-hidden>
            <div className="h-full rounded-full bg-mint transition-[width] duration-300 ease-out motion-reduce:transition-none" style={{ width: `${Math.min(1, share) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-[12px] text-ink-3">
            {!ready ? 'Type an amount to see what it clears.' : after === 0 ? 'Clears everything you owe them.' : `Clears ${Math.max(1, Math.floor(share * 100))}% of what you owe them.`}
          </p>
        </div>
      </div>
    </DialogShell>
  );
}

type Adjust = 'RESET' | 'PAY' | 'COLLECT';

const ADJUSTS: {
  value: Adjust;
  title: string;
  does: string;
  icon: ReactNode;
  tint: string;
}[] = [
  {
    value: 'RESET',
    title: 'Reset',
    does: 'Nothing to pay, nothing to collect. The balance becomes zero.',
    icon: <Check size={16} />,
    tint: 'bg-surface-3 text-ink-2',
  },
  {
    value: 'PAY',
    title: 'To pay',
    does: 'You owe them an exact amount.',
    icon: <ArrowUpRight size={16} />,
    tint: 'bg-berry/14 text-berry-ink',
  },
  {
    value: 'COLLECT',
    title: 'To collect',
    does: 'They owe you an exact amount.',
    icon: <ArrowUpRight size={16} className="rotate-180" />,
    tint: 'bg-mint/14 text-mint-ink',
  },
];

/**
 * A centred dialog that sets the balance outright: reset to zero, or an exact amount to pay or to collect. What is
 * typed is the new balance, not a change to it; the server works out the difference from the latest sums. The
 * before → after line shows the result before anything is saved.
 */
function AdjustDialog({ item, currency, onClose, onDone }: { item: Detail; currency: string; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useCommand();
  const b = item.balance;
  const [picked, setPicked] = useState<Adjust>(b === 0 ? 'PAY' : 'RESET');
  // Already at zero, Reset has nothing to do, whatever was picked before the balance changed.
  const mode: Adjust = b === 0 && picked === 'RESET' ? 'PAY' : picked;
  const [typed, setTyped] = useState<Minor | ''>('');
  const [note, setNote] = useState('');
  const target: Minor | null = mode === 'RESET' ? 0 : typed === '' || typed === 0 ? null : mode === 'PAY' ? typed : -typed;
  const same = target === b;
  const ready = target !== null && !same && !!note.trim();
  const choose = (next: Adjust) => {
    setPicked(next);
    setTyped('');
  };

  const submit = () => {
    if (!ready) return;
    void run(
      'adjust',
      () =>
        adjustSupplierBalance({
          supplier: item.name,
          balance: target,
          note: note.trim(),
        }),
      mode === 'RESET' ? 'Balance reset to zero' : 'Balance set',
    ).then((ok) => ok && onDone());
  };

  const money = typed ? formatMoney(typed, currency) : '';
  const verb = mode === 'RESET' ? 'Reset to zero' : !money ? 'Set balance' : mode === 'PAY' ? `Set to pay ${money}` : `Set to collect ${money}`;

  return (
    <DialogShell
      id="adjust-title"
      title="Set the balance"
      sub={
        <>
          {item.name} · <BalanceText balance={b} currency={currency} /> now
        </>
      }
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <DialogCancel />
          <button type="submit" disabled={busy || !ready} className={ADMIN_PRIMARY}>
            {verb}
          </button>
        </>
      }
    >
      <fieldset className="grid gap-2">
        <legend className="sr-only">What should the balance be?</legend>
        {ADJUSTS.map((o) => {
          const off = o.value === 'RESET' && b === 0;
          const on = mode === o.value;
          return (
            <label
              key={o.value}
              className={cx(
                'relative flex cursor-pointer items-start gap-3.5 rounded-2xl p-3.5 ring-inset transition-[box-shadow,background-color] duration-200',
                on ? 'bg-flame-1/[0.06] ring-2 ring-flame-1' : 'ring-1 ring-hairline hover:bg-surface-2/60',
                off && 'cursor-not-allowed opacity-50 hover:bg-transparent',
                'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-flame-1',
              )}
            >
              <input type="radio" name="adjust" value={o.value} checked={on} disabled={off} onChange={() => choose(o.value)} className="sr-only" />
              <span className={cx('grid size-9 shrink-0 place-items-center rounded-xl', o.tint)} aria-hidden>
                {o.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-semibold">{o.title}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">{off ? 'The balance is already zero.' : o.does}</span>
              </span>
              <span aria-hidden className={cx('mt-1 grid size-4.5 shrink-0 place-items-center rounded-full ring-2 ring-inset transition-colors', on ? 'ring-flame-1' : 'ring-hairline-strong')}>
                <span className={cx('size-2 rounded-full bg-flame-1 transition-transform duration-200', on ? 'scale-100' : 'scale-0')} />
              </span>
            </label>
          );
        })}
      </fieldset>

      {mode !== 'RESET' && (
        <Field label={mode === 'PAY' ? 'You owe them' : 'They owe you'} hint="The new balance, not an amount to add." error={same ? 'That is already the balance.' : undefined}>
          <MoneyInput value={typed} onChange={setTyped} currency={currency} />
        </Field>
      )}
      <Field label="Why?" hint="Needed. Your team will see this in the history.">
        <TextInput value={note} onChange={setNote} maxLength={200} placeholder={mode === 'PAY' ? 'Old unpaid bill from before' : mode === 'COLLECT' ? 'We paid them an advance' : 'Settled outside FeastoX'} />
      </Field>

      {/* What will happen, before it happens. */}
      <div className="flex items-center justify-between gap-4 rounded-2xl bg-surface-2/60 px-4 py-3.5 ring-1 ring-hairline ring-inset">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-ink-3">Balance</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 tnum">
            <span className="text-[14px] text-ink-3 line-through decoration-ink-4">{b === 0 ? 'Zero' : `${sideOf(b)} ${formatMoney(Math.abs(b), currency)}`}</span>
            <span className="text-ink-4" aria-hidden>
              →
            </span>
            <span className={cx(DISPLAY, 'text-[20px] leading-tight', target === null || same ? 'text-ink-4' : toneOf(target))}>
              {target === null || same ? '—' : target === 0 ? 'Zero' : `${sideOf(target)} ${formatMoney(Math.abs(target), currency)}`}
            </span>
          </p>
        </div>
        <p className="max-w-[11rem] text-right text-[12px] leading-snug text-ink-3">This is not a payment. No money moves.</p>
      </div>
    </DialogShell>
  );
}
