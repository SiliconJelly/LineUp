/**
 * End-to-end smoke test of the app's live paths against a real Supabase
 * project (by default the one in backend/.env), through this backend's own
 * HTTP API, exactly as the app calls it.
 *
 *   npm run smoke:hosted -- --yes
 *
 * It makes throwaway accounts (smoke-*@lineup.test), a test turf, bookings,
 * a lobby, a chat and a game, checks each step and the realtime signal, then
 * deletes everything it made, also on failure. It needs SUPABASE_SECRET_KEY
 * (to make and remove the accounts, and to verify the test turf, which is
 * LineUp's job). Nothing else runs as the server: every app call goes through
 * the API as the signed-in test user, so RLS and the SQL functions apply.
 */
import { createClient } from '@supabase/supabase-js';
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

const { createApp } = await import('../src/app.ts');
const server = createApp().listen(0);
await new Promise((r) => server.once('listening', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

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
const made = { turf: null, chats: new Set(), storage: [], kyc: [] };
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
  const paid = await call(owner, 'POST', `/api/turfs/bookings/${booking}/paid`, { method: 'Cash' });
  ok('turfs: the owner marks it paid in cash', paid.status === 200, paid.body);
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
    const mem = await call(owner, 'POST', `/api/turfs/${turf}/members`, { plan: plan.data.id, name: 'Walk-in Member', phone: '+8801799000402', method: 'Cash' });
    ok('turfs: the owner signs up a member and takes cash', mem.status === 200 && typeof mem.body.id === 'string', mem.body);
    const memP = await call(p1, 'POST', `/api/turfs/${turf}/members`, { plan: plan.data.id, name: 'Sneaky', phone: '+8801799000403', method: 'Cash' });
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

  /* ---------- Identity ---------- */

  const prof = await call(p1, 'PATCH', '/api/identity/profile', { kit: '#C6FF3D', number: 10, area: 'Dhanmondi' });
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
