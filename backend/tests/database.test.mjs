/**
 * Runs the Supabase migrations in an in-memory Postgres (PGlite) and checks
 * who can see and change what, as each kind of user: owner, referee,
 * captains, players, a stranger, anon and the server.
 *
 *   npm run test:db
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite();

// What Supabase provides: the auth schema, auth.uid(), the API roles and the realtime publication.
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, phone text);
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
    ('${owner}', '8801700000001'), ('${rumi}', '8801913552210'), ('${kamrul}', '8801711204455'),
    ('${p1}', '8801800000001'), ('${p2}', '8801800000002'), ('${p3}', '8801800000003'), ('${p4}', '8801800000004'), ('${p5}', '8801800000005');
  update public.turfs set contact_phone = '01700-000001' where id = 'f-kala';
`);
for (const [u, name] of [[owner, 'Mizan'], [rumi, 'Rumi'], [kamrul, 'Kamrul'], [p1, 'Rafi'], [p2, 'Nabil'], [p3, 'Tasnia'], [p4, 'Mahin'], [p5, 'Stranger']]) {
  await as(u, `insert into public.profiles (id, name) values ($1, $2)`, [u, name]);
}

/* Accounts and turfs */
const linked = await one('server', `select profile_id from public.referees where id = 'ref-rumi'`);
ok('a referee signing in with their number is linked', linked.profile_id === rumi);
ok('owner proves the turf with the listed number', (await one(owner, `select public.claim_turf('f-kala') r`)).r === 'approved');
ok('someone else claiming it waits for review', (await one(p5, `select public.claim_turf('f-kala') r`)).r === 'pending');
await fails('anon can’t read phone numbers', 'anon', `select phone from public.profiles`, /permission denied/);
ok('anon can read player cards', (await as('anon', `select name from public.profiles`)).length === 8);
await fails('players can’t list turf contact numbers', p1, `select contact_phone from public.turfs`, /permission denied/);
ok('players can’t change a turf’s price', (await as(p1, `update public.turfs set price_per_hour = 100 where id = 'f-kala' returning id`)).length === 0);
const priced = await as(owner, `update public.turfs set price_per_hour = 2500 where id = 'f-kala' returning price_per_hour`);
ok('staff change their own price', priced.length === 1);

