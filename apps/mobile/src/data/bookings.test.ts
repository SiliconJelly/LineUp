import assert from 'node:assert/strict';
import test from 'node:test';

import { myBookings } from './bookings';
import { kickoffAt } from './solo';
import type { Booking, Lobby, Share, SharedSlot } from './types';

const ME = 'me';
const NOW = new Date(2026, 11, 22, 18, 0).getTime(); // 6pm, night 2026-12-22

const booking = (over: Partial<Booking> = {}): Booking => ({
  id: 'b1', turfId: 't1', date: '2026-12-22', price: 2500, bookedById: ME, label: '', paid: true,
  hour: 21, rosterIds: [ME], checkedInIds: [], gameIds: [], ...over,
});
const slot = (over: Partial<SharedSlot> = {}): SharedSlot => ({
  id: 's1', lobbyId: 'l-s1', turfId: 't1', night: '2026-12-22', hour: 21, format: '5-a-side', bookerId: 'x',
  level: 'Casual', wants: [], note: '', price: 2500, share: 250, minPlayers: 10, maxPlayers: 14,
  status: 'held', createdAt: 0, known: true, paidSeats: 0, confirmThreshold: 10, ...over,
});
const share = (over: Partial<Share> = {}): Share => ({
  id: 'sh1', slotId: 's1', playerId: ME, amount: 250, status: 'pending', payUntil: NOW + 600_000, rebate: 0, pendingSubPoints: 0, ...over,
});
const lobby = (over: Partial<Lobby> = {}): Lobby => ({
  id: 'l1', turfId: 't1', hostId: 'x', hour: 22, format: '5-a-side', size: 10, needed: 4, joinedIds: ['x', ME],
  level: 'Casual', splitPerHead: 250, note: '', status: 'open', ...over,
});
const data = (d: Partial<Parameters<typeof myBookings>[0]>) => ({ bookings: {}, slots: {}, shares: {}, lobbies: [], ...d });

test('guest seats on one slot are one row: amounts add up, earliest deadline', () => {
  const r = myBookings(data({
    slots: { s1: slot() },
    shares: { a: share({ id: 'a', payUntil: NOW + 900_000 }), b: share({ id: 'b', guestName: 'Rafi', payUntil: NOW + 300_000 }) },
  }), ME, NOW);
  assert.equal(r.toPay.length, 1);
  assert.equal(r.toPay[0].amount, 500);
  assert.equal(r.toPay[0].payUntil, NOW + 300_000);
  assert.deepEqual(r.toPay[0].to, { pathname: '/lobby/[id]', id: 's1' });
  assert.equal(r.upcoming.length, 0);
});

test('lapsed, released, other people’s and paid shares are not to pay', () => {
  const r = myBookings(data({
    slots: { s1: slot(), s2: slot({ id: 's2', status: 'released' }) },
    shares: {
      a: share({ id: 'a', payUntil: NOW - 1 }),
      b: share({ id: 'b', slotId: 's2' }),
      c: share({ id: 'c', playerId: 'x' }),
      d: share({ id: 'd', status: 'lapsed' }),
    },
  }), ME, NOW);
  assert.equal(r.toPay.length, 0);
});

test('to pay: soonest deadline first', () => {
  const r = myBookings(data({
    slots: { s1: slot(), s2: slot({ id: 's2' }) },
    shares: { a: share({ id: 'a', payUntil: NOW + 900_000 }), b: share({ id: 'b', slotId: 's2', payUntil: NOW + 60_000 }) },
  }), ME, NOW);
  assert.deepEqual(r.toPay.map((x) => x.id), ['s2', 's1']);
});

test('a confirmed shared slot shows once, as its booking', () => {
  const r = myBookings(data({
    bookings: { s1: booking({ id: 's1', bookedById: 'x', shared: true }) },
    slots: { s1: slot({ status: 'confirmed' }) },
    shares: { a: share({ status: 'paid' }) },
  }), ME, NOW);
  assert.deepEqual(r.upcoming.map((x) => [x.id, x.kind, x.to.pathname]), [['s1', 'booked', '/booking/[id]']]);
});

test('a slot you paid into that is still filling says how many have paid', () => {
  const r = myBookings(data({
    slots: { s1: slot() },
    shares: { a: share({ status: 'paid' }), b: share({ id: 'b', playerId: 'x', status: 'paid' }) },
  }), ME, NOW);
  assert.equal(r.upcoming[0].kind, 'filling');
  assert.equal(r.upcoming[0].have, 2);
  assert.equal(r.upcoming[0].of, 10);
});

test('a seat you gave up is not coming up', () => {
  const r = myBookings(data({ slots: { s1: slot() }, shares: { a: share({ status: 'given_up' }) } }), ME, NOW);
  assert.equal(r.upcoming.length, 0);
});

test('future nights come up, a 1am slot sorts after 11pm, bookings you are not in are left out', () => {
  const r = myBookings(data({
    bookings: {
      late: booking({ id: 'late', hour: 1 }),
      eleven: booking({ id: 'eleven', hour: 23 }),
      tomorrow: booking({ id: 'tomorrow', date: '2026-12-23', hour: 20 }),
      roster: booking({ id: 'roster', bookedById: 'x', rosterIds: ['x', ME], hour: 19 }),
      theirs: booking({ id: 'theirs', bookedById: 'x', rosterIds: ['x'] }),
    },
  }), ME, NOW);
  assert.deepEqual(r.upcoming.map((x) => x.id), ['roster', 'eleven', 'late', 'tomorrow']);
  assert.equal(r.upcoming.find((x) => x.id === 'late')?.at, kickoffAt('2026-12-22', 1));
});

test('open games you joined are waiting; booked and shared listings are not', () => {
  const r = myBookings(data({
    lobbies: [lobby(), lobby({ id: 'l2', status: 'booked' }), lobby({ id: 'l3', shared: true }), lobby({ id: 'l4', joinedIds: ['x'] })],
  }), ME, NOW);
  assert.deepEqual(r.upcoming.map((x) => [x.id, x.kind, x.have, x.of]), [['l1', 'waiting', 2, 10]]);
});

test('played: newest first, last five only, still running is coming up', () => {
  const days = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  const bookings = Object.fromEntries(days.map((d) => [d, booking({ id: d, date: d })]));
  bookings.now = booking({ id: 'now', hour: 17 }); // 5pm tonight: ends at 6pm, so it's played
  bookings.on = booking({ id: 'on', hour: 18 }); // kicking off now
  const r = myBookings(data({ bookings }), ME, NOW);
  assert.deepEqual(r.played.map((x) => x.id), ['now', '2026-12-20', '2026-12-19', '2026-12-18', '2026-12-17']);
  assert.ok(r.played.every((x) => x.kind === 'played'));
  assert.deepEqual(r.upcoming.map((x) => x.id), ['on']);
});
