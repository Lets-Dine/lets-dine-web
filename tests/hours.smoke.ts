import assert from 'node:assert/strict';
import { openStatus } from '../src/domain/hours';
import type { WeeklyHours } from '../src/domain/types';

const closed = [] as const;
const hours: WeeklyHours = {
  mon: [{ open: '11:00', close: '15:00' }, { open: '18:00', close: '22:30' }],
  tue: [...closed],
  wed: [{ open: '11:00', close: '24:00' }],
  thu: [...closed],
  fri: [...closed],
  sat: [...closed],
  sun: [...closed],
};

// Asia/Kathmandu is UTC+5:45 with no DST, so these instants are unambiguous.
const at = (iso: string) => new Date(iso);
const TZ = 'Asia/Kathmandu';

// Monday 12:00 local -> open.
assert.deepEqual(openStatus(hours, TZ, at('2026-12-07T06:15:00Z')), { isOpen: true, closesAt: '15:00', next: null });
// Monday 16:00 local -> closed, next opens later today at 18:00.
assert.deepEqual(openStatus(hours, TZ, at('2026-12-07T10:15:00Z')), { isOpen: false, next: { day: 'mon', dayOffset: 0, time: '18:00' } });
// Tuesday 09:00 local -> closed all day, next is Wednesday 11:00.
assert.deepEqual(openStatus(hours, TZ, at('2026-12-08T03:15:00Z')), { isOpen: false, next: { day: 'wed', dayOffset: 1, time: '11:00' } });
// Wednesday 23:59 local -> open (24:00 closes at midnight).
assert.equal(openStatus(hours, TZ, at('2026-12-09T18:14:00Z'))?.isOpen, true);
// No hours published -> no badge.
assert.equal(openStatus(null, TZ), null);

console.log('hours ok');

// Open only on Mondays, and it is Monday 16:00 after closing -> next opening is a week away.
const monOnly: WeeklyHours = { mon: [{ open: '11:00', close: '15:00' }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
assert.deepEqual(openStatus(monOnly, TZ, at('2026-12-07T10:15:00Z')), { isOpen: false, next: { day: 'mon', dayOffset: 7, time: '11:00' } });
console.log('hours weekly ok');
