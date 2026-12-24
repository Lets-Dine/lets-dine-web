import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { IS_LIVE_API } from '../../api/http';
import { recordSettlement } from '../../api/delivery';
import type { PartnerDraft, RiderDraft } from '../../api/delivery';
import { formatMoney } from '../../domain/money';
import { RIDER_KIND_LABEL, RIDER_PAY_LABEL, balanceWords } from '../../domain/delivery';
import type { Account, Balance, DeliveryAssignment, DeliveryPartner, Rider } from '../../domain/delivery';
import type { Minor } from '../../domain/types';
import { DISPLAY, cx } from '../ui';
import { Bike, Handshake, X } from '../icons';
import { ADMIN_GHOST, Field, MoneyInput, PercentInput, Segmented, Select, TextInput, Toggle, useCommand } from './kit';
import { FOOT_PRIMARY, SHEET_FOOT, Sheet } from './Sheet';
import { useMoneyAccounts } from '../../state/queries';

/* ── Identity ──────────────────────────────────────────────────────── */

/** Each pair is [fill token, ink token]. Written out so Tailwind-free CSS vars resolve on both admin themes. */
const TINTS: [string, string][] = [
  ['--color-flame-2', '--color-flame-1'],
  ['--color-gold', '--color-gold-ink'],
  ['--color-mint', '--color-mint-ink'],
  ['--color-pass', '--color-pass'],
  ['--color-berry', '--color-berry-ink'],
  ['--color-leaf', '--color-leaf'],
];

