import assert from 'node:assert/strict';
import { guestWhatsApp, reservationMessage } from '../src/domain/reservations';

// A plain 10-digit mobile gets the country code once.
assert.equal(guestWhatsApp('9800000000'), '9779800000000');
// Already complete, in any spelling, is not prefixed again.
assert.equal(guestWhatsApp('9779800000000'), '9779800000000');
assert.equal(guestWhatsApp('+977 98-0000-0000'), '9779800000000');
// Landlines cannot take WhatsApp: stored as 977 + the local number (leading 0 dropped), or typed with the 0.
assert.equal(guestWhatsApp('97714123456'), null);
assert.equal(guestWhatsApp('014123456'), null);
// Anything that is not a Nepali mobile is refused.
assert.equal(guestWhatsApp('12345'), null);

const p = { restaurant: 'Sekuwa Ghar', partySize: 4, day: 'Saturday, 12 December', time: '19:30' };
assert.equal(reservationMessage('CONFIRMED', p), 'Sekuwa Ghar: your table for 4 on Saturday, 12 December at 19:30 is confirmed. See you then!');
assert.equal(
  reservationMessage('DECLINED', p),
  "Sekuwa Ghar: sorry, we can't take your booking for 4 on Saturday, 12 December at 19:30. Please call us to find another time.",
);
// Nothing to tell a guest while the request is pending, or once it is cancelled.
assert.equal(reservationMessage('PENDING', p), null);
assert.equal(reservationMessage('CANCELLED', p), null);

console.log('reservations ok');
