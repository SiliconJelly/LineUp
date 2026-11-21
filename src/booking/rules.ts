/**
 * The booking rules, in one place. The database enforces the same ones
 * (supabase/migrations/20261117000010_booking_v2.sql); the app uses these to
 * explain them before you tap.
 */
import { nightKey } from '@/data/game';
import type { Format, Position, Side, SlotGame, SlotMinutes, SlotRates, Spot, Turf, TurfBlock } from '@/data/types';
import { KITS } from '@/theme/tokens';

/** ৳ off your first booking. */
export const WELCOME_CREDIT = 50;
/** ৳ more once this many friends join from your link. */
export const REFERRAL_BONUS = 50;
export const REFERRAL_GOAL = 10;
/** ৳ a captain earns for each solo player their Kickoff side takes in. */
export const KICKOFF_CREDIT = 20;
/** Solo spots LineUp fills on each Kickoff side. */
export const SOLO_SPOTS = 2;
/** How long a hold lasts before the host pays their share. */
export const HOLD_MIN = 30;
/** How long a solo player has to pay once LineUp adds them. */
export const SOLO_PAY_MIN = 30;
/** Cancel a booked game at least this many hours ahead and shares are refunded, less the fee. */
export const CANCEL_HOURS = 48;
/** LineUp's fee, per player, on an early cancellation. Its only fee. */
export const CANCEL_FEE = 50;
/** How long a team that cancelled gets priority at the turf, and to spend reschedule credit there. */
export const PASS_DAYS = 30;
/** Nights open this far ahead; pass holders see one more, a day before everyone else. */
export const OPEN_NIGHTS = 7;

export const perSideOf = (f: Format) => Number(f[0]);
export const formatOf = (perSide: number) => `${perSide}-a-side` as Format;

/** The slot lengths a turf sells. Most games at local turfs run 90 minutes. */
export const SLOT_MINUTES: SlotMinutes[] = [60, 90, 120];
export const minutesLabel = (m: number) => (m === 60 ? '1 hour' : m === 90 ? '1½ hours' : m === 120 ? '2 hours' : `${m} min`);

/** The turf's agreed prices per slot. Turfs without a card yet are priced from their hourly rate. */
export function ratesOf(turf: Pick<Turf, 'pricePerHour' | 'rates'>): SlotRates {
  if (turf.rates) return turf.rates;
  const h = turf.pricePerHour;
  return { 60: h, 90: Math.round((h * 1.5) / 50) * 50, 120: h * 2 };
}

/** The pitch for that long, at the turf's agreed price per slot. */
export const priceFor = (turf: Pick<Turf, 'pricePerHour' | 'rates'>, minutes: SlotMinutes) => ratesOf(turf)[minutes];
/** Everyone pays the same: the pitch split across both sides, rounded up. */
export const shareOf = (price: number, perSide: number) => Math.ceil(price / (2 * perSide));
/** Kickoff: each team brings this many and LineUp adds the last two. */
export const teamCore = (perSide: number) => perSide - SOLO_SPOTS;

export const paidCount = (g: SlotGame) => g.spots.filter((s) => s.paidAt).length;
export const seats = (g: SlotGame) => 2 * g.perSide;
export const onSide = (g: SlotGame, side: 'A' | 'B') => g.spots.filter((s) => s.side === side);
/** Players a Kickoff side brought itself, not counting solo players. */
export const coreOn = (g: SlotGame, side: 'A' | 'B') => onSide(g, side).filter((s) => s.via !== 'solo').length;
export const mySpot = (g: SlotGame, me: string): Spot | undefined => g.spots.find((s) => s.playerId === me);

export type CancelOutcome = 'full' | 'refund' | 'credit';
export type CancelTerms = { outcome: CancelOutcome; cashBack: number; creditBack: number; fee: number; turfCredit: number };

/**
 * What cancelling means for one player who has paid (the database's
 * cancel_terms does the same). A game still filling, or the other Kickoff
 * team and solo players: everything back. A booked game 48 hours or more
 * ahead: money back less ৳50. Later: nothing back, it's credit at the turf.
 */
