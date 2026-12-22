/**
 * The Bookings tab: what you still have to pay, what's coming up and what
 * you played, from what the store already holds. No new data, so demo and
 * live mode show the same thing.
 */
import { slotStart } from './game';
import { kickoffAt, paidSeats } from './solo';
import type { Booking, Lobby, Share, SharedSlot } from './types';

const HOUR = 60 * 60_000;
const PLAYED_SHOWN = 5;

export type BookingRow = {
  id: string;
  turfId: string;
  /** Kick-off. */
  at: number;
  /** pay: your seat isn't paid. booked: the slot is the turf's. filling: paid, waiting on others to pay. waiting: an open game short of players. */
  kind: 'pay' | 'booked' | 'filling' | 'waiting' | 'played';
  to: { pathname: '/lobby/[id]' | '/booking/[id]'; id: string };
  /** pay: what you owe, every seat you're paying for together. */
  amount?: number;
  payUntil?: number;
  /** filling: seats paid of the seats that confirm the slot. waiting: players in of the game's size. */
  have?: number;
  of?: number;
};

type Data = { bookings: Record<string, Booking>; slots: Record<string, SharedSlot>; shares: Record<string, Share>; lobbies: Lobby[] };

export function myBookings({ bookings, slots, shares, lobbies }: Data, me: string, now: number) {
  // To pay: your unpaid seats, one row per slot (guest seats add up).
  const owed = new Map<string, BookingRow>();
  for (const sh of Object.values(shares)) {
    const slot = slots[sh.slotId];
    if (sh.playerId !== me || sh.status !== 'pending' || sh.payUntil <= now || !slot || slot.status === 'released') continue;
    const row = owed.get(slot.id);
    if (row) {
      row.amount = (row.amount ?? 0) + sh.amount;
      row.payUntil = Math.min(row.payUntil ?? Infinity, sh.payUntil);
    } else {
      owed.set(slot.id, { id: slot.id, turfId: slot.turfId, at: kickoffAt(slot.night, slot.hour), kind: 'pay', to: { pathname: '/lobby/[id]', id: slot.id }, amount: sh.amount, payUntil: sh.payUntil });
    }
  }
  const toPay = [...owed.values()].sort((a, b) => (a.payUntil ?? 0) - (b.payUntil ?? 0));

  const upcoming: BookingRow[] = [];
  const played: BookingRow[] = [];
  for (const b of Object.values(bookings)) {
    if (b.bookedById !== me && !b.rosterIds.includes(me)) continue;
    const at = kickoffAt(b.date, b.hour);
    const row: BookingRow = { id: b.id, turfId: b.turfId, at, kind: 'booked', to: { pathname: '/booking/[id]', id: b.id } };
    if (now >= at + HOUR) played.push({ ...row, kind: 'played' });
    else upcoming.push(row);
  }

  // Shared slots you've paid into that the turf hasn't confirmed yet. A confirmed one is a booking above.
  for (const slot of Object.values(slots)) {
    if (bookings[slot.id] || owed.has(slot.id) || slot.status === 'released') continue;
    const at = kickoffAt(slot.night, slot.hour);
    if (now >= at + HOUR) continue;
    if (!Object.values(shares).some((sh) => sh.slotId === slot.id && sh.playerId === me && sh.status === 'paid')) continue;
    upcoming.push({ id: slot.id, turfId: slot.turfId, at, kind: slot.status === 'confirmed' ? 'booked' : 'filling', to: { pathname: '/lobby/[id]', id: slot.id }, have: paidSeats(slot, shares), of: slot.confirmThreshold });
  }

  // Tonight's open games you joined that haven't filled yet.
  for (const l of lobbies) {
    if (l.shared || l.status === 'booked' || !l.joinedIds.includes(me)) continue;
    const at = slotStart(l.hour, now);
    if (now >= at + HOUR) continue;
    upcoming.push({ id: l.id, turfId: l.turfId, at, kind: 'waiting', to: { pathname: '/lobby/[id]', id: l.id }, have: l.joinedIds.length, of: l.size });
  }

  upcoming.sort((a, b) => a.at - b.at);
  played.sort((a, b) => b.at - a.at);
  return { toPay, upcoming, played: played.slice(0, PLAYED_SHOWN) };
}
