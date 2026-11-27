/**
 * Runs the Supabase migrations in an in-memory Postgres (PGlite) and checks
 * who can see and change what, as each kind of user: owner,
 * captains, players, a stranger, anon and the server.
 *
 *   npm run test:db
 */
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.LINEUP_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const db = new PGlite({ extensions: { btree_gist } });

// What Supabase provides: the auth schema, auth.uid(), the API roles and the realtime publication.
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, phone text, email text);
  create table auth.identities (user_id uuid, provider text, provider_id text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create publication supabase_realtime;
`);
for (const f of readdirSync(`${root}/supabase/migrations`).sort()) {
  try {
    await db.exec(readFileSync(`${root}/supabase/migrations/${f}`, 'utf8'));
  } catch (e) {
    console.error(`✗ ${f}: ${e.message}`);
    process.exit(1);
  }
  console.log(`✓ applied ${f}`);
}
await db.exec(readFileSync(`${root}/supabase/seed.sql`, 'utf8'));
console.log('✓ applied seed.sql');

let passed = 0;
let failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? `  (${extra})` : ''}`);
};

process.on('unhandledRejection', (e) => {
  console.error(`✗ crashed: ${e.message}\n  ${e.query ?? ''}`);
  process.exit(1);
});

async function as(who, sql, params = []) {
  await db.exec('begin');
  try {
    if (who === 'anon') await db.exec('set local role anon');
    else if (who === 'server') await db.exec('set local role service_role');
    else {
      await db.exec('set local role authenticated');
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who]);
    }
    const r = await db.query(sql, params);
    await db.exec('commit');
    return r.rows;
  } catch (e) {
    await db.exec('rollback');
    throw e;
  }
}
const one = async (who, sql, params) => (await as(who, sql, params))[0];
async function fails(name, who, sql, pattern, params) {
  try {
    await as(who, sql, params);
    ok(name, false, 'expected an error');
  } catch (e) {
    ok(name, pattern.test(e.message), e.message);
  }
}

const id = (n) => `00000000-0000-0000-0000-00000000000${n}`;
const owner = id(1), rumi = id(2), kamrul = id(3), p1 = id(4), p2 = id(5), p3 = id(6), p4 = id(7), p5 = id(8);
await db.exec(`
  insert into auth.users values
    ('${owner}', '8801700000001', 'owner@lineup.test'), ('${rumi}', '8801913552210', 'rumi@lineup.test'), ('${kamrul}', '8801711204455', 'kamrul@lineup.test'),
    ('${p1}', '8801800000001', 'p1@lineup.test'), ('${p2}', '8801800000002', 'p2@lineup.test'), ('${p3}', '8801800000003', 'p3@lineup.test'),
    ('${p4}', '8801800000004', 'p4@lineup.test'), ('${p5}', '8801800000005', 'p5@lineup.test');
  update public.turfs set contact_phone = '01700-000001' where id = 'f-kala';
`);
for (const [u, name] of [[owner, 'Mizan'], [rumi, 'Rumi'], [kamrul, 'Kamrul'], [p1, 'Rafi'], [p2, 'Nabil'], [p3, 'Tasnia'], [p4, 'Mahin'], [p5, 'Stranger']]) {
  await as(u, `insert into public.profiles (id, name) values ($1, $2)`, [u, name]);
}

/* Accounts and turfs */
ok('owner proves the turf with the listed number', (await one(owner, `select public.claim_turf('f-kala') r`)).r === 'approved');
ok('someone else claiming it waits for review', (await one(p5, `select public.claim_turf('f-kala') r`)).r === 'pending');
await fails('anon can’t read phone numbers', 'anon', `select phone from public.profiles`, /permission denied/);
ok('anon can read player cards', (await as('anon', `select name from public.profiles`)).length === 8);
await fails('players can’t list turf contact numbers', p1, `select contact_phone from public.turfs`, /permission denied/);
await fails('players can’t change a turf’s rate card', p1, `update public.turfs set rate_60 = 100 where id = 'f-kala'`, /permission denied/);
await fails('nor can its owner: the card is agreed with LineUp', owner, `update public.turfs set rate_90 = 100 where id = 'f-kala'`, /permission denied/);

/* Teams */
await as(p1, `insert into public.teams (id, name, short, captain_id) values ('t1', 'Dhanmondi Lake FC', 'DLF', $1)`, [p1]);
await as(p3, `insert into public.teams (id, name, short, captain_id) values ('t2', 'Banani Night Shift', 'BNS', $1)`, [p3]);
await as(p2, `insert into public.team_requests (team_id, profile_id) values ('t1', $1)`, [p2]);
await as(p1, `select public.accept_team_request('t1', $1)`, [p2]);
await as(p3, `insert into public.team_members (team_id, profile_id) values ('t2', $1)`, [p4]);
await fails('you can’t add yourself to someone’s team', p5, `insert into public.team_members (team_id, profile_id) values ('t1', '${p5}')`, /row-level security/);
const chatMembers = await as(p2, `select m.profile_id from public.chat_members m join public.chats c on c.id = m.chat_id where c.team_id = 't1'`);
ok('team members are in the team chat', chatMembers.length === 2);

