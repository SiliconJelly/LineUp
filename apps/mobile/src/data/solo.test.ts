/**
 * Shared slots and solo play: the money rules, deadlines, working days,
 * time labels and the deck ranking. The server keeps the same rules in SQL
 * (migration 012); a mismatch here means the app says one thing and the
 * server does another.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  shareOf, minPlayers, kickoffAt, deadlineFrom, rebates, lateJoinShare, expectedBack,
  nextWorkingDay, timeLeft, hourWord, backTo, pointsWorth,
  HOLD_WINDOW_MS, PAY_WINDOW_MS, CONFIRM_THRESHOLD,
  holdsSeat, paidSeats, openSeats, collected, toGo,
  slotLane, checkpointAt, autoJoinMatch,
} from './solo';
import type { AutoJoin, Share, SharedSlot, Turf } from './types';

/* ---------- fixtures ---------- */

const slot = (over: Partial<SharedSlot> = {}): SharedSlot => ({
  id: 'b-1', lobbyId: 'l-1', turfId: 't-1', night: '2026-11-22', hour: 21,
  format: '5-a-side', bookerId: 'u1', level: 'Casual', wants: [], note: '',
  price: 2500, share: 250, minPlayers: 10, maxPlayers: 14,
  status: 'held', createdAt: 0, known: true, paidSeats: 0,
  confirmThreshold: 10,
  ...over,
});

const share = (over: Partial<Share> = {}): Share => ({
  id: 's1', slotId: 'b-1', playerId: 'u1', amount: 250,
  status: 'paid', payUntil: 0, rebate: 0, pendingSubPoints: 0, ...over,
});

/* ---------- share and min players ---------- */

test('minPlayers: twice the per-side count', () => {
  assert.equal(minPlayers('5-a-side'), 10);
  assert.equal(minPlayers('6-a-side'), 12);
  assert.equal(minPlayers('7-a-side'), 14);
});

test('shareOf: ceiling division by threshold (default 10), never fractional', () => {
  assert.equal(shareOf(2500, 10), 250);  // ceil(2500/10) — min_players ignored
  assert.equal(shareOf(2500, 12), 250);  // still divided by threshold (10), not min
  assert.equal(shareOf(5000, 12), 500);  // ceil(5000/10)
  assert.equal(shareOf(100, 3, 3), 34);  // explicit threshold = 3: ceil(100/3)
});

/* ---------- kickoff and deadlines ---------- */

test('kickoffAt: evening hours are today, morning hours are tomorrow', () => {
  const k = kickoffAt('2026-11-22', 21);
  const d = new Date(k);
  assert.equal(d.getDate(), 22);
  assert.equal(d.getHours(), 21);

  const early = kickoffAt('2026-11-22', 1);
  const e = new Date(early);
  assert.equal(e.getDate(), 23); // 1am belongs to the next calendar day
  assert.equal(e.getHours(), 1);
});

test('deadlineFrom: checkpoint per lane', () => {
  const heldAt = 1000;
  const HOUR = 3600_000;

  // PLANNED (>48h): checkpoint 24h before kick-off.
  const farKickoff = heldAt + 100 * HOUR;
  assert.equal(deadlineFrom(heldAt, farKickoff), farKickoff - 24 * HOUR);

  // KICK-OFF (<6h): checkpoint 30 min after held.
  const soonKickoff = heldAt + 3 * HOUR;
  assert.equal(deadlineFrom(heldAt, soonKickoff), heldAt + 30 * 60_000);
});

/* ---------- seat helpers ---------- */

test('holdsSeat: paid and given_up hold a seat', () => {
  assert.ok(holdsSeat(share({ status: 'paid' })));
  assert.ok(holdsSeat(share({ status: 'given_up' })));
  assert.ok(!holdsSeat(share({ status: 'pending' })));
  assert.ok(!holdsSeat(share({ status: 'lapsed' })));
  assert.ok(!holdsSeat(share({ status: 'refunded' })));
});

test('paidSeats counts held seats when known, falls back to slot.paidSeats', () => {
  const shares = { s1: share(), s2: share({ id: 's2', status: 'paid' }), s3: share({ id: 's3', status: 'pending' }) };
  assert.equal(paidSeats(slot(), shares), 2);
  assert.equal(paidSeats(slot({ known: false, paidSeats: 5 }), shares), 5);
});

test('openSeats: max minus paid when known', () => {
  const s = slot({ maxPlayers: 14 });
  const shares = { s1: share(), s2: share({ id: 's2', status: 'paid' }) };
  assert.equal(openSeats(s, shares), 12);
});

test('collected: sum of amounts of holding shares', () => {
  const shares = { s1: share({ amount: 250 }), s2: share({ id: 's2', amount: 250 }), s3: share({ id: 's3', amount: 250, status: 'pending' }) };
  assert.equal(collected(slot(), shares), 500); // only s1 and s2 hold
});

