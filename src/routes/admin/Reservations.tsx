import { useMemo, useState } from 'react';
import { listReservations, setReservationStatus } from '../../api/staff';
import { Block } from '../../components/admin/profile';
import { ADMIN_DANGER, ADMIN_GHOST, ADMIN_PRIMARY, Empty, Loading, PageTitle } from '../../components/admin/kit';
import { CHIP, CHIP_OFF, CHIP_ON, cx } from '../../components/ui';
import { NEXT_RESERVATION_STATUSES, guestWhatsApp, reservationMessage } from '../../domain/reservations';
import type { Reservation, ReservationStatus } from '../../domain/types';
import { useAsync } from '../../state/useAsync';
import { useStaff } from '../../state/AuthContext';
import { useDashboard } from './AdminLayout';

const DAY = 24 * 60 * 60 * 1000;

const STATUS_LABEL: Record<ReservationStatus, string> = { PENDING: 'Pending', CONFIRMED: 'Confirmed', DECLINED: 'Declined', CANCELLED: 'Cancelled' };
const STATUS_TONE: Record<ReservationStatus, string> = {
  PENDING: 'bg-gold/14 text-gold ring-gold/30',
  CONFIRMED: 'bg-mint/14 text-mint-ink ring-mint/30',
  DECLINED: 'bg-berry/14 text-berry ring-berry/30',
  CANCELLED: 'bg-surface-3 text-ink-3 ring-hairline-strong',
};
/** What the restaurant does to a request, by the status it is in now. */
const ACTION: Record<Exclude<ReservationStatus, 'PENDING'>, { label: string; cls: string }> = {
  CONFIRMED: { label: 'Confirm', cls: ADMIN_PRIMARY },
  DECLINED: { label: 'Decline', cls: ADMIN_DANGER },
  CANCELLED: { label: 'Cancel', cls: ADMIN_GHOST },
};

/** Stored as digits with the country code; shown and dialled with a leading plus. */
const displayPhone = (raw: string) => (raw.startsWith('977') && raw.length > 10 ? `+977 ${raw.slice(3)}` : raw);
const dialHref = (raw: string) => `tel:${raw.startsWith('977') ? `+${raw}` : raw}`;

