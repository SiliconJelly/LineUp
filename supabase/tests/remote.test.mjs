/**
 * Checks the live Supabase project (staging) the way the app uses it: through
 * the API, as real signed-in people, with row level security deciding.
 *
 * Makes throwaway users and two test turfs, runs the checks, then deletes
 * everything it made, even when a check fails.
 *
 *   SUPABASE_URL=… SUPABASE_PUBLISHABLE_KEY=… SUPABASE_SECRET_KEY=… npm run test:remote
 *
 * Needs the email sign-in provider switched on (the test users sign in with a password).
 */
import { createClient } from '@supabase/supabase-js';
import { createHash, randomUUID } from 'node:crypto';

const url = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !key || !secret) {
  console.error('Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY.');
  process.exit(2);
}

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, secret, opts);
const run = randomUUID().slice(0, 8);

let passed = 0;
let failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? `  (${extra})` : ''}`);
};
const must = (r) => {
  if (r.error) throw new Error(r.error.message);
  return r.data;
};

/* ---------- Throwaway people and turfs ---------- */

const made = { users: [], turfs: [] };
const password = `Lu-${randomUUID()}`;

async function person(label, n) {
  const email = `remote-${run}-${label}@lineup.test`;
  const phone = `8801${String(9e8 + Math.floor(Math.random() * 99_999_999)).slice(0, 9)}`;
  const u = must(await admin.auth.admin.createUser({ email, phone, password, email_confirm: true, phone_confirm: true })).user;
  made.users.push(u.id);
  const client = createClient(url, key, opts);
  must(await client.auth.signInWithPassword({ email, password }));
  must(await client.rpc('claim_username', { username: `rt${run}${label}`.slice(0, 20), referral: null }));
  return { id: u.id, db: client, n };
}

async function turf(label, ownerId) {
  const id = `zz-test-${run}-${label}`;
  must(
    await admin.from('turfs').insert({
      id, name: `Remote test ${label} ${run}`, area: 'Test', address: 'Not a real turf', rate_60: 2000, rate_90: 2800, rate_120: 3600,
      slot_hours: [...Array(24).keys()], lat: 23.75, lng: 90.39, verified_at: new Date().toISOString(),
    }),
  );
  made.turfs.push(id);
  must(await admin.from('turf_staff').insert({ turf_id: id, profile_id: ownerId, role: 'owner' }));
  return id;
}

async function cleanUp() {
  for (const t of made.turfs) {
    await admin.from('bookings').delete().eq('turf_id', t);
    await admin.from('turf_blocks').delete().eq('turf_id', t);
    await admin.from('turf_staff').delete().eq('turf_id', t);
    await admin.from('turfs').delete().eq('id', t);
  }
  if (made.users.length) await admin.from('identity_claims').delete().in('profile_id', made.users);
  for (const u of made.users) await admin.auth.admin.deleteUser(u);
  const left = await admin.from('turfs').select('id').like('id', `zz-test-${run}-%`);
  console.log(`Cleaned up ${made.users.length} users and ${made.turfs.length} turfs${left.data?.length ? `, but ${left.data.length} turfs are left` : ''}.`);
}

/* ---------- The checks ---------- */

// Tomorrow evening in Dhaka, so nothing has started.
const tomorrow = new Date(Date.now() + 6 * 3600_000 + 86400_000).toISOString().slice(0, 10);

try {
  const [a, b, ownerA, ownerB] = [await person('a', 1), await person('b', 2), await person('oa', 3), await person('ob', 4)];
  const turfA = await turf('a', ownerA.id);
  const turfB = await turf('b', ownerB.id);

  // Two people race for one slot: exactly one gets it.
  const hold = (who) => who.db.rpc('hold_slot', { t: turfA, n: tomorrow, h: 20, minutes: 60, per_side: 5, kind: 'squad', team: null });
  const [ra, rb] = await Promise.all([hold(a), hold(b)]);
  const winners = [ra, rb].filter((r) => !r.error);
  ok('two accounts racing for one slot: exactly one wins', winners.length === 1, [ra.error?.message, rb.error?.message].filter(Boolean).join(' / '));
  const [winner, loser] = ra.error ? [b, a] : [a, b];
  const booking = winners[0].data[0];

  // Someone else's booking can't be read or changed.
  ok('another player can’t read your booking', (await loser.db.from('bookings').select('id').eq('id', booking.booking_id)).data?.length === 0);
  ok('or who is in it', (await loser.db.from('booking_players').select('profile_id').eq('booking_id', booking.booking_id)).data?.length === 0);
  const edit = await loser.db.from('bookings').update({ label: 'Mine now' }).eq('id', booking.booking_id).select('id');
  ok('or change it', !!edit.error || edit.data?.length === 0, edit.error?.message);
  const cancelIt = await loser.db.rpc('cancel_booking', { b: booking.booking_id });
  ok('or cancel it', !!cancelIt.error, cancelIt.error?.message);
  const direct = await loser.db.from('bookings').insert({ turf_id: turfA, night: tomorrow, hour: 21, price: 1, label: 'x' });
  ok('nobody writes a booking directly', !!direct.error, direct.error?.message);

  // A turf's owner sees its bookings; another turf's owner sees nothing of them.
  ok('the turf’s owner sees the booking', (await ownerA.db.from('bookings').select('id').eq('id', booking.booking_id)).data?.length === 1);
  ok('another turf’s owner sees nothing of it', (await ownerB.db.from('bookings').select('id').eq('turf_id', turfA)).data?.length === 0);
  const block = await ownerB.db.from('turf_blocks').insert({ turf_id: turfA, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 3600_000).toISOString(), title: 'x' });
  ok('or blocks time at it', !!block.error, block.error?.message);
  ok('or reads its calendar', (await ownerB.db.from('turf_blocks').select('id').eq('turf_id', turfA)).data?.length === 0);
  const stranger = await ownerA.db.from('turf_blocks').insert({ turf_id: turfB, starts_at: new Date().toISOString(), ends_at: new Date(Date.now() + 3600_000).toISOString(), title: 'x' });
  ok('and the owner of turf A can’t block time at turf B', !!stranger.error, stranger.error?.message);

  // Invite links: forged, used twice, revoked, expired.
  const n2 = await winner.db.rpc('hold_slot', { t: turfA, n: tomorrow, h: 22, minutes: 60, per_side: 5, kind: 'squad', team: null });
  const g = must(n2)[0];
  const forged = await loser.db.rpc('join_booking', { code: '0123456789ab' });
  ok('a forged invite is rejected', !!forged.error, forged.error?.message);
  const j1 = await loser.db.rpc('join_booking', { code: g.invite_code });
  const j2 = await loser.db.rpc('join_booking', { code: g.invite_code });
  const spots = must(await admin.from('booking_players').select('profile_id').eq('booking_id', g.booking_id).eq('profile_id', loser.id));
  ok('accepting an invite twice gives one spot', !j1.error && !j2.error && spots.length === 1, j1.error?.message ?? j2.error?.message);
  const stored = must(await admin.from('booking_invites').select('token_hash, expires_at').eq('booking_id', g.booking_id));
  ok('the link is stored only as a digest, with an expiry', stored.length >= 1 && stored.every((i) => /^[0-9a-f]{64}$/.test(i.token_hash) && i.token_hash !== g.invite_code && i.expires_at));
  const fresh = must(await winner.db.rpc('share_invite', { b: g.booking_id }));
  const digest = createHash('sha256').update(fresh.trim().toLowerCase()).digest('hex');
  must(await admin.from('booking_invites').update({ expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('token_hash', digest));
  const expired = await ownerB.db.rpc('join_booking', { code: fresh });
  ok('an expired invite is rejected', !!expired.error, expired.error?.message);
  must(await winner.db.rpc('revoke_invites', { b: g.booking_id }));
  const revoked = await ownerB.db.rpc('join_booking', { code: g.invite_code });
  ok('a revoked invite is rejected', !!revoked.error, revoked.error?.message);

  // Booking without money, and cancelling it frees the slot.
  const demoOn = must(await winner.db.rpc('demo_reservations_on'));
  if (demoOn) {
    must(await winner.db.rpc('confirm_demo', { b: booking.booking_id }));
    const row = must(await winner.db.from('bookings').select('status, demo, paid').eq('id', booking.booking_id))[0];
    ok('a demo reservation is booked with no payment', row.status === 'confirmed' && row.demo && !row.paid, JSON.stringify(row));
    must(await winner.db.rpc('cancel_booking', { b: booking.booking_id }));
    const again = await loser.db.rpc('hold_slot', { t: turfA, n: tomorrow, h: 20, minutes: 60, per_side: 5, kind: 'squad', team: null });
    ok('cancelling it frees the slot for someone else', !again.error, again.error?.message);
  } else {
    console.log('- demo reservations are switched off on this project; skipped');
  }
} catch (e) {
  failed++;
  console.error(`✗ crashed: ${e.message}`);
} finally {
  await cleanUp();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
