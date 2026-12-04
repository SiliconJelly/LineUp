/**
 * Shared slots and solo play: the money rules and the words for them, with
 * no store or screen in sight. The server keeps the same rules in SQL
 * (migration 012); the demo store runs these, and screens use the labels.
 *
 *   share     = ceil(price ÷ minimum players), paid up front by everyone
 *   deadline  = 48 h after the first share settles, or 2 h before kick-off if sooner
 *   pay window= 30 min after approval (or the deadline, if sooner)
 *   rebate    = at kick-off, whatever was paid above the price comes back to
 *               every payer equally as points; earliest payers get the leftover taka
 */
import { distanceM, shiftNight } from './game';
import type { LatLng } from './dhaka';
import type { AutoJoin, Format, Lane, Player, Position, SeatRequest, Share, SharedSlot, Turf, WalletMethod } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;

/** How long a booker has to pay their own share before the hold lets go. */
export const HOLD_WINDOW_MS = 15 * MIN;
/** Approved isn't in: pay within this, or the seat goes back. */
export const PAY_WINDOW_MS = 30 * MIN;
/** How long an ask waits for the booker. */
export const ASK_WINDOW_MS = 2 * HOUR;
/** Splitting needs this much time before kick-off (an hour to fill, plus the 2 hours). */
export const SPLIT_LEAD_MS = 3 * HOUR;
/** Subs on top of the minimum. */
export const MAX_EXTRA = 8;
/** Open asks a player can have at once. */
export const MAX_OPEN_ASKS = 3;
/** How many paid seats confirm a slot (the client's threshold). */
export const CONFIRM_THRESHOLD = 10;

export const minPlayers = (f: Format) => Number(f[0]) * 2;
/** Everyone pays ceil(price / threshold) upfront. */
export const shareOf = (price: number, _min: number, threshold = CONFIRM_THRESHOLD) => Math.ceil(price / threshold);

/* ---------- Time lanes and checkpoints ---------- */

export function slotLane(heldAt: number, kickoff: number): Lane {
  const gap = kickoff - heldAt;
  if (gap > 48 * HOUR) return 'planned';
  if (gap > 6 * HOUR) return 'short_notice';
  return 'kickoff';
}

/** Asia/Dhaka = UTC+6, no DST. */
const DHAKA_OFFSET_MS = 6 * HOUR;

export function checkpointAt(heldAt: number, kickoff: number): number {
  const gap = kickoff - heldAt;
  if (gap > 48 * HOUR) return kickoff - 24 * HOUR;
  if (gap > 6 * HOUR) {
    let halfway = heldAt + gap / 2;
    const dhakaMs = halfway + DHAKA_OFFSET_MS;
    const dhakaHour = new Date(dhakaMs).getUTCHours();
    if (dhakaHour >= 23 || dhakaHour < 8) {
      const dayStart = new Date(dhakaMs);
      dayStart.setUTCHours(0, 0, 0, 0);
      halfway = dhakaHour >= 23 ? dayStart.getTime() + 32 * HOUR - DHAKA_OFFSET_MS : dayStart.getTime() + 8 * HOUR - DHAKA_OFFSET_MS;
    }
    return halfway;
  }
  return heldAt + 30 * MIN;
}

/** When a slot on a turf night kicks off. A 1am slot is the next calendar day. */
export function kickoffAt(night: string, hour: number) {
  const [y, m, d] = night.split('-').map(Number);
  return new Date(y, m - 1, d + (hour < 6 ? 1 : 0), hour, 0, 0, 0).getTime();
}
export const slotKickoff = (s: Pick<SharedSlot, 'night' | 'hour'>) => kickoffAt(s.night, s.hour);

/** The checkpoint for a slot: determined by its lane. */
export const deadlineFrom = (heldAt: number, kickoff: number) => checkpointAt(heldAt, kickoff);

/* ---------- Seats and money ---------- */

/** Shares that hold a seat and money right now. */
export const holdsSeat = (s: Share) => s.status === 'paid' || s.status === 'given_up';

export function slotShares(slot: SharedSlot, shares: Record<string, Share>) {
  return Object.values(shares).filter((s) => s.slotId === slot.id);
}

/** Seats paid for, as far as this phone can tell. */
export function paidSeats(slot: SharedSlot, shares: Record<string, Share>) {
  return slot.known ? slotShares(slot, shares).filter(holdsSeat).length : slot.paidSeats;
}

