import type { ReservationStatus } from './types';

/** Who may move a request where. A pending request is the only one the restaurant can still decide on. */
export const NEXT_RESERVATION_STATUSES: Record<ReservationStatus, ReservationStatus[]> = {
  PENDING: ['CONFIRMED', 'DECLINED', 'CANCELLED'],
  CONFIRMED: ['CANCELLED'],
  DECLINED: [],
  CANCELLED: [],
};

/** Only a Nepali mobile can take a WhatsApp message: 977, then 97 or 98, then 8 digits. Ten local digits get the country code. Anything else (a landline, a partial number) is null, so no message is offered. */
export function guestWhatsApp(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const full = digits.length === 10 ? `977${digits}` : digits;
  return /^9779[78]\d{8}$/.test(full) ? full : null;
}

/** The message staff send a guest once a request has an answer. Pending has nothing to say yet. */
export function reservationMessage(
  status: ReservationStatus,
  p: { restaurant: string; partySize: number; day: string; time: string },
): string | null {
  if (status === 'CONFIRMED') return `${p.restaurant}: your table for ${p.partySize} on ${p.day} at ${p.time} is confirmed. See you then!`;
  if (status === 'DECLINED') return `${p.restaurant}: sorry, we can't take your booking for ${p.partySize} on ${p.day} at ${p.time}. Please call us to find another time.`;
  return null;
}

export function canMoveReservation(from: ReservationStatus, to: ReservationStatus): boolean {
  return NEXT_RESERVATION_STATUSES[from].includes(to);
}

