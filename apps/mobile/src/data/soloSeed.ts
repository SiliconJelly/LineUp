/**
 * Demo shared slots, at different stages, made fresh each launch so their
 * clocks are always live. Kept out of seed.ts on purpose: that file is parsed
 * into the database's seed.sql, and these rows only exist in the demo.
 *
 * Every id starts with "seed-", so the store saves only what you made on top.
 */
import { shiftNight, nightKey } from './game';
import { CONFIRM_THRESHOLD, deadlineFrom, kickoffAt, minPlayers, nextWorkingDay, shareOf, slotLane } from './solo';
import type { Format, Payout, Position, Refund, SeatRequest, Share, SharedSlot } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;

export const SEED_PREFIX = 'seed-';

type SlotSpec = {
  key: string;
  turfId: string;
  price: number;
  format: Format;
  night: string;
  hour: number;
  booker: string;
  /** Who's paid, booker first. */
  paid: string[];
  max?: number;
  heldHoursAgo: number;
  level?: SharedSlot['level'];
  wants?: Position[];
  note: string;
  status?: SharedSlot['status'];
};

export function soloSeed(me: string, now = Date.now()) {
  const tonight = nightKey(now);
  const tomorrow = shiftNight(tonight, 1);
  const after = shiftNight(tonight, 2);

  const slots: Record<string, SharedSlot> = {};
  const shares: Record<string, Share> = {};
  const seatRequests: Record<string, SeatRequest> = {};
  const refunds: Record<string, Refund> = {};
  const payouts: Record<string, Payout> = {};

  const add = (x: SlotSpec) => {
    const id = `${SEED_PREFIX}${x.key}`;
    const min = minPlayers(x.format);
    const share = shareOf(x.price, min);
    const heldAt = now - x.heldHoursAgo * HOUR;
    const kick = kickoffAt(x.night, x.hour);
    const status = x.status ?? (x.paid.length >= CONFIRM_THRESHOLD ? 'confirmed' : 'held');
    slots[id] = {
      id,
      lobbyId: `${id}-l`,
      turfId: x.turfId,
      night: x.night,
      hour: x.hour,
      format: x.format,
      bookerId: x.booker,
      level: x.level ?? 'Casual',
      wants: x.wants ?? [],
      note: x.note,
      price: x.price,
      share,
      minPlayers: min,
      maxPlayers: x.max ?? min,
      status,
      createdAt: heldAt - 2 * MIN,
      heldAt,
      payBy: deadlineFrom(heldAt, kick),
      confirmedAt: status === 'confirmed' ? heldAt + 3 * HOUR : undefined,
      known: true,
      paidSeats: x.paid.length,
      lane: slotLane(heldAt, kick),
      confirmThreshold: CONFIRM_THRESHOLD,
    };
    x.paid.forEach((p, i) => {
      const sid = `${id}-s${i}`;
      shares[sid] = { id: sid, slotId: id, playerId: p, amount: share, status: 'paid', payUntil: heldAt, paidAt: heldAt + i * 20 * MIN, method: i % 3 === 0 ? 'bKash' : i % 3 === 1 ? 'Nagad' : 'Wallet', rebate: 0, pendingSubPoints: 0 };
    });
    return slots[id];
  };

  add({
    key: 'dhan',
    turfId: 'f-dhan',
    price: 3200,
    format: '5-a-side',
    night: tomorrow,
    hour: 20,
    booker: 'p-rumana',
    paid: ['p-rumana', 'p-labiba', 'p-rakin', 'p-nabil', 'p-zarif', 'p-ishrat', 'p-shahriar'],
    max: 12,
    heldHoursAgo: 20,
    wants: ['MID'],
    note: 'Lake-side regulars. We need a midfielder who passes.',
  });
  add({
    key: 'kala',
    turfId: 'f-kala',
    price: 2500,
    format: '5-a-side',
    night: tomorrow,
    hour: 21,
    booker: 'p-nafisa',
    paid: ['p-nafisa', 'p-ridwan', 'p-tahmid', 'p-arif', 'p-fahim', 'p-jisan', 'p-imran', 'p-sakib'],
    heldHoursAgo: 40,
    note: 'After-work game. Bring a dark and a light shirt.',
  });
  add({
    key: 'mirpur',
    turfId: 'f-mirpur',
    price: 2600,
    format: '7-a-side',
    night: tomorrow,
    hour: 22,
    booker: 'p-sakib',
    paid: ['p-sakib', 'p-jisan', 'p-fahim', 'p-imran', 'p-arif', 'p-tahmid', 'p-shahriar', 'p-ridwan', 'p-zarif', 'p-labiba', 'p-ishrat', 'p-rakin', 'p-nabil', 'p-mahin'],
    max: 16,
    heldHoursAgo: 26,
    level: 'Competitive',
    wants: ['GK'],
    note: 'Confirmed. Two sub spots, and we’d love a keeper.',
  });
  add({
    key: 'bash',
    turfId: 'f-bash',
    price: 3500,
    format: '7-a-side',
    night: tomorrow,
    hour: 23,
    booker: 'p-mahin',
    paid: ['p-mahin', 'p-zarif', 'p-tahmid', 'p-rakin', 'p-labiba', 'p-ishrat', 'p-arif', 'p-imran', 'p-nabil', 'p-shahriar'],
    heldHoursAgo: 8,
    note: 'Late kickabout. Anyone welcome.',
  });
  add({
    key: 'shyamoli',
    turfId: 'f-shyamoli',
    price: 2700,
    format: '6-a-side',
    night: after,
    hour: 20,
    booker: 'p-tahmid',
    paid: ['p-tahmid', 'p-arif', 'p-shahriar'],
    heldHoursAgo: 3,
    wants: ['DEF', 'GK'],
    note: 'New group, all levels. Short of defenders.',
  });

  // Yours: held two nights out, three more paid, two asks waiting and one invite out.
  const mine = add({
    key: 'mine',
    turfId: 'f-hatir',
    price: 2800,
    format: '5-a-side',
    night: after,
    hour: 21,
    booker: me,
    paid: [me, 'p-tasnia', 'p-nabil', 'p-rumana'],
    max: 12,
    heldHoursAgo: 5,
    note: 'Friendly game by the lake. Mixed levels.',
  });
  const ask = (key: string, slot: SharedSlot, player: string, minsAgo: number, note: string): SeatRequest => {
    const r: SeatRequest = { id: `${SEED_PREFIX}rq-${key}`, lobbyId: slot.lobbyId, slotId: slot.id, playerId: player, kind: 'ask', status: 'pending', note, createdAt: now - minsAgo * MIN, expiresAt: now - minsAgo * MIN + 2 * HOUR };
    seatRequests[r.id] = r;
    return r;
  };
  ask('labiba', mine, 'p-labiba', 12, 'Can play anywhere up front.');
  ask('rakin', mine, 'p-rakin', 30, 'Keeper if you need one.');
  ask('zarif', mine, 'p-zarif', 50, '');
  const invite: SeatRequest = { id: `${SEED_PREFIX}rq-imran`, lobbyId: mine.lobbyId, slotId: mine.id, playerId: 'p-imran', kind: 'invite', status: 'approved', note: '', createdAt: now - 6 * MIN, expiresAt: now + 24 * MIN, decidedAt: now - 6 * MIN };
  seatRequests[invite.id] = invite;
  shares[`${SEED_PREFIX}sh-imran`] = { id: `${SEED_PREFIX}sh-imran`, slotId: mine.id, playerId: 'p-imran', requestId: invite.id, amount: mine.share, status: 'pending', payUntil: now + 24 * MIN, rebate: 0, pendingSubPoints: 0 };

  // You asked to join the Bashundhara game: waiting on Mahin.
  const bash = slots[`${SEED_PREFIX}bash`];
  seatRequests[`${SEED_PREFIX}rq-me-bash`] = { id: `${SEED_PREFIX}rq-me-bash`, lobbyId: bash.lobbyId, slotId: bash.id, playerId: me, kind: 'ask', status: 'pending', note: 'Happy to play anywhere.', createdAt: now - 20 * MIN, expiresAt: now + 100 * MIN };

  // A slot that didn't fill last night: your ৳400 is on its way back to bKash.
  const gone = add({
    key: 'gulshan',
    turfId: 'f-gulshan',
    price: 4000,
    format: '5-a-side',
    night: shiftNight(tonight, -1),
    hour: 21,
    booker: 'p-nabil',
    paid: ['p-nabil', me, 'p-zarif', 'p-ishrat'],
    heldHoursAgo: 50,
    note: '',
    status: 'released',
  });
  gone.releasedAt = now - 3 * HOUR;
  gone.releaseReason = 'deadline';
  for (const s of Object.values(shares)) if (s.slotId === gone.id) shares[s.id] = { ...s, status: s.playerId === me ? 'refunding' : 'refunded', refundReason: 'deadline', method: s.playerId === me ? 'bKash' : s.method };
  const myGone = Object.values(shares).find((s) => s.slotId === gone.id && s.playerId === me)!;
  refunds[`${SEED_PREFIX}rf-gulshan`] = { id: `${SEED_PREFIX}rf-gulshan`, shareId: myGone.id, amount: myGone.amount, reason: 'deadline', via: 'bkash', status: 'sent', method: 'bKash', createdAt: now };

  // What LineUp owes turfs: the Mirpur slot is due, and earlier ones were sent.
  const mirpur = slots[`${SEED_PREFIX}mirpur`];
  payouts[`${SEED_PREFIX}po-mirpur`] = { id: `${SEED_PREFIX}po-mirpur`, turfId: 'f-mirpur', slotId: mirpur.id, amount: mirpur.price, dueOn: nextWorkingDay(mirpur.confirmedAt ?? now), status: 'due' };
  for (const [turfId, amount, days] of [['f-dhan', 3200, 3], ['f-kala', 2500, 5], ['f-mirpur', 2600, 9], ['f-hatir', 2800, 4]] as const) {
    const id = `${SEED_PREFIX}po-${turfId}-${days}`;
    const at = now - days * 24 * HOUR;
    payouts[id] = { id, turfId, slotId: `${SEED_PREFIX}old-${turfId}-${days}`, amount, dueOn: nextWorkingDay(at - 24 * HOUR), status: 'sent', method: 'bKash merchant', reference: `BK${String(at).slice(-8)}`, sentAt: at };
  }

  return { slots, shares, seatRequests, refunds, payouts };
}
