/**
 * End-to-end smoke test of the app's live paths against a real Supabase
 * project (by default the one in backend/.env), through this backend's own
 * HTTP API, exactly as the app calls it.
 *
 *   npm run smoke:hosted -- --yes
 *
 * It makes throwaway accounts (smoke-*@lineup.test), a test turf, bookings,
 * a lobby, a chat and a game, top-ups, and two throwaway drinks machines
 * (vm-smoke-*, with random keys, never the public dev keys), checks each
 * step and the realtime signal, then deletes everything it made, also on
 * failure. Bangla QR payments settle through signed acquirer notifications
 * (with a secret made up for this run); SSLCommerz and bKash run in their
 * test mode (no credentials here); some settle through the development switch
 * (LINEUP_DEV_SETTLE, on for this in-process server only). It needs SUPABASE_SECRET_KEY
 * (to make and remove the accounts, and to verify the test turf, which is
 * LineUp's job). Nothing else runs as the server: every app call goes through
 * the API as the signed-in test user, so RLS and the SQL functions apply.
 */
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { existsSync } from 'node:fs';

if (existsSync(new URL('../.env', import.meta.url))) process.loadEnvFile(new URL('../.env', import.meta.url));
if (!process.argv.includes('--yes')) {
  console.error('This writes test data to the Supabase project in backend/.env, then removes it. Run with --yes.');
  process.exit(2);
}
const URL_ = process.env.SUPABASE_URL;
const PUB = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET = process.env.SUPABASE_SECRET_KEY;
if (!URL_ || !PUB || !SECRET) {
  console.error('Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY in backend/.env.');
  process.exit(2);
}
console.log(`Smoke test against ${new URL(URL_).host}\n`);

// This in-process server may pretend payments were confirmed; never production.
process.env.LINEUP_DEV_SETTLE = '1';
if (process.env.NODE_ENV === 'production') process.env.NODE_ENV = 'development';
delete process.env.SSLCOMMERZ_STORE_ID;
delete process.env.BKASH_APP_KEY;
// A script can't solve the sign-in captcha; this server skips it.
delete process.env.TURNSTILE_SECRET_KEY;
const QR_SECRET = randomBytes(24).toString('hex');
process.env.BANGLA_QR_WEBHOOK_SECRET = QR_SECRET;
// The scheduler's secret, made up for this run, so the jobs can be run through /api/jobs.
const CRON = randomBytes(24).toString('hex');
process.env.CRON_SECRET = CRON;
// Only failures from the in-process server; this script prints its own results.
process.env.LOG_LEVEL ??= 'error';
const { createApp } = await import('../src/app.ts');
const P = await import('../src/lib/iot/protocol.ts');
const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

// The server and the database go out together: this needs migrations 009 (payment gateways), 010 (hot paths) and 011 (jobs).
for (const [file, probe] of [
  ['20261122000009_payment_gateways.sql', () => admin.from('payments').select('gateway_ref').limit(1)],
  ['20261122000010_hot_paths.sql', () => admin.rpc('visible_booking_ids', { since: '2026-01-01' })],
  ['20261123000011_jobs.sql', () => admin.from('jobs').select('name').limit(1)],
  ['20261123000012_shared_slots.sql', () => admin.from('booking_shares').select('id').limit(1)],
]) {
  const behind = await probe();
  if (behind.error) {
    console.error(`The hosted database is behind this server: apply backend/supabase/migrations/${file} first.\n  (${behind.error.message})`);
    server.close();
    process.exit(2);
  }
}