export function cancelTermsFor(g: SlotGame, spot: Spot, cancellingSide: Side | null, now = Date.now(), hours = CANCEL_HOURS, feeEach = CANCEL_FEE): CancelTerms {
  const used = spot.credit ?? 0;
  const cash = Math.max(0, g.share - used);
  if (g.status === 'forming' || (g.kind === 'kickoff' && (spot.via === 'solo' || spot.side !== cancellingSide))) {
    return { outcome: 'full', cashBack: cash, creditBack: used, fee: 0, turfCredit: 0 };
  }
  if (now <= slotStart(g.date, g.hour) - hours * 3_600_000) {
    const owed = Math.min(feeEach, cash + used);
    const fee = Math.min(owed, cash);
    return { outcome: 'refund', cashBack: cash - fee, creditBack: used - (owed - fee), fee, turfCredit: 0 };
  }
  return { outcome: 'credit', cashBack: 0, creditBack: 0, fee: 0, turfCredit: cash + used };
}

/** The next week of nights, tonight first. */
export function nextNights(n = 7, now = Date.now()) {
  const tonight = new Date(`${nightKey(now)}T12:00:00`);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(tonight);
    d.setDate(d.getDate() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return {
      key,
      day: i === 0 ? 'Tonight' : i === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short' }),
      date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      weekday: d.toLocaleDateString('en-GB', { weekday: 'long' }),
    };
  });
}

