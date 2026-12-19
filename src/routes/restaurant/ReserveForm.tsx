import { useState } from 'react';
import { clock12 } from '../../components/time';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { createReservation } from '../../api/diner';
import { DatePicker } from '../../components/admin/DatePicker';
import { PhoneInput } from '../../components/admin/PhoneInput';
import { Field, Select, TextArea, TextInput } from '../../components/admin/kit';
import { cx } from '../../components/ui';
import { PHONE_LENGTH, phoneError } from '../../domain/phone';
import { dayOfWall, wallTime, zonedToInstant } from '../../domain/hours';
import type { DayKey, OpeningRange, WeeklyHours } from '../../domain/types';
import { BODY, DISPLAY_MD, PrimaryButton } from '../landing/kit';
import { rememberReservation } from './YourBooking';

const DAY_LABEL: Record<DayKey, string> = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const COUNTRY_CODE = '977';
const MAX_PARTY = 20;

/** Bookable times are offered every half hour. */
const SLOT_MINUTES = 30;
/** Without published hours, offer a typical service day. ponytail: owners who set hours get exact slots. */
const DEFAULT_RANGES: OpeningRange[] = [{ open: '10:00', close: '22:00' }];

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Times on `date` that fall inside the day's ranges and are still far enough ahead. */
function slotsFor(date: string, ranges: OpeningRange[], earliest: string): { value: string; label: string }[] {
  const slots: { value: string; label: string }[] = [];
  for (const r of ranges) {
    for (let at = minutesOf(r.open); at < minutesOf(r.close); at += SLOT_MINUTES) {
      const time = hhmm(at);
      if (`${date}T${time}` >= earliest) slots.push({ value: time, label: clock12(time) });
    }
  }
  return slots;
}

const rangeText = (ranges: OpeningRange[]) => ranges.map((r) => `${clock12(r.open)} – ${clock12(r.close)}`).join(', ');

/** Checks a picked wall time against the day's ranges. `null` = fine. */
function outsideHours(wall: string, ranges: OpeningRange[] | undefined): string | null {
  if (!ranges) return null;
  if (ranges.length === 0) return `Closed on ${DAY_LABEL[dayOfWall(wall)]}s. Pick another day.`;
  const at = minutesOf(wall.slice(11, 16));
  const fits = ranges.some((r) => at >= minutesOf(r.open) && at < minutesOf(r.close));
  return fits ? null : `Open ${rangeText(ranges)} that day. Pick a time within those hours.`;
}

