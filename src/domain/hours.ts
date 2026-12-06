import type { DayKey, WeeklyHours } from './types';

/** Index is `Date#getDay()`, so Sunday is 0. */
const DAY_KEYS: DayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const toClock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Wall-clock day and minute of `now` in the restaurant's own timezone, not the visitor's. */
export function localClock(now: Date, timezone: string): { day: DayKey; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const read = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    day: read('weekday').slice(0, 3).toLowerCase() as DayKey,
    minutes: Number(read('hour')) * 60 + Number(read('minute')),
  };
}

export interface OpenStatus {
  isOpen: boolean;
  /** When open: the close of the range running now ("24:00" = midnight). */
  closesAt?: string;
  /** The next opening, when closed. `dayOffset` 0 = later today. Null when nothing is published ahead. */
  next: { day: DayKey; dayOffset: number; time: string } | null;
}

/** Open or closed right now, and when it next opens. Null when hours are not published. */
export function openStatus(hours: WeeklyHours | null, timezone: string, now: Date = new Date()): OpenStatus | null {
  if (!hours) return null;
  const { day, minutes } = localClock(now, timezone);
  const startOf = (key: DayKey) =>
    (hours[key] ?? []).map((r) => ({ open: toMinutes(r.open), close: toMinutes(r.close) })).sort((a, b) => a.open - b.open);

  const now_ = startOf(day).find((r) => minutes >= r.open && minutes < r.close);
  if (now_) return { isOpen: true, closesAt: toClock(now_.close), next: null };

  const today = DAY_KEYS.indexOf(day);
  for (let dayOffset = 0; dayOffset <= 7; dayOffset++) {
    const key = DAY_KEYS[(today + dayOffset) % 7];
    const later = startOf(key).find((r) => dayOffset > 0 || r.open > minutes);
    if (later) return { isOpen: false, next: { day: key, dayOffset, time: toClock(later.open) } };
  }
  return { isOpen: false, next: null };
}

/** The restaurant's wall clock as `YYYY-MM-DDTHH:mm`, the shape a datetime-local input takes. */
export function wallTime(now: Date, timezone: string): string {
  const parts = clockParts(now, timezone);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The instant at which a restaurant-local wall time (`YYYY-MM-DDTHH:mm`) happens. Fixed-offset zones only need one correction. */
export function zonedToInstant(wall: string, timezone: string): Date {
  const guess = new Date(`${wall}:00Z`);
  const shown = clockParts(guess, timezone);
  const asUtc = Date.UTC(Number(shown.year), Number(shown.month) - 1, Number(shown.day), Number(shown.hour), Number(shown.minute));
  return new Date(guess.getTime() - (asUtc - guess.getTime()));
}

/** Which weekday a wall-time date (`YYYY-MM-DD…`) falls on. Timezone-free: the date is already the restaurant's own. */
export function dayOfWall(wall: string): DayKey {
  const [y, m, d] = wall.slice(0, 10).split('-').map(Number);
  return DAY_KEYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function clockParts(now: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const read = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { year: read('year'), month: read('month'), day: read('day'), hour: read('hour'), minute: read('minute') };
}
