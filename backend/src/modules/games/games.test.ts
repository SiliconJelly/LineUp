/**
 * Games schemas: game events, sync uploads, best player, sign-off and fixtures.
 * The sync body is partially tested in http.test.ts; these cover the event body
 * and the schemas http.test.ts doesn't reach.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../lib/http.js';
import { eventBody, syncBody, gameParam, bestBody, confirmBody, fixtureRefereeBody, registerTeamBody } from './games.schema.js';

const uid = '11111111-1111-4111-8111-111111111111';

test('eventBody accepts every valid event type', () => {
  const base = { id: 'g-1:e1', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 60000 };
  for (const type of ['goal', 'save', 'yellow', 'red', 'foul', 'sub', 'kickoff', 'halftime', 'fulltime']) {
    assert.ok(eventBody.safeParse({ ...base, type }).success, type);
  }
});

test('eventBody refuses invented event types', () => {
  const base = { id: 'g-1:e1', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 0 };
  assert.ok(!eventBody.safeParse({ ...base, type: 'own-goal' }).success);
  assert.ok(!eventBody.safeParse({ ...base, type: 'penalty' }).success);
});

test('eventBody accepts valid detail values', () => {
  const base = { id: 'g-1:e2', type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, period: 1, clock_ms: 1000 };
  for (const detail of ['penalty', 'own_goal', 'free_kick', 'penalty_kick', 'advantage', 'second_yellow', null]) {
    assert.ok(eventBody.safeParse({ ...base, detail }).success, String(detail));
  }
  assert.ok(!eventBody.safeParse({ ...base, detail: 'hat_trick' }).success);
});

test('eventBody refuses a negative clock or period 0', () => {
  const base = { id: 'g-1:e3', type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null };
  assert.ok(!eventBody.safeParse({ ...base, period: 0, clock_ms: 1000 }).success, 'period 0');
  assert.ok(!eventBody.safeParse({ ...base, period: 1, clock_ms: -1 }).success, 'negative clock');
  assert.ok(eventBody.safeParse({ ...base, period: 4, clock_ms: 0 }).success, 'period 4 ok');
  assert.ok(!eventBody.safeParse({ ...base, period: 5, clock_ms: 0 }).success, 'period 5 too high');
});

test('eventBody requires an id of at least 3 characters', () => {
  const base = { type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 0 };
  assert.ok(!eventBody.safeParse({ ...base, id: 'ab' }).success, 'too short');
  assert.ok(eventBody.safeParse({ ...base, id: 'abc' }).success);
});

test('gameParam requires a game id', () => {
  assert.ok(gameParam.safeParse({ game: 'g-1' }).success);
  assert.ok(!gameParam.safeParse({ game: '' }).success);
  assert.ok(!gameParam.safeParse({}).success);
});

test('bestBody takes a game and a player UUID', () => {
  assert.ok(bestBody.safeParse({ game: 'g-1', player: uid }).success);
  assert.ok(!bestBody.safeParse({ game: 'g-1', player: 'not-uuid' }).success);
});

test('confirmBody takes confirm or dispute, with optional note', () => {
  assert.ok(confirmBody.safeParse({ game: 'g-1', verdict: 'confirm' }).success);
  assert.ok(confirmBody.safeParse({ game: 'g-1', verdict: 'dispute', note: 'Wrong score' }).success);
  assert.ok(!confirmBody.safeParse({ game: 'g-1', verdict: 'reject' }).success, 'invalid verdict');
  assert.ok(!confirmBody.safeParse({ game: 'g-1', verdict: 'dispute', note: 'x'.repeat(501) }).success, 'note too long');
});

test('fixtureRefereeBody and registerTeamBody', () => {
  assert.ok(fixtureRefereeBody.safeParse({ fixture: 'f-1', referee: 'r-1' }).success);
  assert.ok(registerTeamBody.safeParse({ tournament: 'tr-1', team: 'team-1' }).success);
  assert.ok(!fixtureRefereeBody.safeParse({ fixture: '', referee: 'r-1' }).success);
  assert.ok(!registerTeamBody.safeParse({ tournament: 'tr-1', team: '' }).success);
});

test('syncBody: first upload creates, later ones reconcile', () => {
  const fields = {
    mode: { kind: 'timed', halves: 2, halfMin: 25 },
    side_a: [uid], side_b: [],
    teams: null, status: 'live', period: 1, banked_ms: 0,
    running_since: '2026-11-22T14:00:00.000Z', best_id: null, ended_at: null,
  };
  const first = parse(syncBody, {
    game: 'g-1', first: true,
    create: { booking_id: 'b-1', fixture_id: null, format: '5-a-side', started_at: '2026-11-22T14:00:00.000Z' },
    fields,
    add: [{ id: 'g-1:e1', type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 61000 }],
  }, '');
  assert.equal(first.update, true);
  assert.deepEqual(first.remove, []);

  const later = parse(syncBody, { game: 'g-1', first: false, fields, update: false, remove: ['g-1:e1'] }, '');
  assert.deepEqual(later.add, []);
  assert.equal(later.update, false);
});

test('syncBody refuses negative banked_ms', () => {
  const fields = {
    mode: {}, side_a: [], side_b: [], teams: null,
    status: 'live', period: 1, banked_ms: -1,
    running_since: null, best_id: null, ended_at: null,
  };
  assert.ok(!syncBody.safeParse({ game: 'g-1', first: false, fields }).success);
});

test('syncBody refuses more than 500 events or removals', () => {
  const fields = { mode: {}, side_a: [], side_b: [], teams: null, status: 'live', period: 1, banked_ms: 0, running_since: null, best_id: null, ended_at: null };
  const event = { id: 'g-1:e', type: 'goal', side: 'A', player_id: uid, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 0 };
  assert.ok(!syncBody.safeParse({ game: 'g-1', first: false, fields, add: Array(501).fill(event) }).success, 'too many adds');
  assert.ok(!syncBody.safeParse({ game: 'g-1', first: false, fields, remove: Array(501).fill('x') }).success, 'too many removes');
});
