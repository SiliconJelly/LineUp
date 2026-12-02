/**
 * Shop schemas: placing orders, marking them, setting stock and claiming machines.
 * SQL rules are in test:db; these prove the shapes the app sends.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buyBody, markOrderBody, stockBody, claimMachineBody } from './shop.schema.js';

test('buyBody takes a turf with at least one line item', () => {
  assert.ok(buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 2 }] }).success);
  assert.ok(buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 1, size: 'M' }] }).success);
  assert.ok(!buyBody.safeParse({ turf: 't-1', lines: [] }).success, 'empty order');
});

test('buyBody refuses qty out of range', () => {
  assert.ok(!buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 0 }] }).success, 'zero qty');
  assert.ok(!buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 51 }] }).success, 'over 50');
});

test('buyBody accepts optional location', () => {
  assert.ok(buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 1 }], lat: 23.7, lng: 90.3 }).success);
  assert.ok(buyBody.safeParse({ turf: 't-1', lines: [{ item_id: 'i-1', qty: 1 }] }).success, 'no location fine');
});

test('buyBody caps at 30 line items', () => {
  const lines = Array.from({ length: 31 }, (_, i) => ({ item_id: `i-${i}`, qty: 1 }));
  assert.ok(!buyBody.safeParse({ turf: 't-1', lines }).success);
  lines.pop();
  assert.ok(buyBody.safeParse({ turf: 't-1', lines }).success);
});

test('markOrderBody takes valid statuses', () => {
  for (const status of ['dispensed', 'collected', 'returned', 'refunded'] as const) {
    assert.ok(markOrderBody.safeParse({ order: 'o-1', status }).success, status);
  }
  assert.ok(!markOrderBody.safeParse({ order: 'o-1', status: 'paid' }).success, 'invalid status');
});

test('stockBody takes an item and a non-negative count', () => {
  assert.ok(stockBody.safeParse({ item: 'i-1', stock: 0 }).success);
  assert.ok(stockBody.safeParse({ item: 'i-1', stock: 100000 }).success);
  assert.ok(!stockBody.safeParse({ item: 'i-1', stock: -1 }).success, 'negative');
  assert.ok(!stockBody.safeParse({ item: 'i-1', stock: 100001 }).success, 'over cap');
});

test('claimMachineBody requires turf, machine, and a pairing code', () => {
  assert.ok(claimMachineBody.safeParse({ machine: 'vm-1', code: 'AB12', turf: 't-1' }).success);
  assert.ok(claimMachineBody.safeParse({ machine: 'vm-1', code: 'AB12', turf: 't-1', name: 'Lobby' }).success);
  assert.ok(!claimMachineBody.safeParse({ machine: 'vm-1', code: '', turf: 't-1' }).success, 'empty code');
  assert.ok(!claimMachineBody.safeParse({ machine: 'vm-1', code: 'AB12' }).success, 'missing turf');
});
