/**
 * The shared data-module plumbing: database refusals become the right status
 * with readable words, and the request shapes accept what the app sends and
 * refuse what it shouldn't. The SQL rules themselves are proven by test:db.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError } from '../middleware/error.js';
import { syncBody } from '../modules/games/games.schema.js';
import { profileBody, uploadBody } from '../modules/identity/identity.schema.js';
import { hostBody } from '../modules/matchmaking/matchmaking.schema.js';
import { bookBody } from '../modules/turfs/turfs.schema.js';
import { payBody, qrTopUpBody } from '../modules/wallet/wallet.schema.js';
import { shiftNight } from '../modules/world/world.service.js';
import { worldQuery } from '../modules/world/world.schema.js';
import { dbError, parse } from './http.js';

const uid = '11111111-1111-4111-8111-111111111111';

test("a function's own message goes back as a 400, word for word", () => {
  const e = dbError({ code: 'P0001', message: 'That hour is already booked.' });
  assert.equal(e.status, 400);
  assert.equal(e.message, 'That hour is already booked.');
});

test("a function's own 42501 or 23505 message is kept; Postgres's own wording is not", () => {
  const own = dbError({ code: '42501', message: 'List or claim the turf first' });
  assert.equal(own.status, 403);
  assert.equal(own.message, 'List or claim the turf first');
  assert.equal(dbError({ code: '23505', message: 'You already have that booking' }).message, 'You already have that booking');
  assert.equal(dbError({ code: '23505', message: 'duplicate key value violates unique constraint "bookings_pkey"' }).message, "That's already there.");
});

test('permission and sign-in failures get plain words and the right status', () => {
  const denied = dbError({ code: '42501', message: 'permission denied for table turfs' });
  assert.equal(denied.status, 403);
  assert.equal(denied.message, "You don't have access to that.");
  assert.equal(dbError({ code: '', message: 'new row violates row-level security policy' }).message, "You don't have access to that.");
  assert.equal(dbError({ code: 'PGRST301', message: 'JWT expired' }).status, 401);
  assert.equal(dbError({ code: '23505', message: 'duplicate key' }).status, 409);
});

test("parse refuses with our message, not zod's", () => {
  assert.throws(
    () => parse(bookBody, { turf: 't-1', night: 'tonight', hour: 20 }, 'Pick a turf and an hour.'),
    (e: unknown) => e instanceof HttpError && e.status === 400 && e.message === 'Pick a night.',
  );
});

test('the read model takes a night and, for an owner, their turf', () => {
  assert.deepEqual(parse(worldQuery, { night: '2026-11-22' }, ''), { night: '2026-11-22' });
  assert.equal(parse(worldQuery, { night: '2026-11-22', turf: 't-kala' }, '').turf, 't-kala');
  assert.throws(() => parse(worldQuery, {}, 'Pick a night.'));
});

test('nights shift across month and year ends', () => {
  assert.equal(shiftNight('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftNight('2026-01-10', -70), '2025-11-01');
  assert.equal(shiftNight('2026-12-31', 1), '2027-01-01');
});

test("a profile update takes only the card's own fields, never the role", () => {
  assert.deepEqual(parse(profileBody, { kit: '#C6FF3D', number: 9 }, ''), { kit: '#C6FF3D', number: 9 });
  assert.throws(() => parse(profileBody, { role: 'owner' }, 'x'));
  assert.throws(() => parse(profileBody, { kit: 'green' }, 'x'), /kit colour/);
});

test('uploads go to one of the two buckets only', () => {
  assert.ok(uploadBody.safeParse({ bucket: 'avatars', kind: 'card' }).success);
  assert.ok(!uploadBody.safeParse({ bucket: 'public', kind: 'card' }).success);
});

test('a lobby fills in its defaults', () => {
  const l = parse(hostBody, { turf: 't-1', night: '2026-11-22', hour: 21, format: '5-a-side', size: 10, needed: 9 }, '');
  assert.equal(l.level, 'Casual');
  assert.equal(l.note, '');
  assert.deepEqual(l.wants, []);
});

test('a game upload: the first one carries the game, later ones just what changed', () => {
  const fields = {
    mode: { kind: 'timed', halves: 2, halfMin: 25 },
    side_a: [uid],
    side_b: [],
    teams: null,
    status: 'live',
    period: 1,
    banked_ms: 0,
    running_since: '2026-11-22T14:00:00.000Z',
    best_id: null,
    ended_at: null,
  };
  const first = parse(
    syncBody,
    {
      game: 'g-1',
      first: true,
      create: { booking_id: 'b-1', fixture_id: null, format: '5-a-side', started_at: '2026-11-22T14:00:00.000Z' },
      fields,
      add: [{ id: 'g-1:e1', type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 61000 }],
    },
    '',
  );
  assert.equal(first.update, true);
  assert.deepEqual(first.remove, []);
  const later = parse(syncBody, { game: 'g-1', first: false, fields, update: false, remove: ['g-1:e1'] }, '');
  assert.deepEqual(later.add, []);
  // A clock can't run backwards, and a goal needs a real event type.
  assert.ok(!syncBody.safeParse({ game: 'g-1', first: false, fields: { ...fields, banked_ms: -5 } }).success);
  assert.ok(!syncBody.safeParse({ game: 'g-1', first: false, fields, add: [{ id: 'g-1:e2', type: 'own-goal', period: 1, clock_ms: 0 }] }).success);
});

test("paying with points: never a top-up, and amounts are the SQL's business", () => {
  assert.ok(!payBody.safeParse({ purpose: 'topup', ref: null }).success);
  assert.ok(payBody.safeParse({ purpose: 'booking', ref: 'b-1' }).success);
  // start_payment() enforces ৳50–৳50,000; the schema only asks for a whole number.
  assert.ok(qrTopUpBody.safeParse({ amount: 20 }).success);
  assert.ok(!qrTopUpBody.safeParse({ amount: 12.5 }).success);
});