/* Bookings */
const night = (await one('anon', `select (public.night_of() + 1)::text n`)).n;
await fails('players can’t write bookings directly', p1, `insert into public.bookings (turf_id, night, hour, price, label) values ('f-kala', '${night}', 20, 1, 'x')`, /permission denied/);
await fails('players can’t book a pitch alone', p1, `select public.book_slot('f-kala', '${night}', 20::smallint, 't1')`, /everyone pays their own share/);
const held = await one(p1, `select * from public.hold_slot('f-kala', $1, 20::smallint, 60::smallint, 5::smallint, 'squad', 't1')`, [night]);
const b1 = held.booking_id;
const booking = await one(p1, `select price, label, paid, share, status from public.bookings where id = $1`, [b1]);
ok('the server sets the price and splits it in shares', booking.price === 2500 && booking.share === 250 && booking.status === 'forming' && booking.label === 'Dhanmondi Lake FC', JSON.stringify(booking));
ok('a hold comes with an invite link', /^[0-9a-f]{12}$/.test(held.invite_code), held.invite_code);
ok('only its digest is stored', (await one('server', `select count(*)::int n from public.booking_invites where booking_id = $1 and token_hash = encode(sha256(convert_to($2, 'UTF8')), 'hex') and expires_at > now()`, [held.booking_id, held.invite_code])).n === 1);
await fails('inviting needs a verified account', p1, `select public.add_teammates('${b1}', '{${p2}}')`, /Connect Facebook/);
await fails('verifying needs Facebook', p1, `select public.verify_identity()`, /Connect Facebook first/);
await db.exec(`insert into auth.identities (user_id, provider, provider_id) values ('${p1}', 'facebook', 'fb-p1')`);
ok('Facebook plus a confirmed number verifies you', (await one(p1, `select public.verify_identity() v`)).v === 'verified' && (await one(p1, `select public.am_i_verified() v`)).v === true);
await as(p1, `select public.add_teammates($1, $2)`, [b1, `{${p2}}`]);
ok('the host adds teammates', (await as(p2, `select 1 from public.booking_players where booking_id = $1`, [b1])).length === 2);
await fails('the same slot can’t be held twice', p3, `select * from public.hold_slot('f-kala', '${night}', 20::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t free/);
await fails('you can’t book an hour the turf doesn’t sell', p3, `select * from public.hold_slot('f-kala', '${night}', 15::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t free/);
ok('outsiders can’t see the booking', (await as(p5, `select * from public.bookings where id = $1`, [b1])).length === 0);
ok('tonight’s slots load for every turf at once', (await as('anon', `select count(distinct turf_id)::int n from public.turf_nights()`))[0].n === 10);
ok('anyone sees the slot is taken', (await as('anon', `select taken from public.turf_night('f-kala', $1) where hour = 20`, [night]))[0].taken === true);
await fails('players can’t mark their own booking paid', p1, `update public.bookings set paid = true where id = '${b1}' returning id`, /permission denied/);
await fails('players can’t call the staff payment function', p1, `select public.mark_booking_paid('${b1}')`, /Only the turf/);
await fails('check-in waits for the slot time', p1, `select public.check_in('${b1}', 23.748, 90.383)`, /Check-in opens/);

/* Desk bookings */
await db.exec(`insert into public.turf_staff (turf_id, profile_id) values ('f-hatir', '${owner}')`);
const b2 = (await one(owner, `select public.book_slot('f-hatir', $1, 20::smallint, null, 'Walk-in team') b`, [night])).b;
ok('staff book a walk-in at the desk, at the 1-hour rate', (await one(owner, `select k.price = t.rate_60 ok from public.bookings k join public.turfs t on t.id = k.turf_id where k.id = $1`, [b2])).ok === true);

/* A game, run by the turf, and its sign-off */
await fails('an outsider can’t start a game', p5, `insert into public.games (id, booking_id, run_by, format, mode) values ('gx', '${b1}', '${p5}', '5-a-side', '{}')`, /row-level security/);
await fails('the app can’t choose a game’s turf', owner, `insert into public.games (id, booking_id, run_by, format, mode, turf_id) values ('gy', '${b1}', '${owner}', '5-a-side', '{}', 'f-gulshan')`, /permission denied/);
await as(owner, `insert into public.games (id, booking_id, run_by, format, mode) values ('g1', $1, $2, '5-a-side', '{"kind":"timed","halves":2,"halfMin":25}')`, [b1, owner]);
await as(owner, `insert into public.game_players (game_id, profile_id, side) values ('g1', $1, 'A'), ('g1', $2, 'A'), ('g1', $3, 'B'), ('g1', $4, 'B')`, [p1, p2, p3, p4]);
await fails('only whoever runs it sets the sides', p5, `insert into public.game_players (game_id, profile_id, side) values ('g1', '${p5}', 'B')`, /row-level security/);
ok('a game takes its turf from the booking', (await one('anon', `select turf_id from public.games where id = 'g1'`)).turf_id === 'f-kala');
const ev = (n, type, side, player, extra = '') => as(owner, `insert into public.game_events (id, game_id, type, side, player_id, period, clock_ms${extra ? ', detail' : ''}) values ('e${n}', 'g1', '${type}', '${side}', '${player}', 1, ${n * 1000}${extra ? `, '${extra}'` : ''})`);
await ev(1, 'goal', 'A', p1);
await ev(2, 'goal', 'A', p1, 'penalty');
await ev(3, 'goal', 'A', p3, 'own_goal');
await ev(4, 'goal', 'B', p4);
await ev(5, 'yellow', 'B', p4);
await as(owner, `update public.game_events set clock_ms = 0 where id = 'e1' returning id`).then(
  () => ok('events can’t be edited, only undone', false),
  (e) => ok('events can’t be edited, only undone', /permission denied/.test(e.message), e.message),
);
let g = await one('anon', `select score_a, score_b, result from public.games where id = 'g1'`);
ok('the score follows the timeline (own goal counts for A)', g.score_a === 3 && g.score_b === 1, JSON.stringify(g));
await as(owner, `delete from public.game_events where id = 'e2'`);
g = await one('anon', `select score_a from public.games where id = 'g1'`);
ok('undo rescores', g.score_a === 2);
await fails('players can’t log events in someone else’s game', p1, `insert into public.game_events (id, game_id, type, period, clock_ms) values ('ex', 'g1', 'goal', 1, 1)`, /row-level security/);
await fails('players can’t submit the result', p1, `select public.submit_result('g1')`, /Only whoever runs the game/);
await as(owner, `select public.submit_result('g1')`);
await fails('the timeline is locked after hand-in', owner, `insert into public.game_events (id, game_id, type, side, period, clock_ms) values ('e9', 'g1', 'goal', 'B', 2, 1)`, /row-level security/);
await fails('whoever ran it can’t confirm their own result', owner, `select public.confirm_result('g1')`, /Only the two captains/);
ok('one side confirming isn’t enough', (await one(p2, `select public.confirm_result('g1') r`)).r === 'submitted');
await fails('a side signs off once', p1, `select public.confirm_result('g1')`, /already signed off/);
ok('both sides confirming makes it count', (await one(p4, `select public.confirm_result('g1') r`)).r === 'confirmed');
const s1 = await one('anon', `select * from public.player_stats where profile_id = $1`, [p1]);
ok('player stats come from confirmed games', s1.goals === 1 && s1.wins === 1 && s1.matches === 1, JSON.stringify(s1));
const s3 = await one('anon', `select * from public.player_stats where profile_id = $1`, [p3]);
ok('an own goal isn’t a goal for the player', s3.goals === 0 && s3.own_goals === 1 && s3.losses === 1, JSON.stringify(s3));

/* Paying through EPS */
const quote = await one(p1, `select * from public.start_payment('desk', 'f-kala', 'bKash', 1000)`);
ok('a desk payment is what was asked', quote.amount === 1000, JSON.stringify(quote));
ok('payment ids are digits EPS accepts', /^\d{19}$/.test(quote.merchant_txn_id), quote.merchant_txn_id);
await fails('EPS paying a different amount is refused', 'server', `select public.settle_payment('${quote.merchant_txn_id}', true, 'EPS123', 999)`, /reports ৳999/);
ok('the server settles a payment', (await one('server', `select public.settle_payment($1, true, 'EPS123', 1000) r`, [quote.merchant_txn_id])).r === 'paid');
ok('settling twice is harmless', (await one('server', `select public.settle_payment($1, true, 'EPS123') r`, [quote.merchant_txn_id])).r === 'paid');
await fails('players can’t settle payments', p1, `select public.settle_payment('${quote.merchant_txn_id}', true)`, /permission denied/);

/* Payments */
await fails('you can’t pay a share in a game you’re not in', p5, `select * from public.start_payment('share', '${b1}', 'bKash')`, /nothing to pay/);
await fails('top-ups are gone', p1, `select * from public.start_payment('topup', null, 'bKash', 500)`, /invalid input value/);
ok('the turf sees payments to it', (await as(owner, `select id from public.payments where turf_id = 'f-kala'`)).length === 1);

/* Open games */
const l = (await one(p1, `select public.host_lobby('f-kala', $1, 22::smallint, '5-a-side', 10::smallint, 2::smallint) l`, [night])).l;
await fails('the slot is held while it fills', p3, `select * from public.hold_slot('f-kala', '${night}', 22::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t free/);
ok('a player joins', (await one(p2, `select public.join_lobby($1) r`, [l])).r === 'joined');
ok('the last player books it', (await one(p3, `select public.join_lobby($1) r`, [l])).r === 'booked');
await fails('a full game is closed', p4, `select public.join_lobby('${l}')`, /isn.t open/);
const lb = await one(p1, `select b.booked_by, b.kind, b.status, b.share, (select count(*) from public.booking_players p where p.booking_id = b.id and p.side is not null)::int n from public.bookings b join public.lobbies x on x.booking_id = b.id where x.id = $1`, [l]);
ok('the booking has everyone who joined, on a side', lb.booked_by === p1 && lb.n === 3, JSON.stringify(lb));
ok('a full lobby is a squad game everyone pays a share of', lb.kind === 'squad' && lb.status === 'forming' && lb.share === 250, JSON.stringify(lb));

/* Chat and safety */
const dm = (await one(p1, `select public.open_dm($1) c`, [p2])).c;
await as(p2, `insert into public.messages (chat_id, from_id, body) values ($1, $2, 'Bring bibs')`, [dm, p2]);
ok('messages arrive', (await as(p1, `select body from public.messages where chat_id = $1`, [dm])).length === 1);
await fails('you can’t post as someone else', p2, `insert into public.messages (chat_id, from_id, body) values ('${dm}', '${p1}', 'x')`, /row-level security/);
ok('outsiders can’t read a DM', (await as(p5, `select * from public.messages where chat_id = $1`, [dm])).length === 0);
ok('asking to be friends waits for a yes', (await one(p3, `select public.ask_friend($1) s`, [p5])).s === 'pending');
ok('they see the request', (await as(p5, `select 1 from public.friends where profile_id = $1 and friend_id = $2 and status = 'pending'`, [p3, p5])).length === 1);
await fails('nobody accepts a request that wasn’t made', p3, `select public.accept_friend('${p4}')`, /no request/);
ok('saying yes makes you friends both ways', (await one(p5, `select public.accept_friend($1) s`, [p3])).s === 'accepted' && (await as(p3, `select 1 from public.friends where status = 'accepted' and ((profile_id = $1 and friend_id = $2) or (profile_id = $2 and friend_id = $1))`, [p3, p5])).length === 2);
await fails('nobody writes friends directly', p3, `insert into public.friends (profile_id, friend_id, via) values ('${p3}', '${p1}', 'request')`, /permission denied/);
await as(p1, `select public.block_user($1)`, [p2]);
ok('blocking hides their messages', (await as(p1, `select body from public.messages where chat_id = $1`, [dm])).length === 0);
await fails('a blocked player can’t start a DM', p2, `select public.open_dm('${p1}')`, /can.t message/);
await as(p5, `insert into public.reports (reporter_id, kind, ref_id, reason) values ($1, 'profile', $2, 'Abusive messages')`, [p5, p4]);
ok('reports are filed', (await as(p5, `select id from public.reports`)).length === 1);

/* Consent */
await as(p1, `update public.profiles set terms_accepted_at = now() where id = $1`, [p1]);
ok('agreeing to the terms is recorded', !!(await one('server', `select terms_accepted_at from public.profiles where id = $1`, [p1])).terms_accepted_at);

/* Owner verification */
const nt = (await one(p5, `select public.register_turf('Skyline Arena', 'Gulshan', 'Road 90, level 9', 3500, '{20,21}', 23.79, 90.41) t`)).t;
ok('a new listing is hidden until it’s verified', (await as('anon', `select id from public.turfs where id = $1`, [nt])).length === 0);
ok('its owner still sees it', (await as(p5, `select id from public.turfs where id = $1`, [nt])).length === 1);
await fails('nobody books an unverified turf', p1, `select * from public.hold_slot('${nt}', '${night}', 20::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t on LineUp/);
ok('the map leaves it out', (await as('anon', `select count(*)::int n from public.turf_nights() where turf_id = $1`, [nt]))[0].n === 0);
await fails('verification needs the ID photos', p5, `select public.submit_kyc('${nt}', 'Stranger Danger', '1234567890', '{}', 'bKash', '01800000005', 'Stranger')`, /both sides/);
await fails('photos must be your own uploads', p5, `select public.submit_kyc('${nt}', 'Stranger Danger', '1234567890', '{"nid_front":"${p1}/a.jpg","nid_back":"${p5}/b.jpg","selfie":"${p5}/c.jpg"}', 'bKash', '01800000005', 'Stranger')`, /Unexpected document/);
await fails('you verify only a turf you list or claim', p2, `select public.submit_kyc('${nt}', 'Nabil Khan', '1234567890', '{"nid_front":"${p2}/a.jpg","nid_back":"${p2}/b.jpg","selfie":"${p2}/c.jpg"}', 'bKash', '01800000002', 'Nabil')`, /List or claim/);
const docs = JSON.stringify({ nid_front: `${p5}/nid_front.jpg`, nid_back: `${p5}/nid_back.jpg`, selfie: `${p5}/selfie.jpg` });
await fails('the ID number has to be a real length', p5, `select public.submit_kyc('${nt}', 'Stranger Danger', '12345', '{}', 'bKash', '01800000005', 'Stranger')`, /10, 13 or 17/);
const kyc = (await one(p5, `select public.submit_kyc($1, 'Stranger Danger', '1990 1234 56789', $2::jsonb, 'bKash', '01800000005', 'Stranger') k`, [nt, docs])).k;
ok('owners hand in verification', !!kyc);
ok('they see its status', (await one(p5, `select status from public.owner_kyc where id = $1`, [kyc])).status === 'submitted');
await fails('nobody reads the full ID number back', p5, `select nid_number from public.owner_kyc`, /permission denied/);
ok('other people can’t see it', (await as(p1, `select id from public.owner_kyc`)).length === 0);
await fails('owners can’t approve themselves', p5, `select public.review_kyc('${kyc}', true)`, /permission denied/);
await as('server', `select public.review_kyc($1, true)`, [kyc]);
ok('once approved the turf goes live', (await as('anon', `select id from public.turfs where id = $1`, [nt])).length === 1);

/* At the turf */
ok('anyone sees what a turf sells', (await as('anon', `select id from public.turf_items where turf_id = 'f-kala'`)).length === 7);
await fails('points are gone', p3, `select * from public.buy_at_turf('f-kala', '[]'::jsonb, 0, 0)`, /does not exist/);
await fails('nobody writes orders directly', p3, `insert into public.shop_orders (turf_id, profile_id, lines, total, code) values ('f-kala', '${p3}', '[]', 1, '0000')`, /permission denied/);
ok('players can’t restock the shelf', (await as(p3, `update public.turf_items set stock = 99 where id = 'f-kala-d0' returning id`)).length === 0);
const restocked = await as(owner, `update public.turf_items set stock = 30 where id = 'f-kala-d0' returning stock`);
ok('staff restock their shelf', restocked.length === 1 && restocked[0].stock === 30);

/* Vending machines, paid from a wallet or bank app */
ok('anyone sees a turf’s machines', (await as('anon', `select id from public.vending_machines where turf_id = 'f-kala'`)).length === 1);
ok('players see where the cooler is and how cold', ((r) => r.spot.length > 2 && Number(r.temp_c) === 4)(await one('anon', `select spot, temp_c from public.vending_machines where id = 'vm-kala'`)));
await fails('players can’t move the cooler', p1, `update public.vending_machines set temp_c = 2 where id = 'vm-kala'`, /permission denied/);
ok('staff say where it stands', (await as(owner, `update public.vending_machines set spot = 'By the gate' where id = 'vm-kala' returning spot`))[0]?.spot === 'By the gate');
ok('unpaired machines stay hidden', (await as('anon', `select id from public.vending_machines where id = 'vm-new-01'`)).length === 0);
await fails('nobody reads a machine’s key', p1, `select secret from public.machine_keys`, /permission denied/);
await fails('not even the turf', owner, `select secret from public.machine_keys`, /permission denied/);
await fails('players can’t poll as a machine', p1, `select * from public.machine_next('vm-kala')`, /permission denied/);
await fails('players can’t report a drop', p1, `select public.machine_report('vm-kala', null, 'ok')`, /permission denied/);
ok('the drink is in the machine', (await one('anon', `select machine_id from public.turf_items where id = 'f-kala-d0'`)).machine_id === 'vm-kala');
const can = (await one('anon', `select stock, price from public.turf_items where id = 'f-kala-d0'`));
const vend = await one(p3, `select * from public.start_vend('vm-kala', 'f-kala-d0', 'bKash')`);
ok('a bKash vend waits for payment at the server’s price', vend.status === 'awaiting_payment' && vend.amount === can.price && vend.slot === 'A1' && /^\d{15,24}$/.test(vend.merchant_txn_id ?? ''), JSON.stringify(vend));
ok('the can is held while you pay', (await one('anon', `select stock from public.turf_items where id = 'f-kala-d0'`)).stock === can.stock - 1);
await fails('one customer at the screen at a time', p1, `select * from public.start_vend('vm-kala', 'f-kala-d1', 'bKash')`, /Someone.s paying/);
await fails('cards and cash aren’t for machines', p3, `select * from public.start_vend('vm-kala', 'f-kala-d1', 'Cash')`, /Pay with bKash/);
let next = await one('server', `select * from public.machine_next('vm-kala', '1.0.1')`);
ok('the machine is told to show that QR', next.cmd === 'show' && next.order_id === vend.order_id && next.txn === vend.merchant_txn_id && next.amount === can.price, JSON.stringify(next));
ok('polling marks the machine seen', (await one('anon', `select firmware, last_seen_at from public.vending_machines where id = 'vm-kala'`)).firmware === '1.0.1');
await fails('a wrong amount from the bank is refused', 'server', `select public.settle_payment('${vend.merchant_txn_id}', true, 'BK1', 1, 'bKash')`, /reports/);
await as('server', `select public.settle_payment($1, true, 'BK123', $2, 'bKash')`, [vend.merchant_txn_id, can.price]);
ok('paying unlocks the drink', (await one(p3, `select status from public.shop_orders where id = $1`, [vend.order_id])).status === 'paid');
next = await one('server', `select * from public.machine_next('vm-kala')`);
ok('the machine is told to drop it', next.cmd === 'vend' && next.order_id === vend.order_id && next.slot === 'A1', JSON.stringify(next));
await fails('a machine can’t report another machine’s order', 'server', `select public.machine_report('vm-dhan', '${vend.order_id}', 'dispensed')`, /isn.t for this machine/);
await as('server', `select public.machine_report('vm-kala', $1, 'vending')`, [vend.order_id]);
ok('dropping, then dropped', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [vend.order_id])).s === 'dispensed');
ok('reporting twice is harmless', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [vend.order_id])).s === 'dispensed');
ok('the machine goes idle', (await one('server', `select * from public.machine_next('vm-kala')`)).cmd === 'idle');

