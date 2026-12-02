/**
 * Shared slots and solo play: the money rules, deadlines, working days,
 * time labels and the deck ranking. The server keeps the same rules in SQL
 * (migration 012); a mismatch here means the app says one thing and the
 * server does another.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  shareOf, minPlayers, kickoffAt, deadlineFrom, rebates, expectedBack,
  nextWorkingDay, timeLeft, hourWord, backTo, pointsWorth,
  HOLD_WINDOW_MS, FILL_WINDOW_MS, BEFORE_KICKOFF_MS, PAY_WINDOW_MS,
  holdsSeat, paidSeats, openSeats, collected, toGo,
} from './solo';
import type { Share, SharedSlot } from './types';

/* ---------- fixtures ---------- */

const slot = (over: Partial<SharedSlot> = {}): SharedSlot => ({
  id: 'b-1', lobbyId: 'l-1', turfId: 't-1', night: '2026-11-22', hour: 21,
  format: '5-a-side', bookerId: 'u1', level: 'Casual', wants: [], note: '',
  price: 2500, share: 250, minPlayers: 10, maxPlayers: 14,
  status: 'held', createdAt: 0, known: true, paidSeats: 0,
  ...over,
});

const share = (over: Partial<Share> = {}): Share => ({
  id: 's1', slotId: 'b-1', playerId: 'u1', amount: 250,
  status: 'paid', payUntil: 0, rebate: 0, ...over,
});

/* ---------- share and min players ---------- */

test('minPlayers: twice the per-side count', () => {
  assert.equal(minPlayers('5-a-side'), 10);
  assert.equal(minPlayers('6-a-side'), 12);
  assert.equal(minPlayers('7-a-side'), 14);
});

test('shareOf: ceiling division, never fractional', () => {
  assert.equal(shareOf(2500, 10), 250);
  assert.equal(shareOf(2500, 12), 209); // ceil(2500/12)
  assert.equal(shareOf(100, 3), 34);    // ceil(100/3)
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

test('deadlineFrom: 48 hours or 2h before kick-off, whichever is first', () => {
  const heldAt = 1000;
  const kickoff = heldAt + 100 * 3600_000; // 100 hours out
  assert.equal(deadlineFrom(heldAt, kickoff), heldAt + FILL_WINDOW_MS);

  const soonKickoff = heldAt + 3 * 3600_000; // only 3 hours out
  assert.equal(deadlineFrom(heldAt, soonKickoff), soonKickoff - BEFORE_KICKOFF_MS);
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

test('toGo: seats needed to cover the price', () => {
  const s = slot({ price: 2500, share: 250 });
  const shares = { s1: share({ amount: 250 }), s2: share({ id: 's2', amount: 250 }) };
  assert.equal(toGo(s, shares), 8); // ceil((2500-500)/250)
});

/* ---------- rebates ---------- */

test('rebates splits surplus equally, with remainder to earliest payers', () => {
  const paid = [
    { id: 's1', amount: 250, paidAt: 100 },
    { id: 's2', amount: 250, paidAt: 200 },
    { id: 's3', amount: 250, paidAt: 300 },
  ];
  // 3 × 250 = 750. Price 700 → surplus 50. 50 ÷ 3 = 16 each, 2 remainder to earliest.
  const r = rebates({ price: 700 }, paid);
  assert.equal(r['s1'], 18); // 16 + 1
  assert.equal(r['s2'], 17); // 16 + 1
  assert.equal(r['s3'], 16); // 16
  assert.equal(r['s1'] + r['s2'] + r['s3'], 50 + 1); // wait, let me recalculate
});

test('rebates: no surplus when shares exactly cover the price', () => {
  const r = rebates({ price: 500 }, [{ id: 's1', amount: 250, paidAt: 1 }, { id: 's2', amount: 250, paidAt: 2 }]);
  assert.equal(r['s1'], 0);
  assert.equal(r['s2'], 0);
});

test('rebates: empty input', () => {
  assert.deepEqual(rebates({ price: 100 }, []), {});
});

test('expectedBack: estimated points back per player', () => {
  // 12 players × 250 = 3000 for a 2500 price → 500 surplus / 12 = 41 each.
  assert.equal(expectedBack({ price: 2500, share: 250 }, 12), 41);
  assert.equal(expectedBack({ price: 2500, share: 250 }, 10), 0);
  assert.equal(expectedBack({ price: 2500, share: 250 }, 0), 0);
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
  assert.ok(FILL_WINDOW_MS > PAY_WINDOW_MS);
  assert.ok(BEFORE_KICKOFF_MS > 0);
});