/* Referees */
ok('re-adding a referee by number reuses them', (await one(owner, `select public.add_referee('f-kala', 'Rumi C', '01913-552210', 400) r`)).r === 'ref-rumi');
const newRef = (await one(owner, `select public.add_referee('f-kala', 'Test Ref', '01811000000', 300) r`)).r;
ok('staff add a new referee', !!newRef);
ok('staff see their referees’ numbers', (await as(owner, `select * from public.turf_referees('f-kala')`)).some((r) => r.phone === '+8801811000000'));
await fails('others can’t see referee numbers', p5, `select * from public.turf_referees('f-kala')`, /Only the turf/);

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
const b1 = (await one(p1, `select public.book_slot('f-kala', $1, 20::smallint, 't1') b`, [night])).b;
const booking = await one(p1, `select price, label, paid from public.bookings where id = $1`, [b1]);
ok('the server sets the price', booking.price === 2500 && booking.label === 'Dhanmondi Lake FC', JSON.stringify(booking));
ok('the team is on the booking', (await as(p2, `select 1 from public.booking_players where booking_id = $1`, [b1])).length === 2);
await fails('the same slot can’t be booked twice', p3, `select public.book_slot('f-kala', '${night}', 20::smallint)`, /just booked/);
await fails('you can’t book an hour the turf doesn’t sell', p3, `select public.book_slot('f-kala', '${night}', 15::smallint)`, /doesn’t sell|doesn't sell/);
ok('outsiders can’t see the booking', (await as(p5, `select * from public.bookings where id = $1`, [b1])).length === 0);
ok('tonight’s slots load for every turf at once', (await as('anon', `select count(distinct turf_id)::int n from public.turf_nights()`))[0].n === 10);
ok('anyone sees the slot is taken', (await as('anon', `select taken from public.turf_night('f-kala', $1) where hour = 20`, [night]))[0].taken === true);
await fails('players can’t mark their own booking paid', p1, `update public.bookings set paid = true where id = '${b1}' returning id`, /permission denied/);
await fails('players can’t call the staff payment function', p1, `select public.mark_booking_paid('${b1}')`, /Only the turf/);
await fails('check-in waits for the slot time', p1, `select public.check_in('${b1}', 23.748, 90.383)`, /Check-in opens/);

/* Referee assignment */
await as(owner, `select public.assign_referee($1, 'ref-rumi')`, [b1]);
ok('the referee sees their assignment', (await as(rumi, `select id from public.bookings where id = $1`, [b1])).length === 1);
await db.exec(`insert into public.turf_staff (turf_id, profile_id) values ('f-hatir', '${owner}')`);
const b2 = (await one(owner, `select public.book_slot('f-hatir', $1, 20::smallint, null, 'Walk-in team') b`, [night])).b;
await fails('a referee can’t be at two pitches at once', owner, `select public.assign_referee('${b2}', 'ref-rumi')`, /already has a match/);
await fails('a referee must cover the turf', owner, `select public.assign_referee('${b1}', 'ref-biplob')`, /doesn't cover|doesn’t cover/);

/* Refereed game and sign-off */
await fails('an outsider can’t start a game', p5, `insert into public.games (id, booking_id, run_by, format, mode, side_a, side_b) values ('gx', '${b1}', '${p5}', '5-a-side', '{}', '{}', '{}')`, /row-level security/);
await fails('the app can’t choose a game’s turf', rumi, `insert into public.games (id, booking_id, run_by, format, mode, turf_id) values ('gy', '${b1}', '${rumi}', '5-a-side', '{}', 'f-gulshan')`, /permission denied/);
await as(rumi, `insert into public.games (id, booking_id, run_by, format, mode, side_a, side_b) values ('g1', $1, $2, '5-a-side', '{"kind":"timed","halves":2,"halfMin":25}', $3, $4)`, [b1, rumi, `{${p1},${p2}}`, `{${p3},${p4}}`]);
ok('a game takes its turf from the booking', (await one('anon', `select turf_id from public.games where id = 'g1'`)).turf_id === 'f-kala');
const ev = (n, type, side, player, extra = '') => as(rumi, `insert into public.game_events (id, game_id, type, side, player_id, period, clock_ms${extra ? ', detail' : ''}) values ('e${n}', 'g1', '${type}', '${side}', '${player}', 1, ${n * 1000}${extra ? `, '${extra}'` : ''})`);
await ev(1, 'goal', 'A', p1);
await ev(2, 'goal', 'A', p1, 'penalty');
await ev(3, 'goal', 'A', p3, 'own_goal');
await ev(4, 'goal', 'B', p4);
await ev(5, 'yellow', 'B', p4);
await as(rumi, `update public.game_events set clock_ms = 0 where id = 'e1' returning id`).then(
  () => ok('events can’t be edited, only undone', false),
  (e) => ok('events can’t be edited, only undone', /permission denied/.test(e.message), e.message),
);
let g = await one('anon', `select score_a, score_b, result from public.games where id = 'g1'`);
ok('the score follows the timeline (own goal counts for A)', g.score_a === 3 && g.score_b === 1, JSON.stringify(g));
await as(rumi, `delete from public.game_events where id = 'e2'`);
g = await one('anon', `select score_a from public.games where id = 'g1'`);
ok('undo rescores', g.score_a === 2);
await fails('players can’t log events in someone else’s game', p1, `insert into public.game_events (id, game_id, type, period, clock_ms) values ('ex', 'g1', 'goal', 1, 1)`, /row-level security/);
await fails('players can’t submit the result', p1, `select public.submit_result('g1')`, /Only the referee/);
await as(rumi, `select public.submit_result('g1')`);
await fails('the timeline is locked after hand-in', rumi, `insert into public.game_events (id, game_id, type, side, period, clock_ms) values ('e9', 'g1', 'goal', 'B', 2, 1)`, /row-level security/);
await fails('the referee can’t confirm their own result', rumi, `select public.confirm_result('g1')`, /Only the two captains/);
ok('one side confirming isn’t enough', (await one(p2, `select public.confirm_result('g1') r`)).r === 'submitted');
await fails('a side signs off once', p1, `select public.confirm_result('g1')`, /already signed off/);
ok('both sides confirming makes it count', (await one(p4, `select public.confirm_result('g1') r`)).r === 'confirmed');
const s1 = await one('anon', `select * from public.player_stats where profile_id = $1`, [p1]);
ok('player stats come from confirmed games', s1.goals === 1 && s1.wins === 1 && s1.matches === 1, JSON.stringify(s1));
const s3 = await one('anon', `select * from public.player_stats where profile_id = $1`, [p3]);
ok('an own goal isn’t a goal for the player', s3.goals === 0 && s3.own_goals === 1 && s3.losses === 1, JSON.stringify(s3));

/* Cup fixture */
await as(owner, `insert into public.tournaments (id, name, turf_id, format, status, starts_on, ends_on, entry_fee, organiser, max_teams) values ('tr1', 'Kalabagan Winter Cup', 'f-kala', '5-a-side', 'registering', current_date, current_date + 14, 1000, 'Kalabagan Cage', 8)`);
await fails('players can’t create cups at a turf', p1, `insert into public.tournaments (id, name, turf_id, format, starts_on, ends_on, organiser, max_teams) values ('trx', 'Fake', 'f-kala', '5-a-side', current_date, current_date, 'x', 4)`, /row-level security/);
ok('captains enter their team (fee still owed)', (await one(p1, `select public.register_team('tr1', 't1') r`)).r === false);
await as(p3, `select public.register_team('tr1', 't2')`);
await fails('only captains enter teams', p2, `select public.register_team('tr1', 't1')`, /Only the captain/);
const quote = await one(p1, `select * from public.start_payment('entry', 'tr1:t1', 'bKash')`);
ok('the entry fee comes from the cup', quote.amount === 1000, JSON.stringify(quote));
ok('payment ids are digits SSLCommerz accepts as a tran_id', /^\d{19}$/.test(quote.merchant_txn_id), quote.merchant_txn_id);
await fails('the gateway paying a different amount is refused', 'server', `select public.settle_payment('${quote.merchant_txn_id}', true, 'SSL123', 999)`, /reports ৳999/);
ok('the server settles a payment', (await one('server', `select public.settle_payment($1, true, 'SSL123', 1000) r`, [quote.merchant_txn_id])).r === 'paid');
ok('settling twice is harmless', (await one('server', `select public.settle_payment($1, true, 'SSL123') r`, [quote.merchant_txn_id])).r === 'paid');
ok('online payments are SSLCommerz’s', (await one('server', `select provider from public.payments where merchant_txn_id = $1`, [quote.merchant_txn_id])).provider === 'sslcommerz');
await fails('no payment is recorded under the old gateway', 'server', `insert into public.payments (purpose, amount, method, provider, payer, description) values ('topup', 100, 'bKash', 'eps', 'x', 'x')`, /payments_provider_check/);
const viaBkash = await one(p1, `select * from public.start_payment('topup', null, 'Card', 500, 'bkash')`);
const bk = await one('server', `select provider, method from public.payments where merchant_txn_id = $1`, [viaBkash.merchant_txn_id]);
ok('a bKash checkout is bKash’s, paid with bKash', bk.provider === 'bkash' && bk.method === 'bKash', JSON.stringify(bk));
const viaQr = await one(p1, `select * from public.start_payment('topup', null, 'Bangla QR', 500)`);
ok('a Bangla QR top-up is the QR acquirer’s', (await one('server', `select provider from public.payments where merchant_txn_id = $1`, [viaQr.merchant_txn_id])).provider === 'banglaqr');
await fails('there’s no other gateway', p1, `select * from public.start_payment('topup', null, 'bKash', 500, 'paypal')`, /SSLCommerz, bKash or Bangla QR/);
await fails('a QR acquirer can’t settle a bKash checkout', 'server', `select public.settle_payment('${viaBkash.merchant_txn_id}', true, 'Q1', 500, 'Nagad', 'banglaqr')`, /isn.t paid through banglaqr/);
ok('but bKash can answer for it', (await one('server', `select public.settle_payment($1, false, null, null, null, 'bkash') r`, [viaBkash.merchant_txn_id])).r === 'failed');
await fails('players can’t read the server’s gateway tokens', p1, `select * from public.gateway_tokens`, /permission denied/);
await fails('nor can anyone signed out', 'anon', `select * from public.gateway_tokens`, /permission denied/);
await fails('players still can’t settle with a gateway named', p1, `select public.settle_payment('${viaQr.merchant_txn_id}', true, 'x', 500, null, 'banglaqr')`, /permission denied/);
ok('the entry is paid', (await one('anon', `select paid from public.tournament_teams where team_id = 't1'`)).paid === true);
await fails('players can’t settle payments', p1, `select public.settle_payment('${quote.merchant_txn_id}', true)`, /permission denied/);
await as(owner, `insert into public.fixtures (id, tournament_id, turf_id, home_id, away_id, kickoff, referee_id) values ('fx1', 'tr1', 'f-kala', 't1', 't2', now() + interval '1 day', 'ref-rumi')`);
await as(rumi, `insert into public.games (id, fixture_id, run_by, format, mode, side_a, side_b) values ('g2', 'fx1', $1, '5-a-side', '{"kind":"timed","halves":2,"halfMin":20}', $2, $3)`, [rumi, `{${p1},${p2}}`, `{${p3},${p4}}`]);
ok('kick-off marks the fixture live', (await one('anon', `select status from public.fixtures where id = 'fx1'`)).status === 'live');
await as(rumi, `insert into public.game_events (id, game_id, type, side, player_id, assist_id, period, clock_ms) values ('f1', 'g2', 'goal', 'B', $1, $2, 1, 5000)`, [p3, p4]);
await as(rumi, `select public.submit_result('g2')`);
await fails('in a cup only the captain signs off', p2, `select public.confirm_result('g2')`, /Only the two captains/);
ok('home captain disputes', (await one(p1, `select public.confirm_result('g2', 'dispute', 'Offside') r`)).r === 'disputed');
await fails('players can’t settle disputes', p3, `select public.resolve_dispute('g2', true)`, /Only the turf/);
await as(owner, `select public.resolve_dispute('g2', true)`);
const fx = await one('anon', `select status, home_score, away_score from public.fixtures where id = 'fx1'`);
ok('the turf keeps the result and the fixture finishes', fx.status === 'finished' && fx.away_score === 1, JSON.stringify(fx));
const table = await as('anon', `select team_id, pts from public.tournament_standings where tournament_id = 'tr1' order by pts desc`);
ok('the cup table updates', table[0].team_id === 't2' && table[0].pts === 3, JSON.stringify(table));
const boot = await as('anon', `select profile_id, goals, assists from public.golden_boot where tournament_id = 'tr1'`);
ok('the golden boot reads the timeline', boot.length === 1 && boot[0].profile_id === p3, JSON.stringify(boot));

/* Wallet */
const top = await one(p1, `select * from public.start_payment('topup', null, 'Nagad', 2000)`);
await one('server', `select public.settle_payment($1, true)`, [top.merchant_txn_id]);
// The return, the IPN and the app's own check can all settle the same top-up.
ok('a top-up settled again isn’t credited again', (await one('server', `select public.settle_payment($1, true, 'SSL-RETRY', 2000) r`, [top.merchant_txn_id])).r === 'paid');
ok('so the top-up is in the ledger once', (await one('server', `select count(*)::int n from public.wallet_ledger where payment_id = $1`, [top.payment_id])).n === 1);
await fails('the wallet can’t go below zero', p1, `select public.pay_with_wallet('booking', '${b1}')`, /Your balance is ৳2000/);
const top2 = await one(p1, `select * from public.start_payment('topup', null, 'bKash', 1000)`);
await one('server', `select public.settle_payment($1, true)`, [top2.merchant_txn_id]);
await as(p1, `select public.pay_with_wallet('booking', $1)`, [b1]);
ok('paying from the wallet marks the booking paid', (await one(p1, `select paid from public.bookings where id = $1`, [b1])).paid === true);
ok('the balance is what’s left', (await one(p1, `select balance from public.wallet_balances`)).balance === 500);
ok('you only see your own balance', (await as(p2, `select * from public.wallet_balances`)).length === 0);
await fails('nobody writes to the ledger directly', p1, `insert into public.wallet_ledger (profile_id, amount, kind, title, method) values ('${p1}', 99999, 'topup', 'x', 'x')`, /permission denied/);
await fails('a top-up has limits', p1, `select * from public.start_payment('topup', null, 'bKash', 10)`, /Top up between/);
await fails('you can’t pay for a booking you’re not in', p5, `select * from public.start_payment('booking', '${b1}', 'bKash')`, /nothing to pay/);
const failedTxn = await one(p2, `select * from public.start_payment('topup', null, 'bKash', 500)`);
ok('a failed payment changes nothing', (await one('server', `select public.settle_payment($1, false) r`, [failedTxn.merchant_txn_id])).r === 'failed');
ok('the turf sees payments to it', (await as(owner, `select id from public.payments where turf_id = 'f-kala'`)).length === 2);

/* Memberships */
const m = (await one(p5, `select public.join_turf('f-kala-monthly', 'Stranger Danger') m`)).m;
await as(owner, `select public.record_cash_payment($1)`, [m]);
const mem = await one(p5, `select paid_until > now() + interval '29 days' ok from public.memberships where id = $1`, [m]);
ok('a desk payment extends the membership a month', mem.ok === true);

/* Open games */
const l = (await one(p1, `select public.host_lobby('f-kala', $1, 22::smallint, '5-a-side', 10::smallint, 2::smallint) l`, [night])).l;
await fails('the slot is held while it fills', p3, `select public.book_slot('f-kala', '${night}', 22::smallint)`, /open game/);
ok('a player joins', (await one(p2, `select public.join_lobby($1) r`, [l])).r === 'joined');
ok('the last player books it', (await one(p3, `select public.join_lobby($1) r`, [l])).r === 'booked');
await fails('a full game is closed', p4, `select public.join_lobby('${l}')`, /isn.t open/);
const lb = await one(p1, `select b.booked_by, (select count(*) from public.booking_players p where p.booking_id = b.id)::int n from public.bookings b join public.lobbies x on x.booking_id = b.id where x.id = $1`, [l]);
ok('the booking has everyone who joined', lb.booked_by === p1 && lb.n === 3, JSON.stringify(lb));

/* Chat and safety */
const dm = (await one(p1, `select public.open_dm($1) c`, [p2])).c;
await as(p2, `insert into public.messages (chat_id, from_id, body) values ($1, $2, 'Bring bibs')`, [dm, p2]);
ok('messages arrive', (await as(p1, `select body from public.messages where chat_id = $1`, [dm])).length === 1);
await fails('you can’t post as someone else', p2, `insert into public.messages (chat_id, from_id, body) values ('${dm}', '${p1}', 'x')`, /row-level security/);
ok('outsiders can’t read a DM', (await as(p5, `select * from public.messages where chat_id = $1`, [dm])).length === 0);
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
await fails('nobody books an unverified turf', p1, `select public.book_slot('${nt}', '${night}', 20::smallint)`, /isn.t taking bookings/);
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

/* Referees by number */
const invite = await as(kamrul, `select * from public.my_referee_invite()`);
ok('a referee sees the turfs that added their number', invite.length === 1 && invite[0].id === 'ref-kamrul' && invite[0].turfs.length >= 1, JSON.stringify(invite));
ok('players have no referee invite', (await as(p1, `select * from public.my_referee_invite()`)).length === 0);
await fails('only staff remove a referee', p1, `select public.remove_referee('${newRef}', 'f-kala')`, /Only the turf/);
await as(owner, `select public.remove_referee($1, 'f-kala')`, [newRef]);
ok('a removed referee leaves the turf’s list', !(await as(owner, `select * from public.turf_referees('f-kala')`)).some((r) => r.id === newRef));

/* Rentals and drinks with points */
ok('anyone sees what a turf sells', (await as('anon', `select id from public.turf_items where turf_id = 'f-kala'`)).length === 9);
const kala = await one('server', `select lat, lng from public.turfs where id = 'f-kala'`);
await as('server', `insert into public.wallet_ledger (profile_id, amount, kind, title, method) values ($1, 400, 'topup', 'Top-up', 'Bangla QR')`, [p3]);
const before = (await one(p3, `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where profile_id = $1`, [p3])).n;
const kit = `[{"item_id":"f-kala-r1","qty":1,"size":"M"},{"item_id":"f-kala-d2","qty":2}]`;
await fails('you buy only at the turf', p3, `select * from public.buy_at_turf('f-kala', '${kit}'::jsonb, 23.9, 90.5)`, /at the turf/);
await fails('sized gear needs a size', p3, `select * from public.buy_at_turf('f-kala', '[{"item_id":"f-kala-r1","qty":1}]'::jsonb, ${kala.lat}, ${kala.lng})`, /Pick a size/);
const order = await one(p3, `select * from public.buy_at_turf('f-kala', $1::jsonb, $2, $3)`, [kit, kala.lat, kala.lng]);
ok('points pay for rentals and drinks', order.total === 180 && /^\d{4}$/.test(order.code), JSON.stringify(order));
ok('points come off the balance', (await one(p3, `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where profile_id = $1`, [p3])).n === before - 180);
ok('stock goes down', (await one('anon', `select stock from public.turf_items where id = 'f-kala-r1'`)).stock === 7);
await fails('you can’t spend points you don’t have', p3, `select * from public.buy_at_turf('f-kala', '[{"item_id":"f-kala-r0","qty":2,"size":"9"}]'::jsonb, ${kala.lat}, ${kala.lng})`, /more points/);
await fails('nobody writes orders directly', p3, `insert into public.shop_orders (turf_id, profile_id, lines, total, code) values ('f-kala', '${p3}', '[]', 1, '0000')`, /permission denied/);
ok('the turf sees the order', (await as(owner, `select id from public.shop_orders where id = $1`, [order.order_id])).length === 1);
ok('other players don’t', (await as(p1, `select id from public.shop_orders where id = $1`, [order.order_id])).length === 0);
await fails('players can’t mark rentals handed over', p3, `select public.mark_order('${order.order_id}', 'collected')`, /can.t be marked/);
await as(owner, `select public.mark_order($1, 'collected')`, [order.order_id]);
await as(owner, `select public.mark_order($1, 'returned')`, [order.order_id]);
ok('returned rentals go back on the shelf', (await one('anon', `select stock from public.turf_items where id = 'f-kala-r1'`)).stock === 8);
const drink = await one(p3, `select * from public.buy_at_turf('f-kala', '[{"item_id":"f-kala-d1","qty":1}]'::jsonb, $1, $2)`, [kala.lat, kala.lng]);
await as(p3, `select public.mark_order($1, 'dispensed')`, [drink.order_id]);
ok('the buyer dispenses their drink', (await one(p3, `select status from public.shop_orders where id = $1`, [drink.order_id])).status === 'dispensed');
ok('players can’t restock the shelf', (await as(p3, `update public.turf_items set stock = 99 where id = 'f-kala-d0' returning id`)).length === 0);
const restocked = await as(owner, `update public.turf_items set stock = 30 where id = 'f-kala-d0' returning stock`);
ok('staff restock their shelf', restocked.length === 1 && restocked[0].stock === 30);

/* Vending machines, paid from a wallet app or with points */
ok('anyone sees a turf’s machines', (await as('anon', `select id from public.vending_machines where turf_id = 'f-kala'`)).length === 1);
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
ok('a machine payment is a Bangla QR', (await one('server', `select provider, method from public.payments where merchant_txn_id = $1`, [vend.merchant_txn_id])).provider === 'banglaqr');
await fails('a checkout gateway can’t settle a machine’s QR', 'server', `select public.settle_payment('${vend.merchant_txn_id}', true, 'X1', null, null, 'sslcommerz')`, /isn.t paid through sslcommerz/);
ok('the bank telling us twice changes nothing', (await one('server', `select public.settle_payment($1, true, 'BK123', $2, 'bKash') r`, [vend.merchant_txn_id, can.price])).r === 'paid');
ok('paying unlocks the drink', (await one(p3, `select status from public.shop_orders where id = $1`, [vend.order_id])).status === 'paid');
next = await one('server', `select * from public.machine_next('vm-kala')`);
ok('the machine is told to drop it', next.cmd === 'vend' && next.order_id === vend.order_id && next.slot === 'A1', JSON.stringify(next));
await fails('a machine can’t report another machine’s order', 'server', `select public.machine_report('vm-dhan', '${vend.order_id}', 'dispensed')`, /isn.t for this machine/);
await as('server', `select public.machine_report('vm-kala', $1, 'vending')`, [vend.order_id]);
ok('dropping, then dropped', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [vend.order_id])).s === 'dispensed');
ok('reporting twice is harmless', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [vend.order_id])).s === 'dispensed');
ok('the machine goes idle', (await one('server', `select * from public.machine_next('vm-kala')`)).cmd === 'idle');