test('toGo: seats needed to reach the threshold', () => {
  const s = slot({ price: 2500, share: 250, confirmThreshold: 10 });
  const shares = { s1: share({ amount: 250 }), s2: share({ id: 's2', amount: 250 }) };
  assert.equal(toGo(s, shares), 8); // 10 - 2 paid
});

/* ---------- rebates ---------- */

test('rebates: settlement refund = share - fair_share per player (non-subs get cash)', () => {
  const paid = [
    { id: 's1', amount: 500, paidAt: 100 },
    { id: 's2', amount: 500, paidAt: 200 },
    { id: 's3', amount: 500, paidAt: 300 },
  ];
  // 3 players, price 1200 → fair_share = ceil(1200/3) = 400. All under threshold → cash refund.
  const r = rebates({ price: 1200, confirmThreshold: 10 }, paid);
  assert.equal(r['s1'].cash, 100);
  assert.equal(r['s2'].cash, 100);
  assert.equal(r['s3'].cash, 100);
});

test('rebates: substitutes get 75/25 split, not cash', () => {
  // threshold 2: first 2 are non-subs, 3rd is a sub
  const paid = [
    { id: 's1', amount: 500, paidAt: 100 },
    { id: 's2', amount: 500, paidAt: 200 },
    { id: 's3', amount: 500, paidAt: 300 },
  ];
  // 3 players, price 1200 → fair_share = ceil(1200/3) = 400. surplus = 100.
  const r = rebates({ price: 1200, confirmThreshold: 2 }, paid);
  assert.equal(r['s1'].cash, 100);
  assert.equal(r['s2'].cash, 100);
  // sub: 75% of 100 = 75 points, 25 to LineUp
  assert.equal(r['s3'].cash, 0);
  assert.equal(r['s3'].subPoints, 75);
  assert.equal(r['s3'].lineupCut, 25);
});

test('rebates: no surplus when shares exactly cover the price', () => {
  const r = rebates({ price: 500, confirmThreshold: 10 }, [{ id: 's1', amount: 250, paidAt: 1 }, { id: 's2', amount: 250, paidAt: 2 }]);
  assert.equal(r['s1'].cash, 0);
  assert.equal(r['s2'].cash, 0);
});

test('rebates: empty input', () => {
  assert.deepEqual(rebates({ price: 100, confirmThreshold: 10 }, []), {});
});

test('lateJoinShare: half the fair share, rounded up', () => {
  // price 5000, 12 paid → fair_share = ceil(5000/12) = 417, half = ceil(417/2) = 209
  assert.equal(lateJoinShare(5000, 12), 209);
  // price 1000, 10 paid → fair_share = 100, half = 50
  assert.equal(lateJoinShare(1000, 10), 50);
  // edge: 0 paid → paidCount clamped to 1
  assert.equal(lateJoinShare(1000, 0), 500);
});

test('expectedBack: estimated cash refund per player', () => {
  // 12 players, price 5000, share 500 → fair_share = ceil(5000/12) = 417. Each gets 500-417 = 83 back.
  assert.equal(expectedBack({ price: 5000, share: 500 }, 12), 83);
  // 10 players → fair_share = ceil(5000/10) = 500. Each gets 0 back.
  assert.equal(expectedBack({ price: 5000, share: 500 }, 10), 0);
  assert.equal(expectedBack({ price: 5000, share: 500 }, 0), 0);
});

/* ---------- nextWorkingDay (Bangladesh: Fri–Sat off) ---------- */

test('nextWorkingDay skips Friday and Saturday', () => {
  // 2026-11-26 is Thursday → next working day is Sunday 2026-11-29
  const thu = new Date(2026, 10, 26, 15, 0).getTime();
  assert.equal(nextWorkingDay(thu), '2026-11-29');
  // 2026-11-27 is Friday → Sunday
  const fri = new Date(2026, 10, 27, 15, 0).getTime();
  assert.equal(nextWorkingDay(fri), '2026-11-29');
  // 2026-11-23 is Monday → Tuesday
  const mon = new Date(2026, 10, 23, 15, 0).getTime();
  assert.equal(nextWorkingDay(mon), '2026-11-24');
});

/* ---------- time and label helpers ---------- */

test('timeLeft: human-readable durations', () => {
  assert.equal(timeLeft(0), 'no time');
  assert.equal(timeLeft(-100), 'no time');
  assert.equal(timeLeft(30_000), 'under a minute');
  assert.equal(timeLeft(5 * 60_000), '5 min');
  assert.equal(timeLeft(90 * 60_000), '1 h 30 min');
  assert.equal(timeLeft(25 * 3600_000), '1 day 1 h');
  assert.match(timeLeft(48 * 3600_000), /2 days/);
});

