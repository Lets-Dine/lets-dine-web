import { useRef, useState } from 'react';
import { flowOf, listPaymentMethods } from '../../api/moneyAccounts';
import type { PaymentMethodConfig } from '../../api/moneyAccounts';
import { randomId } from '../../api/store';
import { collectPayment, refundPayment } from '../../api/finance';
import { formatMoney } from '../../domain/money';
import { can } from '../../domain/permissions';
import type { Payment, PaymentMethod, PaymentStatus } from '../../domain/types';
import { useStaff } from '../../state/AuthContext';
import { useAsync } from '../../state/useAsync';
import { CHIP, CHIP_OFF, CHIP_ON, cx } from '../ui';
import { ADMIN_GHOST, ADMIN_PRIMARY, Field, MoneyInput, Segmented, TextInput, useCommand } from './kit';

export const STATUS_LABEL: Record<PaymentStatus, string> = { UNPAID: 'Unpaid', PARTIALLY_PAID: 'Part paid', PAID: 'Paid' };
export const METHOD_LABEL: Record<PaymentMethod, string> = { CASH: 'Cash', CARD: 'Card', QR: 'QR' };
const METHODS = (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((value) => ({ value, label: METHOD_LABEL[value] }));

const legacyOf = (m: PaymentMethodConfig): PaymentMethod => {
  const f = flowOf(m.kind);
  return f === 'qr' ? 'QR' : f === 'card' ? 'CARD' : 'CASH';
};

function useEnabledMethods() {
  return useAsync(() => listPaymentMethods().then((all) => all.filter((m) => m.enabled && !m.archivedAt)), []);
}

/** What the customer still owes on a sale. */
// A payment saved before collections existed has no `paidAmount`: it was taken in full.
export const owedOn = (p: Pick<Payment, 'total' | 'paidAmount'>) => Math.max(0, p.total - (p.paidAmount ?? p.total));

const STATUS_TONE: Record<PaymentStatus, string> = {
  UNPAID: 'bg-berry/14 text-berry',
  PARTIALLY_PAID: 'bg-gold/20 text-gold',
  PAID: 'bg-mint/14 text-mint',
};

/** The word carries the state; the tint only helps scanning, so it is never the only signal. */
export function StatusChip({ status, className }: { status: PaymentStatus; className?: string }) {
  return <span className={cx('inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold', STATUS_TONE[status], className)}>{STATUS_LABEL[status]}</span>;
}

/** Every collection and refund against one sale, in the order it happened — the sale itself is one row, however many times it was paid. */
export function Collections({ payment }: { payment: Payment }) {
  const money = (v: number) => formatMoney(v, payment.currency);
  const lines = [
    ...(payment.tenders ?? []).filter((t) => t.status === 'SUCCEEDED').map((t) => ({ id: t.id, at: t.paidAt, label: `Collected by ${METHOD_LABEL[t.method]}`, note: t.reference, amount: t.amount, out: false })),
    ...(payment.refunds ?? []).map((r) => ({ id: r.id, at: r.createdAt, label: `Refunded by ${METHOD_LABEL[r.method]}`, note: r.reason, amount: r.amount, out: true })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  if (lines.length === 0) return <p className="text-[13px] text-ink-3">Nothing collected yet.</p>;
  return (
    <ul className="grid gap-1.5">
      {lines.map((l) => (
        <li key={l.id} className="flex items-baseline justify-between gap-3 text-[13.5px]">
          <span className="min-w-0">
            <span className="font-medium">{l.label}</span>
            <span className="ml-2 text-[12px] text-ink-3 tnum">{new Date(l.at).toLocaleString()}</span>
            {l.note && <span className="ml-2 text-[12px] text-ink-3">{l.note}</span>}
          </span>
          <span className={cx('shrink-0 font-semibold tnum', l.out && 'text-berry')}>{l.out ? '−' : ''}{money(l.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Takes money against what a sale still owes, as many times as it takes. The server decides what is owed and
 * refuses anything above it. The retry key is made once per attempt and replaced only after it lands, so a
 * double-tap or a retried request collects once.
 */
export function SettleForm({ payment, onDone }: { payment: Payment; onDone: (next: Payment) => void }) {
  const owed = owedOn(payment);
  const { run, busy } = useCommand();
  const configured = useEnabledMethods();
  const list = configured.data ?? [];
  const [amount, setAmount] = useState<number>(owed);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [configId, setConfigId] = useState<string>('');
  const [reference, setReference] = useState('');
  const key = useRef(randomId());
  const money = (v: number) => formatMoney(v, payment.currency);
  const over = amount > owed;
  const selected = list.find((m) => m.id === configId) ?? list[0] ?? null;

  const submit = async () => {
    let saved: Payment | null = null;
    const ok = await run(
      `settle-${payment.id}`,
      async () => {
        saved = await collectPayment(payment.id, {
          amount,
          method: selected ? legacyOf(selected) : method,
          paymentMethodConfigId: selected?.id,
          reference,
          idempotencyKey: key.current,
        });
      },
      `${money(amount)} collected`,
    );
    if (ok && saved) {
      key.current = randomId();
      onDone(saved);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount" hint={over ? `More than the ${money(owed)} still owed.` : `${money(owed)} still owed.`}>
          <MoneyInput value={amount} onChange={setAmount} currency={payment.currency} />
        </Field>
        <Field label="Reference (optional)">
          <TextInput value={reference} onChange={setReference} placeholder="Receipt or wallet reference" />
        </Field>
      </div>
      {list.length > 0 ? (
        <Segmented label="Method" value={selected?.id ?? ''} onChange={setConfigId} options={list.map((m) => ({ value: m.id, label: m.name }))} />
      ) : (
        <Segmented label="Method" value={method} onChange={setMethod} options={METHODS} />
      )}
      <div className="flex gap-2">
        <button type="submit" className={ADMIN_PRIMARY} disabled={busy || amount <= 0 || over}>
          {busy ? 'Recording…' : `Collect ${money(amount)}`}
        </button>
        {amount !== owed && (
          <button type="button" className={ADMIN_GHOST} onClick={() => setAmount(owed)}>
            Collect all {money(owed)}
          </button>
        )}
      </div>
    </form>
  );
}

/** Hands money back. The sale and its collections stay as they were; the refund is a record of its own and an outflow in the cash book. */
export function RefundForm({ payment, onDone }: { payment: Payment; onDone: (next: Payment) => void }) {
  const refundable = Math.max(0, payment.paidAmount - payment.refundedAmount);
  const { run, busy } = useCommand();
  const configured = useEnabledMethods();
  const list = configured.data ?? [];
  const [amount, setAmount] = useState<number>(0);
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [configId, setConfigId] = useState<string>('');
  const [reason, setReason] = useState('');
  const key = useRef(randomId());
  const money = (v: number) => formatMoney(v, payment.currency);
  const over = amount > refundable;
  const selected = list.find((m) => m.id === configId) ?? list[0] ?? null;

  const submit = async () => {
    let saved: Payment | null = null;
    const ok = await run(
      `refund-${payment.id}`,
      async () => {
        saved = await refundPayment(payment.id, {
          amount,
          method: selected ? legacyOf(selected) : method,
          paymentMethodConfigId: selected?.id,
          reason,
          idempotencyKey: key.current,
        });
      },
      `${money(amount)} refunded`,
    );
    if (ok && saved) {
      key.current = randomId();
      setAmount(0);
      setReason('');
      onDone(saved);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Refund amount" hint={over ? `Only ${money(refundable)} can still be refunded.` : `Up to ${money(refundable)}.`}>
          <MoneyInput value={amount} onChange={setAmount} currency={payment.currency} />
        </Field>
        <Field label="Reason">
          <TextInput value={reason} onChange={setReason} placeholder="Why it is being refunded" />
        </Field>
      </div>
      {list.length > 0 ? (
        <Segmented label="Paid back by" value={selected?.id ?? ''} onChange={setConfigId} options={list.map((m) => ({ value: m.id, label: m.name }))} />
      ) : (
        <Segmented label="Paid back by" value={method} onChange={setMethod} options={METHODS} />
      )}
      <div>
        <button type="submit" className={ADMIN_GHOST} disabled={busy || amount <= 0 || over}>
          {busy ? 'Refunding…' : `Refund ${money(amount)}`}
        </button>
      </div>
    </form>
  );
}

/**
 * Collect and refund for one sale, offered only to roles that may do each. Collecting opens by default only
 * while something is owed — that is why a person opens an unpaid sale. A refund is never open until asked for,
 * so an ordinary paid sale reads as a record, not as a refund screen.
 */
export function SaleActions({ payment, onChanged }: { payment: Payment; onChanged: (next: Payment) => void }) {
  const staff = useStaff();
  const owed = owedOn(payment);
  const canRefund = can(staff.role, 'ledger:manage') && payment.paidAmount - payment.refundedAmount > 0;
  const canCollect = can(staff.role, 'orders:advance') && owed > 0;
  const [mode, setMode] = useState<'collect' | 'refund' | null>(canCollect ? 'collect' : null);
  if (!canCollect && !canRefund) return null;
  const pick = (next: 'collect' | 'refund') => setMode((cur) => (cur === next ? null : next));
  const actions = [
    ...(canCollect ? [{ value: 'collect' as const, label: 'Record payment' }] : []),
    ...(canRefund ? [{ value: 'refund' as const, label: 'Refund' }] : []),
  ];
  return (
    <div className="grid gap-3">
      {/* A lone collect action needs no switch: the form is simply there. */}
      {!(actions.length === 1 && actions[0].value === 'collect') && (
        <div role="group" aria-label="Action" className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <button key={a.value} type="button" aria-pressed={mode === a.value} className={cx(CHIP, mode === a.value ? CHIP_ON : CHIP_OFF)} onClick={() => pick(a.value)}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {mode === 'collect' && canCollect && <SettleForm payment={payment} onDone={onChanged} />}
      {mode === 'refund' && canRefund && <RefundForm payment={payment} onDone={onChanged} />}
    </div>
  );
}