let passed = 0;
let failed = 0;
function ok(name, cond, detail) {
  if (cond) {
    passed++;
    console.log(`✓ ${name}`);
  } else {
    failed++;
    console.log(`✗ ${name}${detail === undefined ? '' : `\n    ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
  }
}

/** Calls the API as a user; returns { status, body } and never throws on a 4xx. */
async function call(token, method, path, body, query) {
  const qs = query ? `?${new URLSearchParams(query)}` : '';
  const hasBody = method !== 'GET' && method !== 'DELETE';
  const res = await fetch(`${BASE}${path}${qs}`, {
    method,
    headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: hasBody ? JSON.stringify(body ?? {}) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

/** A night as the app's nightKey() gives it, some days from now. */
function night(days = 0) {
  const d = new Date(Date.now() + days * 86400_000);
  if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const TOMORROW = night(1);

const PASSWORD = 'smoke-Test-2026!';
const REF_PHONE = '8801799000401';
const PEOPLE = {
  p1: { email: 'smoke-player1@lineup.test', role: 'player', name: 'Smoke Player One' },
  p2: { email: 'smoke-player2@lineup.test', role: 'player', name: 'Smoke Player Two' },
  owner: { email: 'smoke-owner@lineup.test', role: 'owner', name: 'Smoke Owner' },
  ref: { email: 'smoke-referee@lineup.test', role: 'referee', name: 'Smoke Referee', phone: REF_PHONE },
};
const made = { turf: null, chats: new Set(), storage: [], kyc: [], machines: [] };
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

/* ---------- Clean up (before, in case a run died, and after) ---------- */

async function cleanUp() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const ids = (data?.users ?? []).filter((u) => u.email?.startsWith('smoke-') && u.email.endsWith('@lineup.test')).map((u) => u.id);
  const turfs = new Set(made.turf ? [made.turf] : []);
  if (ids.length) {
    const { data: staff } = await admin.from('turf_staff').select('turf_id').in('profile_id', ids);
    for (const s of staff ?? []) turfs.add(s.turf_id);
    const { data: cm } = await admin.from('chat_members').select('chat_id').in('profile_id', ids);
    for (const c of cm ?? []) made.chats.add(c.chat_id);
    await admin.from('reports').delete().in('reporter_id', ids);
    await admin.from('payments').delete().in('profile_id', ids);
  }
  for (const t of turfs) {
    // Orders hold on to their turf, so they go first, then the shelf and machines.
    await admin.from('shop_orders').delete().eq('turf_id', t);
    await admin.from('turf_items').delete().eq('turf_id', t);
    await admin.from('vending_machines').delete().eq('turf_id', t);
    const { data: g } = await admin.from('games').select('id').eq('turf_id', t);
    if (g?.length) await admin.from('games').delete().in('id', g.map((x) => x.id));
    await admin.from('payments').delete().eq('turf_id', t);
    await admin.from('lobbies').delete().eq('turf_id', t);
    await admin.from('bookings').delete().eq('turf_id', t);
    await admin.from('memberships').delete().eq('turf_id', t);
    await admin.from('plans').delete().eq('turf_id', t);
    const { data: rt } = await admin.from('referee_turfs').select('referee_id').eq('turf_id', t);
    await admin.from('referee_turfs').delete().eq('turf_id', t);
    if (rt?.length) await admin.from('referees').delete().in('id', rt.map((x) => x.referee_id));
    const del = await admin.from('turfs').delete().eq('id', t);
    if (del.error) console.log(`  (couldn't remove test turf ${t}: ${del.error.message})`);
  }
  await admin.from('referees').delete().eq('phone', `+${REF_PHONE}`);
  await admin.from('vending_machines').delete().like('id', 'vm-smoke-%');
  if (made.chats.size) await admin.from('chats').delete().in('id', [...made.chats]);
  if (made.storage.length) await admin.storage.from('avatars').remove(made.storage);
  if (made.kyc.length) await admin.storage.from('kyc').remove(made.kyc);
  for (const id of ids) {
    const r = await admin.auth.admin.deleteUser(id);
    if (r.error) console.log(`  (couldn't remove test user ${id}: ${r.error.message})`);
  }
}

const tokens = {};
const refresh = {};
const uids = {};

try {
  await cleanUp();

  /* ---------- Accounts, through /api/auth ---------- */

  for (const [k, p] of Object.entries(PEOPLE)) {
    const r = await admin.auth.admin.createUser({ email: p.email, password: PASSWORD, email_confirm: true, ...(p.phone ? { phone: p.phone, phone_confirm: true } : {}) });
    if (r.error) throw new Error(`Couldn't make ${p.email}: ${r.error.message}`);
    uids[k] = r.data.user.id;
    const s = await call(null, 'POST', '/api/auth/email/signin', { email: p.email, password: PASSWORD });
    tokens[k] = s.body.session?.access_token;
    refresh[k] = s.body.session?.refresh_token;
    ok(`${k} signs in through /api/auth`, s.status === 200 && !!tokens[k], s.body);
  }
  const { p1, p2, owner, ref } = tokens;

  for (const k of ['p1', 'p2', 'owner']) {
    const p = PEOPLE[k];
    const body = p.role === 'player' ? { role: 'player', name: p.name, area: 'Mirpur', position: 'MID', availability: ['Fri'] } : { role: p.role, name: p.name };
    const r = await call(tokens[k], 'POST', '/api/auth/onboarding', body);
    ok(`${k} onboards as ${p.role}`, r.status === 200, r.body);
  }

  /* ---------- Read model ---------- */

  const s0 = await call(p1, 'GET', '/api/world/session');
  ok('session: a player has a profile and no turf', s0.status === 200 && s0.body.profile?.role === 'player' && s0.body.turfId === null, s0.body);
  const unsigned = await call(null, 'GET', '/api/world', undefined, { night: TOMORROW });
  ok('world: refused without a sign-in', unsigned.status === 401, unsigned.body);
  const w0 = await call(p1, 'GET', '/api/world', undefined, { night: TOMORROW });
  const keys = ['turfs', 'slots', 'plans', 'referees', 'bookings', 'lobbies', 'games', 'events', 'profiles', 'stats', 'ledger', 'messages', 'orders', 'machines'];
  ok('world: one call returns every section', w0.status === 200 && keys.every((k) => Array.isArray(w0.body[k])), w0.status === 200 ? keys.filter((k) => !Array.isArray(w0.body[k])) : w0.body);
  ok('world: the demo turfs are there', (w0.body.turfs?.length ?? 0) >= 1, w0.body.turfs?.length);
  ok('world: the caller is among the profiles', !!w0.body.profiles?.find((p) => p.id === uids.p1));
  ok('world: a player sees no one else’s ledger or KYC', (w0.body.ledger ?? []).length === 0 && (w0.body.kyc ?? []).length === 0, { ledger: w0.body.ledger?.length, kyc: w0.body.kyc?.length });
  const badNight = await call(p1, 'GET', '/api/world', undefined, { night: 'tonight' });
  ok('world: a bad night is a readable 400', badNight.status === 400 && badNight.body.error === 'Pick a night.', badNight.body);

  /* ---------- Turfs: the owner lists one; LineUp verifies it ---------- */

  const reg = await call(owner, 'POST', '/api/turfs', { name: 'Smoke Test Turf', area: 'Mirpur', address: 'Road 1, Mirpur 10', pricePerHour: 2000, lat: 23.8069, lng: 90.3687, formats: ['5-a-side'] });
  made.turf = reg.body.id;
  ok('turfs: an owner lists a turf', reg.status === 200 && typeof reg.body.id === 'string', reg.body);
  const turf = made.turf;
  const s1 = await call(owner, 'GET', '/api/world/session');
  ok('session: the owner now runs that turf', s1.body.profile?.role === 'owner' && s1.body.turfId === turf, s1.body);
  const early = await call(p1, 'POST', `/api/turfs/${turf}/bookings`, { night: TOMORROW, hour: 21 });
  ok('turfs: an unverified turf takes no bookings (readable)', early.status === 400 && /isn.t taking bookings/.test(early.body.error), early.body);
  await admin.from('turfs').update({ verified_at: new Date().toISOString() }).eq('id', turf);
  const plan = await admin.from('plans').insert({ turf_id: turf, name: 'Smoke monthly', kind: 'monthly', price: 3000, games: null, blurb: 'Test plan' }).select('id').single();
  if (plan.error) console.log(`  (couldn't add a test plan: ${plan.error.message})`);

  const price = await call(owner, 'PATCH', `/api/turfs/${turf}`, { pricePerHour: 2200 });
  ok('turfs: the owner changes the price', price.status === 200, price.body);
  const notMine = await call(p1, 'PATCH', `/api/turfs/${turf}`, { pricePerHour: 1 });
  ok('turfs: a player can’t change it', notMine.status === 403, notMine.body);

  const addRef = await call(owner, 'POST', `/api/turfs/${turf}/referees`, { name: 'Smoke Referee', phone: `+${REF_PHONE}`, fee: 500 });
  ok('turfs: the owner adds a referee by number', addRef.status === 200, addRef.body);
  // The referee signs up after the turf added their number: onboarding links them.
  const onRef = await call(ref, 'POST', '/api/auth/onboarding', { role: 'referee', name: PEOPLE.ref.name });
  ok('ref onboards as referee', onRef.status === 200, onRef.body);
  const sRef = await call(ref, 'GET', '/api/world/session');
  const refereeId = sRef.body.refereeId;
  ok('session: the referee is linked to the turf’s record', typeof refereeId === 'string', sRef.body);

  /* ---------- Booking ---------- */

  const book = await call(p1, 'POST', `/api/turfs/${turf}/bookings`, { night: TOMORROW, hour: 21 });
  const booking = book.body.id;
  ok('turfs: a player books tomorrow at 21:00', book.status === 200 && typeof booking === 'string', book.body);
  const again = await call(p2, 'POST', `/api/turfs/${turf}/bookings`, { night: TOMORROW, hour: 21 });
  ok('turfs: the same hour can’t be booked twice (readable)', again.status >= 400 && again.status < 500 && typeof again.body.error === 'string', again.body);
  const slots = await call(p2, 'GET', '/api/turfs/slots', undefined, { night: TOMORROW });
  const slot = (Array.isArray(slots.body) ? slots.body : []).find((x) => x.turf_id === turf && x.hour === 21);
  ok('turfs: slots show the hour as taken to others', slot?.taken === true, slot);
  const cash = await call(owner, 'POST', `/api/turfs/bookings/${booking}/paid`, { method: 'Cash' });
  ok('turfs: cash is refused, LineUp is cashless (readable)', cash.status === 400 && /cashless/.test(cash.body.error ?? ''), cash.body);
  // The player pays the whole slot in the app: the test checkout, as SSLCommerz would confirm it.
  const bInit = await call(p1, 'POST', '/api/payments/initiate', { purpose: 'Booking', order: { purpose: 'booking', ref: booking } });
  ok('payments: the booker starts the slot’s checkout, priced by the server', bInit.status === 200 && bInit.body.mode === 'test' && bInit.body.amount > 0, bInit.body);
  const bPaid = await call(p1, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: bInit.body.merchantTransactionId, test: '1' });
  const bRow = (await admin.from('bookings').select('paid, paid_method').eq('id', booking).single()).data;
  ok('payments: and the booking is paid in the app, not in cash', bPaid.body.status === 'paid' && bRow?.paid === true && bRow.paid_method !== 'Cash', { v: bPaid.body, bRow });
  const assign = await call(owner, 'POST', `/api/turfs/bookings/${booking}/referee`, { referee: refereeId });
  ok('turfs: the owner puts the referee on it', assign.status === 200, assign.body);
  const cin = await call(p1, 'POST', `/api/turfs/bookings/${booking}/checkin`, { lat: 23.7, lng: 90.4 });
  ok('turfs: checking in from far away is refused (readable)', cin.status === 400 && typeof cin.body.error === 'string', cin.body);
  const w1 = await call(p1, 'GET', '/api/world', undefined, { night: TOMORROW });
  ok('world: the booking shows up for the player', !!w1.body.bookings?.find((b) => b.id === booking), w1.body.bookings?.length);
  const wo = await call(owner, 'GET', '/api/world', undefined, { night: TOMORROW, turf });
  ok('world: the owner sees it too, and their referee’s number', !!wo.body.bookings?.find((b) => b.id === booking) && !!wo.body.turfReferees?.find((r) => r.id === refereeId), {
    bookings: wo.body.bookings?.length,
    turfReferees: wo.body.turfReferees,
  });

  /* ---------- Members ---------- */

  if (plan.data) {
    const mem = await call(owner, 'POST', `/api/turfs/${turf}/members`, { plan: plan.data.id, name: 'Walk-in Member', phone: '+8801799000402', method: 'bKash' });
    ok('turfs: the owner signs up a member paying by bKash', mem.status === 200 && typeof mem.body.id === 'string', mem.body);
    const memP = await call(p1, 'POST', `/api/turfs/${turf}/members`, { plan: plan.data.id, name: 'Sneaky', phone: '+8801799000403', method: 'bKash' });
    ok('turfs: a player can’t', memP.status === 403, memP.body);
  }

  /* ---------- Owner verification (KYC): private ID photos, then the details ---------- */

  const docs = {};
  for (const kind of ['nid_front', 'nid_back', 'selfie']) {
    const u = await call(owner, 'POST', '/api/identity/uploads', { bucket: 'kyc', kind });
    if (u.body.path) made.kyc.push(u.body.path);
    const put = u.body.uploadUrl ? await fetch(u.body.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: JPEG }) : null;
    ok(`identity: the owner uploads their ${kind} privately`, u.status === 200 && u.body.publicUrl === null && put?.ok, { status: u.status, error: u.body.error, put: put?.status });
    docs[kind] = u.body.path;
  }
  const kycBody = { turf, legalName: 'Smoke Owner', nid: '1234567890', docs, payoutMethod: 'bKash', payoutAccount: '01799000401', payoutName: 'Smoke Owner' };
  const kyc = await call(owner, 'POST', '/api/identity/kyc', kycBody);
  ok('identity: the owner sends their verification', kyc.status === 200 && typeof kyc.body.id === 'string', kyc.body);
  const kycP = await call(p1, 'POST', '/api/identity/kyc', { ...kycBody, docs: { nid_front: `${uids.p1}/a.jpg`, nid_back: `${uids.p1}/b.jpg`, selfie: `${uids.p1}/c.jpg` } });
  ok('identity: a stranger is told, in the function’s own words', kycP.status === 403 && kycP.body.error === 'List or claim the turf first', kycP.body);
  const wk = await call(owner, 'GET', '/api/world', undefined, { night: TOMORROW, turf });
  ok('world: the owner sees their verification as submitted', wk.body.kyc?.find((k) => k.turf_id === turf)?.status === 'submitted', wk.body.kyc);
  ok('world: and a player still sees no KYC', ((await call(p1, 'GET', '/api/world', undefined, { night: TOMORROW })).body.kyc ?? []).length === 0);

  /* ---------- Matchmaking: lobby, connections, chat, realtime ---------- */

  const lobby = await call(p2, 'POST', '/api/matchmaking/lobbies', { turf, night: TOMORROW, hour: 22, format: '5-a-side', size: 10, needed: 9, note: 'Smoke test' });
  ok('matchmaking: a player hosts an open game', lobby.status === 200 && typeof lobby.body.id === 'string', lobby.body);
  const join = await call(p1, 'POST', `/api/matchmaking/lobbies/${lobby.body.id}/join`);
  ok('matchmaking: another joins it', join.status === 200 && typeof join.body.status === 'string', join.body);
  const wl = await call(p2, 'GET', '/api/world', undefined, { night: TOMORROW });
  const lp = (wl.body.lobbyPlayers ?? []).filter((x) => x.lobby_id === lobby.body.id);
  ok('world: the host sees both players in the lobby', lp.length >= 2, lp);

  const conn = await call(p1, 'POST', '/api/matchmaking/connections', { player: uids.p2 });
  ok('matchmaking: p1 asks to connect', conn.status === 200, conn.body);
  const acc = await call(p2, 'POST', '/api/matchmaking/connections/accept', { player: uids.p1 });
  ok('matchmaking: p2 accepts', acc.status === 200, acc.body);
  const dm = await call(p1, 'POST', '/api/matchmaking/chats/dm', { player: uids.p2 });
  ok('matchmaking: p1 opens a chat with p2', dm.status === 200 && typeof dm.body.id === 'string', dm.body);
  if (dm.body.id) made.chats.add(dm.body.id);

  // p2 listens on the live channel the way the app does: supabase-js holding their session.
  const live = createClient(URL_, PUB, { auth: { persistSession: false, autoRefreshToken: false } });
  await live.auth.setSession({ access_token: p2, refresh_token: refresh.p2 });
  // And the server, past RLS: if only this one hears it, the table is published but RLS hides it from p2.
  let serverHeard = null;
  const probe = admin.channel('smoke-probe').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => {
    if (p.new?.chat_id === dm.body.id) serverHeard = p.new;
  });
  await new Promise((resolve) => {
    probe.subscribe((status) => (status === 'SUBSCRIBED' ? resolve(true) : null));
    setTimeout(() => resolve(false), 10_000);
  });
  let heard = null;
  const channel = live.channel('smoke-live').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => {
    if (p.new?.chat_id === dm.body.id) heard = p.new;
  });
  const subscribed = await new Promise((resolve) => {
    channel.subscribe((status) => (status === 'SUBSCRIBED' ? resolve(true) : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' ? resolve(false) : null));
    setTimeout(() => resolve(false), 10_000);
  });
  ok('realtime: p2 subscribes to the live channel', subscribed);

  const msg = await call(p1, 'POST', `/api/matchmaking/chats/${dm.body.id}/messages`, { body: 'See you at 9' });
  ok('matchmaking: p1 sends a message', msg.status === 200 && typeof msg.body.id === 'string', msg.body);
  for (let i = 0; i < 40 && !heard; i++) await new Promise((r) => setTimeout(r, 250));
  ok('realtime: p2 hears the message live', heard?.body === 'See you at 9', { heard, serverHeard: !!serverHeard });
  await live.removeChannel(channel);
  await admin.removeChannel(probe);
  const outsider = await call(owner, 'POST', `/api/matchmaking/chats/${dm.body.id}/messages`, { body: 'hi' });
  ok('matchmaking: someone outside the chat can’t post in it', outsider.status === 403 || outsider.status === 400, outsider.body);
  const w2 = await call(p2, 'GET', '/api/world', undefined, { night: TOMORROW });
  ok('world: p2 has the chat, the message and the connection', !!w2.body.messages?.find((m) => m.id === msg.body.id) && !!w2.body.connections?.find((c) => c.status === 'accepted'), {
    messages: w2.body.messages?.length,
    connections: w2.body.connections,
  });
  const read = await call(p2, 'POST', `/api/matchmaking/chats/${dm.body.id}/read`);
  ok('matchmaking: p2 marks it read', read.status === 200, read.body);

  /* ---------- Games: the referee's console ---------- */

  const game = `smoke-${Date.now()}`;
  const fields = (over = {}) => ({
    mode: { kind: 'timed', halves: 2, halfMin: 25 },
    side_a: [uids.p1],
    side_b: [uids.p2],
    teams: null,
    status: 'live',
    period: 1,
    banked_ms: 0,
    running_since: new Date().toISOString(),
    best_id: null,
    ended_at: null,
    ...over,
  });
  const ev = (id, type, extra = {}) => ({ id: `${game}:${id}`, type, side: null, player_id: null, assist_id: null, victim_id: null, in_id: null, detail: null, period: 1, clock_ms: 0, ...extra });
  const create = { booking_id: booking, fixture_id: null, format: '5-a-side', started_at: new Date().toISOString() };

  const g1 = await call(ref, 'POST', `/api/games/${game}/sync`, { first: true, create, fields: fields(), add: [ev('e1', 'kickoff'), ev('e2', 'goal', { side: 'A', player_id: uids.p1, clock_ms: 61000 })] });
  ok('games: the referee starts the game with two events', g1.status === 200, g1.body);
  const g2 = await call(ref, 'POST', `/api/games/${game}/sync`, { first: false, fields: fields({ banked_ms: 120000 }), add: [ev('e3', 'goal', { side: 'B', player_id: uids.p2, clock_ms: 90000 })] });
  ok('games: a later upload adds an event', g2.status === 200, g2.body);
  const g3 = await call(ref, 'POST', `/api/games/${game}/sync`, { first: false, fields: fields(), add: [ev('e3', 'goal', { side: 'B', player_id: uids.p2, clock_ms: 90000 })] });
  ok('games: a retried upload is harmless', g3.status === 200, g3.body);
  // The app restarts and the referee undid the second goal meanwhile: the first upload lines the server up with the phone.
  const g4 = await call(ref, 'POST', `/api/games/${game}/sync`, { first: true, create, fields: fields(), add: [ev('e1', 'kickoff'), ev('e2', 'goal', { side: 'A', player_id: uids.p1, clock_ms: 61000 })] });
  ok('games: after a restart, the server matches the phone', g4.status === 200, g4.body);
  const got = await call(p1, 'GET', `/api/games/${game}`);
  const ids = (got.body.events ?? []).map((e) => e.id).sort();
  ok('games: a player in it reads the game and its timeline', got.status === 200 && JSON.stringify(ids) === JSON.stringify([`${game}:e1`, `${game}:e2`]), { status: got.status, ids, error: got.body.error });
  ok('games: the score is kept by the database', got.body.game?.score_a === undefined || got.body.game?.score_a === 1, got.body.game);
  const hijack = await call(p2, 'POST', `/api/games/${game}/sync`, { first: false, fields: fields({ status: 'finished' }) });
  ok('games: a player can’t rewrite the referee’s game', hijack.status === 403 || hijack.status === 400, hijack.body);
  const done = await call(ref, 'POST', `/api/games/${game}/sync`, { first: false, fields: fields({ status: 'finished', period: 2, running_since: null, ended_at: new Date().toISOString() }) });
  ok('games: the referee ends it', done.status === 200, done.body);
  const sub = await call(ref, 'POST', `/api/games/${game}/submit`);
  ok('games: the referee submits the result', sub.status === 200, sub.body);
  const conf = await call(p1, 'POST', `/api/games/${game}/confirm`, { verdict: 'confirm' });
  ok('games: a captain signs it off (or is told why not)', conf.status === 200 || (conf.status === 400 && typeof conf.body.error === 'string'), conf.body);

  /* ---------- Wallet ---------- */

  const top = await call(p1, 'POST', '/api/wallet/topups/qr', { amount: 500 });
  ok('wallet: a Bangla QR top-up starts as pending', top.status === 200 && typeof top.body.txn === 'string', top.body);
  const st = await call(p1, 'GET', `/api/wallet/payments/${top.body.id}`);
  ok('wallet: its status reads pending', st.body.status === 'pending', st.body);
  const peek = await call(p2, 'GET', `/api/wallet/payments/${top.body.id}`);
  ok('wallet: someone else can’t see it', peek.status === 404, peek.body);
  const tooSmall = await call(p1, 'POST', '/api/wallet/topups/qr', { amount: 20 });
  ok('wallet: the SQL’s own limit comes back as-is', tooSmall.status === 400 && /৳50/.test(tooSmall.body.error ?? ''), tooSmall.body);
  const broke = await call(p1, 'POST', '/api/wallet/pay', { purpose: 'booking', ref: booking });
  ok('wallet: paying with no points is refused (readable)', broke.status === 400 && typeof broke.body.error === 'string', broke.body);

  /* ---------- Money: a top-up settles once, however often it's confirmed ---------- */

  const ledger = async (uid) => (await admin.from('wallet_ledger').select('amount, kind, title, payment_id').eq('profile_id', uid)).data ?? [];
  const balance = async (uid) => (await ledger(uid)).reduce((a, r) => a + r.amount, 0);
  const rowsFor = async (paymentId) => (await admin.from('wallet_ledger').select('id').eq('payment_id', paymentId)).data?.length ?? 0;
  const settle = (txn) => call(null, 'POST', '/api/iot/dev-settle', { txn });
  /** A Bangla QR acquirer's notification, signed as lib/banglaqr.ts expects. */
  async function qrNotify(body, { secret = QR_SECRET, ts = Math.floor(Date.now() / 1000) } = {}) {
    const raw = JSON.stringify(body);
    const sig = createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
    const res = await fetch(`${BASE}/api/payments/banglaqr/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-lineup-timestamp': String(ts), 'x-lineup-signature': sig },
      body: raw,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  const paidByQr = (txn, amount, acquirerRef = `AQ${hexRef()}`) => qrNotify({ reference: txn, amount, currency: 'BDT', status: 'success', acquirerRef, payerApp: 'Nagad' });
  function hex24() {
    return randomBytes(24).toString('hex');
  }
  function hexRef() {
    return randomBytes(4).toString('hex');
  }

  const offered = await call(null, 'GET', '/api/payments/methods');
  ok('payments: the server offers Bangla QR live, SSLCommerz and bKash in test mode', offered.body.banglaqr === 'live' && offered.body.sslcommerz === 'test' && offered.body.bkash === 'test', offered.body);

  const s1st = await settle(top.body.txn);
  ok('money: the bank confirms the QR top-up', s1st.status === 200 && s1st.body.status === 'paid', s1st.body);
  ok('money: it reads paid', (await call(p1, 'GET', `/api/wallet/payments/${top.body.id}`)).body.status === 'paid');
  const s2nd = await settle(top.body.txn);
  ok('money: confirmed again, it stays paid', s2nd.status === 200 && s2nd.body.status === 'paid', s2nd.body);
  ok('money: and is credited once', (await rowsFor(top.body.id)) === 1 && (await balance(uids.p1)) === 500, { rows: await rowsFor(top.body.id), balance: await balance(uids.p1) });
  const wTop = await call(p1, 'GET', '/api/world', undefined, { night: TOMORROW });
  ok('world: the player sees the top-up in their ledger', !!wTop.body.ledger?.find((r) => r.amount === 500 && r.kind === 'topup'), wTop.body.ledger);

  // The app's checkout, in test mode: no gateway on this server, so the server marks it paid as SSLCommerz would.
  const init = await call(p1, 'POST', '/api/payments/initiate', { amount: 200, purpose: 'Top up', order: { purpose: 'topup' } });
  ok('payments: a checkout starts (test mode, no gateway here)', init.status === 200 && init.body.mode === 'test' && init.body.amount === 200, init.body);
  const txn2 = init.body.merchantTransactionId;
  const spy = await call(p2, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn2, test: '1' });
  ok('payments: someone else can’t confirm or read it', spy.status === 403, spy.body);
  const v1 = await call(p1, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn2, test: '1' });
  const v2 = await call(p1, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: txn2, test: '1' });
  const pay2 = (await admin.from('payments').select('id, status').eq('merchant_txn_id', txn2).single()).data;
  ok('payments: confirming it twice credits it once', v1.body.status === 'paid' && v2.body.status === 'paid' && pay2?.status === 'paid' && (await rowsFor(pay2.id)) === 1, { v1: v1.body, v2: v2.body, pay2 });
  ok('money: the balance is both top-ups', (await balance(uids.p1)) === 700, await balance(uids.p1));

  const pend = await call(p1, 'POST', '/api/wallet/topups/qr', { amount: 300 });
  const ipn = await call(null, 'POST', '/api/payments/ipn', { tran_id: pend.body.txn, status: 'VALID', amount: '300.00' });
  ok('payments: an IPN settles nothing on a server with no gateway', ipn.status === 503, ipn.body);
  ok('payments: so a forged one leaves it pending', (await call(p1, 'GET', `/api/wallet/payments/${pend.body.id}`)).body.status === 'pending');
  for (const method of ['GET', 'POST']) {
    const back = await fetch(`${BASE}/api/payments/return?outcome=success&txn=${pend.body.txn}&to=${encodeURIComponent('https://evil.example/x')}`, { method, redirect: 'manual' });
    const loc = back.headers.get('location') ?? '';
    ok(`payments: the checkout’s ${method} return only bounces to the app`, back.status === 303 && loc.startsWith('lineup://payments/return?status=success'), `${back.status} ${loc}`);
  }

  const qrTop = await call(p2, 'POST', '/api/wallet/topups/qr', { amount: 250 });
  const qrRow = (await admin.from('payments').select('provider, method').eq('id', qrTop.body.id).single()).data;
  ok('banglaqr: a QR top-up is the QR acquirer’s', qrRow?.provider === 'banglaqr' && qrRow?.method === 'Bangla QR', qrRow);
  const badSig = await qrNotify({ reference: qrTop.body.txn, amount: 250, status: 'success', acquirerRef: 'AQX' }, { secret: hex24() });
  ok('banglaqr: a notification signed with the wrong secret is refused', badSig.status === 401, badSig.body);
  const stale = await qrNotify({ reference: qrTop.body.txn, amount: 250, status: 'success', acquirerRef: 'AQX' }, { ts: Math.floor(Date.now() / 1000) - 3600 });
  ok('banglaqr: an old notification is refused as a replay', stale.status === 401, stale.body);
  const short = await paidByQr(qrTop.body.txn, 25);
  ok('banglaqr: paying the wrong amount settles nothing (readable)', short.status === 409 && /reports ৳25/.test(short.body.error ?? ''), short.body);
  ok('banglaqr: so it’s still pending', (await call(p2, 'GET', `/api/wallet/payments/${qrTop.body.id}`)).body.status === 'pending');
  const failedQr = await qrNotify({ reference: qrTop.body.txn, amount: 250, currency: 'BDT', status: 'failed', acquirerRef: 'AQF' });
  ok('banglaqr: a failed attempt changes nothing (they can scan again)', failedQr.status === 200 && failedQr.body.status === 'ignored', failedQr.body);
  const qr1 = await paidByQr(qrTop.body.txn, 250, 'AQ-ONE');
  const qr2 = await paidByQr(qrTop.body.txn, 250, 'AQ-ONE');
  ok('banglaqr: the acquirer says it’s paid (twice, harmlessly)', qr1.status === 200 && qr1.body.status === 'paid' && qr2.status === 200 && qr2.body.status === 'paid', { qr1: qr1.body, qr2: qr2.body });
  ok('banglaqr: credited once', (await rowsFor(qrTop.body.id)) === 1 && (await balance(uids.p2)) === 250, { rows: await rowsFor(qrTop.body.id), balance: await balance(uids.p2) });
  const wrongGateway = await paidByQr(txn2, 200);
  ok('banglaqr: a QR acquirer can’t settle an SSLCommerz checkout', wrongGateway.status === 409 && /isn.t paid through banglaqr/.test(wrongGateway.body.error ?? ''), wrongGateway.body);
  const unknown = await paidByQr('2611010000000000001', 100);
  ok('banglaqr: an unknown reference is a 404, so the acquirer stops retrying', unknown.status === 404, unknown.body);

  // bKash's own checkout, in test mode here (no bKash credentials on this server).
  const bk = await call(p2, 'POST', '/api/payments/bkash/initiate', { amount: 300, purpose: 'Top up', order: { purpose: 'topup' } });
  ok('bkash: a checkout starts (test mode, no bKash keys here)', bk.status === 200 && bk.body.mode === 'test' && bk.body.gateway === 'bkash', bk.body);
  const bkRow = (await admin.from('payments').select('id, provider, method').eq('merchant_txn_id', bk.body.merchantTransactionId).single()).data;
  ok('bkash: it’s recorded as bKash’s, paid with bKash', bkRow?.provider === 'bkash' && bkRow?.method === 'bKash', bkRow);
  const bkQr = await paidByQr(bk.body.merchantTransactionId, 300);
  ok('bkash: a QR acquirer can’t settle it either', bkQr.status === 409, bkQr.body);
  const bv1 = await call(p2, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: bk.body.merchantTransactionId, test: '1' });
  const bv2 = await call(p2, 'GET', '/api/payments/verify', undefined, { merchantTransactionId: bk.body.merchantTransactionId });
  ok('bkash: confirmed, then checked again: paid, credited once', bv1.body.status === 'paid' && bv2.body.status === 'paid' && (await rowsFor(bkRow.id)) === 1 && (await balance(uids.p2)) === 550, {
    bv1: bv1.body,
    bv2: bv2.body,
    balance: await balance(uids.p2),
  });

  const desk = await call(p1, 'POST', '/api/wallet/pay', { purpose: 'desk', ref: turf, amount: 100 });
  ok('wallet: a player pays ৳100 at the desk from their points', desk.status === 200, desk.body);
  ok('money: the balance drops by exactly that', (await balance(uids.p1)) === 600, await balance(uids.p1));

  /* ---------- Vending: a machine, paired, stocked, polled, paid, dropped ---------- */

  const hex = (n) => randomBytes(n).toString('hex');
  const shelf = { id: `vm-smoke-${hex(3)}`, secret: hex(32) };
  const fresh = { id: `vm-smoke-${hex(3)}`, secret: hex(32), code: String(randomInt(100000, 999999)) };
  made.machines.push(shelf.id, fresh.id);
  // The turf's first machine, installed by LineUp, with one drink on its shelf.
  const vm = await admin.from('vending_machines').insert([{ id: shelf.id, turf_id: turf, name: 'Smoke shelf' }, { id: fresh.id, name: 'Drinks machine' }]);
  const vmKeys = await admin.from('machine_keys').insert([{ machine_id: shelf.id, secret: shelf.secret, pairing_code: null }, { machine_id: fresh.id, secret: fresh.secret, pairing_code: fresh.code }]);
  const drink = await admin.from('turf_items').insert({ turf_id: turf, kind: 'drink', name: 'Smoke Cola', detail: '250 ml can', price: 60, stock: 0, art: 'can', tone: 'ember', machine: 'Smoke shelf', slot: 'A1', machine_id: shelf.id });
  ok('vending: two throwaway machines with random keys', !vm.error && !vmKeys.error && !drink.error, vm.error ?? vmKeys.error ?? drink.error);

  const wrong = await call(owner, 'POST', `/api/shop/machines/${fresh.id}/claim`, { code: '000000', turf });
  ok('vending: a wrong pairing code is refused (readable)', wrong.status === 400 && /screen/.test(wrong.body.error ?? ''), wrong.body);
  const stranger = await call(p1, 'POST', `/api/shop/machines/${fresh.id}/claim`, { code: fresh.code, turf });
  ok('vending: a player can’t pair it', stranger.status === 403, stranger.body);
  const claim = await call(owner, 'POST', `/api/shop/machines/${fresh.id}/claim`, { code: fresh.code, turf, name: 'Door machine' });
  ok('vending: the owner pairs it with the code on its screen', claim.status === 200, claim.body);
  const loaded = (await admin.from('turf_items').select('id, stock, slot, price').eq('machine_id', fresh.id)).data ?? [];
  ok('vending: it comes loaded like the turf’s other machine, empty', loaded.length === 1 && loaded[0].stock === 0 && loaded[0].slot === 'A1', loaded);
  const item = loaded[0]?.id;
  const empty = await call(p1, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'bKash' });
  ok('vending: an empty slot says so', empty.status === 400 && /ran out/.test(empty.body.error ?? ''), empty.body);
  const stock = await call(owner, 'PATCH', `/api/shop/items/${item}`, { stock: 5 });
  ok('vending: the owner counts 5 cans in', stock.status === 200, stock.body);
  const stockP = await call(p1, 'PATCH', `/api/shop/items/${item}`, { stock: 999 });
  ok('vending: a player can’t', stockP.status >= 400 && stockP.status < 500, stockP.body);

  /** The machine checks in, signed with its key, as firmware/lineup-vend does. */
  let seq = 0;
  const event = (t, order, note) => P.sign.event(P.webHmac, fresh.secret, { t, m: fresh.id, order, note, seq: ++seq });
  async function poll(nonce, events = [], { key = fresh.secret, ts = Math.floor(Date.now() / 1000) } = {}) {
    const body = JSON.stringify({ fw: 'smoke-1.0.0', nonce, events });
    const sig = await P.webHmac(key, P.canonical.poll(fresh.id, ts, body));
    const res = await fetch(`${BASE}/api/iot/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-lineup-machine': fresh.id, 'x-lineup-ts': String(ts), 'x-lineup-sig': sig },
      body,
    });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  }
  const signed = (c) => P.commandSignedBy(P.webHmac, fresh.secret, fresh.id, c);

  ok('vending: a poll signed with the wrong key is refused', (await poll('nonceaaa1', [], { key: hex(32) })).status === 401);
  ok('vending: a replayed old poll is refused', (await poll('nonceaaa1', [], { ts: Math.floor(Date.now() / 1000) - 3600 })).status === 401);
  let nonce = hex(6);
  const idle = await poll(nonce);
  ok('vending: the machine checks in and is told to wait', idle.status === 200 && idle.body.t === 'idle', idle.body);

  // Paid from a wallet app: the machine shows a QR, the bank confirms, the machine drops it.
  const buy = await call(p1, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'bKash' });
  const order = buy.body.order;
  ok('vending: a player buys a can with bKash; it waits for payment', buy.status === 200 && buy.body.status === 'awaiting_payment' && buy.body.amount === 60 && typeof buy.body.qr === 'string', buy.body);
  ok('vending: the can is held for them', (await admin.from('turf_items').select('stock').eq('id', item).single()).data?.stock === 4);
  const queue = await call(p2, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'Nagad' });
  ok('vending: one customer at the screen at a time (readable)', queue.status === 400 && /Someone/.test(queue.body.error ?? ''), queue.body);
  const show = await poll(nonce);
  ok('vending: the machine is told to show that QR, signed for its nonce', show.body.t === 'show' && show.body.order === order && show.body.nonce === nonce && show.body.qr === buy.body.qr && (await signed(show.body)), show.body);
  const ble = await call(p1, 'POST', '/api/iot/command', { order, nonce });
  ok('vending: the phone can carry the same QR over Bluetooth', ble.status === 200 && ble.body.command?.t === 'show' && (await signed(ble.body.command)), ble.body);
  ok('vending: but not someone else’s order', (await call(p2, 'POST', '/api/iot/command', { order, nonce })).status === 404);
  ok('vending: the machine’s QR is a Bangla QR', (await admin.from('payments').select('provider').eq('merchant_txn_id', buy.body.txn).single()).data?.provider === 'banglaqr');
  const paidOnce = await paidByQr(buy.body.txn, 60, 'AQ-CAN');
  const paidTwice = await paidByQr(buy.body.txn, 60, 'AQ-CAN');
  ok('vending: the QR’s acquirer confirms (twice, harmlessly)', paidOnce.body.status === 'paid' && paidTwice.body.status === 'paid', { paidOnce: paidOnce.body, paidTwice: paidTwice.body });
  ok('vending: the order reads paid', (await call(p1, 'GET', `/api/iot/orders/${order}`)).body.status === 'paid');
  const drop = await poll(nonce);
  ok('vending: the machine is told to drop it from A1', drop.body.t === 'vend' && drop.body.order === order && drop.body.slot === 'A1' && (await signed(drop.body)), drop.body);
  const dropped = [await event('vending', order), await event('dispensed', order)];
  nonce = hex(6);
  const after = await poll(nonce, dropped);
  ok('vending: it reports dropping, then dropped', after.status === 200 && after.body.recorded?.map((r) => r.status).join() === 'dispensing,dispensed' && after.body.t === 'idle', after.body);
  const replay = await call(p1, 'POST', '/api/iot/relay', { events: dropped });
  ok('vending: the same events carried again by a phone change nothing', replay.status === 200 && replay.body.recorded?.every((r) => r.status === 'dispensed'), replay.body);
  const forged = await call(p1, 'POST', '/api/iot/relay', { events: [await P.sign.event(P.webHmac, hex(32), { t: 'failed', m: fresh.id, order, seq: 99 })] });
  ok('vending: a phone can’t forge a machine’s event', forged.status === 200 && forged.body.recorded?.[0]?.error === 'Bad signature', forged.body);
  ok('vending: the order is done', (await call(p1, 'GET', `/api/iot/orders/${order}`)).body.status === 'dispensed');
  ok('money: a bKash can doesn’t touch the points balance', (await balance(uids.p1)) === 600, await balance(uids.p1));

  // Paid with points, but the coil jams: the points come back, once.
  const pts = await call(p1, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'LineUp wallet' });
  ok('vending: a can paid with points is paid on the spot', pts.status === 200 && pts.body.status === 'paid', pts.body);
  ok('money: 60 points come off', (await balance(uids.p1)) === 540, await balance(uids.p1));
  const jam = await poll(nonce);
  ok('vending: the machine is told to drop it', jam.body.t === 'vend' && jam.body.order === pts.body.order, jam.body);
  const failedTwice = await poll(nonce, [await event('failed', pts.body.order, 'Coil A1 jammed'), await event('failed', pts.body.order, 'Coil A1 jammed')]);
  ok('vending: it reports the jam (twice)', failedTwice.body.recorded?.[0]?.status === 'failed' && failedTwice.body.recorded?.[1]?.status === 'failed', failedTwice.body);
  const refunds = (await ledger(uids.p1)).filter((r) => r.kind === 'refund');
  ok('money: the points come back exactly once', (await balance(uids.p1)) === 600 && refunds.length === 1, { balance: await balance(uids.p1), refunds });

  // Changed their mind, then the wallet app paid anyway: nobody loses.
  const late = await call(p1, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'Nagad' });
  const cancel = await call(p1, 'POST', `/api/iot/orders/${late.body.order}/cancel`);
  ok('vending: a player cancels before paying', cancel.status === 200 && cancel.body.status === 'cancelled', cancel.body);
  const clear = await call(p1, 'POST', '/api/iot/command', { order: late.body.order, nonce });
  ok('vending: the phone gets the signed command that clears the screen', clear.body.command?.t === 'cancel' && (await signed(clear.body.command)), clear.body);
  // 5 in: one dropped, one jammed (not back on sale: nobody knows where it is), this one released.
  ok('vending: the can goes back on sale', (await admin.from('turf_items').select('stock').eq('id', item).single()).data?.stock === 3);
  await paidByQr(late.body.txn, 60);
  const keptRow = (await ledger(uids.p1)).find((r) => r.payment_id && r.kind === 'topup' && r.amount === 60);
  ok('money: a late payment is kept as points', !!keptRow && (await balance(uids.p1)) === 660, { keptRow, balance: await balance(uids.p1) });

  // The machine says it's broken: nobody can buy until it says it's fixed.
  await poll(nonce, [await event('fault', undefined, 'Door open')]);
  const broken = await call(p2, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'bKash' });
  ok('vending: a machine with a fault sells nothing (readable)', broken.status === 400 && /Door open/.test(broken.body.error ?? ''), broken.body);
  await poll(nonce, [await event('ok')]);
  const wv = await call(owner, 'GET', '/api/world', undefined, { night: TOMORROW, turf });
  const seen = wv.body.machines?.find((m) => m.id === fresh.id);
  ok('world: the owner sees the machine, seen just now and fixed', !!seen && seen.fault === null && !!seen.last_seen_at && seen.name === 'Door machine', seen);
  ok('world: and its orders', ['dispensed', 'failed', 'cancelled'].every((st) => wv.body.orders?.some((o) => o.machine_id === fresh.id && o.status === st)), wv.body.orders?.map((o) => o.status));

  /* ---------- Scheduled jobs (on the same throwaway machine) ---------- */

  const job = (name, secret = CRON) => fetch(`${BASE}/api/jobs/${name}`, { method: 'POST', headers: { Authorization: `Bearer ${secret}` } }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
  ok('jobs: refused without the scheduler’s secret', (await job('tick', 'not-the-secret')).status === 401 && (await job('tick', p1)).status === 401);

  // Paid with points, then the machine goes quiet: after half an hour the points come back.
  const quiet = await call(p1, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'LineUp wallet' });
  ok('jobs: a can paid with points, then no word from the machine', quiet.status === 200 && quiet.body.status === 'paid' && (await balance(uids.p1)) === 600, quiet.body);
  await admin.from('shop_orders').update({ created_at: new Date(Date.now() - 31 * 60_000).toISOString() }).eq('id', quiet.body.order);
  const refundRun = await job('refunds');
  ok('jobs: refunds gives the points back', refundRun.status === 200 && refundRun.body.result?.refundedVends >= 1 && (await balance(uids.p1)) === 660, refundRun.body);
  ok('jobs: the order reads failed', (await call(p1, 'GET', `/api/iot/orders/${quiet.body.order}`)).body.status === 'failed');
  ok('jobs: running refunds again gives nothing more', (await job('refunds')).status === 200 && (await balance(uids.p1)) === 660);
  const lateDrop = await poll(nonce, [await event('dispensed', quiet.body.order)]);
  ok('jobs: the machine, back online, says it dropped it after all; the refund is taken back', lateDrop.body.recorded?.[0]?.status === 'dispensed' && (await balance(uids.p1)) === 600, { recorded: lateDrop.body.recorded, balance: await balance(uids.p1) });

  // A QR left on a machine that stopped polling: tick puts the can back on sale.
  const stockOf = async () => (await admin.from('turf_items').select('stock').eq('id', item).single()).data?.stock;
  const leftQr = await call(p2, 'POST', '/api/iot/vend', { machine: fresh.id, item, method: 'bKash' });
  const heldStock = await stockOf();
  await admin.from('shop_orders').update({ created_at: new Date(Date.now() - 4 * 60_000).toISOString() }).eq('id', leftQr.body.order);
  const tickRun = await job('tick');
  ok('jobs: tick frees a QR nobody paid, with no poll from the machine', tickRun.status === 200 && tickRun.body.result?.expiredVends >= 1 && (await stockOf()) === heldStock + 1, { tick: tickRun.body, stock: await stockOf() });
  ok('jobs: the order reads cancelled', (await call(p2, 'GET', `/api/iot/orders/${leftQr.body.order}`)).body.status === 'cancelled');

  const reconcileRun = await job('reconcile');
  ok('jobs: reconcile runs (checkout gateways are in test mode here, so nothing to ask)', reconcileRun.status === 200 && typeof reconcileRun.body.result?.skipped === 'number', reconcileRun.body);
  const runs = await fetch(`${BASE}/api/jobs`, { headers: { Authorization: `Bearer ${CRON}` } }).then((r) => r.json());
  ok('jobs: each job’s last run is recorded', ['tick', 'refunds', 'reconcile'].every((n) => runs.jobs?.find((j) => j.name === n)?.lastOkAt && !runs.jobs.find((j) => j.name === n).lastError), runs);

  /* ---------- Shared slots (migration 012; docs/SOLO-PLAY.md) ---------- */

  // Three nights out, so the 48-hour clock applies. The smoke turf is 5-a-side, so the share is its price ÷ 10.
  const SHARED_NIGHT = night(3);
  const SHARE = Math.ceil((await admin.from('turfs').select('price_per_hour').eq('id', turf).single()).data.price_per_hour / 10);
  for (const k of ['p1', 'p2']) await admin.from('wallet_ledger').insert({ profile_id: uids[k], amount: 400, kind: 'topup', title: 'Smoke points', method: 'bKash' });
  const p1Points = await balance(uids.p1);
  const p2Points = await balance(uids.p2);
  const held = await call(p1, 'POST', '/api/matchmaking/slots', { turf, night: SHARED_NIGHT, hour: 21, note: 'Smoke split' });
  ok('shared: a player holds a slot by paying a share of the price', held.status === 200 && held.body.amount === SHARE && typeof held.body.share === 'string', held.body);
  const early2 = await call(p2, 'POST', `/api/matchmaking/lobbies/${held.body.lobby}/requests`, {});
  ok('shared: nobody asks before the booker has paid (readable)', early2.status === 400 && /isn.t taking players/.test(early2.body.error ?? ''), early2.body);
  const holdPaid = await call(p1, 'POST', '/api/wallet/pay', { purpose: 'share', ref: held.body.share });
  ok('shared: the booker pays their share with points', holdPaid.status === 200 && (await balance(uids.p1)) === p1Points - SHARE, holdPaid.body);
  // p2 asks through a saved search (auto-join, migration 020): a game that fits is asked for them straight away.
  const search = await call(p2, 'POST', '/api/matchmaking/auto-joins', { night: SHARED_NIGHT, lat: 23.8069, lng: 90.3687, radiusKm: 2, format: '5-a-side' });
  ok('auto-join: another player saves a search near the turf', search.status === 200 && typeof search.body.id === 'string', search.body);
  const wSearch = await call(p2, 'GET', '/api/world', undefined, { night: SHARED_NIGHT });
  const asked = { body: { id: wSearch.body.seatRequests?.find((r) => r.lobby_id === held.body.lobby && r.profile_id === uids.p2 && r.note === 'Auto-join')?.id } };
  ok('auto-join: the game that fits is asked for them, and the search is done', typeof asked.body.id === 'string' && !(wSearch.body.autoJoins ?? []).some((a) => a.id === search.body.id), { requests: wSearch.body.seatRequests, autoJoins: wSearch.body.autoJoins });
  const wrongAnswer = await call(p2, 'POST', `/api/matchmaking/requests/${asked.body.id}/answer`, { approve: true });
  ok('shared: only the booker answers (readable)', wrongAnswer.status === 403 && /Only the booker/.test(wrongAnswer.body.error ?? ''), wrongAnswer.body);
  const yes = await call(p1, 'POST', `/api/matchmaking/requests/${asked.body.id}/answer`, { approve: true });
  ok('shared: the booker approves, which opens a seat to pay for', yes.status === 200 && typeof yes.body.share === 'string', yes.body);
  const seatPaid = await call(p2, 'POST', '/api/wallet/pay', { purpose: 'share', ref: yes.body.share });
  ok('shared: the player pays the same share', seatPaid.status === 200 && (await balance(uids.p2)) === p2Points - SHARE, seatPaid.body);
  const wShared = await call(p1, 'GET', '/api/world', undefined, { night: SHARED_NIGHT });
  const heldRow = wShared.body.bookings?.find((b) => b.id === held.body.booking);
  ok('world: the booker sees the hold, its deadline and both seats', heldRow?.hold_status === 'held' && !!heldRow.pay_by && (wShared.body.shares ?? []).filter((s) => s.booking_id === held.body.booking && s.status === 'paid').length === 2, { heldRow, shares: wShared.body.shares });
  ok('world: and the ask they answered', !!wShared.body.seatRequests?.find((r) => r.id === asked.body.id && r.status === 'approved'));
  const wOpen = await call(owner, 'GET', '/api/world', undefined, { night: SHARED_NIGHT });
  ok('world: the listing shows 8 seats open at the share', !!wOpen.body.openSlots?.find((l) => l.id === held.body.lobby && l.needed === 8 && l.split_per_head === SHARE && l.paid_seats === 2), wOpen.body.openSlots);
  const tooFew = await call(p1, 'POST', `/api/matchmaking/slots/${held.body.booking}/max`, { players: 8 });
  ok('shared: the maximum can’t go below two sides (readable)', tooFew.status === 400 && /At least 10/.test(tooFew.body.error ?? ''), tooFew.body);
  const markIt = await call(owner, 'POST', `/api/turfs/bookings/${held.body.booking}/paid`, { method: 'bKash' });
  ok('shared: the turf can’t mark it paid: LineUp collects it', markIt.status === 400 && /LineUp pays you/.test(markIt.body.error ?? ''), markIt.body);
  const sharedTick = await job('tick');
  ok('jobs: tick runs the shared-slot clocks', sharedTick.status === 200 && typeof sharedTick.body.result?.releasedHolds === 'number' && typeof sharedTick.body.result?.settledSlots === 'number', sharedTick.body);
  const cancelled = await call(p1, 'POST', `/api/matchmaking/slots/${held.body.booking}/cancel`, {});
  ok('shared: the booker cancels before it’s confirmed', cancelled.status === 200, cancelled.body);
  ok('shared: and every share goes back the way it was paid (points to points)', (await balance(uids.p1)) === p1Points && (await balance(uids.p2)) === p2Points, { p1: await balance(uids.p1), p2: await balance(uids.p2) });
  const payoutsRun = await job('payouts');
  ok('jobs: payouts lists what LineUp owes turfs', payoutsRun.status === 200 && typeof payoutsRun.body.result?.due === 'number', payoutsRun.body);

  /* ---------- Identity ---------- */

  const prof =await call(p1, 'PATCH', '/api/identity/profile', { kit: '#C6FF3D', number: 10, area: 'Dhanmondi' });
  ok('identity: a player edits their card', prof.status === 200, prof.body);
  const role = await call(p1, 'PATCH', '/api/identity/profile', { role: 'owner' });
  ok('identity: but not their role', role.status === 400, role.body);
  const up = await call(p1, 'POST', '/api/identity/uploads', { bucket: 'avatars', kind: 'card' });
  ok('identity: a card photo gets an upload URL in their own folder', up.status === 200 && up.body.path?.startsWith(`${uids.p1}/`), up.body);
  if (up.body.uploadUrl) {
    made.storage.push(up.body.path);
    const put = await fetch(up.body.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: JPEG });
    ok('identity: the photo uploads straight to storage', put.ok, `${put.status} ${await put.text().catch(() => '')}`);
    const photo = await call(p1, 'PATCH', '/api/identity/profile', { photo_url: up.body.publicUrl });
    ok('identity: and goes on the card', photo.status === 200, photo.body);
  }
  const rep = await call(p2, 'POST', '/api/identity/reports', { kind: 'profile', ref: uids.p1, reason: 'Smoke test report' });
  ok('identity: a player reports a profile', rep.status === 200, rep.body);
  const inv = await call(p2, 'GET', '/api/identity/referee-invite');
  ok('identity: a player has no referee invite', inv.status === 200 && inv.body.invite === null, inv.body);
} catch (e) {
  failed++;
  console.log(`✗ the run stopped: ${e instanceof Error ? e.stack : e}`);
} finally {
  await cleanUp().catch((e) => console.log(`  (clean-up failed: ${e.message})`));
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
