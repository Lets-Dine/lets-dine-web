import { useMemo } from 'react';
import { retryFailedPrints } from '../../api/staff';
import type { Order, OrderItem, OrderTicket } from '../../domain/types';
import { useToast } from '../../state/ToastContext';
import { cx } from '../ui';
import { ItemRow } from './OrderLines';
import { stamp } from './OrderSheet';

/** Where a slip stands, read off its own timestamps — the furthest it has got wins. */
function ticketState(t: OrderTicket): {
  label: string;
  at: string;
  tone: string;
} {
  if (t.readyAt) return { label: 'Ready', at: t.readyAt, tone: 'bg-mint/16 text-mint-ink' };
  if (t.acknowledgedAt)
    return {
      label: 'Seen',
      at: t.acknowledgedAt,
      tone: 'bg-pass/16 text-pass',
    };
  if (t.printError)
    return {
      label: 'Print failed',
      at: t.createdAt,
      tone: 'bg-berry/14 text-berry-ink',
    };
  if (t.printedAt)
    return {
      label: 'Printed',
      at: t.printedAt,
      tone: 'bg-gold/15 text-gold-ink',
    };
  return {
    label: 'Sent',
    at: t.createdAt,
    tone: 'bg-flame-3/18 text-pending-ink',
  };
}

interface Round {
  key: string;
  ticket: OrderTicket | null;
  items: OrderItem[];
}

/**
 * Each dish sits under the slip that sent it to the kitchen — a line belongs to the first slip that carried it
 * (a repeat only merges into a line the kitchen has not seen). Every slip keeps its band, even one that only
 * carries a top-up or a void, so its state and print errors are never hidden. Dishes no slip has carried yet
 * wait in their own band at the top; newest slip first after that, since the latest round is the one being worked.
 * Slips from a server that predates `lines` can't be told apart, so those fall back to one plain list.
 */
function roundsOf(order: Order): Round[] {
  const tickets = [...(order.tickets ?? [])].sort((a, b) => b.number - a.number);
  if (tickets.some((t) => !t.lines)) return [{ key: 'all', ticket: null, items: order.items }];
  const home = new Map<string, string>();
  for (const t of [...tickets].reverse()) for (const l of t.lines ?? []) if (l.orderItemId && l.qtyDelta > 0 && !home.has(l.orderItemId)) home.set(l.orderItemId, t.id);
  const rounds: Round[] = tickets.map((ticket) => ({
    key: ticket.id,
    ticket,
    items: order.items.filter((i) => home.get(i.id) === ticket.id),
  }));
  // A dish taken off before it was ever sent has nothing left to show once the order has slips.
  const unsent = order.items.filter((i) => !home.has(i.id) && (tickets.length === 0 || i.status !== 'CANCELLED'));
  return unsent.length ? [{ key: 'unsent', ticket: null, items: unsent }, ...rounds] : rounds;
}

/** What a slip with no dish of its own carried: a top-up on a dish sent earlier, or a stop. */
function followUp(order: Order, t: OrderTicket): string {
  return (t.lines ?? []).map((l) => `${l.qtyDelta > 0 ? '+' : '−'}${Math.abs(l.qtyDelta)} ${order.items.find((i) => i.id === l.orderItemId)?.dishNameSnapshot ?? 'removed dish'}`).join(', ');
}

/**
 * The dish list of an order, laid out as the kitchen received it: one band per slip, the dishes it carried
 * underneath with their own moves. Replaces a flat list plus a separate ticket list that said the same thing twice.
 */
export function OrderRounds({
  order,
  now,
  canEdit,
  paid,
  onApply,
  onResync,
}: {
  order: Order;
  now: number;
  canEdit: boolean;
  paid: Map<string, number>;
  onApply: (o: Order) => void;
  onResync: () => void;
}) {
  const push = useToast();
  const rounds = useMemo(() => roundsOf(order), [order]);

  return (
    <div className="divide-y divide-hairline overflow-hidden rounded-3xl bg-surface-2/50 ring-1 ring-hairline ring-inset">
      {rounds.map((round, index) => {
        const t = round.ticket;
        const state = t ? ticketState(t) : null;
        const hasSlips = (order.tickets ?? []).length > 0;
        return (
          <section key={round.key} aria-label={t ? `${t.station === 'BAR' ? 'BOT' : 'KOT'} ${t.number}` : 'Not sent yet'} className="animate-rise" style={{ animationDelay: `${80 + index * 40}ms` }}>
            <header className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-ink/[0.035] px-5 py-3 sm:px-6">
              <h3 className="text-[15px] font-semibold tracking-tight tnum">
                {t ? `${t.station === 'BAR' ? 'BOT' : 'KOT'} #${t.number}` : order.status === 'PENDING' ? 'Waiting to be accepted' : hasSlips ? 'Not sent yet' : 'Dishes'}
              </h3>
              {state && (
                <span title={t?.printError ?? undefined} className={cx('inline-flex h-5 items-center rounded-full px-2 text-[10px] font-bold uppercase tracking-wider', state.tone)}>
                  {state.label}
                </span>
              )}
              {t?.printError && !t.readyAt && !t.acknowledgedAt && (
                <button
                  type="button"
                  onClick={() =>
                    retryFailedPrints(order.id).then(
                      () => {
                        push('Slip queued to print again', '🖨️');
                        onResync();
                      },
                      (e: Error) => push(e.message, '⚠️'),
                    )
                  }
                  aria-label={`Resend ${t.station === 'BAR' ? 'BOT' : 'KOT'} ${t.number} and any other failed slips`}
                  className="text-[12.5px] font-semibold text-flame-1 transition-colors hover:text-ink"
                >
                  Resend
                </button>
              )}
              <span className="ml-auto text-[12.5px] text-ink-3 tnum">{state ? stamp(state.at) : order.status === 'PENDING' ? 'Goes to the kitchen on accept' : ''}</span>
            </header>
            {t && round.items.length === 0 && <p className="px-5 py-3 text-[13px] text-ink-3 sm:px-6">{followUp(order, t)}</p>}
            <ul className="divide-y divide-hairline px-5 sm:px-6">
              {round.items.map((item) => (
                <ItemRow key={item.id} order={order} item={item} now={now} canEdit={canEdit} paid={paid.get(item.id)} onApply={onApply} onResync={onResync} />
              ))}
            </ul>
          </section>
        );
      })}
      {rounds.length === 0 && <p className="px-6 py-10 text-center text-[14px] text-ink-3">Nothing on this order yet.</p>}
    </div>
  );
}