const ledger = async (who) => (await one(who, `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where profile_id = $1`, [who])).n;
await as('server', `insert into public.wallet_ledger (profile_id, amount, kind, title, method) values ($1, 1000, 'topup', 'Top-up', 'Bangla QR')`, [p1]);
const p1Before = await ledger(p1);
const byPoints = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d1', 'LineUp wallet')`);
ok('points pay a machine on the spot', byPoints.status === 'paid' && (await ledger(p1)) === p1Before - byPoints.amount, JSON.stringify(byPoints));
await as('server', `select public.machine_report('vm-kala', $1, 'failed', 'Coil A2 jammed')`, [byPoints.order_id]);
ok('a jam gives the money back as points', (await ledger(p1)) === p1Before, String(await ledger(p1)));

const left = (await one('anon', `select stock from public.turf_items where id = 'f-kala-d2'`)).stock;
const changed = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d2', 'Nagad')`);
await as(p1, `select public.cancel_vend($1)`, [changed.order_id]);
ok('cancelling puts the drink back on sale', (await one('anon', `select stock from public.turf_items where id = 'f-kala-d2'`)).stock === left);
await fails('only the buyer cancels', p3, `select public.cancel_vend('${changed.order_id}')`, /can.t be cancelled/);
const p1Mid = await ledger(p1);
await as('server', `select public.settle_payment($1, true, 'NG9', $2, 'Nagad')`, [changed.merchant_txn_id, changed.amount]);
ok('paying after cancelling keeps the money as points', (await ledger(p1)) === p1Mid + changed.amount);

