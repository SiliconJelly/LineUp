/**
 * Turf business rules: membership status, date labels.
 * These drive the owner's member list and the nudges it shows.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { memberStatus, daysLabel, DAY, DUE_SOON_DAYS, joinUrl } from './business';
import type { Member } from './types';

const member = (paidUntil: number): Pick<Member, 'paidUntil'> => ({ paidUntil });

test('memberStatus: active when paid well ahead', () => {
  const now = Date.now();
  assert.equal(memberStatus(member(now + 30 * DAY) as Member, now), 'active');
});

test('memberStatus: due when within the warning window', () => {
  const now = Date.now();
  assert.equal(memberStatus(member(now + (DUE_SOON_DAYS - 1) * DAY) as Member, now), 'due');
});

test('memberStatus: overdue when paidUntil is in the past', () => {
  const now = Date.now();
  assert.equal(memberStatus(member(now - DAY) as Member, now), 'overdue');
});

test('memberStatus: exactly at the boundary of due', () => {
  const now = Date.now();
  // Exactly DUE_SOON_DAYS * DAY ahead: still active (the < makes it exclusive).
  assert.equal(memberStatus(member(now + DUE_SOON_DAYS * DAY) as Member, now), 'active');
  // One ms less: due.
  assert.equal(memberStatus(member(now + DUE_SOON_DAYS * DAY - 1) as Member, now), 'due');
});

test('memberStatus: exactly at paidUntil (now === paidUntil) is overdue', () => {
  const now = 1700000000000;
  assert.equal(memberStatus(member(now) as Member, now), 'overdue');
});

test('daysLabel: today, tomorrow, yesterday, days', () => {
  const now = 1700000000000;
  assert.equal(daysLabel(now, now), 'today');
  assert.equal(daysLabel(now + DAY, now), 'tomorrow');
  assert.equal(daysLabel(now - DAY, now), 'yesterday');
  assert.match(daysLabel(now + 5 * DAY, now), /in 5 days/);
  assert.match(daysLabel(now - 3 * DAY, now), /3 days ago/);
});

test('joinUrl builds a registration link', () => {
  assert.equal(joinUrl('t-kala'), 'lineup.app/join/t-kala');
});
