/**
 * Matchmaking schemas: lobbies, chat, shared slots and seat requests.
 * SQL rules are in test:db; these prove the shapes the app sends.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../lib/http.js';
import {
  hostBody, lobbyParam, inviteBody, messageBody,
  holdBody, maxPlayersBody, friendBody,
  seatRequestBody, seatInviteBody, answerBody, autoJoinBody,
} from './matchmaking.schema.js';

const uid = '11111111-1111-4111-8111-111111111111';

test('hostBody accepts a lobby with defaults', () => {
  const r = parse(hostBody, { turf: 't-1', night: '2026-11-22', hour: 21, format: '5-a-side', size: 10, needed: 9 }, '');
  assert.equal(r.level, 'Casual');
  assert.equal(r.note, '');
  assert.deepEqual(r.wants, []);
});

test('hostBody refuses size out of range', () => {
  const base = { turf: 't-1', night: '2026-11-22', hour: 21, format: '5-a-side', needed: 1 };
  assert.ok(!hostBody.safeParse({ ...base, size: 1 }).success, 'too small');
  assert.ok(!hostBody.safeParse({ ...base, size: 23 }).success, 'too big');
  assert.ok(hostBody.safeParse({ ...base, size: 22 }).success);
});

test('hostBody refuses an invalid format', () => {
  assert.ok(!hostBody.safeParse({ turf: 't-1', night: '2026-11-22', hour: 21, format: '11-a-side', size: 10, needed: 9 }).success);
});

test('hostBody accepts position wants', () => {
  const r = parse(hostBody, { turf: 't-1', night: '2026-11-22', hour: 21, format: '5-a-side', size: 10, needed: 9, wants: ['GK', 'DEF'] }, '');
  assert.deepEqual(r.wants, ['GK', 'DEF']);
  assert.ok(!hostBody.safeParse({ turf: 't-1', night: '2026-11-22', hour: 21, format: '5-a-side', size: 10, needed: 9, wants: ['GK', 'DEK'] }).success, 'invalid position');
});

test('lobbyParam and inviteBody', () => {
  assert.ok(lobbyParam.safeParse({ lobby: 'l-1' }).success);
  assert.ok(!lobbyParam.safeParse({ lobby: '' }).success);
  assert.ok(inviteBody.safeParse({ lobby: 'l-1', player: uid }).success);
  assert.ok(!inviteBody.safeParse({ lobby: 'l-1', player: 'not-uuid' }).success);
});

test('messageBody requires a non-empty message up to 2000 chars', () => {
  assert.ok(messageBody.safeParse({ chat: 'c-1', body: 'Hello' }).success);
  assert.ok(!messageBody.safeParse({ chat: 'c-1', body: '' }).success, 'empty');
  assert.ok(!messageBody.safeParse({ chat: 'c-1', body: '   ' }).success, 'whitespace only');
  assert.ok(!messageBody.safeParse({ chat: 'c-1', body: 'x'.repeat(2001) }).success, 'too long');
});

test('holdBody takes turf, night, hour with defaults', () => {
  const r = parse(holdBody, { turf: 't-1', night: '2026-12-01', hour: 20 }, '');
  assert.equal(r.level, 'Casual');
  assert.deepEqual(r.wants, []);
  assert.equal(r.note, '');
});

test('maxPlayersBody coerces the string to a number and validates range', () => {
  assert.ok(maxPlayersBody.safeParse({ booking: 'b-1', players: '14' }).success, 'string coerced');
  assert.ok(maxPlayersBody.safeParse({ booking: 'b-1', players: 14 }).success, 'number');
  assert.ok(!maxPlayersBody.safeParse({ booking: 'b-1', players: 1 }).success, 'too few');
  assert.ok(!maxPlayersBody.safeParse({ booking: 'b-1', players: 23 }).success, 'too many');
});

test('friendBody requires a guest name', () => {
  assert.ok(friendBody.safeParse({ booking: 'b-1', guestName: 'Rony' }).success);
  assert.ok(!friendBody.safeParse({ booking: 'b-1', guestName: '' }).success, 'empty');
  assert.ok(!friendBody.safeParse({ booking: 'b-1', guestName: 'x'.repeat(41) }).success, 'too long');
});

test('seatRequestBody and seatInviteBody take a lobby and player', () => {
  assert.ok(seatRequestBody.safeParse({ lobby: 'l-1', note: 'Looking for a game' }).success);
  assert.ok(seatRequestBody.safeParse({ lobby: 'l-1' }).success, 'note defaults to empty');
  assert.ok(!seatRequestBody.safeParse({ lobby: 'l-1', note: 'x'.repeat(141) }).success, 'note too long');
  assert.ok(seatInviteBody.safeParse({ lobby: 'l-1', player: uid }).success);
});

test('answerBody takes approve as a boolean', () => {
  assert.ok(answerBody.safeParse({ id: 'r-1', approve: true }).success);
  assert.ok(answerBody.safeParse({ id: 'r-1', approve: false }).success);
  assert.ok(!answerBody.safeParse({ id: 'r-1' }).success, 'missing approve');
});

test('autoJoinBody: any format and no friends by default; up to 5 friends; radii from the list', () => {
  const base = { night: '2026-12-14', lat: 23.79, lng: 90.41, radiusKm: 10 };
  const r = parse(autoJoinBody, base, '');
  assert.equal(r.format, null);
  assert.deepEqual(r.party, []);
  assert.ok(autoJoinBody.safeParse({ ...base, party: Array(5).fill(uid) }).success, 'a half-squad');
  assert.ok(!autoJoinBody.safeParse({ ...base, party: Array(6).fill(uid) }).success, 'six friends is a whole side');
  assert.ok(!autoJoinBody.safeParse({ ...base, party: ['p-tasnia'] }).success, 'friends are people ids');
  assert.ok(!autoJoinBody.safeParse({ ...base, radiusKm: 3 }).success, 'radius from the list');
});
