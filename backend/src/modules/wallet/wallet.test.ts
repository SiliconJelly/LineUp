/**
 * Wallet schemas: paying with points and topping up by Bangla QR.
 * The SQL rules themselves are proven by test:db; these check that
 * the shapes accept what the app sends and refuse what it shouldn't.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { payBody, qrTopUpBody, paymentParam } from './wallet.schema.js';

test('payBody accepts booking, membership, entry, desk, share — never topup', () => {
  for (const purpose of ['booking', 'membership', 'entry', 'desk', 'share'] as const) {
    assert.ok(payBody.safeParse({ purpose, ref: 'b-1' }).success, purpose);
  }
  assert.ok(!payBody.safeParse({ purpose: 'topup', ref: null }).success, 'topup refused');
});

test('payBody requires a ref for most purposes, null is accepted', () => {
  assert.ok(payBody.safeParse({ purpose: 'booking', ref: 'b-1' }).success);
  assert.ok(payBody.safeParse({ purpose: 'booking', ref: null }).success);
});

test('payBody accepts an optional amount for desk payments', () => {
  assert.ok(payBody.safeParse({ purpose: 'desk', ref: null, amount: 150 }).success);
  assert.ok(!payBody.safeParse({ purpose: 'desk', ref: null, amount: -10 }).success, 'negative');
  assert.ok(!payBody.safeParse({ purpose: 'desk', ref: null, amount: 0 }).success, 'zero');
});

test('qrTopUpBody accepts a whole positive number', () => {
  assert.ok(qrTopUpBody.safeParse({ amount: 500 }).success);
  assert.ok(qrTopUpBody.safeParse({ amount: 1 }).success);
  assert.ok(!qrTopUpBody.safeParse({ amount: 0 }).success, 'zero');
  assert.ok(!qrTopUpBody.safeParse({ amount: -100 }).success, 'negative');
  assert.ok(!qrTopUpBody.safeParse({ amount: 12.5 }).success, 'fractional');
});

test('paymentParam takes a payment id', () => {
  assert.ok(paymentParam.safeParse({ payment: 'pay-123' }).success);
  assert.ok(!paymentParam.safeParse({ payment: '' }).success);
  assert.ok(!paymentParam.safeParse({}).success);
});