const stale = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'bKash')`);
await db.exec(`update public.shop_orders set created_at = now() - interval '4 minutes' where id = '${stale.order_id}'`);
ok('an unpaid QR runs out after three minutes', (await one('server', `select * from public.machine_next('vm-kala')`)).cmd === 'idle' && (await one(p1, `select status from public.shop_orders where id = $1`, [stale.order_id])).status === 'cancelled');
const failing = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'bKash')`);
await as('server', `select public.settle_payment($1, false)`, [failing.merchant_txn_id]);
ok('a failed payment releases the drink', (await one(p1, `select status from public.shop_orders where id = $1`, [failing.order_id])).status === 'failed');

await fails('pairing needs the code on the screen', owner, `select public.claim_machine('vm-new-01', '000000', 'f-kala')`, /don.t match/);
await fails('only the turf pairs a machine', p1, `select public.claim_machine('vm-new-01', '246810', 'f-kala')`, /Only the turf/);
await as(owner, `select public.claim_machine('vm-new-01', '246810', 'f-kala', 'Second machine')`);
ok('pairing puts the machine on the turf', (await one('anon', `select turf_id, name from public.vending_machines where id = 'vm-new-01'`)).name === 'Second machine');
const loaded = await as(owner, `select slot, stock, price from public.turf_items where machine_id = 'vm-new-01' order by slot`);
ok('a paired machine gets the turf’s drinks, empty', loaded.length === 4 && loaded.every((i) => i.stock === 0) && loaded[0].slot === 'A1', JSON.stringify(loaded));
await fails('a code works once', owner, `select public.claim_machine('vm-new-01', '246810', 'f-kala')`, /don.t match/);
await fails('drinks only go in the turf’s own machines', owner, `update public.turf_items set machine_id = 'vm-dhan' where id = 'f-kala-d3'`, /isn.t at this turf/);