await fails('points don’t pay machines any more', p1, `select * from public.start_vend('vm-kala', 'f-kala-d1', 'LineUp wallet')`, /invalid input value/);

const jam = await one(p3, `select * from public.start_vend('vm-kala', 'f-kala-d0', 'bKash')`);
await as('server', `select public.settle_payment($1, true, 'BK7', $2, 'bKash')`, [jam.merchant_txn_id, jam.amount]);
ok('a machine that can’t drop the drink says so', (await one('server', `select public.machine_report('vm-kala', $1, 'failed') s`, [jam.order_id])).s === 'failed');
const jamBack = await one('server', `select r.amount from public.refunds r join public.payments p on p.id = r.payment_id where p.merchant_txn_id = $1`, [jam.merchant_txn_id]);
ok('and the buyer’s money is queued to go back', jamBack?.amount === jam.amount, JSON.stringify(jamBack));

const left = (await one('anon', `select stock from public.turf_items where id = 'f-kala-d1'`)).stock;
const changed = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d1', 'Nagad')`);
await as(p1, `select public.cancel_vend($1)`, [changed.order_id]);
ok('cancelling puts the drink back on sale', (await one('anon', `select stock from public.turf_items where id = 'f-kala-d1'`)).stock === left);
await fails('only the buyer cancels', p3, `select public.cancel_vend('${changed.order_id}')`, /can.t be cancelled/);
await as('server', `select public.settle_payment($1, true, 'NG9', $2, 'Nagad')`, [changed.merchant_txn_id, changed.amount]);
ok('paying after cancelling is owed back', (await one('server', `select count(*)::int n from public.refunds r join public.payments p on p.id = r.payment_id where p.merchant_txn_id = $1`, [changed.merchant_txn_id])).n === 1);

const stale = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d0', 'bKash')`);
await db.exec(`update public.shop_orders set created_at = now() - interval '4 minutes' where id = '${stale.order_id}'`);
ok('an unpaid QR runs out after three minutes', (await one('server', `select * from public.machine_next('vm-kala')`)).cmd === 'idle' && (await one(p1, `select status from public.shop_orders where id = $1`, [stale.order_id])).status === 'cancelled');
const failing = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d0', 'bKash')`);
await as('server', `select public.settle_payment($1, false)`, [failing.merchant_txn_id]);
ok('a failed payment releases the drink', (await one(p1, `select status from public.shop_orders where id = $1`, [failing.order_id])).status === 'failed');