/** The restaurant's own calendar, not the browser's: a 23:30 request in Kathmandu must not land on the wrong day. */
const dayKeyIn = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const dayTitle = (iso: string, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(iso));
/** "Saturday, 12 December", in the restaurant's own calendar. */
const dayPhrase = (iso: string, tz: string) => {
  const d = new Date(iso);
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(d);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'long' }).format(d);
  return `${weekday}, ${date}`;
};
const timeIn = (iso: string, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/**
 * Upcoming reservation requests, grouped by day. Pending ones are what the restaurant
 * still has to answer, so that filter is the default. Staff can act on every request;
 * the server re-checks each move from the status it holds.
 */
export function Reservations() {
  const staff = useStaff();
  const { menu } = useDashboard();
  const tz = menu.restaurant.timezone;
  const [only, setOnly] = useState<'PENDING' | 'ALL'>('PENDING');
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Fixed per visit: yesterday onward, two months out.
  const [window] = useState(() => {
    const now = Date.now();
    return { from: new Date(now - DAY).toISOString(), to: new Date(now + 60 * DAY).toISOString() };
  });
  const list = useAsync(() => listReservations(staff, window), [staff, window.from]);

  const rows = useMemo(
    () => (list.data ?? []).filter((r) => only === 'ALL' || r.status === 'PENDING').sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [list.data, only],
  );
  const days = useMemo(() => {
    const groups = new Map<string, Reservation[]>();
    for (const r of rows) {
      const key = dayKeyIn(r.startsAt, tz);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups.entries()];
  }, [rows, tz]);

  /** A prefilled WhatsApp message to the guest. Only once the request has an answer, so there is never a message to send before that. */
  const messageHref = (row: Reservation): string | null => {
    const text = reservationMessage(row.status, {
      restaurant: menu.restaurant.name,
      partySize: row.partySize,
      day: dayPhrase(row.startsAt, tz),
      time: timeIn(row.startsAt, tz),
    });
    const wa = guestWhatsApp(row.phone);
    return text && wa ? `https://wa.me/${wa}?text=${encodeURIComponent(text)}` : null;
  };

  const move = async (row: Reservation, status: Exclude<ReservationStatus, 'PENDING'>) => {
    setBusy(row.id);
    setFailed(null);
    try {
      await setReservationStatus(staff, row.id, status);
      list.reload();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : 'That did not go through. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="w-full">
      <PageTitle
        title="Reservations"
        purpose="Requests waiting for an answer come first."
        subtitle="A request holds nothing until you confirm it. Declined and cancelled requests stay under All upcoming."
        action={
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {(
              [
                ['PENDING', 'Needs an answer'],
                ['ALL', 'All upcoming'],
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={only === value} className={cx(CHIP, only === value ? CHIP_ON : CHIP_OFF)} onClick={() => setOnly(value)}>
                {label}
              </button>
            ))}
          </div>
        }
      />

      {failed && (
        <p role="alert" className="mb-4 text-[13.5px] font-medium text-berry">
          {failed}
        </p>
      )}

      {list.loading && !list.data ? (
        <Loading label="Loading requests…" />
      ) : list.error ? (
        <p role="alert" className="text-[14px] text-berry">
          Requests could not load. {list.error.message}
        </p>
      ) : days.length === 0 ? (
        <Empty
          title={only === 'PENDING' ? 'Nothing waiting for an answer' : 'No upcoming requests'}
          message={
            menu.restaurant.reservationsEnabled
              ? 'New requests appear here as guests send them from your public page.'
              : 'Reservations are off. Turn them on in Settings, under Public page.'
          }
        />
      ) : (
        <div className="grid gap-6">
          {days.map(([key, dayRows], i) => (
            <Block key={key} title={dayTitle(dayRows[0].startsAt, tz)} hint={`${dayRows.length} ${dayRows.length === 1 ? 'request' : 'requests'}`} delay={Math.min(i, 4) * 60}>
              <ul className="-mx-5 divide-y divide-hairline border-t border-hairline sm:-mx-6">
                {dayRows.map((row) => {
                  const next = NEXT_RESERVATION_STATUSES[row.status];
                  const message = messageHref(row);
                  return (
                    <li key={row.id} className="flex flex-wrap items-start gap-x-4 gap-y-3 px-5 py-4 sm:px-6">
                      <time dateTime={row.startsAt} className="w-14 shrink-0 pt-0.5 font-display text-[20px] font-semibold tnum">
                        {timeIn(row.startsAt, tz)}
                      </time>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 text-[15px] font-semibold">
                          {row.name}
                          <span className="text-[13px] font-medium text-ink-3">
                            · {row.partySize} {row.partySize === 1 ? 'person' : 'people'}
                          </span>
                        </p>
                        <a href={dialHref(row.phone)} className="mt-0.5 inline-block text-[14px] font-semibold tnum text-flame-1 underline underline-offset-4">
                          {displayPhone(row.phone)}
                        </a>
                        {row.note && <p className="mt-1 text-[13.5px] leading-relaxed text-ink-3">{row.note}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cx('inline-flex h-7 items-center rounded-full px-2.5 text-[12px] font-semibold ring-1 ring-inset', STATUS_TONE[row.status])}>
                          {STATUS_LABEL[row.status]}
                        </span>
                        {message && (
                          <a href={message} target="_blank" rel="noopener noreferrer" className={cx(ADMIN_GHOST, 'h-9 px-3.5 text-[13.5px]')}>
                            Message guest
                          </a>
                        )}
                        {next.map((to) => (
                          <button
                            key={to}
                            type="button"
                            disabled={busy === row.id}
                            onClick={() => move(row, to as Exclude<ReservationStatus, 'PENDING'>)}
                            className={cx(ACTION[to as Exclude<ReservationStatus, 'PENDING'>].cls, 'h-9 px-3.5 text-[13.5px]')}
                          >
                            {ACTION[to as Exclude<ReservationStatus, 'PENDING'>].label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Block>
          ))}
        </div>
      )}
    </div>
  );
}
