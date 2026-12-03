/**
 * Turfs: listing and claiming a turf, its prices and plans, tonight's slots,
 * bookings and what happens at the turf (paid, arrived, checked in), its
 * referees and its members. Every call runs as the caller: RLS and the SQL
 * functions (book_slot, claim_turf, record_cash_payment…) decide who may do
 * what, and their messages go back as-is.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { z } from 'zod';
import { done, rpc } from '../../lib/http.js';
import { HttpError } from '../../middleware/error.js';
import type { addMemberBody, addRefereeBody, bookBody, registerTurfBody } from './turfs.schema.js';

/* ---------- The turf ---------- */

/** Lists a new turf with the caller as its owner. It goes live once LineUp verifies it. */
export async function register(db: SupabaseClient, t: z.infer<typeof registerTurfBody>) {
  const id = await rpc<string>(db, 'register_turf', {
    name: t.name,
    area: t.area,
    address: t.address,
    price: t.pricePerHour,
    hours: t.hours ?? [18, 19, 20, 21, 22, 23],
    lat: t.lat,
    lng: t.lng,
    formats: t.formats,
    rooftop: t.rooftop,
    photo_url: t.photoUrl ?? null,
  });
  return { id };
}

/** Staff set the turf's photo after uploading it. */
export async function setPhoto(db: SupabaseClient, turf: string, photoUrl: string) {
  const r = await db.from('turfs').update({ photo_url: photoUrl }).eq('id', turf).select('id');
  done(r);
  if (!r.data?.length) throw new HttpError(403, "You don't have access to that.");
}

/** Claims a listed turf: approved straight away if the caller's number is the turf's, otherwise checked by LineUp. */
export async function claim(db: SupabaseClient, turf: string) {
  return { status: await rpc<string>(db, 'claim_turf', { t: turf }) };
}

/** Staff only (RLS): the update matches nothing for anyone else, which we report. */
export async function setPrice(db: SupabaseClient, turf: string, price: number) {
  const r = await db.from('turfs').update({ price_per_hour: price }).eq('id', turf).select('id');
  done(r);
  if (!r.data?.length) throw new HttpError(403, "You don't have access to that.");
}

export async function setPlanPrice(db: SupabaseClient, plan: string, price: number) {
  const r = await db.from('plans').update({ price }).eq('id', plan).select('id');
  done(r);
  if (!r.data?.length) throw new HttpError(403, "You don't have access to that.");
}

/** A player joins a turf's plan; they pay for it next (POST /api/payments/…, purpose "membership"). */
export async function joinPlan(db: SupabaseClient, plan: string, name: string) {
  return { id: await rpc<string>(db, 'join_turf', { plan, name }) };
}

/** Free and taken hours at every turf on a night. Other people's bookings stay private. */
export function slots(db: SupabaseClient, night: string) {
  return rpc<unknown[]>(db, 'turf_nights', { n: night });
}

/* ---------- Bookings ---------- */

export async function book(db: SupabaseClient, b: z.infer<typeof bookBody>) {
  return { id: await rpc<string>(db, 'book_slot', { t: b.turf, n: b.night, h: b.hour, team: b.team ?? null }) };
}

/** Staff decline a shared slot's hold, as an exception: everyone is refunded the way they paid. */
export async function declineHold(db: SupabaseClient, booking: string, reason: string) {
  await rpc(db, 'decline_hold', { b: booking, reason });
}

export async function markPaid(db: SupabaseClient, booking: string, method: string) {
  await rpc(db, 'mark_booking_paid', { b: booking, method });
}

export async function assignReferee(db: SupabaseClient, booking: string, referee: string) {
  await rpc(db, 'assign_referee', { b: booking, r: referee });
}

/** Staff mark someone as arrived (a walk-in, or a player without the app). */
export async function markArrived(db: SupabaseClient, booking: string, player: string) {
  await rpc(db, 'mark_arrived', { b: booking, p: player });
}

/** A player checks themselves in; the function checks they're at the turf. */
export async function checkIn(db: SupabaseClient, booking: string, lat: number, lng: number) {
  await rpc(db, 'check_in', { b: booking, lat, lng });
}

/* ---------- Referees ---------- */

export async function addReferee(db: SupabaseClient, r: z.infer<typeof addRefereeBody>) {
  return { id: await rpc<string>(db, 'add_referee', { t: r.turf, name: r.name, phone: r.phone, fee: r.fee }) };
}

export async function removeReferee(db: SupabaseClient, turf: string, referee: string) {
  await rpc(db, 'remove_referee', { r: referee, t: turf });
}

/* ---------- Members ---------- */

/**
 * Staff sign up a member at the desk and take the first payment. The member
 * row is written under RLS (staff only); the payment by the tested
 * record_cash_payment(). If the payment fails, the member stays, unpaid, as
 * it did when the app made these two calls itself.
 */
export async function addMember(db: SupabaseClient, m: z.infer<typeof addMemberBody>) {
  const r = await db
    .from('memberships')
    .insert({ turf_id: m.turf, plan_id: m.plan, name: m.name, phone: m.phone, profile_id: m.player ?? null })
    .select('id')
    .single();
  done(r);
  const id = (r.data as { id: string }).id;
  await rpc(db, 'record_cash_payment', { m: id, method: m.method });
  return { id };
}

export async function recordPayment(db: SupabaseClient, member: string, method: string) {
  await rpc(db, 'record_cash_payment', { m: member, method });
}