/** Open seats: what's left to the maximum. A seat someone gave up is open for a replacement. */
export function openSeats(slot: SharedSlot, shares: Record<string, Share>) {
  if (!slot.known) return Math.max(0, slot.maxPlayers - slot.paidSeats);
  const mine = slotShares(slot, shares);
  return Math.max(0, slot.maxPlayers - mine.filter((s) => s.status === 'paid').length);
}

export function collected(slot: SharedSlot, shares: Record<string, Share>) {
  return slot.known ? slotShares(slot, shares).filter(holdsSeat).reduce((n, s) => n + s.amount, 0) : slot.paidSeats * slot.share;
}

/** Seats still needed to confirm (0 once threshold is met). */
export const toGo = (slot: SharedSlot, shares: Record<string, Share>) => Math.max(0, slot.confirmThreshold - paidSeats(slot, shares));

/**
 * Settlement at kick-off. Non-substitutes (first threshold) get cash back;
 * substitutes' surplus goes 75% squad points (pending check-in) / 25% LineUp.
 */
export function rebates(slot: Pick<SharedSlot, 'price' | 'confirmThreshold'>, paid: Pick<Share, 'id' | 'amount' | 'paidAt'>[]) {
  const n = paid.length;
  const out: Record<string, { cash: number; subPoints: number; lineupCut: number }> = {};
  if (!n) return out;
  const fairShare = Math.ceil(slot.price / n);
  const surplus = Math.max(0, (paid[0]?.amount ?? 0) - fairShare);
  const threshold = slot.confirmThreshold ?? CONFIRM_THRESHOLD;
  for (let i = 0; i < paid.length; i++) {
    const s = paid[i];
    if (i < threshold) {
      out[s.id] = { cash: surplus, subPoints: 0, lineupCut: 0 };
    } else {
      const squadPts = Math.floor(surplus * 3 / 4);
      out[s.id] = { cash: 0, subPoints: squadPts, lineupCut: surplus - squadPts };
    }
  }
  return out;
}

/** Late seats open this long after kick-off (open_late_seat, migration 016). */
export const LATE_JOIN_AFTER_MS = 15 * 60_000;

/** What a late joiner pays: half the fair share at the time of joining. */
export function lateJoinShare(price: number, paidCount: number) {
  return Math.ceil(Math.ceil(price / Math.max(paidCount, 1)) / 2);
}

/** What each player can expect back if `players` play: "about ৳83". */
export function expectedBack(slot: Pick<SharedSlot, 'price' | 'share'>, players: number) {
  if (players <= 0) return 0;
  return Math.max(0, slot.share - Math.ceil(slot.price / players));
}

/* ---------- Dates for the turf's books ---------- */

/** The next working day after a moment, as YYYY-MM-DD. Bangladesh works Sunday to Thursday. */
export function nextWorkingDay(at: number) {
  const d = new Date(at);
  d.setHours(12, 0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 5 || d.getDay() === 6);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------- Words ---------- */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const clock = (d: Date) => {
  const h = d.getHours() % 12 || 12;
  const m = d.getMinutes();
  return `${h}${m ? `:${String(m).padStart(2, '0')}` : ''} ${d.getHours() < 12 ? 'am' : 'pm'}`;
};

/** "8pm", like the rest of the app. */
export const hourWord = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

/** "8pm Mon 30 Nov at Kalabagan Cage". */
export const slotWords = (slot: Pick<SharedSlot, 'night' | 'hour'>, turfName?: string) =>
  `${hourWord(slot.hour)} ${dateLabel(slotKickoff(slot))}${turfName ? ` at ${turfName}` : ''}`;

/** "Sun 8 pm", or "today 7:30 pm" / "tomorrow 9 pm" when it's that close. */
export function dayTime(t: number, now = Date.now()) {
  const d = new Date(t);
  const today = new Date(now);
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / (24 * HOUR));
  const day = days === 0 ? 'today' : days === 1 ? 'tomorrow' : DAYS[d.getDay()];
  return `${day} ${clock(d)}`;
}

