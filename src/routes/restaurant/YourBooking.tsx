import { Link } from 'react-router-dom';
import { getReservationByToken } from '../../api/diner';
import { ApiError } from '../../api/store';
import { cx } from '../../components/ui';
import type { ReservationStatus } from '../../domain/types';
import { useAsync } from '../../state/useAsync';
import { RAIL } from '../landing/kit';

const key = (slug: string) => `FeastoX.reservation.${slug}`;

/** Remember a guest's latest booking token on this device, one per restaurant. */
export function rememberReservation(slug: string, token: string): void {
  try {
    localStorage.setItem(key(slug), token);
  } catch {
    /* storage blocked — this device just won't show it next visit */
  }
}

function recall(slug: string): string | null {
  try {
    return localStorage.getItem(key(slug));
  } catch {
    return null;
  }
}

function forget(slug: string): void {
  try {
    localStorage.removeItem(key(slug));
  } catch {
    /* nothing to clear */
  }
}

/** One look per status, shared by the homepage card and the booking page. Ink tokens flip with the theme, so each reads in both. */
export const STATUS_STYLE: Record<ReservationStatus, { label: string; tint: string; chip: string; dot: string }> = {
  PENDING: { label: 'Waiting for the restaurant', tint: 'bg-gold/12 ring-gold/40', chip: 'bg-gold/20 text-gold-ink', dot: 'bg-gold' },
  CONFIRMED: { label: 'Confirmed', tint: 'bg-mint/12 ring-mint/40', chip: 'bg-mint/20 text-mint-ink', dot: 'bg-mint' },
  DECLINED: { label: 'Declined', tint: 'bg-berry/12 ring-berry/40', chip: 'bg-berry/20 text-berry-ink', dot: 'bg-berry' },
  CANCELLED: { label: 'Cancelled', tint: 'bg-surface-2 ring-hairline-strong', chip: 'bg-surface-3 text-ink-3', dot: 'bg-ink-4' },
};

export function StatusChip({ status, className }: { status: ReservationStatus; className?: string }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={cx('inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold', s.chip, className)}>
      <span aria-hidden className={cx('size-2 rounded-full', s.dot)} />
      {s.label}
    </span>
  );
}

/** The guest's latest booking at this restaurant, found by the token this browser kept. Renders nothing without one. */
export function YourBooking({ slug, timezone }: { slug: string; timezone: string }) {
  const token = recall(slug);
  const booking = useAsync(async () => {
    if (!token) return null;
    try {
      return await getReservationByToken(token);
    } catch (e) {
      // An unknown token will never resolve; any other failure may be a passing network blip.
      if (e instanceof ApiError && e.status === 404) forget(slug);
      throw e;
    }
  }, [slug, token]);

  const r = booking.data;
  if (!token || !r) return null;

  const when = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.startsAt));
  return (
    <div className={cx(RAIL, 'mb-6')}>
      <Link
        to={`/r/${encodeURIComponent(slug)}/reservation/${encodeURIComponent(token)}`}
        className={cx('flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl px-5 py-4 ring-1 transition-move hover:brightness-110', STATUS_STYLE[r.status].tint)}
      >
        <span className="text-[15px] font-semibold text-ink">
          Your booking · <span className="tnum">{when}</span> · {r.partySize} {r.partySize === 1 ? 'person' : 'people'}
        </span>
        <StatusChip status={r.status} />
      </Link>
    </div>
  );
}
