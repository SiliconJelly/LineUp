/**
 * Identity schemas: profile updates, photo uploads, KYC, blocks and reports.
 * SQL rules are in test:db; these prove the shapes the app sends.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../lib/http.js';
import { profileBody, uploadBody, kycBody, blockBody, reportBody, pushTokenBody } from './identity.schema.js';

const uid = '11111111-1111-4111-8111-111111111111';

test('profileBody accepts partial updates and is strict (no extra fields)', () => {
  assert.deepEqual(parse(profileBody, { kit: '#C6FF3D' }, ''), { kit: '#C6FF3D' });
  assert.deepEqual(parse(profileBody, { number: 9 }, ''), { number: 9 });
  assert.deepEqual(parse(profileBody, { name: 'Sakib', area: 'Gulshan' }, ''), { name: 'Sakib', area: 'Gulshan' });
});

test('profileBody refuses a role field', () => {
  assert.throws(() => parse(profileBody, { role: 'owner' }, 'x'));
});

test('profileBody validates kit as a hex colour', () => {
  assert.ok(profileBody.safeParse({ kit: '#FF0000' }).success);
  assert.ok(profileBody.safeParse({ kit: null }).success, 'null to remove');
  assert.ok(!profileBody.safeParse({ kit: 'green' }).success);
  assert.ok(!profileBody.safeParse({ kit: '#GG0000' }).success);
  assert.ok(!profileBody.safeParse({ kit: 'FF0000' }).success, 'missing hash');
});

test('profileBody validates number range 0–99', () => {
  assert.ok(profileBody.safeParse({ number: 0 }).success);
  assert.ok(profileBody.safeParse({ number: 99 }).success);
  assert.ok(!profileBody.safeParse({ number: -1 }).success);
  assert.ok(!profileBody.safeParse({ number: 100 }).success);
});

test('profileBody validates position enum', () => {
  for (const pos of ['GK', 'DEF', 'MID', 'FWD']) {
    assert.ok(profileBody.safeParse({ position: pos }).success, pos);
  }
  assert.ok(profileBody.safeParse({ position: null }).success, 'null');
  assert.ok(!profileBody.safeParse({ position: 'ST' }).success);
});

test('profileBody validates foot enum', () => {
  for (const foot of ['Left', 'Right', 'Both']) {
    assert.ok(profileBody.safeParse({ foot }).success, foot);
  }
  assert.ok(!profileBody.safeParse({ foot: 'left' }).success, 'lowercase');
});

test('profileBody validates availability is array of short strings', () => {
  assert.ok(profileBody.safeParse({ availability: ['Mon 8pm', 'Wed 9pm'] }).success);
  assert.ok(!profileBody.safeParse({ availability: Array(15).fill('x') }).success, 'too many');
});

test('profileBody validates photo_url as a URL', () => {
  assert.ok(profileBody.safeParse({ photo_url: 'https://cdn.example.com/pic.jpg' }).success);
  assert.ok(profileBody.safeParse({ photo_url: null }).success, 'null to remove');
  assert.ok(!profileBody.safeParse({ photo_url: 'not-a-url' }).success);
});

test('uploadBody accepts only avatars and kyc buckets', () => {
  assert.ok(uploadBody.safeParse({ bucket: 'avatars', kind: 'card' }).success);
  assert.ok(uploadBody.safeParse({ bucket: 'kyc', kind: 'nid_front' }).success);
  assert.ok(!uploadBody.safeParse({ bucket: 'public', kind: 'card' }).success);
});

test('kycBody requires legal name, NID, turf and payout info', () => {
  const valid = {
    turf: 't-1', legalName: 'Md Rahim', nid: '1234567890',
    docs: { nid_front: 'path/front.jpg' },
    payoutMethod: 'bKash', payoutAccount: '01712345678', payoutName: 'Md Rahim',
  };
  assert.ok(kycBody.safeParse(valid).success);
  assert.ok(!kycBody.safeParse({ ...valid, legalName: 'X' }).success, 'name too short');
  assert.ok(!kycBody.safeParse({ ...valid, nid: '12345' }).success, 'NID too short');
});

test('blockBody takes a person UUID', () => {
  assert.ok(blockBody.safeParse({ player: uid }).success);
  assert.ok(!blockBody.safeParse({ player: 'not-uuid' }).success);
});

test('reportBody requires a kind, ref and reason', () => {
  assert.ok(reportBody.safeParse({ kind: 'profile', ref: 'p-1', reason: 'Spam account' }).success);
  for (const kind of ['profile', 'message', 'team', 'game']) {
    assert.ok(reportBody.safeParse({ kind, ref: 'x', reason: 'test' }).success, kind);
  }
  assert.ok(!reportBody.safeParse({ kind: 'profile', ref: 'p-1', reason: '' }).success, 'empty reason');
  assert.ok(!reportBody.safeParse({ kind: 'other', ref: 'p-1', reason: 'x' }).success, 'invalid kind');
});

test('pushTokenBody takes a token and platform', () => {
  assert.ok(pushTokenBody.safeParse({ token: 'ExponentPushToken[abc123]', platform: 'android' }).success);
  for (const platform of ['ios', 'android', 'web']) {
    assert.ok(pushTokenBody.safeParse({ token: 'tok', platform }).success, platform);
  }
  assert.ok(!pushTokenBody.safeParse({ token: '', platform: 'ios' }).success, 'empty token');
  assert.ok(!pushTokenBody.safeParse({ token: 'tok', platform: 'windows' }).success, 'invalid platform');
});
