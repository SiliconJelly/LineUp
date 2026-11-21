/**
 * A turf's night as a timeline: everything on the pitch with its real start
 * and length, from games booked in the app, desk bookings, the owner's own
 * walk-ins and blocks, Google Calendar, and open games still filling.
 */
import { firstName } from '@/components/ui';
import { nightKey } from '@/data/game';
import type { Booking, Lobby, Player, SlotGame, SlotMinutes, Team, Turf, TurfBlock } from '@/data/types';

import { paidCount, priceFor, ratesOf, SLOT_MINUTES, slotStart } from './rules';

export type EntryState = 'booked' | 'held' | 'blocked';
export type EntrySource = 'game' | 'desk' | 'walkin' | 'block' | 'calendar' | 'lobby' | 'slot';

export type Entry = {
  id: string;
  source: EntrySource;
  state: EntryState;
  start: number;
  minutes: number;
  title: string;
  /** The turf's own walk-ins and blocks. Player bookings stay where players paid for them. */
  editable: boolean;
  /** What the slot is worth to the turf. */
  price: number;
  /** What has come in for it so far, when the app knows. */
  earned?: number;
  /** Players in it: the roster, or who has checked in at the pitch. */
  players?: number;
  checkedIn?: number;
  /** For a game still filling: how many spots there are. */
  seats?: number;
  bookingId?: string;
  gameId?: string;
  blockId?: string;
};

const MIN = 60_000;
const late = (h: number) => (h < 6 ? h + 24 : h);
export const endOf = (e: Pick<Entry, 'start' | 'minutes'>) => e.start + e.minutes * MIN;
export const overlaps = (a: Pick<Entry, 'start' | 'minutes'>, b: Pick<Entry, 'start' | 'minutes'>) => a.start < endOf(b) && b.start < endOf(a);

/** When the turf opens and closes that night, stretched to fit anything booked outside its hours. */
export function nightWindow(turf: Turf, date: string, entries: Entry[] = []) {
  const hours = turf.slots.map((s) => s.hour).sort((a, b) => late(a) - late(b));
  let from = slotStart(date, hours[0] ?? 18);
  let to = slotStart(date, hours[hours.length - 1] ?? 23) + 60 * MIN;
  for (const e of entries) {
    from = Math.min(from, e.start);
    to = Math.max(to, endOf(e));
  }
  return { from, to };
}

/** Lengths an entry can take: walk-ins are sold by the turf's slot lengths; blocks run in half hours. */
export function lengthsFor(source: EntrySource | 'draft-walkin' | 'draft-block'): number[] {
  if (source === 'walkin' || source === 'draft-walkin') return SLOT_MINUTES;
  return Array.from({ length: 12 }, (_, i) => (i + 1) * 30);
}

export const walkinPrice = (turf: Turf, minutes: number) => (SLOT_MINUTES.includes(minutes as SlotMinutes) ? priceFor(turf, minutes as SlotMinutes) : Math.round((ratesOf(turf)[60] * minutes) / 60));

type Sources = {
  turf: Turf;
  date: string;
  games: SlotGame[];
  bookings: Booking[];
  blocks: TurfBlock[];
  lobbies: Lobby[];
  teams: Record<string, Team>;
  players: Record<string, Player>;
  now?: number;
};

export function nightEntries({ turf, date, games, bookings, blocks, lobbies, teams, players, now = Date.now() }: Sources): Entry[] {
  const out: Entry[] = [];
  const nightFrom = slotStart(date, 6);
  const nightTo = nightFrom + 24 * 60 * MIN;
  const teamName = (id?: string) => (id ? teams[id]?.name : undefined);

  for (const g of games) {
    if (g.turfId !== turf.id || g.date !== date || g.status === 'cancelled') continue;
    const paid = paidCount(g);
    const host = teamName(g.teamId) ?? (players[g.hostId] ? `${firstName(players[g.hostId].name)}’s squad` : 'Squad game');
    out.push({
      id: `game:${g.id}`,
      source: 'game',
      state: g.status === 'confirmed' ? 'booked' : 'held',
      start: slotStart(g.date, g.hour),
      minutes: g.minutes,
      title: g.kind === 'kickoff' ? `${teamName(g.teamId) ?? 'Kickoff'} v ${teamName(g.teamB) ?? 'open'}` : host,
      editable: false,
      price: g.price,
      earned: g.status === 'confirmed' ? g.price : Math.min(g.price, paid * g.share),
      players: g.playerCount ?? g.spots.length,
      seats: 2 * g.perSide,
      gameId: g.id,
    });
  }

  for (const b of bookings) {
    if (b.turfId !== turf.id || b.date !== date) continue;
    const e: Entry = {
      id: `desk:${b.id}`,
      source: 'desk',
      state: 'booked',
      start: slotStart(b.date, b.hour),
      minutes: 60,
      title: b.label,
      editable: false,
      price: b.price,
      earned: b.paid ? b.price : 0,
      players: b.rosterIds.length,
      checkedIn: b.checkedInIds.length,
      bookingId: b.id,
    };
    // A game booked in shares is also a booking row; show it once.
    if (!out.some((x) => x.source === 'game' && x.start === e.start)) out.push(e);
  }

  for (const k of blocks) {
    if (k.turfId !== turf.id || k.endsAt <= nightFrom || k.startsAt >= nightTo) continue;
    const walkin = k.kind === 'walkin';
    const minutes = Math.round((k.endsAt - k.startsAt) / MIN);
    out.push({
      id: `block:${k.id}`,
      source: walkin ? 'walkin' : k.source === 'calendar' ? 'calendar' : 'block',
      state: walkin ? 'booked' : 'blocked',
      start: k.startsAt,
      minutes,
      title: k.title,
      editable: k.source === 'owner',
      price: walkin ? (k.price ?? walkinPrice(turf, minutes)) : 0,
      earned: walkin ? (k.price ?? walkinPrice(turf, minutes)) : undefined,
      blockId: k.id,
    });
  }

  // Open games and tonight's taken hours are only known for tonight.
  if (date === nightKey(now)) {
    for (const l of lobbies) {
      if (l.turfId !== turf.id || l.status === 'booked') continue;
      const e: Entry = {
        id: `lobby:${l.id}`,
        source: 'lobby',
        state: 'held',
        start: slotStart(date, l.hour),
        minutes: 60,
        title: `${firstName(players[l.hostId]?.name) || 'Someone'}’s open game`,
        editable: false,
        price: ratesOf(turf)[60],
        earned: 0,
        players: l.joinedIds.length,
        seats: l.size,
      };
      if (!out.some((x) => overlaps(x, e))) out.push(e);
    }
    for (const sl of turf.slots) {
      if (sl.status === 'open') continue;
      const e: Entry = { id: `slot:${sl.hour}`, source: 'slot', state: 'booked', start: slotStart(date, sl.hour), minutes: 60, title: 'Booked at the desk', editable: false, price: ratesOf(turf)[60] };
      if (!out.some((x) => overlaps(x, e))) out.push(e);
    }
  }

  return out.sort((a, b) => a.start - b.start);
}

/** "8:30", or "8:30pm" with the half of the day. */
export function clock(t: number, suffix = true) {
  const d = new Date(t);
  const h = d.getHours();
  const m = d.getMinutes();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''}${suffix ? (h < 12 ? 'am' : 'pm') : ''}`;
}

export function timeRange(start: number, minutes: number) {
  const end = start + minutes * MIN;
  const sameHalf = new Date(start).getHours() < 12 === new Date(end).getHours() < 12;
  return `${clock(start, !sameHalf)}–${clock(end)}`;
}