/* Card photos */
await as(p1, `update public.profiles set photo_url = 'https://cdn.example/avatars/me/card.jpg' where id = $1`, [p1]);
ok('players set their own card photo', (await one('anon', `select photo_url from public.profiles where id = $1`, [p1])).photo_url.endsWith('card.jpg'));
ok('nobody sets someone else’s', (await as(p3, `update public.profiles set photo_url = 'https://x.example/a.jpg' where id = $1 returning id`, [p1])).length === 0);
await fails('only https links', p1, `update public.profiles set photo_url = 'javascript:alert(1)' where id = '${p1}'`, /check constraint/);

/* Account deletion */
await as(p4, `select public.delete_my_account()`);
ok('deleting removes the account', (await as('server', `select id from public.profiles where id = $1`, [p4])).length === 0);
const after = await one('anon', `select side_b, score_b from public.games where id = 'g1'`);
ok('games keep their score without the player', !after.side_b.includes(p4) && after.score_b === 1, JSON.stringify(after));

/* Auth: role is set once, private fields and KYC stay private, linking stays one profile */
await fails('a player can’t promote themselves to owner', p1, `update public.profiles set role = 'owner' where id = '${p1}' returning id`, /permission denied/);
await fails('a player can’t make themselves a referee', p1, `update public.profiles set role = 'referee' where id = '${p1}'`, /permission denied/);
ok('you still edit your own card', (await as(p1, `update public.profiles set area = 'Dhanmondi' where id = $1 returning area`, [p1]))[0]?.area === 'Dhanmondi');
// Role still moves to owner through the functions that earned it (register_turf did this for p5 above).
ok('the server-checked path still makes owners', (await one('server', `select role from public.profiles where id = $1`, [p5])).role === 'owner');
await fails('nobody reads another’s phone', p2, `select phone from public.profiles where id = '${p1}'`, /permission denied/);
await fails('nobody writes another’s KYC', p2, `update public.owner_kyc set status = 'verified'`, /permission denied/);
await fails('nobody inserts a KYC row directly', p2, `insert into public.owner_kyc (turf_id, profile_id, legal_name, nid_number, docs, payout_method, payout_account, payout_name) values ('f-kala', '${p2}', 'Nabil', '1234567890', '{}', 'bKash', '01800000002', 'Nabil')`, /permission denied/);

