/**
 * Payment schemas: initiate and Bangla QR notification shapes.
 * The gateway integration is tested by sandbox:gateways; the SQL rules
 * by test:db; these prove the shapes the app and acquirers send.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { initiateBody, qrNotification, purpose } from './payments.schema.js';

test('purpose enum covers every payment kind', () => {
  for (const p of ['booking', 'membership', 'entry', 'desk', 'topup', 'share']) {
    assert.ok(purpose.safeParse(p).success, p);
  }
  assert.ok(!purpose.safeParse('gift').success);
});

test('initiateBody accepts a minimal request', () => {
  assert.ok(initiateBody.safeParse({}).success, 'empty is valid (server prices it)');
  assert.ok(initiateBody.safeParse({ amount: 500 }).success);
  assert.ok(initiateBody.safeParse({ order: { purpose: 'booking', ref: 'b-1' } }).success);
});

test('initiateBody accepts customer details', () => {
  const r = initiateBody.safeParse({
    amount: 500,
    purpose: 'Turf booking',
    customer: { name: 'Sakib', phone: '01712345678' },
  });
  assert.ok(r.success);
});

test('initiateBody refuses non-finite amounts', () => {
  assert.ok(!initiateBody.safeParse({ amount: Infinity }).success);
  assert.ok(!initiateBody.safeParse({ amount: NaN }).success);
});

test('initiateBody.order validates the purpose enum', () => {
  assert.ok(initiateBody.safeParse({ order: { purpose: 'topup' } }).success);
  assert.ok(!initiateBody.safeParse({ order: { purpose: 'invalid' } }).success);
});

test('qrNotification accepts a valid payment callback', () => {
  const valid = {
    reference: '2611221830001234567',
    amount: 500,
    currency: 'BDT',
    status: 'success',
    acquirerRef: 'BK-TXN-123',
    payerApp: 'bKash',
  };
  assert.ok(qrNotification.safeParse(valid).success);
});

test('qrNotification defaults currency to BDT', () => {
  const r = qrNotification.safeParse({
    reference: '1234567890',
    amount: 100,
    status: 'success',
    acquirerRef: 'REF1',
  });
  assert.ok(r.success);
  assert.equal(r.data!.currency, 'BDT');
});

test('qrNotification requires a numeric reference of 10–30 digits', () => {
  assert.ok(!qrNotification.safeParse({ reference: '12345', amount: 100, status: 'success', acquirerRef: 'X' }).success, 'too short');
  assert.ok(!qrNotification.safeParse({ reference: 'abc1234567', amount: 100, status: 'success', acquirerRef: 'X' }).success, 'non-numeric');
  assert.ok(qrNotification.safeParse({ reference: '1234567890', amount: 100, status: 'success', acquirerRef: 'X' }).success, '10 digits');
});

test('qrNotification coerces string amounts to numbers', () => {
  const r = qrNotification.safeParse({ reference: '1234567890', amount: '500', status: 'success', acquirerRef: 'X' });
  assert.ok(r.success);
  assert.equal(r.data!.amount, 500);
});

test('qrNotification refuses zero/negative amounts and over the cap', () => {
  assert.ok(!qrNotification.safeParse({ reference: '1234567890', amount: 0, status: 'success', acquirerRef: 'X' }).success, 'zero');
  assert.ok(!qrNotification.safeParse({ reference: '1234567890', amount: -100, status: 'success', acquirerRef: 'X' }).success, 'negative');
  assert.ok(!qrNotification.safeParse({ reference: '1234567890', amount: 1_000_001, status: 'success', acquirerRef: 'X' }).success, 'over cap');
});

test('qrNotification only accepts success or failed', () => {
  assert.ok(qrNotification.safeParse({ reference: '1234567890', amount: 100, status: 'failed', acquirerRef: 'X' }).success);
  assert.ok(!qrNotification.safeParse({ reference: '1234567890', amount: 100, status: 'pending', acquirerRef: 'X' }).success);
});
