import { ApiError, randomId } from './store';
import { canMoveReservation } from '../domain/reservations';
import type { Reservation, ReservationRequest, ReservationStatus } from '../domain/types';

interface Entry {
  row: Reservation;
  /** The guest's key to their status page. Never sent back on the staff side. */
  token: string;
}

/** The offline demo's reservation book. Lives in memory only, so a reload starts empty — the live backend keeps them. */
const book: Entry[] = [];

export function addReservation(input: ReservationRequest): { row: Reservation; token: string } {
  const row: Reservation = {
    id: `rsv_${book.length + 1}`,
    name: input.name,
    phone: input.phone,
    partySize: input.partySize,
    startsAt: input.startsAt,
    note: input.note?.trim() || null,
    status: 'PENDING',
    createdAt: new Date().toISOString(),
  };
  const token = randomId().replace(/-/g, '');
  book.push({ row, token });
  return { row, token };
}

export function listReservationRows(filter: { status?: ReservationStatus; from?: string; to?: string }): Reservation[] {
  return book
    .map((e) => e.row)
    .filter(
      (r) =>
        (!filter.status || r.status === filter.status) &&
        (!filter.from || r.startsAt >= filter.from) &&
        (!filter.to || r.startsAt < filter.to),
    );
}

export function moveReservation(id: string, status: Exclude<ReservationStatus, 'PENDING'>): Reservation {
  const row = book.find((e) => e.row.id === id)?.row;
  if (!row) throw new ApiError(404, 'That reservation does not exist.');
  if (!canMoveReservation(row.status, status)) throw new ApiError(409, `This request is already ${row.status.toLowerCase()}.`);
  row.status = status;
  return row;
}

function byToken(token: string): Reservation {
  const row = book.find((e) => e.token === token)?.row;
  if (!row) throw new ApiError(404, 'That booking does not exist.');
  return row;
}

export function findByToken(token: string): Reservation {
  return byToken(token);
}

/** The guest's own cancel: only while the request can still move to cancelled and its time has not passed. */
export function cancelByToken(token: string): Reservation {
  const row = byToken(token);
  if (!canMoveReservation(row.status, 'CANCELLED') || Date.parse(row.startsAt) <= Date.now())
    throw new ApiError(409, 'This booking can no longer be cancelled.');
  row.status = 'CANCELLED';
  return row;
}