// Identity linking: sign up one way, add your phone later, stay one profile and pick up a referee invite.
const late = '00000000-0000-0000-0000-000000000009';
await db.exec(`insert into auth.users (id, phone) values ('${late}', null)`);
await as(late, `insert into public.profiles (id, name) values ($1, 'Late Linker')`, [late]);
ok('an email-first account starts with no phone', (await one('server', `select phone from public.profiles where id = '${late}'`)).phone === null);
ok('Biplob isn’t linked to anyone yet', (await one('server', `select profile_id from public.referees where id = 'ref-biplob'`)).profile_id === null);
await db.exec(`update auth.users set phone = '8801552908812' where id = '${late}'`); // links a phone identity later
await as(late, `select public.sync_my_identity()`);
ok('linking the phone backfills the profile number', (await one('server', `select phone from public.profiles where id = '${late}'`)).phone === '+8801552908812');
ok('and links the referee the turf added by that number', (await one('server', `select profile_id from public.referees where id = 'ref-biplob'`)).profile_id === late);
ok('still one profile for the person', (await as('server', `select id from public.profiles where id = '${late}'`)).length === 1);

/* Overdue sign-off */
await as(rumi, `insert into public.games (id, booking_id, run_by, format, mode, side_a, side_b) values ('g3', $1, $2, '5-a-side', '{}', $3, '{}')`, [b1, rumi, `{${p1}}`]);
await as(rumi, `select public.submit_result('g3')`);
await db.exec(`update public.games set submitted_at = now() - interval '25 hours' where id = 'g3'`);
ok('undisputed results count after a day', (await one('server', `select public.confirm_overdue_results() n`)).n === 1);

