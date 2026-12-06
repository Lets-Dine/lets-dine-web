import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { cancelReservationByToken, getReservationByToken } from '../../api/diner';
import { ApiError } from '../../api/store';
import { Phone } from '../../components/icons';
import { cx } from '../../components/ui';
import type { ReservationStatus as Status } from '../../domain/types';
import { useAsync } from '../../state/useAsync';
import { usePageTitle } from '../../state/usePageTitle';
import { LandingFooter } from '../landing/LandingFooter';
import { LandingNav } from '../landing/Nav';
import { BODY, DISPLAY_LG, LEAD, RAIL } from '../landing/kit';
import { NotFound } from '../NotFound';
import { useLandingChrome } from '../RestaurantPage';
import { STATUS_STYLE, StatusChip } from './YourBooking';

/** A pending or confirmed request can still change, so the page keeps checking on it. */
const POLL_MS = 30_000;

/** The token is in this URL, so the page should not pass it on as a referrer. */
function useNoReferrer() {
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);
}

const HEADING: Record<Status, string> = {
  PENDING: 'Waiting for the restaurant',
  CONFIRMED: 'Your table is confirmed.',
  DECLINED: 'This booking could not be taken',
  CANCELLED: 'This booking is cancelled',
};
const DETAIL: Record<Status, string> = {
  PENDING: 'The table is not held yet. The restaurant will confirm or decline this request.',
  CONFIRMED: 'See you then.',
  DECLINED: 'The restaurant could not take this booking. Call them or try another time.',
  CANCELLED: 'You can make a new request from the restaurant page.',
};

const ACTION = 'inline-flex h-11 items-center gap-2 rounded-full bg-surface px-5 text-[14.5px] font-semibold text-ink ring-1 ring-hairline-strong ring-inset transition-move hover:bg-surface-2 active:scale-[0.97] disabled:opacity-60';

/** Contact is the safe, expected move: the brand's solid action. */
const CALL = 'inline-flex h-11 items-center gap-2 rounded-full bg-flame px-5 text-[14.5px] font-semibold text-white shadow-flame transition-move hover:shadow-flame-lg active:scale-[0.97]';
/** Cancelling is destructive: quiet until asked, red, and never the brand colour. */
const CANCEL = 'inline-flex h-11 items-center rounded-full bg-transparent px-5 text-[14.5px] font-semibold text-berry-ink ring-1 ring-berry/50 ring-inset transition-move hover:bg-berry/12 active:scale-[0.97] disabled:opacity-60';
const CANCEL_CONFIRM = 'inline-flex h-11 items-center rounded-full bg-berry px-5 text-[14.5px] font-semibold text-white transition-move hover:brightness-110 active:scale-[0.97] disabled:opacity-60';