/** "Mon 30 Nov". */
export const dateLabel = (t: number) => {
  const d = new Date(t);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

/** A day key (YYYY-MM-DD) as "Sun 22 Nov". */
export function dayKeyLabel(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return dateLabel(new Date(y, m - 1, d, 12).getTime());
}

/** Time left, said the way people say it: "1 day 20 h", "4 h 10 min", "12 min", "under a minute". */
export function timeLeft(ms: number) {
  if (ms <= 0) return 'no time';
  const mins = Math.floor(ms / MIN);
  if (mins < 1) return 'under a minute';
  const d = Math.floor(mins / (24 * 60));
  const h = Math.floor((mins % (24 * 60)) / 60);
  const m = mins % 60;
  if (d) return `${d} ${d === 1 ? 'day' : 'days'}${h ? ` ${h} h` : ''}`;
  if (h) return `${h} h${m ? ` ${m} min` : ''}`;
  return `${m} min`;
}

/** "Kick-off in 2 days 4 h", "Kick-off now", "Played". */
export function kickoffLine(slot: Pick<SharedSlot, 'night' | 'hour'>, now = Date.now()) {
  const k = slotKickoff(slot);
  if (now >= k + HOUR) return 'Played';
  if (now >= k) return 'Kicking off now';
  return `Kick-off in ${timeLeft(k - now)}`;
}

/** Where a refund goes, in words: "to your bKash", "to your card", "as points". */
export function backTo(method?: WalletMethod) {
  if (!method) return 'the way you paid';
  if (method === 'Wallet') return 'to your LineUp balance';
  if (method === 'Card') return 'to your card';
  if (method === 'Bank') return 'to your bank account';
  if (method === 'Bangla QR') return 'to the app you paid from';
  return `to your ${method}`;
}

/** "18 points (৳18)". Points are always labelled. */
export const pointsWorth = (n: number) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'point' : 'points'} (৳${n.toLocaleString('en-IN')})`;

/** The line that sits next to every Pay button. */
export function moneyWorry(slot: SharedSlot, share: number, method?: WalletMethod, now = Date.now()) {
  const amount = `৳${share.toLocaleString('en-IN')}`;
  if (slot.status === 'confirmed') return "It's confirmed. If more people join, the difference is refunded after kick-off.";
  const by = slot.payBy ? dayTime(slot.payBy, now) : `${dayTime(checkpointAt(now, slotKickoff(slot)), now)}`;
  return `If it doesn't fill by ${by}, you get ${amount} back ${backTo(method)}.`;
}

export const slotStatusWord: Record<SharedSlot['status'], string> = {
  pending: 'Waiting for the first share',
  held: 'Held, filling',
  confirmed: 'Confirmed',
  released: 'Released',
};

export const releaseWords: Record<NonNullable<SharedSlot['releaseReason']>, string> = {
  unpaid: "The first share wasn't paid in time",
  deadline: "It didn't fill in time",
  cancelled: 'The booker cancelled it',
  declined: "The turf couldn't host it",
};

/* ---------- The deck ---------- */

export type DeckWindow = 'now' | 'tonight' | 'tomorrow' | 'pick';

export type DeckFilter = {
  window: DeckWindow;
  /** For 'pick': the night, YYYY-MM-DD. */
  night?: string;
  radiusKm: number;
  position: Position | 'any';
  format: Format | 'any';
};

export type DeckCard = { slot: SharedSlot; turf: Turf; m: number; open: number; reasons: string[]; score: number };

export function inWindow(slot: SharedSlot, f: DeckFilter, tonight: string, now = Date.now()) {
  const k = slotKickoff(slot);
  if (f.window === 'now') return k - now <= 3 * HOUR && k > now;
  if (f.window === 'tonight') return slot.night === tonight;
  if (f.window === 'tomorrow') return slot.night === shiftNight(tonight, 1);
  return slot.night === (f.night ?? tonight);
}

/**
 * Slots worth asking to join, best first, at most 10. Close and soon matter
 * most; a slot that needs your position, is short of time or seats, or has
 * people you know in it moves up. Each card says its top two reasons.
 */
/* ---------- Auto-join (the server's fire_auto_join, for the demo) ---------- */

/** Up to this many friends come with you: a half-squad. */
export const MAX_PARTY = 5;

/** The game a saved search asks for: room for the whole party, the one it fills most, then the nearest, then the earliest. */
export function autoJoinMatch(
  a: AutoJoin,
  o: { slots: Record<string, SharedSlot>; shares: Record<string, Share>; requests: Record<string, SeatRequest>; turfs: Record<string, Turf>; blocked: string[]; me: string; now: number },
) {
  const at = a.at;
  if (!at) return undefined;
  const crew = [o.me, ...a.party];
  return Object.values(o.slots)
    .filter((x) => (x.status === 'held' || x.status === 'confirmed') && x.night === a.night && (!a.format || x.format === a.format))
    .filter((x) => slotKickoff(x) > o.now && !(x.status === 'held' && x.payBy && x.payBy <= o.now))
    .filter((x) => !crew.includes(x.bookerId) && !o.blocked.includes(x.bookerId))
    .filter((x) => !Object.values(o.requests).some((r) => r.slotId === x.id && r.playerId === o.me))
    .filter((x) => !slotShares(x, o.shares).some((s) => s.playerId && crew.includes(s.playerId)))
    .map((x) => ({ x, room: openSeats(x, o.shares), m: o.turfs[x.turfId] ? distanceM(at, o.turfs[x.turfId].coords) : Infinity }))
    .filter((c) => c.room >= crew.length && c.m <= a.radiusKm * 1000)
    .sort((p, q) => p.room - q.room || p.m - q.m || slotKickoff(p.x) - slotKickoff(q.x))[0]?.x;
}