/* Scheduled jobs (migration 011; the server runs them at /api/jobs/<name>) */
await fails('only the server reads job runs', p1, `select * from public.jobs`, /permission denied/);
await fails('the turf can’t either', owner, `select * from public.jobs`, /permission denied/);
await fails('players can’t refund vends', p1, `select public.refund_stuck_vends()`, /permission denied/);
await fails('players can’t free held drinks', p1, `select public.expire_all_vends()`, /permission denied/);
await fails('players can’t record a run', p1, `select public.record_job('tick', now(), '{}')`, /permission denied/);
await db.exec(`update public.turf_items set stock = 10 where id = 'f-kala-d3'`);
const d3Stock = async () => (await one('anon', `select stock from public.turf_items where id = 'f-kala-d3'`)).stock;

// tick: a QR left on a machine that stopped polling.
const abandoned = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'bKash')`);
const heldAt = await d3Stock();
await db.exec(`update public.shop_orders set created_at = now() - interval '4 minutes' where id = '${abandoned.order_id}'`);
ok('tick frees a QR nobody paid, with no poll from its machine', (await one('server', `select public.expire_all_vends() n`)).n === 1 && (await d3Stock()) === heldAt + 1 && (await one(p1, `select status from public.shop_orders where id = $1`, [abandoned.order_id])).status === 'cancelled');
ok('a second tick finds nothing', (await one('server', `select public.expire_all_vends() n`)).n === 0);
const waiting = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'bKash')`);
ok('tick leaves a QR that’s still on time', (await one('server', `select public.expire_all_vends() n`)).n === 0 && (await one(p1, `select status from public.shop_orders where id = $1`, [waiting.order_id])).status === 'awaiting_payment');
await as(p1, `select public.cancel_vend($1)`, [waiting.order_id]);