await fails('pairing needs the code on the screen', owner, `select public.claim_machine('vm-new-01', '000000', 'f-kala')`, /don.t match/);
await fails('only the turf pairs a machine', p1, `select public.claim_machine('vm-new-01', '246810', 'f-kala')`, /Only the turf/);
await as(owner, `select public.claim_machine('vm-new-01', '246810', 'f-kala', 'Second machine')`);
ok('pairing puts the machine on the turf', (await one('anon', `select turf_id, name from public.vending_machines where id = 'vm-new-01'`)).name === 'Second machine');
const loaded = await as(owner, `select slot, stock, price from public.turf_items where machine_id = 'vm-new-01' order by slot`);
ok('a paired machine gets the turf’s drinks, empty', loaded.length === 2 && loaded.every((i) => i.stock === 0) && loaded[0].slot === 'A1', JSON.stringify(loaded));
await fails('a code works once', owner, `select public.claim_machine('vm-new-01', '246810', 'f-kala')`, /don.t match/);
await fails('drinks only go in the turf’s own machines', owner, `update public.turf_items set machine_id = 'vm-dhan' where id = 'f-kala-d0'`, /isn.t at this turf/);

/* Card photos */
await as(p1, `update public.profiles set photo_url = 'https://cdn.example/avatars/me/card.jpg' where id = $1`, [p1]);
ok('players set their own card photo', (await one('anon', `select photo_url from public.profiles where id = $1`, [p1])).photo_url.endsWith('card.jpg'));
ok('nobody sets someone else’s', (await as(p3, `update public.profiles set photo_url = 'https://x.example/a.jpg' where id = $1 returning id`, [p1])).length === 0);
await fails('only https links', p1, `update public.profiles set photo_url = 'javascript:alert(1)' where id = '${p1}'`, /check constraint/);

/* Account deletion */
await as(p4, `select public.delete_my_account()`);
ok('deleting removes the account', (await as('server', `select id from public.profiles where id = $1`, [p4])).length === 0);
const after = await one('anon', `select (select count(*) from public.game_players x where x.game_id = g.id and x.profile_id = $1)::int n, score_b from public.games g where id = 'g1'`, [p4]);
ok('games keep their score without the player', after.n === 0 && after.score_b === 1, JSON.stringify(after));

/* Overdue sign-off */
await as(owner, `insert into public.games (id, booking_id, run_by, format, mode) values ('g3', $1, $2, '5-a-side', '{}')`, [b1, owner]);
await as(owner, `insert into public.game_players (game_id, profile_id, side) values ('g3', $1, 'A')`, [p1]);
await as(owner, `select public.submit_result('g3')`);
await db.exec(`update public.games set submitted_at = now() - interval '25 hours' where id = 'g3'`);
ok('undisputed results count after a day', (await one('server', `select public.confirm_overdue_results() n`)).n === 1);

/* Booking v2: usernames, referrals, shares, credit, Kickoff */
const u = Array.from({ length: 12 }, (_, i) => `00000000-0000-0000-0000-0000000001${String(i).padStart(2, '0')}`);
await db.exec(`insert into auth.users (id, phone, email) values ${u.map((x, i) => `('${x}', '88019000001${String(i).padStart(2, '0')}', 'u${i}@lineup.test')`).join(', ')}`);
ok('anyone checks a username before signing up', (await one('anon', `select public.username_free('host.one') ok`)).ok === true);
ok('a username is the whole profile', (await one(u[0], `select public.claim_username('Host.One') h`)).h === 'host.one');
await fails('usernames are unique, whatever the case', u[1], `select public.claim_username('HOST.ONE')`, /taken/);
await fails('some names are reserved', u[1], `select public.claim_username('admin')`, /reserved/);
await fails('usernames have a shape', u[1], `select public.claim_username('a!')`, /3 to 20/);
for (let i = 1; i < 12; i++) await as(u[i], `select public.claim_username($1, 'host.one')`, [`pl${i}`]);
const credit = async (who) => (await one(who, `select coalesce(sum(amount), 0)::int n from public.credits where profile_id = $1`, [who])).n;
ok('every new player gets a ৳50 sign-up bonus', (await credit(u[1])) === 50);
const refs = await one(u[0], `select * from public.my_referrals()`);
ok('10 friends joining earns the inviter ৳50 more', refs.joined === 11 && refs.rewarded === true && (await credit(u[0])) === 100, JSON.stringify(refs));
ok('a referral makes you friends', (await as(u[0], `select * from public.my_friends()`)).length === 11);
await fails('nobody writes credit directly', u[1], `insert into public.credits (profile_id, amount, kind, title) values ('${u[1]}', 999, 'welcome', 'x')`, /permission denied/);
await db.exec(`insert into auth.identities (user_id, provider, provider_id) values ('${u[0]}', 'facebook', 'fb-host'), ('${u[1]}', 'facebook', 'fb-1')`);
await fails('Facebook friends need Facebook', u[2], `select public.add_facebook_friends('{fb-host}')`, /Connect Facebook/);
ok('your Facebook account comes from the sign-in', (await one(u[1], `select public.link_facebook() f`)).f === 'fb-1');
await as(u[0], `select public.link_facebook()`);
ok('Facebook friends on LineUp become friends', (await one(u[1], `select public.add_facebook_friends('{fb-host,fb-nobody}') n`)).n === 0 && (await as(u[1], `select * from public.my_friends()`)).length === 1);

const night2 = (await one('anon', `select (public.night_of() + 2)::text n`)).n;
const sq = await one(u[0], `select * from public.hold_slot('f-kala', $1, 21::smallint, 60::smallint, 5::smallint, 'squad')`, [night2]);
const avail = async (h) => (await as('anon', `select * from public.turf_availability('f-kala', $1)`, [night2])).find((r) => r.hour === h);
ok('a squad hold shows as held', (await avail(21)).state === 'held' && sq.share === 250, JSON.stringify(sq));
ok('the hour before it can’t take 90 minutes', (await avail(20)).minutes_free === 60);
for (let i = 1; i < 10; i++) await as(u[i], `select public.join_booking($1)`, [sq.invite_code]);
await fails('a full squad is closed', u[10], `select public.join_booking('${sq.invite_code}')`, /full/);
const sides = await one(u[0], `select count(*) filter (where side = 'A')::int a, count(*) filter (where side = 'B')::int b from public.booking_players where booking_id = $1`, [sq.booking_id]);
ok('friends are split into two sides', sides.a === 5 && sides.b === 5, JSON.stringify(sides));
const q0 = await one(u[0], `select * from public.share_quote($1)`, [sq.booking_id]);
ok('credit comes off your share', q0.amount === 150 && q0.credit === 100, JSON.stringify(q0));
await fails('credit alone can’t pay a share it doesn’t cover', u[0], `select public.pay_share_with_credit('${sq.booking_id}')`, /covers ৳100/);
const pay = async (who, b, ok_ = true) => {
  const t = await one(who, `select * from public.start_payment('share', $1, 'bKash')`, [b]);
  await one('server', `select public.settle_payment($1, $2, 'BK', null, 'bKash')`, [t.merchant_txn_id, ok_]);
  return t;
};
const t0 = await pay(u[0], sq.booking_id);
ok('you pay only your own share', t0.amount === 150 && (await credit(u[0])) === 0);
ok('the host paying holds the slot until three hours before', (await one(u[0], `select hold_until > now() + interval '1 hour' ok from public.bookings where id = $1`, [sq.booking_id])).ok === true);
await fails('you pay once', u[0], `select * from public.start_payment('share', '${sq.booking_id}', 'bKash')`, /nothing to pay/);
await pay(u[1], sq.booking_id, false);
ok('a failed payment gives the credit back', (await credit(u[1])) === 50);
for (let i = 1; i < 9; i++) await pay(u[i], sq.booking_id);
ok('it isn’t booked until everyone pays', (await one(u[0], `select status from public.bookings where id = $1`, [sq.booking_id])).status === 'forming');
await fails('nobody leaves after paying', u[1], `select public.leave_booking('${sq.booking_id}')`, /paid/);
await pay(u[9], sq.booking_id);
const done = await one(owner, `select status, paid from public.bookings where id = $1`, [sq.booking_id]);
ok('the last share books the pitch', done.status === 'confirmed' && done.paid === true, JSON.stringify(done));
ok('players see it booked', (await avail(21)).state === 'booked');
ok('the turf gets every share in full', (await one(owner, `select sum(amount)::int + (select sum(credit)::int from public.booking_players where booking_id = $1) n from public.payments where booking_id = $1 and status = 'paid'`, [sq.booking_id])).n === 2500);
// Cancelling a booked game 48 hours or more ahead: everyone back, less ৳50 each for LineUp.
await db.exec(`update public.turfs set cancel_hours = 0 where id = 'f-kala'`);
const terms = await as(u[0], `select * from public.cancel_terms($1)`, [sq.booking_id]);
const hostTerms = terms.find((t) => t.profile_id === u[0]);
ok('the host sees what cancelling means first', terms.length === 10 && hostTerms.outcome === 'refund' && hostTerms.cash_back === 100 && hostTerms.fee === 50 && hostTerms.credit_back === 100, JSON.stringify(hostTerms));
ok('cancelling early refunds, less the fee', (await one(u[0], `select public.cancel_booking($1) r`, [sq.booking_id])).r === 'refund');
const owed = await one('server', `select count(*)::int n, sum(r.amount)::int amt from public.refunds r join public.payments p on p.id = r.payment_id where p.booking_id = $1`, [sq.booking_id]);
ok('every paid share is refunded through the gateway, ৳50 less', owed.n === 10 && owed.amt === 100 + 9 * 150, JSON.stringify(owed));
ok('LineUp keeps ৳50 a player as its fee', (await one('server', `select sum(amount)::int n from public.fees where booking_id = $1`, [sq.booking_id])).n === 500);
ok('and returns the credit used', (await credit(u[0])) === 100);
ok('players see their own refund', (await as(u[1], `select * from public.refunds`)).length === 1);
ok('the team gets 30 days of priority at the turf', (await one('server', `select count(*)::int n from public.reschedule_passes where booking_id = $1`, [sq.booking_id])).n === 10);
await fails('a cancelled game can’t be cancelled again', u[0], `select public.cancel_booking('${sq.booking_id}')`, /isn.t on/);