/** "Tonight · within 10 km · you + 4 friends", for a saved search. */
export function autoJoinWords(a: AutoJoin) {
  const who = a.party.length ? `you + ${a.party.length} ${a.party.length === 1 ? 'friend' : 'friends'}` : 'just you';
  return `${dayKeyLabel(a.night)} · within ${a.radiusKm} km · ${a.format ?? 'any format'} · ${who}`;
}

export function rankDeck(args: {
  slots: Record<string, SharedSlot>;
  shares: Record<string, Share>;
  requests: Record<string, SeatRequest>;
  turfs: Record<string, Turf>;
  players: Record<string, Player>;
  rosters: Record<string, string[]>;
  connections: Record<string, 'pending' | 'connected'>;
  blocked: string[];
  skipped: string[];
  here: LatLng;
  me: string;
  filter: DeckFilter;
  tonight: string;
  now?: number;
}): DeckCard[] {
  const { slots, shares, requests, turfs, players, rosters, connections, blocked, skipped, here, me, filter, tonight } = args;
  const now = args.now ?? Date.now();
  const myPosition = filter.position;
  const asked = new Set(Object.values(requests).filter((r) => r.playerId === me && (r.status === 'pending' || r.status === 'approved')).map((r) => r.slotId));
  const inSlot = new Set(Object.values(shares).filter((s) => s.playerId === me && (holdsSeat(s) || s.status === 'pending')).map((s) => s.slotId));
  const cards: DeckCard[] = [];
  for (const slot of Object.values(slots)) {
    const turf = turfs[slot.turfId];
    if (!turf || (slot.status !== 'held' && slot.status !== 'confirmed')) continue;
    if (slot.bookerId === me || asked.has(slot.id) || inSlot.has(slot.id) || skipped.includes(slot.id) || blocked.includes(slot.bookerId)) continue;
    if (filter.format !== 'any' && slot.format !== filter.format) continue;
    if (!inWindow(slot, filter, tonight, now)) continue;
    const k = slotKickoff(slot);
    if (k <= now || (slot.payBy && slot.payBy <= now)) continue;
    const open = openSeats(slot, shares);
    if (open <= 0) continue;
    const m = distanceM(here, turf.coords);
    if (m / 1000 > filter.radiusKm) continue;

    const needsYou = myPosition !== 'any' && slot.wants.includes(myPosition);
    const mismatch = slot.wants.length > 0 && !needsYou && myPosition !== 'any';
    const soon = slot.status === 'held' && !!slot.payBy && slot.payBy - now < 6 * HOUR;
    const few = open <= 2;
    const known = (rosters[slot.id] ?? []).filter((id) => connections[id] === 'connected');
    const hours = Math.max(0, (k - now) / HOUR);
    const score = m / 1000 + hours * 0.15 + (needsYou ? -1.5 : 0) + (mismatch ? 1 : 0) + (soon ? -0.6 : 0) + (few ? -0.4 : 0) - known.length * 0.8;

    const reasons: [number, string][] = [];
    if (needsYou) reasons.push([3, `Needs a ${myPosition}`]);
    if (known.length) reasons.push([2.5, known.length === 1 ? `${players[known[0]]?.name.split(' ')[0] ?? 'A friend'} is playing` : `${known.length} people you know`]);
    if (m < 3000) reasons.push([2, `${(m / 1000).toFixed(1)} km away`]);
    if (soon && slot.payBy) reasons.push([1.8, `Fills by ${dayTime(slot.payBy, now)}`]);
    if (few) reasons.push([1.5, `${open} ${open === 1 ? 'seat' : 'seats'} left`]);
    if (slot.status === 'confirmed') reasons.push([1.2, 'Already confirmed']);
    reasons.push([1, `${slot.level}, ${slot.format}`]);
    cards.push({ slot, turf, m, open, score, reasons: reasons.sort((a, b) => b[0] - a[0]).slice(0, 2).map((r) => r[1]) });
  }
  return cards.sort((a, b) => a.score - b.score).slice(0, 10);
}
