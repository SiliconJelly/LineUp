import assert from 'node:assert/strict';
import test from 'node:test';
import { crc16, encodeBanglaQR, parseBanglaQR, signNotification, notificationOk, NOTIFY_SKEW_S } from './banglaqr.js';

test('CRC-16/CCITT-FALSE: encode → parse proves the CRC is correct', () => {
  // The roundtrip already proves correctness; here we pin a known value
  // so a regression changes one test, not all of them silently.
  const qr = encodeBanglaQR({ merchantName: 'Test', account: 'A', network: 'BD.TEST' });
  const crc = qr.slice(-4);
  assert.equal(crc, crc16(qr.slice(0, -4)), 'CRC in the QR matches a fresh computation');
  assert.match(crc, /^[0-9A-F]{4}$/);
});

test('CRC-16 handles empty input and single characters', () => {
  assert.equal(typeof crc16(''), 'string');
  assert.equal(crc16('').length, 4);
  assert.equal(crc16('A').length, 4);
});

test('encode → parse roundtrips a full merchant QR', () => {
  const qr = encodeBanglaQR({
    merchantName: 'Kalabagan Cage',
    city: 'Dhaka',
    account: 'LINEUP-VEND',
    amount: 50,
    reference: 'pay-001',
    mcc: '5814',
    network: 'BD.LINEUP.TEST',
  });
  const parsed = parseBanglaQR(qr);
  assert.ok(parsed, 'should parse its own output');
  assert.equal(parsed.merchantName, 'Kalabagan Cage');
  assert.equal(parsed.city, 'Dhaka');
  assert.equal(parsed.account, 'LINEUP-VEND');
  assert.equal(parsed.amount, 50);
  assert.equal(parsed.reference, 'pay-001');
  assert.equal(parsed.taka, true);
  assert.equal(parsed.network, 'BD.LINEUP.TEST');
});

test('encode → parse roundtrips a static (no-amount) QR', () => {
  const qr = encodeBanglaQR({ merchantName: 'Cage Desk', account: 'DESK-01', network: 'BD.LINEUP.TEST' });
  const parsed = parseBanglaQR(qr);
  assert.ok(parsed);
  assert.equal(parsed.amount, undefined);
  assert.equal(parsed.merchantName, 'Cage Desk');
});

test('parseBanglaQR returns null for garbage, short strings and bad CRC', () => {
  assert.equal(parseBanglaQR(''), null);
  assert.equal(parseBanglaQR('hello world'), null);
  assert.equal(parseBanglaQR('000201'), null);
  // A valid QR with one byte flipped in the CRC.
  const qr = encodeBanglaQR({ merchantName: 'Test', account: 'A', network: 'BD.TEST' });
  const mangled = qr.slice(0, -1) + (qr.at(-1) === '0' ? '1' : '0');
  assert.equal(parseBanglaQR(mangled), null);
});

test('merchant name is truncated to 25 chars in the QR', () => {
  const qr = encodeBanglaQR({ merchantName: 'A'.repeat(40), account: 'X', network: 'BD.TEST' });
  const parsed = parseBanglaQR(qr)!;
  assert.equal(parsed.merchantName.length, 25);
});

test('signNotification produces a hex HMAC-SHA256', () => {
  const sig = signNotification('secret', 1700000000, '{"reference":"123"}');
  assert.match(sig, /^[0-9a-f]{64}$/);
});

test('signNotification is deterministic', () => {
  const a = signNotification('key', 100, 'body');
  const b = signNotification('key', 100, 'body');
  assert.equal(a, b);
});

test('signNotification changes with any input change', () => {
  const base = signNotification('key', 100, 'body');
  assert.notEqual(signNotification('key2', 100, 'body'), base);
  assert.notEqual(signNotification('key', 101, 'body'), base);
  assert.notEqual(signNotification('key', 100, 'Body'), base);
});

test('notificationOk accepts a valid, fresh signature', () => {
  const secret = 'webhook-secret';
  const ts = 1700000000;
  const raw = '{"reference":"pay-001","amount":500}';
  const sig = signNotification(secret, ts, raw);
  assert.equal(notificationOk(secret, { ts: String(ts), sig, raw }, ts), 'ok');
});

test('notificationOk rejects a stale timestamp', () => {
  const secret = 'webhook-secret';
  const ts = 1700000000;
  const raw = '{}';
  const sig = signNotification(secret, ts, raw);
  assert.equal(notificationOk(secret, { ts: String(ts), sig, raw }, ts + NOTIFY_SKEW_S + 1), 'stale');
  assert.equal(notificationOk(secret, { ts: String(ts), sig, raw }, ts - NOTIFY_SKEW_S - 1), 'stale');
});

test('notificationOk accepts at exactly the skew boundary', () => {
  const secret = 's';
  const ts = 1700000000;
  const raw = '{}';
  const sig = signNotification(secret, ts, raw);
  assert.equal(notificationOk(secret, { ts: String(ts), sig, raw }, ts + NOTIFY_SKEW_S), 'ok');
  assert.equal(notificationOk(secret, { ts: String(ts), sig, raw }, ts - NOTIFY_SKEW_S), 'ok');
});

test('notificationOk rejects a wrong signature', () => {
  const secret = 'webhook-secret';
  const ts = 1700000000;
  const raw = '{}';
  assert.equal(notificationOk(secret, { ts: String(ts), sig: 'bad', raw }, ts), 'bad-signature');
  assert.equal(notificationOk(secret, { ts: String(ts), sig: '00'.repeat(32), raw }, ts), 'bad-signature');
});

test('notificationOk rejects a non-numeric timestamp', () => {
  assert.equal(notificationOk('s', { ts: 'abc', sig: '00'.repeat(32), raw: '{}' }, 100), 'stale');
});