test('hourWord: 12-hour clock with am/pm', () => {
  assert.equal(hourWord(0), '12am');
  assert.equal(hourWord(9), '9am');
  assert.equal(hourWord(12), '12pm');
  assert.equal(hourWord(21), '9pm');
  assert.equal(hourWord(1), '1am');
});

test('backTo: refund destination in words', () => {
  assert.equal(backTo('bKash'), 'to your bKash');
  assert.equal(backTo('Card'), 'to your card');
  assert.equal(backTo('Bank'), 'to your bank account');
  assert.equal(backTo('Wallet'), 'to your LineUp balance');
  assert.equal(backTo('Bangla QR'), 'to the app you paid from');
  assert.equal(backTo(undefined), 'the way you paid');
});

test('pointsWorth labels points with the taka equivalent', () => {
  assert.match(pointsWorth(1), /1 point/);
  assert.match(pointsWorth(50), /50 points/);
  assert.match(pointsWorth(50), /৳50/);
});

/* ---------- constants ---------- */

test('timing constants are sane', () => {
  assert.ok(HOLD_WINDOW_MS > 0);
  assert.ok(PAY_WINDOW_MS > 0);
  assert.ok(CONFIRM_THRESHOLD >= 2);
});

/* ---------- time lanes ---------- */

test('slotLane: >48h is planned, 6-48h is short_notice, <6h is kickoff', () => {
  const HOUR = 3600_000;
  assert.equal(slotLane(0, 100 * HOUR), 'planned');
  assert.equal(slotLane(0, 49 * HOUR), 'planned');
  assert.equal(slotLane(0, 48 * HOUR), 'short_notice');
  assert.equal(slotLane(0, 24 * HOUR), 'short_notice');
  assert.equal(slotLane(0, 6 * HOUR), 'kickoff');
  assert.equal(slotLane(0, 3 * HOUR), 'kickoff');
});

test('checkpointAt: PLANNED fires 24h before kick-off', () => {
  const HOUR = 3600_000;
  const held = 0;
  const kick = 100 * HOUR;
  assert.equal(checkpointAt(held, kick), kick - 24 * HOUR);
});

test('checkpointAt: KICKOFF fires 30 min after held', () => {
  const HOUR = 3600_000;
  const held = 0;
  const kick = 3 * HOUR;
  assert.equal(checkpointAt(held, kick), held + 30 * 60_000);
});

test('checkpointAt: SHORT_NOTICE fires halfway', () => {
  const HOUR = 3600_000;
  // 24h gap: halfway is 12h after held.
  // Pick a held time where 12h later is in the safe zone (not 23:00-08:00 Dhaka).
  // Dhaka = UTC+6; held at 2026-11-22 00:00 UTC → Dhaka 06:00. 12h later = 12:00 UTC = 18:00 Dhaka. Safe.
  const held = new Date('2026-11-22T00:00:00Z').getTime();
  const kick = held + 24 * HOUR;
  assert.equal(checkpointAt(held, kick), held + 12 * HOUR);
});

/* ---------- auto-join (the server's fire_auto_join) ---------- */

test('autoJoinMatch: room for the whole party, then the game it fills most, inside the radius', () => {
  const now = kickoffAt('2026-11-22', 12);
  const turfs = { 't-1': { coords: { lat: 23.79, lng: 90.41 } }, 't-far': { coords: { lat: 23.9, lng: 90.41 } } } as unknown as Record<string, Turf>;
  const paid = (slotId: string, n: number) => Array.from({ length: n }, (_, i) => share({ id: `${slotId}-${i}`, slotId, playerId: `${slotId}-p${i}` }));
  const slots = {
    roomy: slot({ id: 'roomy', bookerId: 'b1' }), // 1 paid of 10: 9 seats
    tight: slot({ id: 'tight', bookerId: 'b2', hour: 22 }), // 7 paid: 3 seats
    far: slot({ id: 'far', bookerId: 'b3', turfId: 't-far' }), // 12 km away
  };
  for (const x of Object.values(slots)) x.maxPlayers = 10;
  const shares = Object.fromEntries([...paid('roomy', 1), ...paid('tight', 7), ...paid('far', 1)].map((x) => [x.id, x]));
  const search = (party: string[]): AutoJoin => ({ id: 'a', night: '2026-11-22', radiusKm: 5, party, at: { lat: 23.79, lng: 90.41 }, status: 'waiting', createdAt: 0 });
  const o = { slots, shares, requests: {}, turfs, blocked: [], me: 'me', now };
  assert.equal(autoJoinMatch(search([]), o)?.id, 'tight', 'a solo fills the fuller game');
  assert.equal(autoJoinMatch(search(['f1', 'f2', 'f3', 'f4']), o)?.id, 'roomy', 'a half-squad needs room for all five');
  assert.equal(autoJoinMatch(search(['b1', 'b2']), o), undefined, 'never a game your own party booked');
  assert.equal(autoJoinMatch({ ...search([]), format: '7-a-side' }, o), undefined, 'format must match');
});