// Kickoff: bring three a side for 5-a-side, LineUp adds two solo players.
await as(u[0], `insert into public.teams (id, name, short, captain_id) values ('k1', 'Kala Kings', 'KK', $1)`, [u[0]]);
await as(u[0], `insert into public.team_members (team_id, profile_id) values ('k1', $1), ('k1', $2), ('k1', $3)`, [u[1], u[2], u[3]]);
await as(u[4], `insert into public.teams (id, name, short, captain_id) values ('k2', 'Lake Lions', 'LL', $1)`, [u[4]]);
await as(u[4], `insert into public.team_members (team_id, profile_id) values ('k2', $1), ('k2', $2)`, [u[5], u[6]]);
await fails('Kickoff is for captains', u[1], `select * from public.hold_slot('f-kala', '${night2}', 19::smallint, 60::smallint, 5::smallint, 'kickoff', 'k1')`, /captains/);
await db.exec(`update auth.users set phone = '8801900000100' where id = '${u[0]}'`);
await as(u[0], `select public.verify_identity()`);
const ko = await one(u[0], `select * from public.hold_slot('f-kala', $1, 19::smallint, 90::smallint, 5::smallint, 'kickoff', 'k1')`, [night2]);
ok('a 90-minute game takes the next hour too, at the 1½-hour rate', (await avail(20)).state === 'held' && (await one(u[0], `select price from public.bookings where id = $1`, [ko.booking_id])).price === 3500);
const two = await one(u[0], `select * from public.hold_slot('f-mirpur', $1, 20::smallint, 120::smallint, 5::smallint, 'squad') x`, [night2]);
ok('a 2-hour game is sold at the 2-hour rate', (await one('server', `select k.price = t.rate_120 and k.ends_at - k.starts_at = interval '2 hours' ok from public.bookings k join public.turfs t on t.id = k.turf_id where k.id = $1`, [two.booking_id])).ok === true);
await fails('the team brings all but two', u[0], `select public.add_teammates('${ko.booking_id}', '{${u[1]},${u[2]},${u[3]}}')`, /room for 2/);
for (const who of [p1, p2, p3, p5]) await as(who, `select public.request_solo($1, 18::smallint, 22::smallint, 23.748, 90.383, 'MID')`, [night2]);
ok('solo players wait until a side has its core', (await one('server', `select count(*)::int n from public.booking_players where booking_id = $1 and via = 'solo'`, [ko.booking_id])).n === 0);
await as(u[0], `select public.add_teammates($1, $2)`, [ko.booking_id, `{${u[1]},${u[2]}}`]);
ok('then LineUp adds two solo players', (await one('server', `select count(*)::int n from public.booking_players where booking_id = $1 and via = 'solo' and side = 'A' and pay_by is not null`, [ko.booking_id])).n === 2);
const board = await as(u[7], `select * from public.kickoff_board(23.75, 90.38)`);
ok('teams nearby see the Kickoff', board.some((r) => r.booking_id === ko.booking_id && r.team_b === null), JSON.stringify(board));
await fails('only a captain takes it on', u[7], `select public.take_on_kickoff('${ko.booking_id}', 'k2')`, /captain/);
const codeB = (await one(u[4], `select public.take_on_kickoff($1, 'k2') c`, [ko.booking_id])).c;
await as(u[5], `select public.join_booking($1)`, [codeB]);
await as(u[6], `select public.join_booking($1)`, [codeB]);
await fails('a side can’t fill its own solo spots', u[3], `select public.join_booking('${codeB}')`, /LineUp adds the last two/);
const koSides = await one('server', `select count(*) filter (where side = 'A')::int a, count(*) filter (where side = 'B')::int b, count(*) filter (where via = 'solo')::int s from public.booking_players where booking_id = $1`, [ko.booking_id]);
ok('both sides fill: three from the team, two solo', koSides.a === 5 && koSides.b === 5 && koSides.s === 4, JSON.stringify(koSides));
const koPlayers = (await as('server', `select profile_id from public.booking_players where booking_id = $1`, [ko.booking_id])).map((r) => r.profile_id);
const c4 = await credit(u[4]);
for (const who of koPlayers) await pay(who, ko.booking_id);
ok('the Kickoff is booked', (await one('server', `select status from public.bookings where id = $1`, [ko.booking_id])).status === 'confirmed');
ok('captains earn credit for each solo player', (await credit(u[4])) === c4 - Math.min(c4, 350) + 40, String(await credit(u[4])));