/** A name always lands on the same tint, so a courier is recognisable across the list, the card and the statement. */
function tintStyle(name: string): CSSProperties {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const [fill, ink] = TINTS[hash % TINTS.length];
  return { background: `color-mix(in oklab, var(${fill}) 20%, var(--color-surface))`, color: `var(${ink})` };
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

export function Monogram({ name, size = 'md', shape = 'round' }: { name: string; size?: 'sm' | 'md' | 'lg'; shape?: 'round' | 'tile' }) {
  return (
    <span
      aria-hidden
      style={tintStyle(name)}
      className={cx(
        'grid shrink-0 place-items-center font-semibold tracking-tight',
        shape === 'tile' ? 'rounded-2xl' : 'rounded-full',
        size === 'sm' && 'size-9 text-[13px]',
        size === 'md' && 'size-11 text-[15px]',
        size === 'lg' && 'size-14 text-[19px]',
      )}
    >
      {initials(name) || '·'}
    </span>
  );
}

/* ── Balances ──────────────────────────────────────────────────────── */

export const TONE_TEXT = { 'owes-us': 'text-gold-ink', 'we-owe': 'text-pass', square: 'text-ink-4' } as const;
const TONE_BAR = { 'owes-us': 'bg-gold', 'we-owe': 'bg-pass', square: 'bg-ink-4' } as const;

/**
 * The Ledger Line: an axis with a tick at zero. The bar grows right when the courier holds the
 * branch's cash and left when the branch owes them, scaled to the biggest balance on the page so
 * lines compare across couriers.
 */
export function LedgerLine({ net, max, compact = false, delay = 0 }: { net: Minor; max: Minor; compact?: boolean; delay?: number }) {
  const { tone, label } = balanceWords(net);
  const share = max > 0 ? Math.min(1, Math.abs(net) / max) : 0;
  // Grows out from the centre line once its row has risen in (`delay`), so the growth is seen, not spent while the row is still hidden.
  return (
    <span role="img" aria-label={`${label}${net === 0 ? '' : `, ${Math.abs(net)}`}`} className={cx('relative block w-full rounded-full bg-ink/8', compact ? 'h-1' : 'h-1.5')}>
      {net !== 0 && (
        <span
          className={cx('absolute inset-y-0 animate-grow-x rounded-full', net > 0 ? 'origin-left' : 'origin-right', TONE_BAR[tone])}
          style={{ ...(net > 0 ? { left: '50%' } : { right: '50%' }), width: `${share * 50}%`, animationDelay: `${delay}ms` }}
        />
      )}
      <span className={cx('absolute left-1/2 w-px -translate-x-1/2 bg-ink/45', compact ? '-inset-y-0.5' : '-inset-y-1')} />
    </span>
  );
}

/** The balance as words and a figure — "Holds your cash  Rs 4,200". */
export function BalanceFigure({ balance, currency, align = 'left', size = 'md' }: { balance: Balance; currency: string; align?: 'left' | 'right'; size?: 'md' | 'lg' }) {
  const { tone, label } = balanceWords(balance.net);
  return (
    <span className={cx('block', align === 'right' && 'text-right')}>
      <span className={cx('block font-semibold tnum tracking-tight', size === 'lg' ? 'text-[26px] leading-none' : 'text-[16px]', TONE_TEXT[tone])}>
        {tone === 'square' ? formatMoney(0, currency) : formatMoney(Math.abs(balance.net), currency)}
      </span>
      <span className="mt-1 block text-[12px] text-ink-3">{label}</span>
    </span>
  );
}

export function Chip({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'mint' | 'gold' | 'warn' }) {
  return (
    <span
      className={cx(
        'inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[12px] font-semibold ring-1 ring-inset',
        tone === 'plain' && 'bg-surface-2 text-ink-3 ring-hairline',
        tone === 'mint' && 'bg-mint/12 text-mint-ink ring-mint/25',
        tone === 'gold' && 'bg-gold/12 text-gold-ink ring-gold/25',
        tone === 'warn' && 'bg-berry/10 text-berry-ink ring-berry/25',
      )}
    >
      {children}
    </span>
  );
}

/* ── Sheet furniture ───────────────────────────────────────────────── */

export function SheetHeader({ title, intro, onClose }: { title: string; intro?: string; onClose: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5">
      <div className="min-w-0">
        <h2 className={cx(DISPLAY, 'text-[24px]')}>{title}</h2>
        {intro && <p className="mt-1 max-w-[42ch] text-[13px] leading-relaxed text-ink-3">{intro}</p>}
      </div>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3 ring-1 ring-hairline ring-inset transition-move hover:text-ink active:scale-90"
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** A plain-language read-back of what pressing the button will do, set quietly under the fields. */
export function Outcome({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-surface-2/70 px-3.5 py-3 text-[13px] leading-relaxed text-ink-2 ring-1 ring-hairline ring-inset">{children}</p>;
}

/* ── Courier fields (shared by the add sheets and the detail pages) ── */

export const emptyPartnerDraft = (): PartnerDraft => ({ name: '', phone: '', contactPerson: '', note: '', feeModel: 'FLAT', feeValue: 0, collectsCash: true });
export const emptyRiderDraft = (): RiderDraft => ({ name: '', phone: '', kind: 'STAFF', partnerId: null, vehicle: '', note: '', payModel: 'SALARIED', payValue: 0 });

export const partnerDraftOf = (p: DeliveryPartner): PartnerDraft => ({
  name: p.name, phone: p.phone, contactPerson: p.contactPerson, note: p.note, feeModel: p.feeModel, feeValue: p.feeValue, collectsCash: p.collectsCash,
});
export const riderDraftOf = (r: Rider): RiderDraft => ({
  name: r.name, phone: r.phone, kind: r.kind, partnerId: r.partnerId, vehicle: r.vehicle, note: r.note, payModel: r.payModel, payValue: r.payValue,
});

export function PartnerFields({ draft, onChange, currency }: { draft: PartnerDraft; onChange: (next: PartnerDraft) => void; currency: string }) {
  const set = <K extends keyof PartnerDraft>(key: K, value: PartnerDraft[K]) => onChange({ ...draft, [key]: value });
  // Percent is typed as text so "12." survives the keystroke; basis points are what is stored.
  const [percentText, setPercentText] = useState(draft.feeModel === 'PERCENT' && draft.feeValue ? String(draft.feeValue / 100) : '');
  return (
    <>
      <Field label="Name">
        <TextInput value={draft.name} onChange={(v) => set('name', v)} maxLength={60} placeholder="Roadrunner Couriers" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone">
          <TextInput value={draft.phone} onChange={(v) => set('phone', v)} maxLength={30} placeholder="98XXXXXXXX" />
        </Field>
        <Field label="Contact person" hint="Optional.">
          <TextInput value={draft.contactPerson} onChange={(v) => set('contactPerson', v)} maxLength={60} />
        </Field>
      </div>
      <div className="grid gap-3">
        <span className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-4">What they charge</span>
        <Segmented
          label="Fee model"
          value={draft.feeModel}
          onChange={(feeModel) => {
            setPercentText('');
            onChange({ ...draft, feeModel, feeValue: 0 });
          }}
          options={[
            { value: 'FLAT', label: 'Flat' },
            { value: 'PERCENT', label: 'Percent' },
            { value: 'NONE', label: 'No fee' },
          ]}
        />
        {draft.feeModel === 'FLAT' && (
          <Field label="Per delivery" hint="Added to what you owe them each time they deliver.">
            <MoneyInput key="flat" value={draft.feeValue} onChange={(v) => set('feeValue', v)} currency={currency} />
          </Field>
        )}
        {draft.feeModel === 'PERCENT' && (
          <Field label="Share of each order" hint="Worked out on the order total when you dispatch it.">
            <PercentInput
              value={percentText}
              onChange={(text) => {
                setPercentText(text);
                set('feeValue', Math.round((Number.parseFloat(text) || 0) * 100));
              }}
            />
          </Field>
        )}
        {draft.feeModel === 'NONE' && <p className="text-[12.5px] leading-snug text-ink-3">Nothing accrues per delivery. Use this for a partner you pay another way.</p>}
      </div>
      <Toggle
        checked={draft.collectsCash}
        onChange={(v) => set('collectsCash', v)}
        label="Collects cash from the customer"
        hint="Cash they take at the door becomes money they owe you until they hand it over."
      />
      <Field label="Notes" hint="Optional. Settlement day, account details, anything to remember.">
        <TextInput value={draft.note} onChange={(v) => set('note', v)} maxLength={200} />
      </Field>
    </>
  );
}

export function RiderFields({ draft, onChange, currency, partners }: { draft: RiderDraft; onChange: (next: RiderDraft) => void; currency: string; partners: DeliveryPartner[] }) {
  const set = <K extends keyof RiderDraft>(key: K, value: RiderDraft[K]) => onChange({ ...draft, [key]: value });
  const partnered = draft.partnerId !== null;
  return (
    <>
      <Field label="Name">
        <TextInput value={draft.name} onChange={(v) => set('name', v)} maxLength={60} placeholder="Ramesh Thapa" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone">
          <TextInput value={draft.phone} onChange={(v) => set('phone', v)} maxLength={30} placeholder="98XXXXXXXX" />
        </Field>
        <Field label="Vehicle" hint="Optional.">
          <TextInput value={draft.vehicle} onChange={(v) => set('vehicle', v)} maxLength={60} placeholder="Bike · plate" />
        </Field>
      </div>
      <div className="grid gap-3">
        <span className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-4">Who they ride for</span>
        <Segmented
          label="Rider kind"
          value={draft.kind}
          onChange={(kind) => set('kind', kind)}
          options={[
            { value: 'STAFF', label: RIDER_KIND_LABEL.STAFF },
            { value: 'FREELANCE', label: RIDER_KIND_LABEL.FREELANCE },
          ]}
        />
        {partners.length > 0 && (
          <Field label="Partner" hint={partnered ? 'Their cash and fees settle through the partner, not through them.' : 'Leave empty if they ride for the branch directly.'}>
            <Select
              value={draft.partnerId ?? ''}
              onChange={(id) => onChange({ ...draft, partnerId: id || null, ...(id ? { payModel: 'SALARIED', payValue: 0 } : {}) })}
              options={[{ value: '', label: 'Rides for the branch' }, ...partners.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </Field>
        )}
      </div>
      {!partnered && (
        <div className="grid gap-3">
          <span className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-4">How they are paid</span>
          <Segmented
            label="Pay model"
            value={draft.payModel}
            onChange={(payModel) => onChange({ ...draft, payModel, payValue: payModel === 'SALARIED' ? 0 : draft.payValue })}
            options={[
              { value: 'SALARIED', label: 'Salaried' },
              { value: 'PER_DELIVERY', label: 'Per delivery' },
            ]}
          />
          {draft.payModel === 'PER_DELIVERY' ? (
            <Field label="Per delivery" hint="Added to what you owe them each time they deliver.">
              <MoneyInput key="per" value={draft.payValue} onChange={(v) => set('payValue', v)} currency={currency} />
            </Field>
          ) : (
            <p className="text-[12.5px] leading-snug text-ink-3">{RIDER_PAY_LABEL.SALARIED}. They only ever hand over cash.</p>
          )}
        </div>
      )}
      <Field label="Notes" hint="Optional.">
        <TextInput value={draft.note} onChange={(v) => set('note', v)} maxLength={200} />
      </Field>
    </>
  );
}

/** Which account a payout leaves: the cash drawers for cash, the banks and wallets otherwise. One to pick from needs no picker. */
export function AccountPick({ method, value, onChange, label = 'From account' }: { method: 'CASH' | 'BANK'; value: string; onChange: (id: string) => void; label?: string }) {
  const accounts = useMoneyAccounts();
  const fits = (accounts.data ?? []).filter((a) => !a.archivedAt && (method === 'CASH') === (a.type === 'CASH'));
  if (fits.length < 2) return null;
  const selected = fits.find((a) => a.id === value) ?? fits.find((a) => a.isDefault) ?? fits[0];
  return (
    <div className="grid gap-1.5">
      <span className="block text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-4">{label}</span>
      <Segmented label="Account" value={selected.id} onChange={onChange} options={fits.map((a) => ({ value: a.id, label: a.name }))} />
    </div>
  );
}

/* ── Settling up with a courier ───────────────────────────────────── */

/**
 * Settles what stands between the branch and a courier: cash they still hold (they handed back less than they collected) and
 * the fees the branch owes them. The sheet shows both sides and the net, then does one of two things: receives cash — with the
 * fee kept out of it, so one transfer clears both — or pays the fee. Both can be partial and both can wait.
 */
export function SettleSheet({
  branchId,
  account,
  name,
  balance,
  currency,
  onClose,
  onDone,
}: {
  branchId: string;
  account: Account;
  name: string;
  balance: Balance;
  currency: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { pending, busy, run } = useCommand();
  const held = Math.max(balance.cashHeld, 0);
  const owed = Math.max(balance.feesOwed, 0);
  const first = name.split(' ')[0] || name;
  const money = (m: Minor) => formatMoney(m, currency);
  const [mode, setMode] = useState<'collect' | 'pay'>(held > 0 ? 'collect' : 'pay');
  // Receiving cash: keeping the fee out of it clears both sides with one smaller transfer.
  const [net, setNet] = useState(owed > 0);
  const offset = mode === 'collect' && net ? Math.min(owed, held) : 0;
  const [amount, setAmount] = useState<Minor>(held > 0 ? held - Math.min(owed, held) : owed);
  const [method, setMethod] = useState<'CASH' | 'BANK'>('CASH');
  const [accountId, setAccountId] = useState('');
  const [note, setNote] = useState('');

  const limit = mode === 'collect' ? held - offset : owed;
  const over = amount > limit;
  const nothing = amount <= 0 && offset <= 0;
  const switchMode = (next: 'collect' | 'pay') => {
    setMode(next);
    setAccountId('');
    if (next === 'collect') {
      const o = net ? Math.min(owed, held) : 0;
      setAmount(held - o);
    } else setAmount(owed);
  };
  const toggleNet = (on: boolean) => {
    setNet(on);
    setAmount(held - (on ? Math.min(owed, held) : 0));
  };
  const heldAfter = held - (mode === 'collect' ? amount + offset : 0);
  const owedAfter = owed - (mode === 'collect' ? offset : amount);

  return (
    <Sheet label={`Settle up with ${name}`} onClose={onClose}>
      {(close) => (
        <>
          <SheetHeader title={`Settle up with ${first}`} intro={IS_LIVE_API ? 'What is recorded here goes into the daybook.' : undefined} onClose={() => close()} />
          <form
            className="grid flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-y-auto px-5 pt-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (nothing || over) return;
              void run(
                'settle',
                () => recordSettlement(branchId, account, { direction: mode === 'collect' ? 'COLLECT' : 'PAYOUT', amount, offset, method: mode === 'collect' ? 'CASH' : method, note, payFromAccountId: accountId || undefined }),
                mode === 'collect' ? 'Cash received' : 'Payment recorded',
              ).then((ok) => {
                if (!ok) return;
                onDone();
                close();
              });
            }}
          >
            <dl className="grid grid-cols-2 gap-x-4 rounded-xl bg-surface-2/70 px-4 py-3 ring-1 ring-hairline ring-inset">
              <dt className="text-[12.5px] text-ink-3">{first} holds your cash</dt>
              <dt className="text-[12.5px] text-ink-3">You owe {first}</dt>
              <dd className={cx('text-[20px] font-semibold tnum', held > 0 ? 'text-gold-ink' : 'text-ink-4')}>{money(held)}</dd>
              <dd className={cx('text-[20px] font-semibold tnum', owed > 0 ? 'text-pass' : 'text-ink-4')}>{money(owed)}</dd>
            </dl>

            {held > 0 && owed > 0 && (
              <Segmented
                label="What to settle"
                value={mode}
                onChange={switchMode}
                options={[
                  { value: 'collect', label: 'Receive their cash' },
                  { value: 'pay', label: 'Pay their fee' },
                ]}
              />
            )}

            {mode === 'collect' && owed > 0 && (
              <Toggle checked={net} onChange={toggleNet} label={`Keep ${first}'s ${money(Math.min(owed, held))} fee out of it`} hint="One smaller hand-over clears both. The fee is booked as paid." />
            )}

            <Field
              label={mode === 'collect' ? 'They hand over' : 'You pay'}
              hint={mode === 'collect' ? `Up to ${money(limit)}. Less is fine — the rest stays on ${first}'s account.` : `Up to ${money(owed)}. Pay part now and the rest later if you like.`}
            >
              <MoneyInput value={amount} onChange={setAmount} currency={currency} />
            </Field>

            {mode === 'pay' && (
              <div className="grid gap-1.5">
                <span className="text-[13px] font-semibold text-ink-2">How you pay</span>
                <Segmented
                  label="Method"
                  value={method}
                  onChange={(m) => {
                    setMethod(m);
                    setAccountId('');
                  }}
                  options={[
                    { value: 'CASH', label: 'Cash from the drawer' },
                    { value: 'BANK', label: 'Bank or wallet' },
                  ]}
                />
              </div>
            )}
            {mode === 'pay' && <AccountPick method={method} value={accountId} onChange={setAccountId} />}
            <Field label="Note" hint="Optional. A statement reference, or who was paid.">
              <TextInput value={note} onChange={setNote} maxLength={120} />
            </Field>

            {over ? (
              <p role="alert" className="rounded-xl bg-berry/10 px-3.5 py-3 text-[13px] leading-relaxed text-berry-ink ring-1 ring-berry/25 ring-inset">
                {mode === 'collect' ? `${first} only holds ${money(held)}.` : `That is more than you owe ${first}.`} Lower the amount.
              </p>
            ) : (
              <Outcome>
                After this, {heldAfter > 0 ? `${first} still holds ${money(heldAfter)}` : `${first} holds none of your cash`}
                {owedAfter > 0 ? ` and you still owe ${first} ${money(owedAfter)}.` : ' and you owe nothing.'}
              </Outcome>
            )}
            <div className={SHEET_FOOT}>
              <button type="submit" disabled={busy || nothing || over} className={FOOT_PRIMARY}>
                {pending === 'settle' ? 'Recording…' : mode === 'collect' ? 'Receive cash' : 'Record payment'}
              </button>
              <button type="button" className={cx(ADMIN_GHOST, 'h-11')} onClick={() => close()}>
                Cancel
              </button>
            </div>
          </form>
        </>
      )}
    </Sheet>
  );
}

/* ── Fullscreen step helpers ───────────────────────────────────────── */

/** Used by tickets: who has the order, in a line. */
export function CourierTag({ run }: { run: DeliveryAssignment }) {
  const who = run.riderName ?? run.partnerName ?? 'Courier';
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-2">
      {run.riderName ? <Bike size={13} className="text-mint-ink" /> : <Handshake size={13} className="text-mint-ink" />}
      {who}
      {run.riderName && run.partnerName ? <span className="font-normal text-ink-4">via {run.partnerName}</span> : null}
    </span>
  );
}
