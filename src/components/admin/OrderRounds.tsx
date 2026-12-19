import { useMemo } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { retryFailedPrints } from '../../api/staff';
import type { Order, OrderItem, OrderTicket } from '../../domain/types';
import { useToast } from '../../state/ToastContext';
import { cx } from '../ui';
import { TORN_FOOT } from './docket';
import { ItemRow } from './OrderLines';
import { Tip } from './Tip';
import { stamp } from './OrderSheet';

/** Where a slip stands, read off its own timestamps — the furthest it has got wins. The ink is the stamp's. */
function ticketState(t: OrderTicket): { label: string; at: string; ink: string } {
  if (t.readyAt) return { label: 'Ready', at: t.readyAt, ink: 'text-docket-mint' };
  if (t.acknowledgedAt) return { label: 'Seen', at: t.acknowledgedAt, ink: 'text-pass' };
  if (t.printError) return { label: 'Print failed', at: t.createdAt, ink: 'text-docket-berry' };
  if (t.printedAt) return { label: 'Printed', at: t.printedAt, ink: 'text-gold-ink' };
  return { label: 'Sent', at: t.createdAt, ink: 'text-pending-ink' };
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Every step a slip has taken, with its time: sent, then printed (or the print failing), seen, ready. */
function trailOf(t: OrderTicket): { label: string; at: string | null; failed?: boolean }[] {
  return [
    { label: 'Sent', at: t.createdAt },
    t.printedAt ? { label: 'Printed', at: t.printedAt } : t.printError ? { label: 'Print failed', at: null, failed: true } : null,
    t.acknowledgedAt ? { label: 'Seen', at: t.acknowledgedAt } : null,
    t.readyAt ? { label: 'Ready', at: t.readyAt } : null,
  ].filter((step) => step !== null);
}

interface Round {
  key: string;
  ticket: OrderTicket | null;
  items: OrderItem[];
}

/**
 * Each dish sits under the slip that sent it to the kitchen — a line belongs to the first slip that carried it
 * (a repeat only merges into a line the kitchen has not seen). Every slip keeps its place, even one that only
 * carries a top-up or a void, so its state and print errors are never hidden. Dishes no slip has carried yet
 * wait on their own slip first; newest slip after that, since the latest round is the one being worked.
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

/** The dashed tear between a slip's head and its dishes. */
export function Perforation({ className }: { className?: string }) {
  return <div aria-hidden className={cx('mx-5 border-t border-dashed border-docket-line', className)} />;
}

/**
 * One paper slip on the rail. A slip the kitchen has is clipped to the brass rail; one that has not gone
 * anywhere yet (`loose`) hangs just under it, a little crooked, with a dashed edge in `edge`'s colour — and
 * straightens onto the rail with its clip the moment it stops being loose (a round being sent).
 * The rail is drawn through every slip's head and overhangs into the gap, so a row of slips reads as one rail.
 * Only the torn strip at the foot is masked, so nothing the slip holds (a row's controls, a focus ring) gets clipped.
 */
export function Slip({ label, loose = false, edge, style, children }: { label: string; loose?: boolean; edge?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <li aria-label={label} className="relative animate-deal pt-4" style={style}>
      <span aria-hidden className="absolute -inset-x-2 top-1.5 h-1.5 rounded-full bg-brass shadow-[0_2px_3px_rgb(0_0_0/0.3)]" />
      <span
        aria-hidden
        className={cx(
          'absolute left-1/2 top-0 z-10 h-5 w-12 -translate-x-1/2 rounded-[4px] bg-brass shadow-[0_3px_5px_rgb(0_0_0/0.3)] transition-[opacity,scale] duration-300 ease-out',
          loose && 'scale-75 opacity-0',
        )}
      />
      <div className={cx('drop-shadow-slip transition-[rotate,translate] duration-300 ease-out', loose && 'origin-top-left translate-y-2 rotate-[-1.2deg]')}>
        <article className={cx('bg-docket-surface pb-4 text-docket-ink', loose && 'border-2 border-b-0 border-dashed', edge)}>{children}</article>
        <div aria-hidden className={cx('h-2 bg-docket-surface', loose && 'border-x-2 border-dashed', edge)} style={TORN_FOOT} />
      </div>
    </li>
  );
}

/**
 * The dish list of an order, laid out as the kitchen received it: one slip per KOT/BOT clipped to a rail, the dishes
 * it carried on it with their own moves. `lead` puts a slip at the head of the rail (the round being written).
 */
export function OrderRounds({
  order,
  now,
  canEdit,
  paid,
  lead,
  onMoveItem,
  onApply,
  onResync,
}: {
  order: Order;
  now: number;
  canEdit: boolean;
  paid: Map<string, number>;
  lead?: ReactNode;
  onMoveItem?: (item: OrderItem) => (() => void) | undefined;
  onApply: (o: Order) => void;
  onResync: () => void;
}) {
  const push = useToast();
  const rounds = useMemo(() => roundsOf(order), [order]);
  const hasSlips = (order.tickets ?? []).length > 0;

  if (rounds.length === 0 && !lead)
    return <p className="rounded-2xl border border-dashed border-hairline-strong px-6 py-12 text-center text-[14px] text-ink-3">Nothing on this order yet.</p>;

  return (
    <ul aria-label="Kitchen slips" className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,21rem),1fr))] items-start gap-x-4 gap-y-8">
      {lead}
      {rounds.map((round, index) => {
        const t = round.ticket;
        const state = t ? ticketState(t) : null;
        const code = t ? (t.station === 'BAR' ? 'BOT' : 'KOT') : null;
        const waiting = !t && order.status === 'PENDING';
        // The legacy single list carries sent dishes too; an order with no slips at all (demo, an older server) is just its dishes.
        const title = round.key === 'all' ? 'Dishes' : waiting ? 'Waiting to be accepted' : hasSlips ? 'Not sent yet' : 'Dishes';
        return (
          <Slip
            key={round.key}
            label={t ? `${code} ${t.number}` : title}
            loose={round.key === 'unsent' && (waiting || hasSlips)}
            edge="border-docket-line"
            style={{ animationDelay: `${60 + index * 50}ms` }}
          >
            <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
              <div className="min-w-0">
                <h3 className="font-mono text-[22px] font-bold leading-none tracking-tight tnum">
                  {t ? (
                    <>
                      <span className="mr-1.5 text-[13px] text-docket-inksoft">{code}</span>#{t.number}
                    </>
                  ) : (
                    <span className="font-sans text-[16px] font-semibold tracking-normal">{title}</span>
                  )}
                </h3>
                {t ? (
                  <ul aria-label="Slip history" className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-docket-inksoft tnum">
                    {trailOf(t).map((step) => (
                      <li key={step.label} className={cx(step.failed && 'text-docket-berry')}>
                        <Tip label={step.label} tip={step.at ? stamp(step.at) : (t.printError ?? 'The printer gave up on this slip')} align="left">
                          <span className="font-mono">
                            {step.label}
                            {step.at && <span className="ml-1 text-docket-ink">{clock(step.at)}</span>}
                          </span>
                        </Tip>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[12px] text-docket-inksoft tnum">{waiting ? 'Goes to the kitchen on accept' : ''}</p>
                )}
              </div>
              {state && (
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span
                    key={state.label}
                    title={t?.printError ?? undefined}
                    className={cx('inline-flex h-7 animate-stamp items-center rounded-[5px] border-2 border-current px-2 font-mono text-[11px] font-bold uppercase tracking-[0.14em] opacity-90', state.ink)}
                  >
                    {state.label}
                  </span>
                  {t && !t.printedAt && !t.readyAt && !t.acknowledgedAt && (
                    <button
                      type="button"
                      onClick={() =>
                        retryFailedPrints(order.id).then(
                          ({ jobs, held }) => {
                            // Say what really happened rather than claim it went out.
                            if (jobs > 0) push('Slip queued to print again', '🖨️');
                            else if (held > 0) push(`A printer is printing this ${code} right now. If it doesn't come out, resend in a minute.`, '🖨️');
                            else push(`No printer takes this ${code}. Check Settings → Printing: a printer must be on and set to print it.`, '⚠️');
                            onResync();
                          },
                          (e: Error) => push(e.message, '⚠️'),
                        )
                      }
                      aria-label={`Resend ${code} ${t.number} and any other unprinted slips`}
                      className="text-[12.5px] font-semibold text-flame-1 underline-offset-4 transition-colors hover:underline"
                    >
                      Resend
                    </button>
                  )}
                </div>
              )}
            </header>
            <Perforation />
            {t && round.items.length === 0 && <p className="px-5 pt-3 text-[13px] text-docket-inksoft">{followUp(order, t)}</p>}
            <ul className="divide-y divide-dashed divide-docket-line px-5">
              {round.items.map((item) => (
                <ItemRow key={item.id} order={order} item={item} now={now} canEdit={canEdit} paid={paid.get(item.id)} onMove={onMoveItem?.(item)} onApply={onApply} onResync={onResync} />
              ))}
            </ul>
          </Slip>
        );
      })}
    </ul>
  );
}