/** The status link, as a button and as text the guest can copy. */
function StatusLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  const href = `${window.location.origin}${path}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="mt-5 grid gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Link to={path} className="inline-flex h-11 items-center rounded-full bg-surface px-5 text-[14.5px] font-semibold text-ink ring-1 ring-hairline-strong ring-inset transition-move hover:bg-surface-2">
          Check your booking status
        </Link>
        <button type="button" onClick={copy} className="inline-flex h-11 items-center rounded-full px-4 text-[14px] font-semibold text-ink-2 transition-move hover:text-ink">
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <p className="break-all text-[13px] text-ink-3">{href}</p>
    </div>
  );
}

/**
 * A reservation request, not a booking: the restaurant confirms it, and until then the
 * success state says so. Time is entered as the restaurant's wall clock, so it is
 * converted from the restaurant's timezone, not the visitor's.
 */
export function ReserveForm({ slug, timezone, hours }: { slug: string; timezone: string; hours: WeeklyHours | null }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ party: number; when: string; token: string } | null>(null);
  // Fixed when the form opens: the server wants 30 minutes' notice and takes requests up to 60 days out.
  const [[earliest, latest]] = useState(() => {
    const now = Date.now();
    return [wallTime(new Date(now + 30 * 60 * 1000), timezone), wallTime(new Date(now + 60 * 24 * 60 * 60 * 1000), timezone)] as const;
  });

  const when = date && time ? `${date}T${time}` : '';
  const day = date ? dayOfWall(`${date}T00:00`) : null;
  const dayRanges = day && hours ? hours[day] : undefined;
  const hint = !hours
    ? undefined
    : !day
      ? undefined
      : dayRanges && dayRanges.length > 0
        ? `Open ${rangeText(dayRanges)} on ${DAY_LABEL[day]}s`
        : `Closed on ${DAY_LABEL[day]}s`;
  const slots = date ? slotsFor(date, dayRanges ?? DEFAULT_RANGES, earliest) : [];

  const PHONE_REQUIRED = 'Add a phone number so the restaurant can confirm.';
  // Shown as soon as ten digits are typed, or once a submit has been attempted.
  const phoneShown = phone ? (phone.length >= PHONE_LENGTH || tried ? phoneError(phone) : undefined) : tried ? PHONE_REQUIRED : undefined;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending) return;
    setTried(true);
    const phoneProblem = phone ? phoneError(phone) : PHONE_REQUIRED;
    const problem =
      (!name.trim() && 'Add the name the table is under.') ||
      phoneProblem ||
      (!date && 'Pick a date.') ||
      (!time && 'Pick a time.') ||
      (when < earliest && 'Pick a time at least 30 minutes from now.') ||
      (when > latest && 'Pick a date within the next 60 days.') ||
      outsideHours(when, dayRanges) ||
      null;
    if (problem) {
      // A phone problem is already showing under its field.
      setError(problem === phoneProblem ? null : problem);
      return;
    }
    setError(null);
    setSending(true);
    try {
      const created = await createReservation(slug, {
        name: name.trim(),
        phone: `${COUNTRY_CODE}${phone.replace(/^0/, '')}`,
        partySize,
        startsAt: zonedToInstant(when, timezone).toISOString(),
        note: note.trim() || undefined,
      });
      rememberReservation(slug, created.token);
      setSent({ party: partySize, when, token: created.token });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The request did not go through. Try again.');
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    const [date, time] = sent.when.split('T');
    return (
      <div role="status" className="max-w-[56ch]">
        <h3 className={cx(DISPLAY_MD, 'text-ink')}>Request sent</h3>
        <p className={cx(BODY, 'mt-4')}>
          For {sent.party} on {date} at {time}. It is waiting for the restaurant to confirm, so the table is not held yet. The status will show on your booking page.
        </p>
        <p className={cx(BODY, 'mt-3')}>Keep this link to check it, or to cancel.</p>
        <StatusLink path={`/r/${encodeURIComponent(slug)}/reservation/${encodeURIComponent(sent.token)}`} />
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="grid max-w-[640px] gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Name">
          <TextInput value={name} onChange={setName} maxLength={80} autoComplete="name" />
        </Field>
        <Field label="Phone" error={phoneShown}>
          <PhoneInput value={phone} onChange={setPhone} />
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Party size">
          <Select
            value={String(partySize)}
            onChange={(v) => setPartySize(Number(v))}
            options={Array.from({ length: MAX_PARTY }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i === 0 ? 'person' : 'people'}` }))}
          />
        </Field>
        <Field label="Date">
          <DatePicker
            value={date}
            onChange={(next) => {
              setDate(next);
              setTime('');
            }}
            min={earliest.slice(0, 10)}
            max={latest.slice(0, 10)}
            clearable={false}
          />
        </Field>
        <Field label="Time" hint={hint}>
          <Select value={time} onChange={setTime} options={slots} disabled={!date || slots.length === 0} placeholder={date ? (slots.length ? 'Pick a time' : 'No times left') : 'Pick a date first'} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <TextArea value={note} onChange={setNote} rows={2} maxLength={300} placeholder="High chair, a birthday, a window seat" />
      </Field>

      {error && (
        <p role="alert" className="text-[14px] font-medium text-berry">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <PrimaryButton type="submit" disabled={sending}>
          {sending ? 'Sending…' : 'Request this table'}
        </PrimaryButton>
        <p className="text-[13px] text-ink-3">The restaurant confirms each request before it is held.</p>
      </div>
    </form>
  );
}
