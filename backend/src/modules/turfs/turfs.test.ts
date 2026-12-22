/**
 * Turf schemas: registration, bookings, memberships and referee management.
 * What a signed-in caller may do is the SQL's job (test:db); these check that
 * the shapes accept what the app sends and refuse what it shouldn't.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from '../../lib/http.js';
import {
  registerTurfBody, turfParam, turfPriceBody, bookBody, paidBody,
  assignRefereeBody, arrivedBody, checkInBody, addRefereeBody,
  removeRefereeBody, addMemberBody, memberPaymentBody, slotsQuery,
  declineHoldBody, planPriceBody, joinPlanBody,
} from './turfs.schema.js';

test('registerTurfBody accepts a complete turf', () => {
  const input = {
    name: 'Kalabagan Cage', area: 'Kalabagan', address: '12/A Lake Circus Rd',
    pricePerHour: 2500, lat: 23.7461, lng: 90.3742, formats: ['5-a-side'],
  };
  const r = parse(registerTurfBody, input, '');
  assert.equal(r.name, 'Kalabagan Cage');
  assert.equal(r.rooftop, false);
});

test('registerTurfBody requires at least one format', () => {
  const input = { name: 'X', area: 'Y', address: '1234', pricePerHour: 1000, lat: 23, lng: 90, formats: [] };
  assert.ok(!registerTurfBody.safeParse(input).success);
});

test('registerTurfBody refuses a name too short or an address too short', () => {
  const base = { name: 'X', area: 'Kalabagan', address: '12/A Lake Circus Rd', pricePerHour: 2500, lat: 23, lng: 90, formats: ['5-a-side'] };
  assert.ok(!registerTurfBody.safeParse(base).success, 'name too short');
  assert.ok(!registerTurfBody.safeParse({ ...base, name: 'OK', address: '12' }).success, 'address too short');
});

test('registerTurfBody refuses out-of-range coordinates', () => {
  const base = { name: 'OK', area: 'Y', address: '1234', pricePerHour: 1000, formats: ['5-a-side'] };
  assert.ok(!registerTurfBody.safeParse({ ...base, lat: 100, lng: 90 }).success, 'lat out of range');
  assert.ok(!registerTurfBody.safeParse({ ...base, lat: 23, lng: 200 }).success, 'lng out of range');
});

test('turfParam requires a non-empty turf id', () => {
  assert.ok(turfParam.safeParse({ turf: 't-kala' }).success);
  assert.ok(!turfParam.safeParse({ turf: '' }).success);
  assert.ok(!turfParam.safeParse({}).success);
});

test('bookBody takes a turf, night, hour and optional team', () => {
  assert.ok(bookBody.safeParse({ turf: 't-1', night: '2026-11-22', hour: 21 }).success);
  assert.ok(bookBody.safeParse({ turf: 't-1', night: '2026-11-22', hour: 21, team: 'team-1' }).success);
  assert.ok(!bookBody.safeParse({ turf: 't-1', night: 'tonight', hour: 21 }).success, 'bad night format');
  assert.ok(!bookBody.safeParse({ turf: 't-1', night: '2026-11-22', hour: 25 }).success, 'hour out of range');
});

test('paidBody takes a booking and a pay method', () => {
  assert.ok(paidBody.safeParse({ booking: 'b-1', method: 'bKash' }).success);
  assert.ok(!paidBody.safeParse({ booking: 'b-1', method: 'Cash' }).success, 'cashless: no cash');
  assert.ok(!paidBody.safeParse({ booking: 'b-1', method: 'Bitcoin' }).success, 'invalid method');
});

test('assignRefereeBody takes a booking and a referee', () => {
  assert.ok(assignRefereeBody.safeParse({ booking: 'b-1', referee: 'r-1' }).success);
  assert.ok(!assignRefereeBody.safeParse({ booking: 'b-1' }).success);
});

test('arrivedBody takes a booking and a person UUID', () => {
  const uid = '11111111-1111-4111-8111-111111111111';
  assert.ok(arrivedBody.safeParse({ booking: 'b-1', player: uid }).success);
  assert.ok(!arrivedBody.safeParse({ booking: 'b-1', player: 'not-a-uuid' }).success);
});

test('checkInBody takes a booking and coordinates', () => {
  assert.ok(checkInBody.safeParse({ booking: 'b-1', lat: 23.7, lng: 90.3 }).success);
  assert.ok(!checkInBody.safeParse({ booking: 'b-1', lat: 100, lng: 90.3 }).success);
});

test('addRefereeBody takes a turf, name, phone and optional fee', () => {
  assert.ok(addRefereeBody.safeParse({ turf: 't-1', name: 'Karim', phone: '01712345678', fee: 500 }).success);
  assert.ok(addRefereeBody.safeParse({ turf: 't-1', name: 'Karim', phone: '01712345678' }).success);
  assert.ok(!addRefereeBody.safeParse({ turf: 't-1', name: '', phone: '01712345678' }).success, 'empty name');
});

test('addMemberBody requires name, phone, plan, method', () => {
  assert.ok(addMemberBody.safeParse({ turf: 't-1', plan: 'p-1', name: 'Rahim', phone: '01712345678', method: 'bKash' }).success);
  assert.ok(!addMemberBody.safeParse({ turf: 't-1', plan: 'p-1', name: 'Rahim', phone: '01712345678', method: 'Cash' }).success, 'cashless: no cash');
  assert.ok(!addMemberBody.safeParse({ turf: 't-1', plan: 'p-1', name: '', phone: '01712345678', method: 'bKash' }).success, 'empty name');
});

test('slotsQuery takes a night', () => {
  assert.ok(slotsQuery.safeParse({ night: '2026-12-01' }).success);
  assert.ok(!slotsQuery.safeParse({}).success);
  assert.ok(!slotsQuery.safeParse({ night: 'tonight' }).success);
});

test('turfPriceBody takes a turf and a price in taka', () => {
  assert.ok(turfPriceBody.safeParse({ turf: 't-1', pricePerHour: 3000 }).success);
  assert.ok(!turfPriceBody.safeParse({ turf: 't-1', pricePerHour: -100 }).success, 'negative');
  assert.ok(!turfPriceBody.safeParse({ turf: 't-1', pricePerHour: 1.5 }).success, 'fractional');
});

test('declineHoldBody requires a reason of at least 3 characters', () => {
  assert.ok(declineHoldBody.safeParse({ turf: 't-1', booking: 'b-1', reason: 'Closed for repair' }).success);
  assert.ok(!declineHoldBody.safeParse({ turf: 't-1', booking: 'b-1', reason: 'No' }).success, 'too short');
});

test('planPriceBody and joinPlanBody', () => {
  assert.ok(planPriceBody.safeParse({ plan: 'p-1', price: 5000 }).success);
  assert.ok(joinPlanBody.safeParse({ plan: 'p-1', name: 'Rahim' }).success);
  assert.ok(!joinPlanBody.safeParse({ plan: 'p-1', name: '' }).success, 'empty name');
});