/** Day, date and time in the restaurant's own timezone, the way the guest was told them. */
function whenText(iso: string, timezone: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

/**
 * A guest's own booking, reached by the link they were given when they asked. Shows the
 * restaurant's answer as it stands, refreshes while it can still change, and lets the guest
 * cancel after a two-step confirm. The token is the only key: an unknown one is not found.
 */
export function ReservationPage() {
  const { slug = '', token = '' } = useParams();
  const booking = useAsync(() => getReservationByToken(token), [token]);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // The clock is state, refreshed by each poll, so the cancel offer closes itself once the time passes.
  const [now, setNow] = useState(() => Date.now());
  useLandingChrome();
  useNoReferrer();

  const r = booking.data;
  usePageTitle(r ? `Booking at ${r.restaurant.name} · FeastoX` : 'Booking status · FeastoX', undefined, undefined, false);

  const open = r?.status === 'PENDING' || r?.status === 'CONFIRMED';
  const upcoming = r ? Date.parse(r.startsAt) > now : false;
  const canCancel = open && upcoming;
  const { reload } = booking;
  // Poll only while the booking can still change and the tab is in view; refresh when the guest comes back.
  const pollable = open && upcoming;
  useEffect(() => {
    if (!pollable) return;
    let id: number | undefined;
    const tick = () => {
      setNow(Date.now());
      reload();
    };
    const start = () => {
      if (id === undefined) id = window.setInterval(tick, POLL_MS);
    };
    const stop = () => {
      if (id !== undefined) window.clearInterval(id);
      id = undefined;
    };
    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        tick();
        start();
      }
    };
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [pollable, reload]);

  if (booking.error instanceof ApiError && booking.error.status === 404) return <NotFound />;
  const tooMany = booking.error instanceof ApiError && booking.error.status === 429;
  const tooManyText = 'Too many checks, try again in a few minutes.';

  const cancel = async () => {
    setBusy(true);
    setActionError(null);
    try {
      await cancelReservationByToken(token);
      setAsking(false);
      reload();
    } catch (e) {
      setActionError(e instanceof Error && e.message ? e.message : 'The booking could not be cancelled. Try again.');
      // Re-read the booking, so a stale status or an out-of-date cancel offer is not left on screen.
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-stock text-ink">
      <LandingNav />
      <main id="main" className="pb-20 pt-[calc(96px+var(--safe-t))] lg:pt-[calc(130px+var(--safe-t))]">
        <div className={cx(RAIL, 'max-w-[680px]')}>
          {!r && booking.error && (
            <div role="alert">
              <p className={LEAD}>{tooMany ? tooManyText : 'This booking could not load. Check your connection and try again.'}</p>
              <button type="button" onClick={reload} className={cx(ACTION, 'mt-6')}>
                Try again
              </button>
            </div>
          )}
          {!r && !booking.error && <p className={LEAD}>Loading your booking…</p>}

          {r && (
            <>
              {booking.error && (
                <p role="alert" className="mb-6 text-[14px] font-medium text-berry">
                  {tooMany ? tooManyText : 'Could not refresh. Showing the last status we had.'}
                </p>
              )}
              <h1 className={cx(DISPLAY_LG, 'text-ink')}>{HEADING[r.status]}</h1>
              <div className={cx('mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl px-5 py-4 ring-1', STATUS_STYLE[r.status].tint)} role="status">
                <StatusChip status={r.status} />
                <p className="text-[16px] text-ink-2">{DETAIL[r.status]}</p>
              </div>

              <dl className="mt-10 divide-y divide-hairline border-y border-hairline">
                <div className="grid grid-cols-[8rem_1fr] gap-4 py-4 text-[15px]">
                  <dt className="text-ink-3">Restaurant</dt>
                  <dd className="font-semibold">{r.restaurant.name}</dd>
                </div>
                <div className="grid grid-cols-[8rem_1fr] gap-4 py-4 text-[15px]">
                  <dt className="text-ink-3">When</dt>
                  <dd className="font-semibold tnum">{whenText(r.startsAt, r.restaurant.timezone)}</dd>
                </div>
                <div className="grid grid-cols-[8rem_1fr] gap-4 py-4 text-[15px]">
                  <dt className="text-ink-3">Party</dt>
                  <dd className="font-semibold tnum">
                    {r.partySize} {r.partySize === 1 ? 'person' : 'people'}
                  </dd>
                </div>
                <div className="grid grid-cols-[8rem_1fr] gap-4 py-4 text-[15px]">
                  <dt className="text-ink-3">Name</dt>
                  <dd className="font-semibold">{r.name}</dd>
                </div>
                {r.note && (
                  <div className="grid grid-cols-[8rem_1fr] gap-4 py-4 text-[15px]">
                    <dt className="text-ink-3">Note</dt>
                    <dd className="text-ink-2">{r.note}</dd>
                  </div>
                )}
              </dl>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {r.restaurant.phone && (
                  <a href={`tel:${r.restaurant.phone.replace(/[^\d+]/g, '')}`} className={CALL}>
                    <Phone size={16} />
                    Call {r.restaurant.name}
                  </a>
                )}
                {canCancel && !asking && (
                  <button type="button" onClick={() => setAsking(true)} className={CANCEL}>
                    Cancel booking
                  </button>
                )}
                {canCancel && asking && (
                  <div role="group" aria-label="Confirm cancel" className="flex flex-wrap items-center gap-3 text-[15px]">
                    <span className="text-ink-2">Cancel this booking?</span>
                    <button type="button" onClick={cancel} disabled={busy} className={CANCEL_CONFIRM}>
                      {busy ? 'Cancelling…' : 'Yes, cancel'}
                    </button>
                    <button type="button" onClick={() => setAsking(false)} disabled={busy} className={ACTION}>
                      Keep it
                    </button>
                  </div>
                )}
              </div>
              {actionError && (
                <p role="alert" className="mt-4 text-[14px] font-medium text-berry">
                  {actionError}
                </p>
              )}

              <p className={cx(BODY, 'mt-10')}>
                <Link to={`/r/${encodeURIComponent(slug)}`} className="underline underline-offset-4 hover:text-flame-1">
                  Back to {r.restaurant.name}
                </Link>
              </p>
            </>
          )}
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