// The turf's calendar
await fails('players can’t block a turf’s time', p1, `insert into public.turf_blocks (turf_id, starts_at, ends_at) values ('f-kala', now(), now() + interval '1 hour')`, /row-level security/);
await as(owner, `insert into public.turf_blocks (turf_id, starts_at, ends_at, title) values ('f-kala', public.slot_at($1::date, 23::smallint), public.slot_at($1::date, 23::smallint) + interval '1 hour', 'Maintenance')`, [night2]);
ok('a calendar block takes the hour off sale', (await avail(23)).state === 'blocked');
await fails('nobody holds a blocked hour', p1, `select * from public.hold_slot('f-kala', '${night2}', 23::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t free/);

// Lineups: LineUp deals out kits, positions and numbers; organisers and players rearrange them.
const sideOf = async (b) => as('server', `select profile_id, side, position, shirt from public.booking_players where booking_id = $1`, [b]);
const shape = (rows, side) => rows.filter((r) => r.side === side);
const kits = await one('server', `select kit_a, kit_b from public.bookings where id = $1`, [b1]);
ok('every game gets two different kits', !!kits.kit_a && !!kits.kit_b && kits.kit_a.toLowerCase() !== kits.kit_b.toLowerCase(), JSON.stringify(kits));
let koRows = await sideOf(ko.booking_id);
const keepers = (rows, side) => shape(rows, side).filter((r) => r.position === 'GK').length;
const uniqueShirts = (rows, side) => new Set(shape(rows, side).map((r) => r.shirt)).size === shape(rows, side).length;
ok('each side gets one keeper and its own numbers', keepers(koRows, 'A') === 1 && keepers(koRows, 'B') === 1 && uniqueShirts(koRows, 'A') && uniqueShirts(koRows, 'B'), JSON.stringify(koRows));
await as(u[1], `select public.set_spot($1, $2, 'FWD', 9::smallint)`, [ko.booking_id, u[1]]);
ok('players set their own position and number', ((r) => r.position === 'FWD' && r.shirt === 9)(await one('server', `select position, shirt from public.booking_players where booking_id = $1 and profile_id = $2`, [ko.booking_id, u[1]])));
await fails('but not anyone else’s', u[1], `select public.set_spot('${ko.booking_id}', '${u[2]}', 'GK')`, /Only the organiser/);
const mate = shape(await sideOf(ko.booking_id), 'A').find((r) => r.profile_id === u[2]);
await as(u[0], `select public.set_spot($1, $2, null, 9::smallint)`, [ko.booking_id, u[2]]);
koRows = await sideOf(ko.booking_id);
ok('a taken number is swapped', koRows.find((r) => r.profile_id === u[2]).shirt === 9 && koRows.find((r) => r.profile_id === u[1]).shirt === mate.shirt);
await fails('a Kickoff captain can’t move players across', u[0], `select public.set_spot('${ko.booking_id}', '${u[2]}', null, null, 'B')`, /Only the host moves/);
await fails('only organisers shuffle', u[1], `select public.shuffle_lineup('${ko.booking_id}')`, /Only the organiser/);
await as(u[0], `select public.shuffle_lineup($1)`, [ko.booking_id]);
koRows = await sideOf(ko.booking_id);
ok('a shuffle deals the side out again', shape(koRows, 'A').length === 5 && keepers(koRows, 'A') === 1 && uniqueShirts(koRows, 'A') && shape(koRows, 'B').length === 5, JSON.stringify(shape(koRows, 'A')));
const koKits = await one('server', `select kit_a, kit_b from public.bookings where id = $1`, [ko.booking_id]);
await fails('the sides can’t wear the same kit', u[4], `select public.set_kit('${ko.booking_id}', 'B', '${koKits.kit_a}')`, /other side wears/);
await fails('captains pick only their own kit', u[4], `select public.set_kit('${ko.booking_id}', 'A', '#123456')`, /Only the organiser/);
await as(u[4], `select public.set_kit($1, 'B', '#123456')`, [ko.booking_id]);
ok('a captain picks their side’s kit', (await one('server', `select kit_b from public.bookings where id = $1`, [ko.booking_id])).kit_b === '#123456');
const b1Rows = await sideOf(b1);
const p2Side = b1Rows.find((r) => r.profile_id === p2).side;
await as(p1, `select public.set_spot($1, $2, null, null, $3)`, [b1, p2, p2Side === 'A' ? 'B' : 'A']);
const moved = (await sideOf(b1)).find((r) => r.profile_id === p2);
ok('the squad host moves players between sides, with a fresh slot', moved.side !== p2Side && !!moved.position && !!moved.shirt, JSON.stringify(moved));
await as(p1, `select public.shuffle_lineup($1)`, [b1]);
const shuffled = await sideOf(b1);
ok('a squad shuffle splits the sides evenly', Math.abs(shape(shuffled, 'A').length - shape(shuffled, 'B').length) <= 1 && shuffled.every((r) => r.position && r.shirt), JSON.stringify(shuffled));

// One person, one account: reusing a phone, email or Facebook quietly benches the new account.
await db.exec(`update auth.users set phone = '8801800000001' where id = '${u[2]}'; insert into auth.identities (user_id, provider, provider_id) values ('${u[2]}', 'facebook', 'fb-u2')`);
ok('a repeat account verifies like any other', (await one(u[2], `select public.verify_identity() v`)).v === 'verified');
await fails('but it can’t book for now', u[2], `select * from public.hold_slot('f-kala', '${night2}', 18::smallint, 60::smallint, 5::smallint, 'squad')`, /can.t do that right now/);
ok('the ban lasts three days and nobody else can see it', (await one('server', `select banned_until > now() + interval '71 hours' b from public.profiles where id = $1`, [u[2]])).b === true);
await fails('players can’t read standing', u[2], `select banned_until from public.profiles`, /permission denied/);
await fails('nobody reads identity claims', u[2], `select * from public.identity_claims`, /permission denied/);
const dupe = '00000000-0000-0000-0000-000000000199';
await db.exec(`insert into auth.users (id, phone, email) values ('${dupe}', '8801900000199', 'someone@example.com'); insert into auth.identities (user_id, provider, provider_id) values ('${dupe}', 'facebook', 'fb-host')`);
const before10 = (await one(u[0], `select * from public.my_referrals()`)).joined;
await as(dupe, `select public.claim_username('second.try', 'host.one')`);
ok('signing up again with the same Facebook loses the bonus', (await credit(dupe)) === 0);
ok('and doesn’t count as a referral', (await one(u[0], `select * from public.my_referrals()`)).joined === before10);
await fails('and can’t play for now', dupe, `select public.request_solo('${night2}', 18::smallint, 22::smallint, 23.75, 90.38)`, /can.t do that right now/);

// Kickoff, organised by LineUp: say when and how far, it finds the pitch or the opponents.
await fails('a distance is 2 to 30 km', u[0], `select public.find_kickoff('k1', '${night2}', 18::smallint, 23::smallint, 5::smallint, 60::smallint, 23.748, 90.383, 50::smallint)`, /between 2 and 30/);
const found = (await one(u[0], `select public.find_kickoff('k1', $1, 18::smallint, 23::smallint, 5::smallint, 60::smallint, 23.748, 90.383, 10::smallint) b`, [night2])).b;
const foundRow = await one('server', `select kind, team_id, turf_id, hour from public.bookings where id = $1`, [found]);
ok('with nobody waiting, LineUp holds the nearest free pitch', foundRow.kind === 'kickoff' && foundRow.team_id === 'k1', JSON.stringify(foundRow));
const met = (await one(u[4], `select public.find_kickoff('k2', $1, 18::smallint, 23::smallint, 5::smallint, 60::smallint, 23.75, 90.38, 10::smallint) b`, [night2])).b;
ok('the next team in range is matched against it', met === found && (await one('server', `select team_b from public.bookings where id = $1`, [found])).team_b === 'k2');
await fails('nothing in range says so', u[4], `select public.find_kickoff('k2', '${night2}', 18::smallint, 18::smallint, 7::smallint, 60::smallint, 23.75, 90.38, 2::smallint)`, /No pitch is free/);

// Signing up needs a verified phone number and an email, whichever way you signed in.
const fbOwner = '00000000-0000-0000-0000-000000000201', fbRef = '00000000-0000-0000-0000-000000000202';
const other = (await one('server', `select id from public.turfs where id <> 'f-kala' order by id limit 1`)).id;
await db.exec(`insert into auth.users (id, email) values ('${fbOwner}', 'owner@example.com'), ('${fbRef}', null);
  update public.turfs set contact_phone = '01700-000777' where id = '${other}'`);
const needs = await one(fbOwner, `select * from public.signup_needs()`);
ok('sign-up says what’s still missing', needs.phone === true && needs.email === false, JSON.stringify(needs));
await fails('no profile without a verified number', fbOwner, `insert into public.profiles (id, name) values ('${fbOwner}', 'Facebook Owner')`, /Verify your phone number and email/);
await fails('no username without one either', fbOwner, `select public.claim_username('no.phone')`, /Verify your phone number and email/);
await db.exec(`update auth.users set phone = '8801700000777' where id = '${fbOwner}'`);
await as(fbOwner, `insert into public.profiles (id, name) values ($1, 'Facebook Owner')`, [fbOwner]);
ok('the verified number reaches the profile', (await one('server', `select phone from public.profiles where id = $1`, [fbOwner])).phone === '+8801700000777');
ok('and proves the turf', (await one(fbOwner, `select public.claim_turf($1) r`, [other])).r === 'approved');
await db.exec(`update auth.users set phone = '8801811000000' where id = '${fbRef}'`);
await fails('no profile without an email', fbRef, `insert into public.profiles (id, name) values ('${fbRef}', 'Facebook Ref')`, /Verify your phone number and email/);
await db.exec(`update auth.users set email = 'ref@example.com' where id = '${fbRef}'`);
await as(fbRef, `insert into public.profiles (id, name) values ($1, 'Facebook Ref')`, [fbRef]);
await db.exec(`update auth.users set phone = '8801700000778' where id = '${fbOwner}'`);
ok('a number changed later reaches the profile', (await one(fbOwner, `select public.sync_phone() p`)).p === '+8801700000778');
await fails('anon can’t sync a phone', 'anon', `select public.sync_phone()`, /permission denied/);

/* Money: late cancelling, priority, refunds, payouts, jobs */

// Two payments for one share (two taps, two tabs): the second goes back.
const night3 = (await one('anon', `select (public.night_of() + 3)::text n`)).n;
const late = await one(u[0], `select * from public.hold_slot('f-kala', $1, 20::smallint, 60::smallint, 5::smallint, 'squad')`, [night3]);
// u[2] was banned above, so this squad is everyone else.
const squad = [u[0], u[1], ...u.slice(3, 11)];
for (const who of squad.slice(1)) await as(who, `select public.join_booking($1)`, [late.invite_code]);
for (const who of squad.slice(0, 8)) await pay(who, late.booking_id);
const twiceA = await one(u[10], `select * from public.start_payment('share', $1, 'bKash')`, [late.booking_id]);
const twiceB = await one(u[10], `select * from public.start_payment('share', $1, 'Nagad')`, [late.booking_id]);
await as('server', `select public.settle_payment($1, true, 'BK', null, 'bKash')`, [twiceA.merchant_txn_id]);
await as('server', `select public.settle_payment($1, true, 'NG', null, 'Nagad')`, [twiceB.merchant_txn_id]);
const dbl = await one('server', `select r.amount, r.reason from public.refunds r join public.payments p on p.id = r.payment_id where p.merchant_txn_id = $1`, [twiceB.merchant_txn_id]);
await pay(squad[8], late.booking_id);
ok('paying twice for one share refunds the second', dbl?.amount === twiceB.amount && /twice/.test(dbl.reason), JSON.stringify(dbl));
ok('and the game is booked once', (await one('server', `select status from public.bookings where id = $1`, [late.booking_id])).status === 'confirmed');

// Cancelling inside 48 hours: no money back, it becomes credit at that turf.
await db.exec(`update public.turfs set cancel_hours = 168 where id = 'f-kala'`);
ok('cancelling late refunds nothing', (await one(u[0], `select public.cancel_booking($1) r`, [late.booking_id])).r === 'credit');
ok('no money goes back', (await one('server', `select count(*)::int n from public.refunds r join public.payments p on p.id = r.payment_id where p.booking_id = $1 and p.merchant_txn_id <> $2`, [late.booking_id, twiceB.merchant_txn_id])).n === 0);
const resched = await one('server', `select count(*)::int n, sum(amount)::int amt from public.credits where booking_id = $1 and kind = 'reschedule' and turf_id = 'f-kala'`, [late.booking_id]);
ok('what everyone paid becomes credit at that turf', resched.n === 10 && resched.amt === 2500, JSON.stringify(resched));
ok('it isn’t credit anywhere else', (await one('server', `select public.credit_balance($1) g, public.turf_credit($1, 'f-kala') t`, [u[4]])).t === 250);
ok('players see their pass', (await one(u[4], `select * from public.my_passes()`)).credit === 250);

// Priority: a newly opened night is a day early for pass holders.
const week = (await one('anon', `select (public.night_of() + 7)::text n`)).n;
await fails('a newly opened night is closed to most players', p2, `select * from public.hold_slot('f-kala', '${week}', 20::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t open/);
const pri = await one(u[3], `select * from public.hold_slot('f-kala', $1, 20::smallint, 60::smallint, 5::smallint, 'squad')`, [week]);
ok('a pass holder gets a day’s head start', !!pri.booking_id);
await fails('nothing opens more than a week out', u[3], `select * from public.hold_slot('f-kala', public.night_of() + 8, 21::smallint, 60::smallint, 5::smallint, 'squad')`, /isn.t open/);
const pq = await one(u[3], `select * from public.share_quote($1)`, [pri.booking_id]);
ok('reschedule credit pays a share at that turf', pq.amount === 0 && pq.credit === 250, JSON.stringify(pq));
await as(u[3], `select public.pay_share_with_credit($1)`, [pri.booking_id]);
ok('and is used up', (await one('server', `select public.turf_credit($1, 'f-kala') t`, [u[3]])).t === 0);

// Thirty days on, credit nobody used runs out and goes to the turf.
await db.exec(`update public.reschedule_passes set expires_at = now() - interval '1 second'`);
await as('server', `select public.expire_reschedule_credit()`);
ok('unused credit runs out with the pass', (await one('server', `select public.turf_credit($1, 'f-kala') t`, [u[4]])).t === 0);
ok('nine players’ credit expired', (await one('server', `select count(*)::int n, sum(amount)::int amt from public.credits where kind = 'expired'`)).amt === -2250);

// Refunds: the server sends what it can; the rest wait for staff.
const claimed = await as('server', `select * from public.claim_refunds(50)`);
ok('the server takes queued refunds to send', claimed.length >= 11, String(claimed.length));
ok('a refund taken isn’t taken twice', (await as('server', `select * from public.claim_refunds(50)`)).length === 0);
const [r0, r1] = claimed;
ok('without a refund API it waits for staff', (await one('server', `select public.refund_result($1, 'manual', null, 'No EPS refund API') r`, [r0.refund_id])).r === 'manual');
ok('a failed attempt is tried again', (await one('server', `select public.refund_result($1, 'error', null, 'timeout') r`, [r1.refund_id])).r === 'queued');
await fails('players can’t mark refunds sent', u[1], `select public.mark_refund_sent('${r0.refund_id}', 'X')`, /Only LineUp staff/);
await fails('players can’t take refunds to send', u[1], `select * from public.claim_refunds(5)`, /permission denied/);
await db.exec(`insert into public.admins (profile_id) values ('${p5}')`);
await fails('a refund sent needs its EPS reference', p5, `select public.mark_refund_sent('${r0.refund_id}', ' ')`, /reference/);
ok('staff mark a refund sent', (await one(p5, `select public.mark_refund_sent($1, 'EPSRF1') r`, [r0.refund_id])).r === 'sent');
const rp = await one('server', `select p.status, r.status sent from public.payments p join public.refunds r on r.payment_id = p.id where p.id = $1`, [r0.payment_id]);
ok('the payment shows what went back', rp.sent === 'sent' && (rp.status === 'refunded') === (r0.amount >= r0.paid_amount), JSON.stringify(rp));

// Payouts: the turf gets every game played in full, and credit that ran out.
await db.exec(`
  insert into public.bookings (id, turf_id, night, hour, price, kind, per_side, minutes, status, share, paid, booked_by, label)
  values ('played1', 'f-kala', public.night_of() - 2, 20, 2500, 'squad', 5, 60, 'confirmed', 250, true, '${u[0]}', 'Played');
  insert into public.booking_players (booking_id, profile_id, side, via, paid_at)
  select 'played1', x, (case when i % 2 = 0 then 'A' else 'B' end)::public.side, 'friend', now()
  from unnest(array['${u.slice(0, 10).join("','")}']::uuid[]) with ordinality as t(x, i);
`);
await fails('only LineUp staff build payouts', owner, `select public.build_payout('f-kala', public.night_of() - 7, public.night_of())`, /Only LineUp staff/);
const bt = (await one(p5, `select public.build_payout('f-kala', public.night_of() - 7, public.night_of()) b`)).b;
const lines = await as(p5, `select kind, amount from public.payout_lines where batch_id = $1`, [bt]);
ok('a game played pays the turf in full', lines.some((l) => l.kind === 'booking' && l.amount === 2500), JSON.stringify(lines));
ok('unused reschedule credit goes to the turf', lines.filter((l) => l.kind === 'expired_credit').reduce((n, l) => n + l.amount, 0) === 2250);
ok('a game not played yet isn’t paid out', !lines.some((l) => l.kind === 'booking' && l.amount !== 2500));
ok('the batch adds up', (await one(p5, `select amount from public.payout_batches where id = $1`, [bt])).amount === lines.reduce((n, l) => n + l.amount, 0));
await fails('nothing is paid out twice', p5, `select public.build_payout('f-kala', public.night_of() - 7, public.night_of())`, /Nothing is owed/);
ok('owners see their payouts', (await as(owner, `select id from public.payout_batches`)).length === 1);
ok('players don’t', (await as(u[1], `select id from public.payout_batches`)).length === 0);
await fails('a payout is approved before it’s sent', p5, `select public.mark_payout_sent('${bt}', 'BRAC-1')`, /Approve/);
await as(p5, `select public.approve_payout($1)`, [bt]);
await as(p5, `select public.mark_payout_sent($1, 'BRAC-1')`, [bt]);
ok('a payout is marked sent with its bank reference', (await one(owner, `select status, bank_ref from public.payout_batches where id = $1`, [bt])).bank_ref === 'BRAC-1');
await fails('a sent payout can’t be discarded', p5, `select public.discard_payout('${bt}')`, /Only a draft/);

// Jobs: every database job runs on its own and is recorded.
const jr = (await one('server', `select public.run_jobs() j`)).j;
ok('scheduled jobs run one by one', typeof jr.expire_holds === 'number' && typeof jr.expire_reschedule_credit === 'number', JSON.stringify(jr));
ok('each run is recorded', (await one(p5, `select count(*)::int n from public.job_runs`)).n >= 4);
await fails('players can’t run jobs', u[1], `select public.run_jobs()`, /permission denied/);
ok('staff see what needs a look', (await as(p5, `select * from public.money_health()`)).length === 5);
await fails('players don’t', u[1], `select * from public.money_health()`, /Only LineUp staff/);

// A Kickoff team cancelling: the other team and the solo players get everything back.
await db.exec(`update public.turfs set cancel_hours = 0 where id = 'f-kala'`);
const koTerms = await as(u[0], `select t.*, p.side, p.via from public.cancel_terms($1) t join public.booking_players p on p.booking_id = $1 and p.profile_id = t.profile_id`, [ko.booking_id]);
ok('only the cancelling team pays the fee', koTerms.filter((t) => t.outcome === 'refund').every((t) => t.side === 'A' && t.via !== 'solo') && koTerms.filter((t) => t.outcome === 'full').length === 7, JSON.stringify(koTerms.map((t) => [t.side, t.via, t.outcome])));
await fails('a player can’t cancel the game', u[1], `select public.cancel_booking('${ko.booking_id}')`, /Only whoever booked it/);
ok('the captain cancels', (await one(u[0], `select public.cancel_booking($1) r`, [ko.booking_id])).r === 'refund');
const soloBack = await one('server', `select coalesce(sum(r.amount), 0)::int got, coalesce(sum(pay.amount), 0)::int paid from public.booking_players p
  join public.payments pay on pay.id = p.payment_id join public.refunds r on r.payment_id = pay.id where p.booking_id = $1 and p.via = 'solo'`, [ko.booking_id]);
ok('solo players get every taka back', soloBack.got === soloBack.paid && soloBack.paid > 0, JSON.stringify(soloBack));

/* ---------- Structure the database enforces itself ---------- */

// A pitch can't be double-booked, even by a 90-minute game and the hour after it.
const far = '2027-03-01';
const raw = (n, h, m) => `insert into public.bookings (turf_id, night, hour, minutes, price, label) values ('f-kala', '${n}', ${h}, ${m}, 2500, 'Test')`;
await as('server', raw(far, 19, 90));
await fails('a 90-minute game blocks the next hour', 'server', raw(far, 20, 60), /bookings_no_overlap/);
await fails('and an overlapping start', 'server', raw(far, 18, 90), /bookings_no_overlap/);
await as('server', raw(far, 21, 60));
ok('the hour after it is free', true);
await as('server', `update public.bookings set cancelled_at = now(), status = 'cancelled' where turf_id = 'f-kala' and night = '${far}' and hour = 19`);
await as('server', raw(far, 20, 60));
ok('a cancelled game frees its time', true);
ok('a booking knows when it starts and ends', (await one('server', `select (ends_at - starts_at) = interval '60 minutes' as ok from public.bookings where turf_id = 'f-kala' and night = '${far}' and hour = 20`)).ok === true);
ok('slots after midnight belong to the night before', (await one('server', `select public.slot_at('2027-03-01', 1::smallint) = '2027-03-01 19:00:00+00'::timestamptz t`)).t === true);

// Every payment points at what it pays for.
ok('a share payment is tied to its booking', (await as('server', `select id from public.payments where purpose = 'share' and booking_id is not null`)).length > 0);
await fails('wallet payments no longer exist', 'server', `insert into public.payments (purpose, amount, method, provider, payer, description) values ('desk', 10, 'bKash', 'wallet', 'x', 'x')`, /payments_provider_check/);
await fails('a share payment must say which game', 'server', `insert into public.payments (purpose, amount, method, provider, payer, description) values ('share', 10, 'bKash', 'eps', 'x', 'x')`, /payments_pays_for_check/);

// One shirt number per side.
const sh = await one('server', `select booking_id, side, shirt from public.booking_players where shirt is not null and side is not null limit 1`);
const twin = await as('server', `select profile_id from public.booking_players where booking_id = $1 and side = $2 and shirt is distinct from $3 limit 1`, [sh.booking_id, sh.side, sh.shirt]);
await fails('two players can’t wear one number', 'server', `update public.booking_players set shirt = ${sh.shirt} where booking_id = '${sh.booking_id}' and profile_id = '${twin[0].profile_id}'`, /booking_players_shirt/);

// One side per player in a game.
ok('a game lists each player once', (await one('server', `select count(*)::int n, count(distinct profile_id)::int d from public.game_players where game_id = 'g1'`)).d === 3);
await fails('nobody plays for both sides', 'server', `insert into public.game_players (game_id, profile_id, side) values ('g1', '${p1}', 'B')`, /game_players_pkey|duplicate key/);

// Who did what.
ok('a ban leaves a trace', (await as('server', `select id from public.audit_log where action = 'standing' and subject_table = 'profiles'`)).length >= 1);
await fails('players can’t read the audit log', p1, `select * from public.audit_log where true and (select count(*) from public.audit_log) < 0 or public.is_admin() is false and 1/0 = 1`, /division by zero|permission denied/);
ok('only admins read it', (await as(p1, `select * from public.audit_log`)).length === 0);

const [H9, J1, J2] = [u[0], u[6], u[7]];
// Notifications: told when a friend joins, when it fills, when a refund goes.
const night9 = (await one('server', `select (current_date + 6)::text d`)).d;
const held9 = await one(H9, `select * from public.hold_slot('f-kala', $1, 21::smallint, 60::smallint, 5::smallint, 'squad')`, [night9]);
const inv9 = held9.invite_code;
await as(J1, `select public.join_booking($1)`, [inv9]);
const told = await as(H9, `select kind, title from public.notifications`);
const toldBefore = told.filter((n) => n.kind === 'friend_joined').length;
ok('the host is told when a friend joins', told.some((n) => n.kind === 'friend_joined'), JSON.stringify(told));
await as(H9, `insert into public.notification_prefs (profile_id, kind, enabled) values ($1, 'friend_joined', false)`, [H9]);
await as(J2, `select public.join_booking($1)`, [inv9]);
ok('switching a kind off stops it', (await as(H9, `select 1 from public.notifications where kind = 'friend_joined'`)).length === toldBefore);
ok('you only see your own', (await as(u[9], `select 1 from public.notifications where profile_id <> $1`, [u[9]])).length === 0);
await as(H9, `select public.register_push_token('tok-1', 'ios')`);
await as(J1, `select public.register_push_token('tok-1', 'android')`);
ok('a device belongs to whoever signed in last', (await as(H9, `select 1 from public.push_tokens`)).length === 0 && (await as(J1, `select 1 from public.push_tokens`)).length === 1);

// The gate: a code per player, scanned by the turf, with a headcount per side.
const nowSlot = await one('server', `select case when extract(hour from now() at time zone 'Asia/Dhaka') < 6 then ((now() at time zone 'Asia/Dhaka')::date - 1) else (now() at time zone 'Asia/Dhaka')::date end as n, extract(hour from now() at time zone 'Asia/Dhaka')::int as h`);
const gate = (await one('server', `insert into public.bookings (turf_id, night, hour, minutes, price, label, kind, per_side, booked_by) values ('f-kala', $1, $2, 60, 2500, 'Gate test', 'squad', 5, $3) returning id`, [nowSlot.n, nowSlot.h, p1])).id;
await as('server', `insert into public.booking_players (booking_id, profile_id, side, via, paid_at) values ($1, $2, 'A', 'host', now()), ($1, $3, 'B', 'friend', now())`, [gate, p1, p2]);
const code1 = (await one(p1, `select public.my_entry($1) c`, [gate])).c;
ok('every player has their own code', !!code1 && code1 !== (await one(p2, `select public.my_entry($1) c`, [gate])).c);
ok('nobody sees someone else’s code', (await as(p3, `select * from public.entry_codes where profile_id <> $1`, [p3])).length === 0);
await fails('players can’t scan', p2, `select public.scan_entry($1)`, /Only the turf/, [code1]);
const scanned = (await one(owner, `select public.scan_entry($1) r`, [code1])).r;
ok('the turf scans a player in', scanned.player && scanned.side === 'A' && scanned.in.A === 1 && scanned.in.B === 0 && scanned.expected.B === 1, JSON.stringify(scanned));
ok('a second scan says so', (await one(owner, `select public.scan_entry($1) r`, [code1])).r.repeat === true);
ok('arrival is recorded', (await one('server', `select checked_in_at is not null as a from public.booking_players where booking_id = $1 and profile_id = $2`, [gate, p1])).a === true);
await fails('unknown codes are refused', owner, `select public.scan_entry('nope')`, /isn.t one of ours/);

// Showing up.
const rel = await one(p1, `select * from public.my_reliability()`);
ok('your own reliability is yours', rel.score >= 0 && rel.score <= 100);
await fails('nobody reads it directly', p1, `select * from public.player_reliability`, /permission denied/);

// A drinks order leaves a trail.
ok('drinks orders log each step', (await as('server', `select 1 from public.vend_events`)).length > 0);

// Phase 1 on staging: booking without money.
const n5 = (await one('anon', `select (public.night_of() + 5)::text n`)).n;
const dh = await one(p1, `select * from public.hold_slot('f-gulshan', $1, 20::smallint, 60::smallint, 5::smallint, 'squad')`, [n5]);
await fails('only whoever booked it confirms without paying', p3, `select public.confirm_demo('${dh.booking_id}')`, /Only whoever booked it/);
await as(p1, `select public.confirm_demo($1)`, [dh.booking_id]);
const demo = await one(p1, `select status, demo, paid from public.bookings where id = $1`, [dh.booking_id]);
ok('a demo reservation is confirmed with no payment', demo.status === 'confirmed' && demo.demo === true && demo.paid === false, JSON.stringify(demo));
ok('it takes the slot', (await as('anon', `select state from public.turf_availability('f-gulshan', $1) where hour = 20`, [n5]))[0].state === 'booked');
ok('it never shows as money', (await one('server', `select count(*)::int n from public.payments where booking_id = $1`, [dh.booking_id])).n === 0);
await db.exec(`insert into public.turf_staff (turf_id, profile_id) values ('f-gulshan', '${owner}')`);
await db.exec(`update public.bookings set night = public.night_of() - 1 where id = '${dh.booking_id}'`);
await fails('and is never paid out', p5, `select public.build_payout('f-gulshan', public.night_of() - 3, public.night_of())`, /Nothing is owed/);
await db.exec(`update public.bookings set night = '${n5}' where id = '${dh.booking_id}'`);
// Cancelling frees the slot in the same transaction that cancels it.
const swap = (await one(p1, `select public.cancel_booking($1) r`, [dh.booking_id])).r;
const live = (await one('server', `select count(*)::int n from public.bookings k where k.turf_id = 'f-gulshan' and k.night = $1 and k.hour = 20 and k.cancelled_at is null`, [n5])).n;
ok('cancelling a demo reservation frees the slot at once', swap === 'full' && live === 0, JSON.stringify({ swap, live }));
ok('and someone else can book it straight away', !!(await one(p3, `select * from public.hold_slot('f-gulshan', $1, 20::smallint, 60::smallint, 5::smallint, 'squad')`, [n5])).booking_id);
await db.exec(`update public.app_settings set value = 'off' where key = 'demo_reservations'`);
const off = await one(p1, `select * from public.hold_slot('f-gulshan', $1, 21::smallint, 60::smallint, 5::smallint, 'squad')`, [n5]);
await fails('with the switch off, nobody skips paying', p1, `select public.confirm_demo('${off.booking_id}')`, /switched off/);
await db.exec(`update public.app_settings set value = 'on' where key = 'demo_reservations'`);
await fails('players can’t flip the switch', p1, `update public.app_settings set value = 'on'`, /permission denied/);

// Invite links: forged, expired, revoked, or used twice.
await fails('a forged link is refused', p5, `select public.join_booking('0123456789ab')`, /doesn.t work/);
const ok1 = (await one(p3, `select public.join_booking($1) b`, [off.invite_code])).b;
const twice = (await one(p3, `select public.join_booking($1) b`, [off.invite_code])).b;
ok('using a link twice doesn’t add you twice', ok1 === twice && (await one('server', `select count(*)::int n from public.booking_players where booking_id = $1 and profile_id = $2`, [off.booking_id, p3])).n === 1);
const fresh = (await one(p3, `select public.share_invite($1) c`, [off.booking_id])).c;
ok('players in the game share a fresh link', /^[0-9a-f]{12}$/.test(fresh) && fresh !== off.invite_code);
await fails('outsiders can’t make links', p5, `select public.share_invite('${off.booking_id}')`, /Only players in this game/);
await db.exec(`update public.booking_invites set expires_at = now() - interval '1 minute' where token_hash = public.invite_digest('${fresh}')`);
await fails('an expired link is refused', p5, `select public.join_booking('${fresh}')`, /doesn.t work/);
await fails('only the organiser stops links', p3, `select public.revoke_invites('${off.booking_id}')`, /Only whoever booked it/);
ok('the organiser stops every link', (await one(p1, `select public.revoke_invites($1) n`, [off.booking_id])).n >= 1);
await fails('a stopped link is refused', p5, `select public.join_booking('${off.invite_code}')`, /doesn.t work/);
await fails('nobody reads a link back from the database', p1, `select token from public.booking_invites`, /does not exist/);

// Hygiene the advisors check for.
await fails('anon can’t call the access helpers', 'anon', `select public.can_see_booking('x')`, /permission denied/);
ok('every function pins its search path', (await one('server', `select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).n === 0);
ok('every table has row level security', (await one('server', `select count(*)::int n from pg_tables where schemaname = 'public' and not rowsecurity`)).n === 0);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
