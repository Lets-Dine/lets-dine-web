import type { DishOffer } from '../api/offers';

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Mon, Tue, 15:00–18:00 · 1 Dec to no end date": when an offer runs, in words. */
export const offerWhen = (o: Pick<DishOffer, 'days' | 'startMinute' | 'endMinute' | 'startsOn' | 'endsOn'>) => {
  const days = o.days.length === 0 || o.days.length === 7 ? 'Every day' : o.days.map((d) => DAYS[d]).join(', ');
  const hours = o.startMinute === 0 && o.endMinute === 1440 ? 'all day' : `${clock(o.startMinute)}–${clock(o.endMinute)}`;
  const dates = o.startsOn || o.endsOn ? ` · ${o.startsOn ? day(o.startsOn) : 'now'} to ${o.endsOn ? day(o.endsOn) : 'no end date'}` : '';
  return `${days}, ${hours}${dates}`;
};

/** When something runs: weekdays (none = every day), hours on the branch's clock, and an optional first and last day. */
export interface ScheduleValue {
  days: number[];
  startMinute: number;
  endMinute: number;
  /** `YYYY-MM-DD`, or empty for open-ended. */
  startsOn: string;
  endsOn: string;
}

export const EVERY_DAY_ALL_DAY: ScheduleValue = { days: [], startMinute: 0, endMinute: 1440, startsOn: '', endsOn: '' };

export const scheduleValid = (v: ScheduleValue) => v.startMinute < v.endMinute && (!v.startsOn || !v.endsOn || v.startsOn <= v.endsOn);