/** When a slot starts. Hours after midnight belong to the night before. */
export function slotStart(date: string, hour: number) {
  const d = new Date(`${date}T00:00:00`);
  if (hour < 6) d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

export function nightLabel(date: string) {
  const n = nextNights(8).find((x) => x.key === date);
  if (n) return n.day === 'Tonight' || n.day === 'Tomorrow' ? n.day : n.weekday;
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export type SlotState = 'free' | 'held' | 'booked' | 'blocked' | 'past';
export type SlotInfo = { hour: number; state: SlotState; minutesFree: 0 | 60 | 90; game?: SlotGame; block?: TurfBlock };

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

/**
 * A turf's night, hour by hour, from its slots, the games in shares, older
 * bookings and its calendar blocks.
 */
export function availability(
  turf: Turf,
  date: string,
  games: SlotGame[],
  blocks: TurfBlock[],
  /** Hours already booked the old way (desk walk-ins, earlier bookings). */
  bookedHours: number[] = [],
  now = Date.now(),
): SlotInfo[] {
  const hours = turf.slots.map((s) => s.hour);
  const live = games.filter((g) => g.turfId === turf.id && g.date === date && g.status !== 'cancelled');
  const mine = blocks.filter((b) => b.turfId === turf.id);
  const busyAt = (start: number, minutes: number) => {
    const end = start + minutes * 60_000;
    const game = live.find((g) => overlaps(start, end, slotStart(g.date, g.hour), slotStart(g.date, g.hour) + g.minutes * 60_000));
    const block = mine.find((b) => overlaps(start, end, b.startsAt, b.endsAt));
    return { game, block };
  };
  const tonight = date === nightKey(now);
  return hours.map((hour) => {
    const start = slotStart(date, hour);
    const { game, block } = busyAt(start, 60);
    let state: SlotState = 'free';
    if (start < now) state = 'past';
    else if (block) state = 'blocked';
    else if (game) state = game.status === 'confirmed' ? 'booked' : 'held';
    else if (bookedHours.includes(hour) || (tonight && turf.slots.find((s) => s.hour === hour)?.status !== 'open')) state = 'booked';
    const next = (hour + 1) % 24;
    const longOk =
      state === 'free' &&
      hours.includes(next) &&
      !bookedHours.includes(next) &&
      !(tonight && turf.slots.find((s) => s.hour === next)?.status !== 'open') &&
      !busyAt(start, 90).game &&
      !busyAt(start, 90).block;
    return { hour, state, minutesFree: state !== 'free' ? 0 : longOk ? 90 : 60, game, block };
  });
}

/** Usernames: 3 to 20 lowercase letters, numbers, dots or underscores. */
export const RESERVED = ['lineup', 'admin', 'support', 'help', 'owner', 'turf', 'kickoff', 'official', 'staff', 'team', 'null', 'undefined'];
export function usernameProblem(name: string): string | null {
  const h = name.trim().toLowerCase();
  if (!/^[a-z0-9_.]{3,20}$/.test(h)) return 'Use 3 to 20 lowercase letters, numbers, dots or underscores.';
  if (/^[._]|[._]$/.test(h)) return 'Start and end with a letter or number.';
  if (RESERVED.includes(h)) return 'That one is reserved.';
  return null;
}

/** A username suggestion from a name: "Rafi Ahmed" → "rafi.ahmed". */
export const suggestUsername = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, '.')
    .slice(0, 20) || 'player';

/** The link a friend opens to join. */
export const inviteUrl = (code: string) => `https://lineup.app/j/${code}`;
export const referralUrl = (username: string) => `https://lineup.app/r/${username}`;

/** Random lowercase code for an invite, like the server makes. */
export const newCode = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

/** Kickoff time windows. LineUp picks the exact hour and the pitch. */
export const KICKOFF_WINDOWS = [
  { key: 'early', label: 'Early', caption: '6 to 8 pm', from: 18, to: 20 },
  { key: 'prime', label: 'Prime', caption: '8 to 10 pm', from: 20, to: 22 },
  { key: 'late', label: 'Late', caption: '10 pm on', from: 22, to: 23 },
] as const;
export type KickoffWindow = (typeof KICKOFF_WINDOWS)[number]['key'];

/** How far players will travel for a Kickoff, in km. */
export const KICKOFF_RADII = [5, 10, 20, 30] as const;

/* ---------- Lineups: kits, positions and shirt numbers ---------- */

/** A side's shape: one keeper, then defence, midfield and attack. Same as the server's. */
export const FORMATION: Record<number, Position[]> = {
  5: ['GK', 'DEF', 'DEF', 'MID', 'FWD'],
  6: ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD'],
  7: ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'],
};
export const formation = (perSide: number) => FORMATION[perSide] ?? FORMATION[7];

/** The bit of a game a lineup needs, so a draft before booking works the same as a real game. */
export type LineupGame = Pick<SlotGame, 'kind' | 'perSide' | 'hostId' | 'teamId' | 'teamB' | 'kits' | 'spots'>;

const shuffled = <T,>(a: T[]) => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map(([, x]) => x);

/** The free spot in a side's formation: the player's own position if it's open, then keeper, otherwise any at random. */
export function openPosition(spots: Spot[], side: Side, who: string, perSide: number, pref?: Position): Position {
  const taken = spots.filter((s) => s.side === side && s.playerId !== who && s.position);
  const left = [...formation(perSide)];
  for (const t of taken) {
    const i = left.indexOf(t.position!);
    if (i >= 0) left.splice(i, 1);
  }
  if (!left.length) return 'MID';
  // Their own position first, then a keeper (every side needs one), then any.
  if (pref && left.includes(pref)) return pref;
  if (left.includes('GK')) return 'GK';
  return shuffled(left)[0];
}

/** A free number: keepers wear 1 when they can, everyone else a random one. */
export function openShirt(spots: Spot[], side: Side, who: string, position: Position): number {
  const used = new Set(spots.filter((s) => s.side === side && s.playerId !== who).map((s) => s.shirt));
  if (position === 'GK' && !used.has(1)) return 1;
  const free = Array.from({ length: 98 }, (_, i) => i + 2).filter((n) => !used.has(n));
  return shuffled(free)[0] ?? 99;
}

/** Two kits that tell the sides apart. A team plays in its own colours. */
export function pickKits(teamKit?: string, otherKit?: string): { A: string; B: string } {
  const all: string[] = KITS.map((k) => k.hex);
  const A = teamKit ?? shuffled(all)[0];
  const B = otherKit && otherKit.toLowerCase() !== A.toLowerCase() ? otherKit : shuffled(all.filter((h) => h.toLowerCase() !== A.toLowerCase()))[0];
  return { A, B };
}

/** Gives everyone without a position or number one, and the game its kits. */
export function fillLineup<G extends LineupGame>(g: G, prefs: (id: string) => Position | undefined = () => undefined): G {
  let spots = g.spots;
  let changed = false;
  for (const s of g.spots) {
    if (s.position && s.shirt) continue;
    const position = s.position ?? openPosition(spots, s.side, s.playerId, g.perSide, prefs(s.playerId));
    const shirt = s.shirt ?? openShirt(spots, s.side, s.playerId, position);
    spots = spots.map((x) => (x.playerId === s.playerId ? { ...x, position, shirt } : x));
    changed = true;
  }
  const kits = g.kits ?? pickKits();
  return changed || !g.kits ? { ...g, spots, kits } : g;
}

/** Deals a side (or for a squad, both sides) out again: positions, numbers, and squad sides. */
export function shuffleLineup<G extends LineupGame>(g: G, sides: Side[], prefs: (id: string) => Position | undefined = () => undefined): G {
  const moving = shuffled(g.spots.filter((s) => sides.includes(s.side)));
  let spots = g.spots.map((s) => (sides.includes(s.side) ? { ...s, position: undefined, shirt: undefined } : s));
  moving.forEach((m, i) => {
    const side: Side = g.kind === 'squad' ? (i % 2 === 0 ? 'A' : 'B') : m.side;
    spots = spots.map((x) => (x.playerId === m.playerId ? { ...x, side } : x));
    const position = openPosition(spots, side, m.playerId, g.perSide, prefs(m.playerId));
    const shirt = openShirt(spots, side, m.playerId, position);
    spots = spots.map((x) => (x.playerId === m.playerId ? { ...x, position, shirt } : x));
  });
  return { ...g, spots };
}

/** Who arranges a side: the host for a squad game, each captain for their own Kickoff side. */
export function organises(g: LineupGame, me: string, side: Side, captainOf: (teamId?: string) => string | undefined): boolean {
  if (g.kind === 'squad') return g.hostId === me;
  return captainOf(side === 'A' ? g.teamId : g.teamB) === me;
}

/** Black or white, whichever reads on a kit colour. */
export function kitInk(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, gr, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * gr + 0.0722 * b > 0.35 ? '#090A09' : '#FFFFFF';
}

export const kitName = (hex?: string) => KITS.find((k) => k.hex.toLowerCase() === hex?.toLowerCase())?.name ?? 'Custom';

/**
 * Moves a player or changes their position or number, as the organiser would.
 * A number someone else on the side wears is swapped with them; moving sides
 * deals out a fresh position and number unless they're given.
 */
export function moveSpot<G extends LineupGame>(g: G, playerId: string, patch: { position?: Position; shirt?: number; side?: Side }, prefs: (id: string) => Position | undefined = () => undefined): { ok: G } | { error: string } {
  const spot = g.spots.find((x) => x.playerId === playerId);
  if (!spot) return { error: 'They aren’t in this game.' };
  const side = patch.side ?? spot.side;
  const moved = side !== spot.side;
  if (moved && g.spots.filter((x) => x.side === side).length >= g.perSide) return { error: 'That side is full. Move someone across first.' };
  let spots = g.spots;
  if (patch.shirt != null) spots = spots.map((x) => (x.side === side && x.shirt === patch.shirt && x.playerId !== playerId ? { ...x, shirt: spot.shirt } : x));
  spots = spots.map((x) => (x.playerId === playerId ? { ...x, side, position: patch.position ?? (moved ? undefined : x.position), shirt: patch.shirt ?? (moved ? undefined : x.shirt) } : x));
  return { ok: fillLineup({ ...g, spots }, prefs) };
}