// refunds: paid with points, never dropped.
const beforeStuck = await ledger(p1);
const stuck = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'LineUp wallet')`);
ok('a drink paid just now isn’t refunded', (await one('server', `select public.refund_stuck_vends() n`)).n === 0 && (await ledger(p1)) === beforeStuck - stuck.amount);
await db.exec(`update public.shop_orders set created_at = now() - interval '31 minutes' where id = '${stuck.order_id}'`);
ok('a paid drink that never dropped goes back as points', (await one('server', `select public.refund_stuck_vends() n`)).n === 1 && (await ledger(p1)) === beforeStuck && (await one(p1, `select status from public.shop_orders where id = $1`, [stuck.order_id])).status === 'failed');
ok('refunding again gives nothing more', (await one('server', `select public.refund_stuck_vends() n`)).n === 0 && (await ledger(p1)) === beforeStuck);
const afterRefund = await one('server', `select * from public.machine_next('vm-kala')`);
ok('the machine isn’t told to drop it any more', !(afterRefund.cmd === 'vend' && afterRefund.order_id === stuck.order_id), JSON.stringify(afterRefund));
ok('a drop reported after the refund takes the refund back', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [stuck.order_id])).s === 'dispensed' && (await ledger(p1)) === beforeStuck - stuck.amount);
ok('only once', (await one('server', `select public.machine_report('vm-kala', $1, 'dispensed') s`, [stuck.order_id])).s === 'dispensed' && (await ledger(p1)) === beforeStuck - stuck.amount);

// refunds: paid from a wallet app, started dropping, then nothing.
const beforePaidByQr = await ledger(p1);
const paidByQr = await one(p1, `select * from public.start_vend('vm-kala', 'f-kala-d3', 'bKash')`);
await as('server', `select public.settle_payment($1, true, 'BK77', $2, 'bKash', 'banglaqr')`, [paidByQr.merchant_txn_id, paidByQr.amount]);
await as('server', `select public.machine_report('vm-kala', $1, 'vending')`, [paidByQr.order_id]);
await db.exec(`update public.shop_orders set created_at = now() - interval '2 hours' where id = '${paidByQr.order_id}'`);
ok('a drink paid minutes ago counts from when it was paid, not ordered', (await one('server', `select public.refund_stuck_vends() n`)).n === 0);
await db.exec(`update public.payments set paid_at = now() - interval '31 minutes' where merchant_txn_id = '${paidByQr.merchant_txn_id}'`);
ok('a wallet-app payment for a drop that never finished comes back as points', (await one('server', `select public.refund_stuck_vends() n`)).n === 1 && (await ledger(p1)) === beforePaidByQr + paidByQr.amount);
ok('a machine’s own failure after the refund changes nothing', (await one('server', `select public.machine_report('vm-kala', $1, 'failed') s`, [paidByQr.order_id])).s === 'failed' && (await ledger(p1)) === beforePaidByQr + paidByQr.amount);

// Last runs.
await as('server', `select public.record_job('tick', now(), '{"expiredVends": 1}')`);
await as('server', `select public.record_job('tick', now(), null, 'The gateway timed out')`);
const run = await one('server', `select * from public.jobs where name = 'tick'`);
ok('a failed run shows its error beside the last good result', run.runs === 2 && run.failures === 1 && run.last_error === 'The gateway timed out' && run.last_result?.expiredVends === 1 && !!run.last_ok_at, JSON.stringify(run));
await as('server', `select public.record_job('tick', now(), '{"expiredVends": 0}')`);
ok('the next good run clears the error', (await one('server', `select last_error from public.jobs where name = 'tick'`)).last_error === null);

/* Hot paths (migration 010; timings in npm run bench:db) */
const unindexed = await as(
  'server',
  `select c.conrelid::regclass::text || ' (' || string_agg(a.attname, ', ' order by k.n) || ')' as fk
   from pg_constraint c
   cross join lateral unnest(c.conkey) with ordinality k(attnum, n)
   join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
   where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     and not exists (
       select 1 from pg_index i where i.indrelid = c.conrelid
         and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
         and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] <@ c.conkey)
   group by c.conrelid, c.conname`,
);
ok('every foreign key has an index', unindexed.length === 0, unindexed.map((r) => r.fk).join('; '));

// Someone who joins a team after its booking was made sees it through the team alone.
await as('server', `insert into public.team_members (team_id, profile_id) values ('t1', $1) on conflict do nothing`, [p5]);
const since = (await one('anon', `select (public.night_of() - 70)::text d`)).d;
const sorted = (rs, f) => rs.map(f).sort().join(',');
for (const [who, name] of [[owner, 'the owner'], [rumi, 'a referee'], [kamrul, 'another referee'], [p1, 'a captain'], [p2, 'a team member'], [p3, 'another captain'], [p4, 'a player'], [p5, 'a late team member'], [late, 'a new player']]) {
  const viaRls = await as(who, `select id from public.bookings where night >= $1 and cancelled_at is null`, [since]);
  const viaFn = await as(who, `select id from public.visible_bookings($1)`, [since]);
  ok(`visible_bookings is exactly what RLS shows ${name} (${viaRls.length})`, sorted(viaRls, (r) => r.id) === sorted(viaFn, (r) => r.id), sorted(viaRls, (r) => r.id) === sorted(viaFn, (r) => r.id) ? '' : `rls ${sorted(viaRls, (r) => r.id)} fn ${sorted(viaFn, (r) => r.id)}`);
  const playersRls = await as(who, `select p.booking_id, p.profile_id from public.booking_players p join public.bookings b on b.id = p.booking_id where b.night >= $1 and b.cancelled_at is null`, [since]);
  const playersFn = await as(who, `select booking_id, profile_id from public.visible_booking_players($1)`, [since]);
  const key = (r) => `${r.booking_id}/${r.profile_id}`;
  ok(`visible_booking_players is exactly what RLS shows ${name} (${playersRls.length})`, sorted(playersRls, key) === sorted(playersFn, key));
}
ok('the late team member sees the team’s booking, though not on its list', (await as(p5, `select id from public.visible_bookings($1) where id = $2`, [since, b1])).length === 1 && (await as(p5, `select 1 from public.visible_booking_players($1) where booking_id = $2 and profile_id = $3`, [since, b1, p5])).length === 0);
await fails('signed out, no bookings list', 'anon', `select * from public.visible_bookings('2026-01-01')`, /permission denied/);
await fails('signed out, no players list', 'anon', `select * from public.visible_booking_players('2026-01-01')`, /permission denied/);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
