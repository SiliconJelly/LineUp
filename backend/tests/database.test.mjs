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
await as(rumi, `select public.pick_best('g1', $1)`, [p4]);
const mvpRows = () => one('server', `select count(*)::int n, sum(amount)::int total from public.wallet_ledger where profile_id = $1 and kind = 'reward' and title like 'Best player%'`, [p4]);
ok('no MVP points before the result counts', (await mvpRows()).n === 0);
ok('both sides confirming makes it count', (await one(p4, `select public.confirm_result('g1') r`)).r === 'confirmed');
ok('the best player gets MVP points when it counts (migration 019)', (await mvpRows()).total === 25);
await as('server', `select public.finalize_game('g1')`);
ok('once', (await mvpRows()).n === 1);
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
await fails('LineUp is cashless: the desk can’t take cash', owner, `select public.record_cash_payment($1)`, /cashless/, [m]);
await as(owner, `select public.record_cash_payment($1, 'bKash')`, [m]);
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

/* Shared slots (migration 012; the rules are in docs/SOLO-PLAY.md) */
const squad = Array.from({ length: 18 }, (_, i) => `00000000-0000-0000-0000-${String(100 + i).padStart(12, '0')}`);
await db.exec(`insert into auth.users (id, phone) values ${squad.map((u, i) => `('${u}', '8801900000${String(100 + i)}')`).join(', ')}`);
for (const [i, u] of squad.entries()) await as(u, `insert into public.profiles (id, name) values ($1, $2)`, [u, `Player ${i}`]);
const [rafi] = squad;
const give = (u, n) => as('server', `insert into public.wallet_ledger (profile_id, amount, kind, title, method) values ($1, $2, 'topup', 'Top-up', 'bKash')`, [u, n]);
for (const u of [...squad, p1, p2, p3, p5]) await give(u, 2000);
const payPoints = (u, share) => as(u, `select public.pay_with_wallet('share', $1)`, [share]);
let trx = 0;
const byGateway = async (u, share, gateway = 'bkash', method = 'bKash') => {
  const st = await one(u, `select * from public.start_payment('share', $1, $2, null, $3)`, [share, method, gateway === 'banglaqr' ? null : gateway]);
  return { ...st, settle: () => one('server', `select public.settle_payment($1, true, $2, $3, $4, $5) r`, [st.merchant_txn_id, `TRX${++trx}`, st.amount, method, gateway]) };
};
const ask = async (u, lobby) => (await one(u, `select public.request_seat($1) r`, [lobby])).r;
const approve = async (booker, r) => (await one(booker, `select public.answer_seat_request($1, true) s`, [r])).s;
const shareOf = (s) => one('server', `select * from public.booking_shares where id = $1`, [s]);
const bookingOf = (b) => one('server', `select *, extract(epoch from pay_by - held_at)::int as window_s from public.bookings where id = $1`, [b]);
const far = (await one('anon', `select (public.night_of() + 7)::text n`)).n;
const soon = (await one('anon', `select (public.night_of() + 1)::text n`)).n;
await db.exec(`update public.turfs set price_per_hour = 2100 where id = 'f-uttara';
  insert into public.turf_staff (turf_id, profile_id) values ('f-uttara', '${owner}'), ('f-bash', '${owner}') on conflict do nothing`);

// Rafi holds a 7-a-side slot by paying his share: ৳2,100 ÷ 10 = ৳210.
const A = await one(rafi, `select * from public.hold_slot('f-uttara', $1, 20::smallint, '7-a-side', 'Casual', '{MID}', 'Friendly, bring a dark shirt') `, [far]);
ok('a shared slot’s share is the price ÷ the confirmation threshold', A.amount === 210, JSON.stringify(A));
let a = await bookingOf(A.booking_id);
ok('it waits on the booker’s own share', a.mode === 'shared' && a.hold_status === 'pending' && a.min_players === 14 && a.max_players === 14 && a.held_at === null);
ok('its listing is public and shared', (await one(p5, `select shared, size, needed, split_per_head from public.lobbies where id = $1`, [A.lobby_id])).split_per_head === 210);
await fails('nobody else can book the held slot', p5, `select public.book_slot('f-uttara', '${far}', 20::smallint)`, /open game|just booked/);
await fails('one unpaid hold at a time', rafi, `select * from public.hold_slot('f-uttara', '${far}', 21::smallint)`, /Pay for the slot you.re holding/);
await fails('nobody asks before the booker has paid', squad[1], `select public.request_seat('${A.lobby_id}')`, /isn.t taking players/);
await fails('nobody pays someone else’s share', p5, `select * from public.start_payment('share', '${A.share_id}', 'bKash')`, /nothing to pay/);
await fails('nobody writes seats directly', rafi, `insert into public.booking_shares (booking_id, profile_id, amount, pay_until) values ('${A.booking_id}', '${rafi}', 1, now())`, /permission denied/);
await fails('a shared game isn’t joined instantly', squad[1], `select public.join_lobby('${A.lobby_id}')`, /Ask to join/);
const rafiPays = await byGateway(rafi, A.share_id);
ok('the share is priced by the server', rafiPays.amount === 210);
await rafiPays.settle();
a = await bookingOf(A.booking_id);
ok('paying his share holds the slot', a.hold_status === 'held' && !!a.held_at);
ok('a planned slot’s checkpoint is 24 hours before kick-off', a.lane === 'planned');
ok('the turf doesn’t see LineUp’s money as its payment', (await as(owner, `select id from public.payments where ref_id = $1`, [A.share_id])).length === 0);

// Three more holds the same night, for the ask limit, the deadline and declines.
const holdAndPay = async (u, turf, n, format) => {
  const h = await one(u, `select * from public.hold_slot($1, $2, 20::smallint, $3)`, [turf, n, format]);
  await payPoints(u, h.share_id);
  return h;
};
const B = await holdAndPay(squad[14], 'f-mirpur', far, '7-a-side');
const C = await holdAndPay(squad[15], 'f-shyamoli', soon, '7-a-side');
const D = await holdAndPay(squad[16], 'f-bash', far, '7-a-side');
ok('a slot held under 48 hours out uses the short notice lane', (await bookingOf(C.booking_id)).lane === 'short_notice');
ok('B’s share rounds up: ৳2,600 ÷ 10', B.amount === 260);

// Asking: at most three waiting, blocks refused, only the booker answers.
const asker = squad[17];
const askA = await ask(asker, A.lobby_id);
const askB = await ask(asker, B.lobby_id);
const askC = await ask(asker, C.lobby_id);
ok('asking twice is the same ask', (await ask(asker, A.lobby_id)) === askA);
await fails('three asks waiting is the most', asker, `select public.request_seat('${D.lobby_id}')`, /3 requests waiting/);
ok('the booker sees the ask', (await as(rafi, `select id from public.seat_requests where id = $1`, [askA])).length === 1);
ok('other players don’t', (await as(p5, `select id from public.seat_requests where id = $1`, [askA])).length === 0);
await fails('only the booker answers', p5, `select public.answer_seat_request('${askB}', true)`, /Only the booker/);
const askerSeat = await approve(squad[14], askB);
const sameNight = (await one('server', `select status from public.seat_requests where id = $1`, [askA])).status;
const otherNight = (await one('server', `select status from public.seat_requests where id = $1`, [askC])).status;
ok('the first approval wins: their other asks that night are withdrawn, other nights kept', sameNight === 'withdrawn' && otherNight === 'pending', `${sameNight} ${otherNight}`);
const askerSeatRow = await shareOf(askerSeat);
ok('an approval gives 30 minutes to pay', askerSeatRow.status === 'pending' && Math.abs(Date.parse(askerSeatRow.pay_until) - Date.now() - 30 * 60_000) < 60_000);
await as(squad[16], `select public.block_user($1)`, [rafi]);
await fails('a block keeps you out of the game', squad[16], `select public.request_seat('${A.lobby_id}')`, /can.t join/);

// Filling A: 8 more ask, Rafi approves, they pay with points (9 of 10 threshold).
for (const u of squad.slice(1, 9)) await payPoints(u, await approve(rafi, await ask(u, A.lobby_id)));
a = await bookingOf(A.booking_id);
ok('9 of 10 paid: still held', a.hold_status === 'held');
ok('paid players are on the slot', (await one('server', `select count(*)::int n from public.booking_players where booking_id = $1`, [A.booking_id])).n === 9);
ok('players in the slot see its seats', (await as(squad[3], `select id from public.booking_shares where booking_id = $1`, [A.booking_id])).length === 9);

// The 30-minute window runs out.
const slow = squad[13];
const lateAsk = await ask(slow, A.lobby_id);
const lateSeat = await approve(rafi, lateAsk);
await db.exec(`update public.booking_shares set pay_until = now() - interval '1 minute' where id = '${lateSeat}'`);
ok('an approval nobody paid lapses', (await one('server', `select public.expire_seats() n`)).n >= 1 && (await shareOf(lateSeat)).status === 'lapsed' && (await one('server', `select status from public.seat_requests where id = $1`, [lateAsk])).status === 'expired');
await fails('a lapsed seat can’t be paid', slow, `select * from public.start_payment('share', '${lateSeat}', 'bKash')`, /ran out/);

	// The 10th share confirms the slot.
	await payPoints(p5, (await shareOf(await approve(rafi, await ask(p5, A.lobby_id)))).id);
	a = await bookingOf(A.booking_id);
	ok('the 10th share confirms the slot', a.hold_status === 'confirmed' && a.paid === true && !!a.confirmed_at);
	const payout = await one('server', `select * from public.payouts where booking_id = $1`, [A.booking_id]);
	const dueOn = (await one('server', `select public.next_working_day((now() at time zone 'Asia/Dhaka')::date)::text d`)).d;
	ok('LineUp owes the turf the price, the next working day', payout.amount === 2100 && payout.due_on.toISOString?.().slice(0, 10) === dueOn || String(payout.due_on).startsWith(dueOn), JSON.stringify(payout));
	ok('held until the owner is verified', payout.status === 'held');
	ok('the working week is Sunday to Thursday', Object.values(await one('server', `select public.next_working_day('2026-11-19')::text a, public.next_working_day('2026-11-20')::text b, public.next_working_day('2026-11-21')::text c, public.next_working_day('2026-11-22')::text d`)).join() === '2026-11-22,2026-11-22,2026-11-22,2026-11-23');

	// Fill 3 more after confirmation (13 total).
	for (const u of squad.slice(9, 12)) await payPoints(u, await approve(rafi, await ask(u, A.lobby_id)));

	// Two approved for the 14th (last) seat: the first to pay fills, the other is refunded.
	const lateSeat2 = await approve(rafi, await ask(slow, A.lobby_id));
	const lateCheckout = await byGateway(slow, lateSeat2);
	await payPoints(squad[12], (await shareOf(await approve(rafi, await ask(squad[12], A.lobby_id)))).id);
	ok('the one still approved hears it filled up', (await shareOf(lateSeat2)).status === 'lapsed' && (await one('server', `select status from public.seat_requests where id = (select request_id from public.booking_shares where id = $1)`, [lateSeat2])).status === 'filled');
	await lateCheckout.settle();
	const lateRefund = await one('server', `select * from public.refunds where share_id = $1`, [lateSeat2]);
	ok('a payment after the seat filled goes back the way it came', lateRefund?.via === 'bkash' && lateRefund.reason === 'filled' && lateRefund.amount === 210 && (await shareOf(lateSeat2)).status === 'refunding', JSON.stringify(lateRefund));
	ok('and doesn’t take a seat', (await one('server', `select count(*)::int n from public.booking_shares where booking_id = $1 and status = 'paid'`, [A.booking_id])).n === 14);
	ok('the payer sees the refund on its way', (await as(slow, `select status from public.refunds where share_id = $1`, [lateSeat2]))[0]?.status === 'queued');
	ok('nobody else does', (await as(p5, `select id from public.refunds where share_id = $1`, [lateSeat2])).length === 0);
	ok('confirmed once: one payout', (await one('server', `select count(*)::int n from public.payouts where booking_id = $1`, [A.booking_id])).n === 1);

// Raising the maximum, extra players, a guest, giving up a seat.
await fails('only the booker sets the maximum', squad[1], `select public.set_max_players('${A.booking_id}', 16::smallint)`, /Only the booker/);
await fails('never below two sides', rafi, `select public.set_max_players('${A.booking_id}', 12::smallint)`, /At least 14/);
await fails('at most 8 subs', rafi, `select public.set_max_players('${A.booking_id}', 23::smallint)`, /Up to 22/);
await as(rafi, `select public.set_max_players($1, 16::smallint)`, [A.booking_id]);
ok('the listing shows the new seats', (await one(p5, `select size, needed from public.lobbies where id = $1`, [A.lobby_id])).needed === 2);
await payPoints(slow, (await shareOf((await one('server', `select id from public.booking_shares where request_id = $1 and status = 'pending'`, [await one(rafi, `select public.invite_to_slot($1, $2) r`, [A.lobby_id, slow]).then((r) => r.r)])).id)).id);
const guest = (await one(squad[1], `select public.pay_for_friend($1, 'Karim') s`, [A.booking_id])).s;
await payPoints(squad[1], guest);
ok('16 playing, a guest among them', (await one('server', `select count(*)::int n, count(*) filter (where guest_name = 'Karim')::int g from public.booking_shares where booking_id = $1 and status = 'paid'`, [A.booking_id])).n === 16);
await fails('a full game takes no more', rafi, `select public.invite_to_slot('${A.lobby_id}', '${p2}')`, /full/);
await fails('after confirmation, leaving isn’t refunded', squad[2], `select public.leave_slot('${A.booking_id}')`, /Give up your seat/);
const before2 = await ledger(squad[2]);
await as(squad[2], `select public.give_up_seat($1)`, [A.booking_id]);
ok('a seat given up is open again', (await one(p5, `select needed from public.lobbies where id = $1`, [A.lobby_id])).needed === 1);
const repl = await one('server', `select id from public.booking_shares where request_id = $1`, [(await one(rafi, `select public.invite_to_slot($1, $2) r`, [A.lobby_id, p3])).r]);
await payPoints(p3, repl.id);
ok('when someone takes it, the share comes back the way it was paid', (await ledger(squad[2])) === before2 + 210 && (await one('server', `select status, refund_reason from public.booking_shares where booking_id = $1 and profile_id = $2 and guest_name is null order by created_at limit 1`, [A.booking_id, squad[2]])).refund_reason === 'replaced');
ok('and they’re off the list', (await as('server', `select 1 from public.booking_players where booking_id = $1 and profile_id = $2`, [A.booking_id, squad[2]])).length === 0);
const paidA = await one('server', `select count(*)::int n, sum(amount)::int total from public.booking_shares where booking_id = $1 and status in ('paid', 'given_up')`, [A.booking_id]);
ok('the paid seats never exceed the maximum', paidA.n === 16 && paidA.total === 3360, JSON.stringify(paidA));

// Kick-off (migration 016): fair share = ceil(2100/16) = ৳132, surplus ৳78 a seat.
// The first 10 to pay get it back as cash. The 6 substitutes (squad 10–12, slow,
// Karim the guest, p3) don't: ৳58 each waits as squad points until they check in,
// ৳20 each goes to LineUp.
const settleBefore = (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%'`)).n;
ok('no refunds come back before kick-off', settleBefore === 0 && (await one('server', `select public.settle_shared_slots() n`)).n === 0);
// p3 and every first-10 payer but squad[8] checked in before kick-off, which check-in allows.
const earlyIn = [p3, rafi, squad[1], ...squad.slice(3, 8), p5, squad[9]];
await db.exec(`update public.booking_players set checked_in_at = now() where booking_id = '${A.booking_id}' and profile_id in (${earlyIn.map((u) => `'${u}'`).join()})`);
await db.exec(`update public.bookings set night = public.night_of() - 1 where id = '${A.booking_id}'`);
ok('kick-off settles the slot', (await one('server', `select public.settle_shared_slots() n`)).n > 0);
const subPts = (who) => one('server', `select pending_sub_points n from public.booking_shares where booking_id = $1 and profile_id = $2 and status = 'paid' order by guest_name nulls first limit 1`, [A.booking_id, who]).then((r) => r.n);
const squadPts = async () => (await one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'sub_split'`)).n;
const rebates = await one('server', `select sum(rebate)::int total from public.booking_shares where booking_id = $1 and status = 'paid'`, [A.booking_id]);
ok('only the first 10 to pay get rebates: 10 × ৳78', rebates.total === 780, JSON.stringify(rebates));
ok('settlement refunds are cash, once (8 checked in, in points, Rafi’s to bKash)', (await one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%'`)).n === 8 * 78);
const seatOf = (who) => one('server', `select * from public.booking_shares where booking_id = $1 and profile_id = $2 and guest_name is null and status = 'paid'`, [A.booking_id, who]);
ok('someone not checked in yet: their ৳78 waits for them', (await seatOf(squad[8])).pending_refund === 78 && (await seatOf(rafi)).pending_refund === 0);
ok('Rafi’s comes back to bKash', (await one('server', `select r.amount from public.refunds r join public.booking_shares s on s.id = r.share_id where s.booking_id = $1 and r.reason = 'settlement'`, [A.booking_id]))?.amount === 78);
ok('a substitute gets no cash back', (await one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%' and profile_id = $1`, [squad[10]])).n === 0);
ok('a guest substitute’s surplus doesn’t go to whoever paid for them', (await one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%' and profile_id = $1`, [squad[1]])).n === 78);
ok('a substitute’s ৳58 squad points wait for check-in', (await subPts(squad[10])) === 58 && (await subPts(squad[11])) === 58 && (await subPts(slow)) === 58);
const cut = await one('server', `select count(*)::int n, sum(amount)::int total from public.lineup_revenue where booking_id = $1 and kind = 'substitute'`, [A.booking_id]);
ok('LineUp keeps 25%: 6 × ৳20', cut.n === 6 && cut.total === 120, JSON.stringify(cut));
ok('a substitute already checked in releases their points at kick-off', (await subPts(p3)) === 0 && (await squadPts()) === 58);
ok('settling again changes nothing', (await one('server', `select public.settle_shared_slots() n`)).n === 0 && (await one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%'`)).n === 8 * 78 && (await squadPts()) === 58);

// Check-in releases a substitute's points to the other 14 players (not the guest, not the sub).
const sq3Before = await ledger(squad[3]);
await as(rafi, `select public.mark_arrived($1, $2)`, [A.booking_id, squad[10]]);
const split = await one('server', `select count(*)::int n, sum(amount)::int total, count(*) filter (where profile_id = $1)::int self from public.wallet_ledger where kind = 'sub_split' and created_at >= (select checked_in_at from public.booking_players where booking_id = $2 and profile_id = $1)`, [squad[10], A.booking_id]);
ok('checking in shares ৳58 across the 14 other players', split.n === 14 && split.total === 58 && split.self === 0, JSON.stringify(split));
ok('as points, labelled', (await ledger(squad[3])) - sq3Before >= 4 && (await subPts(squad[10])) === 0);
await as(rafi, `select public.mark_arrived($1, $2)`, [A.booking_id, squad[10]]);
ok('checking in twice releases nothing more', (await squadPts()) === 116);
ok('no check-in, no points', (await subPts(squad[11])) === 58);
await as(rafi, `select public.mark_arrived($1, $2)`, [A.booking_id, squad[1]]);
ok('a guest’s points aren’t released by whoever paid for them', (await one('server', `select pending_sub_points n from public.booking_shares where booking_id = $1 and guest_name = 'Karim'`, [A.booking_id])).n === 58 && (await squadPts()) === 116);
await fails('players can’t release points themselves', squad[11], `select public.release_sub_points('${A.booking_id}', '${squad[11]}')`, /permission denied/);
ok('players don’t see LineUp’s revenue', (await as(rafi, `select id from public.lineup_revenue`).catch(() => [])).length === 0);

// Late joiner: half price after kick-off + 15 minutes, all of it 75/25.
await db.exec(`update public.bookings set max_players = 18 where id = '${A.booking_id}'`);
await fails('only the booker opens a late seat', squad[3], `select public.open_late_seat('${A.booking_id}', '${p2}')`, /Only the booker/);
await fails('not for a game that isn’t on', squad[15], `select public.open_late_seat('${C.booking_id}', '${p2}')`, /hasn.t started/);
await db.exec(`update public.bookings set night = public.night_of() + 1 where id = '${A.booking_id}'`);
await fails('not in the first 15 minutes', rafi, `select public.open_late_seat('${A.booking_id}', '${p2}')`, /15 minutes after kick-off/);
await db.exec(`update public.bookings set night = public.night_of() - 1 where id = '${A.booking_id}'`);
await fails('not for someone already playing', rafi, `select public.open_late_seat('${A.booking_id}', '${squad[3]}')`, /already in/);
const lateJoin = (await one(rafi, `select public.open_late_seat($1, $2) s`, [A.booking_id, p2])).s;
const lj = await shareOf(lateJoin);
ok('a late joiner pays half the fair share: ceil(ceil(2100/16) / 2) = ৳66', lj.amount === 66 && lj.late_join === true, JSON.stringify(lj));
const p2Before = await ledger(p2);
await payPoints(p2, lateJoin);
ok('the payment says half price', (await one('server', `select description from public.payments where ref_id = $1`, [lateJoin])).description.startsWith('Half price:'));
const ljPaid = await shareOf(lateJoin);
ok('paying takes the seat after kick-off', ljPaid.status === 'paid' && (await ledger(p2)) === p2Before - 66 && (await as('server', `select 1 from public.booking_players where booking_id = $1 and profile_id = $2`, [A.booking_id, p2])).length === 1);
ok('all of it splits: ৳49 squad points waiting, ৳17 to LineUp', ljPaid.pending_sub_points === 49 && (await one('server', `select sum(amount)::int n from public.lineup_revenue where share_id = $1 and kind = 'late_join'`, [lateJoin])).n === 17);
ok('the turf is paid once, not again', (await one('server', `select count(*)::int n from public.payouts where booking_id = $1`, [A.booking_id])).n === 1);
await as(rafi, `select public.mark_arrived($1, $2)`, [A.booking_id, p2]);
ok('the late joiner checking in releases their ৳49', (await shareOf(lateJoin)).pending_sub_points === 0 && (await squadPts()) === 116 + 49);

// Referrals (migration 019): by handle, once, before your first game.
await db.exec(`update public.profiles set handle = 'player' || substr(id::text, 34)::int - 100 where id in ('${squad[14]}', '${squad[15]}')`);
await fails('a referrer must be on LineUp', squad[10], `select public.set_referrer('nobody_here')`, /Nobody on LineUp/);
await fails('nobody invites themselves', squad[15], `select public.set_referrer('@player15')`, /yourself/);
await as(squad[10], `select public.set_referrer('@Player15')`);
await fails('and only once', squad[10], `select public.set_referrer('player14')`, /already said/);
await fails('nobody sets it by hand', squad[10], `update public.profiles set referred_by = null where id = '${squad[10]}'`, /permission denied/);

// No-shows (migration 018): check-in closes 75 minutes after kick-off. squad[8] never
// checked in: their ৳78 goes ৳58 to the 12 who turned up, ৳20 to LineUp. Substitutes
// squad[11], squad[12] and slow never did either: their ৳58 each goes to LineUp.
ok('a no-show’s refund isn’t paid before check-in closes', (await seatOf(squad[8])).pending_refund === 78);
await fails('players can’t judge no-shows', p1, `select public.detect_no_shows()`, /permission denied/);
ok('check-in closing judges the game once', (await one('server', `select public.detect_no_shows() n`)).n === 1 && (await one('server', `select public.detect_no_shows() n`)).n === 0);
const s8 = await seatOf(squad[8]);
ok('a no-show gets nothing back', s8.no_show === true && s8.pending_refund === 0 && s8.rebate === 0 && (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%' and profile_id = $1`, [squad[8]])).n === 0, JSON.stringify(s8));
const noShowIds = [squad[8], squad[11], squad[12], slow].map((u) => `'${u}'`).join();
const forfeit = await one('server', `select count(*)::int n, sum(amount)::int total, count(*) filter (where profile_id in (${noShowIds}))::int noshows from public.wallet_ledger where title like 'A no-show%'`);
ok('75% of it goes to the 12 who turned up, as points', forfeit.n === 12 && forfeit.total === 58 && forfeit.noshows === 0, JSON.stringify(forfeit));
ok('LineUp keeps ৳20 of it, and the ৳174 of substitute points nobody checked in for', (await one('server', `select sum(amount)::int n from public.lineup_revenue where booking_id = $1 and kind = 'no_show'`, [A.booking_id])).n === 194);
ok('a substitute who didn’t turn up has nothing left waiting', (await seatOf(squad[11])).pending_sub_points === 0 && (await seatOf(squad[11])).no_show === true && (await seatOf(p3)).no_show === false);
const rel = Object.fromEntries((await as(p5, `select id, reliability from public.profiles where id in ('${squad[8]}', '${rafi}', '${p2}')`)).map((r) => [r.id, r.reliability]));
ok('reliability is games turned up ÷ games paid, and anyone can see it', rel[squad[8]] === 0 && rel[rafi] === 100 && rel[p2] === 100, JSON.stringify(rel));
await fails('nobody sets their own reliability', squad[8], `update public.profiles set reliability = 100 where id = '${squad[8]}'`, /permission denied/);
// Points for turning up (migration 019): 10 each to the 12 who did; rafi (booker of
// planned-lane A) played a week earlier too, so 2 weeks in a row = 20 streak points;
// squad[10] was invited by squad[15], whose 100 points come with squad[10]'s first game.
const reward = (who, like) => one('server', `select coalesce(sum(amount), 0)::int n from public.wallet_ledger where kind = 'reward' and profile_id = $1 and title like $2`, [who, like]).then((r) => r.n);
await fails('players can’t pay out turnout points', p1, `select public.award_turnout_points()`, /permission denied/);
await db.exec(`insert into public.bookings (id, turf_id, night, hour, price, label, no_shows_at, points_at)
    select 'b-last-week', 'f-kala', night - 7, hour, 1000, 'Last week', now(), now() from public.bookings where id = '${A.booking_id}';
  insert into public.booking_shares (booking_id, profile_id, amount, status, pay_until, no_show) values ('b-last-week', '${rafi}', 100, 'paid', now(), false)`);
ok('turnout is paid once per game', (await one('server', `select public.award_turnout_points() n`)).n === 1 && (await one('server', `select public.award_turnout_points() n`)).n === 0);
ok('10 points for each player who turned up, none for a no-show', (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'reward' and title like 'Played at%'`)).n === 12 && (await reward(squad[8], 'Played%')) === 0);
ok('a planned game has no kick-off seat points', (await reward(p3, 'Filled%')) === 0);
ok('two weeks in a row: 20 streak points', (await reward(rafi, '2 weeks%')) === 20 && (await reward(p3, '%weeks%')) === 0);
ok('the referrer gets 100 when the friend turns up for their first game', (await reward(squad[15], '%first game')) === 100);
await fails('a referrer is set before your first game', squad[3], `select public.set_referrer('player14')`, /before your first game/);

// Earned points expire after 12 months; spending uses them first; bought points never expire.
const oldie = '00000000-0000-0000-0000-000000000999';
await db.exec(`insert into auth.users (id, phone) values ('${oldie}', '8801900000999')`);
await as(oldie, `insert into public.profiles (id, name) values ($1, 'Old timer')`, [oldie]);
await db.exec(`insert into public.wallet_ledger (profile_id, amount, kind, title, method, created_at) values
  ('${oldie}', 100, 'reward', 'Played', 'LineUp', now() - interval '13 months'),
  ('${oldie}', 500, 'topup', 'Top-up', 'bKash', now() - interval '13 months'),
  ('${oldie}', -30, 'shop', 'Drink', 'Wallet', now() - interval '6 months'),
  ('${oldie}', 40, 'reward', 'Played', 'LineUp', now() - interval '11 months' - interval '10 days')`);
await fails('players can’t expire points', oldie, `select public.expire_points()`, /permission denied/);
ok('expiry runs per wallet', (await one('server', `select public.expire_points() n`)).n === 1);
ok('70 of the 100 old earned points were unspent: they expire, the top-up stays', (await ledger(oldie)) === 540 && (await one('server', `select amount from public.wallet_ledger where profile_id = $1 and kind = 'expired'`, [oldie])).amount === -70);
ok('expiring again takes nothing more', (await one('server', `select public.expire_points() n`)).n === 0);
ok('the 40 earned 11 months ago expire next month', (await one('server', `select public.points_expiring($1, now() - interval '11 months') n`, [oldie])).n === 40);
await as(rafi, `select public.mark_arrived($1, $2)`, [A.booking_id, squad[8]]);
ok('turning up after it’s judged pays nothing more', (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'refund' and profile_id = $1 and title like 'Settlement%'`, [squad[8]])).n === 0);

// B misses its 48 hours: back on sale, and every share goes back the way it was paid.
await byGateway(asker, askerSeat).then((x) => x.settle());
const qrSeat = await approve(squad[14], await ask(p1, B.lobby_id));
await byGateway(p1, qrSeat, 'banglaqr', 'Bangla QR').then((x) => x.settle());
const holderBefore = await ledger(squad[14]);
await db.exec(`update public.bookings set pay_by = now() - interval '1 minute' where id = '${B.booking_id}'`);
ok('a slot that misses its deadline is released', (await one('server', `select public.release_shared_holds() n`)).n === 1);
const b = await bookingOf(B.booking_id);
ok('and goes back on sale', b.hold_status === 'released' && b.release_reason === 'deadline' && (await one('anon', `select taken from public.turf_night('f-mirpur', $1) where hour = 20`, [far])).taken === false);
ok('points come back as points', (await ledger(squad[14])) === holderBefore + 260);
const bRefunds = await as('server', `select r.via, r.reason, r.amount from public.refunds r join public.booking_shares s on s.id = r.share_id where s.booking_id = $1 order by via`, [B.booking_id]);
ok('bKash back to bKash, a Bangla QR by hand', bRefunds.length === 2 && bRefunds[0].via === 'bkash' && bRefunds[1].via === 'manual' && bRefunds.every((r) => r.reason === 'deadline' && r.amount === 260), JSON.stringify(bRefunds));
ok('nothing from a missed deadline becomes a settlement refund', (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'refund' and title like 'Settlement%'`)).n === 8);
ok('the listing closes', (await one(p5, `select status from public.lobbies where id = $1`, [B.lobby_id])).status === 'cancelled');
ok('releasing again does nothing', (await one('server', `select public.release_shared_holds() n`)).n === 0);

// The booker cancels before confirmation; the turf declines as an exception.
const cBefore = await ledger(squad[15]);
await as(squad[15], `select public.cancel_booking($1)`, [C.booking_id]);
ok('the booker cancelling refunds every share', (await ledger(squad[15])) === cBefore + C.amount && (await bookingOf(C.booking_id)).release_reason === 'cancelled');
await fails('the turf can’t cancel a shared slot like a booking', owner, `select public.cancel_booking('${D.booking_id}')`, /Decline the hold/);
await fails('the turf’s staff can’t mark it paid', owner, `select public.mark_booking_paid('${D.booking_id}')`, /LineUp pays you/);
await fails('only the turf declines a hold', p5, `select public.decline_hold('${D.booking_id}', 'Closed')`, /Only the turf/);
await fails('a decline says why', owner, `select public.decline_hold('${D.booking_id}', '')`, /Say why/);
const dBefore = await ledger(squad[16]);
await as(owner, `select public.decline_hold($1, 'Floodlights are being repaired')`, [D.booking_id]);
const d = await bookingOf(D.booking_id);
ok('a decline refunds everyone in full, with the turf’s words', d.release_reason === 'declined' && d.release_note === 'Floodlights are being repaired' && (await ledger(squad[16])) === dBefore + D.amount);
ok('declining before the game is confirmed costs the turf nothing', (await one('server', `select count(*)::int n from public.wallet_ledger where kind = 'bonus'`)).n === 0 && (await one('anon', `select demoted_until from public.turfs where id = 'f-bash'`)).demoted_until === null);

// Declining a confirmed game is a late cancel (migration 018).
const later = (await one('anon', `select (public.night_of() + 8)::text n`)).n;
const G = await holdAndPay(p1, 'f-bash', later, '7-a-side');
for (const u of squad.slice(1, 10)) await payPoints(u, await approve(p1, await ask(u, G.lobby_id)));
ok('10 paid: G is confirmed', (await bookingOf(G.booking_id)).hold_status === 'confirmed');
const gBefore = await ledger(squad[3]);
await as(owner, `select public.decline_hold($1, 'Pitch flooded')`, [G.booking_id]);
const bonus = await one('server', `select count(*)::int n, min(amount)::int lo, max(amount)::int hi from public.wallet_ledger where kind = 'bonus'`);
ok('a late cancel gives every paid seat bonus points: a tenth of the share', bonus.n === 10 && bonus.lo === Math.ceil(G.amount / 10) && bonus.hi === bonus.lo, JSON.stringify(bonus));
ok('on top of the full refund', (await ledger(squad[3])) === gBefore + G.amount + Math.ceil(G.amount / 10));
ok('and the turf drops in search for two weeks', (await one('anon', `select demoted_until > now() + interval '13 days' as d from public.turfs where id = 'f-bash'`)).d === true);
await fails('a turf can’t lift its own demotion', owner, `update public.turfs set demoted_until = null where id = 'f-bash'`, /permission denied/);

// Unpaid holds lapse after 15 minutes.
const E = await one(p2, `select * from public.hold_slot('f-dhan', $1, 21::smallint)`, [far]);
await db.exec(`update public.bookings set created_at = now() - interval '16 minutes' where id = '${E.booking_id}'`);
ok('a hold nobody paid for is released in 15 minutes', (await one('server', `select public.release_shared_holds() n`)).n === 1 && (await bookingOf(E.booking_id)).release_reason === 'unpaid');

// Every refunded share went back exactly once, the way it was paid.
const refundedTwice = await as('server', `select payment_id from public.refunds group by payment_id having count(*) > 1`);
const pointsTwice = await as('server', `select payment_id from public.wallet_ledger where kind = 'refund' and payment_id is not null group by payment_id having count(*) > 1`);
const both = await as('server', `select r.payment_id from public.refunds r join public.wallet_ledger w on w.payment_id = r.payment_id and w.kind = 'refund'`);
ok('each payment is refunded once, one way', !refundedTwice.length && !pointsTwice.length && !both.length);
ok('no payout for a slot that isn’t confirmed', (await one('server', `select count(*)::int n from public.payouts p join public.bookings k on k.id = p.booking_id where p.status in ('due', 'held', 'sent') and k.hold_status <> 'confirmed'`)).n === 0);

// The refunds job: claim once, send once, finish once.
await fails('players can’t claim refunds', p1, `select * from public.claim_refunds(10)`, /permission denied/);
await fails('players can’t release holds', p1, `select public.release_shared_holds()`, /permission denied/);
await fails('players can’t settle slots', p1, `select public.settle_shared_slots()`, /permission denied/);
const claimed = await as('server', `select * from public.claim_refunds(10)`);
ok('the job claims the gateway refunds, not the manual ones', claimed.length === 3 && claimed.every((r) => r.via === 'bkash' && r.provider === 'bkash' && /^TRX/.test(r.provider_txn_id)), JSON.stringify(claimed));
ok('a claimed refund isn’t claimed again', (await as('server', `select * from public.claim_refunds(10)`)).length === 0);
await as('server', `select public.refund_sent($1, 'RFD1')`, [claimed[0].id]);
await as('server', `select public.refund_done($1, 'RFD1')`, [claimed[0].id]);
await as('server', `select public.refund_done($1, 'RFD1')`, [claimed[0].id]);
const doneRow = await one('server', `select r.status, p.status as paid, s.status as seat from public.refunds r join public.payments p on p.id = r.payment_id left join public.booking_shares s on s.id = r.share_id where r.id = $1`, [claimed[0].id]);
ok('a finished refund marks the payment and the seat refunded', doneRow.status === 'done' && doneRow.paid === 'refunded' && doneRow.seat === 'refunded', JSON.stringify(doneRow));
await as('server', `select public.refund_failed($1, 'Gateway timeout', true)`, [claimed[1].id]);
ok('a failed refund waits before it’s tried again', (await one('server', `select status, next_try_at > now() as later from public.refunds where id = $1`, [claimed[1].id])).later === true && (await as('server', `select * from public.claim_refunds(10)`)).length === 0);
const manual = await one('server', `select id from public.refunds where via = 'manual'`);
await fails('staff add the reference for a refund sent by hand', 'server', `select public.mark_refund_done('${manual.id}', '', 'staff')`, /reference/);
await as('server', `select public.mark_refund_done($1, 'BANK-778', 'Mizan')`, [manual.id]);
ok('a refund sent by hand is done', (await one('server', `select status from public.refunds where id = $1`, [manual.id])).status === 'done');

// Payouts: held until the owner is verified, then due, then sent.
ok('nothing is due to an unverified turf', (await as('server', `select * from public.due_payouts('2099-01-01')`)).length === 0);
await as('server', `insert into public.owner_kyc (turf_id, profile_id, legal_name, nid_number, payout_method, payout_account, payout_name, status) values ('f-uttara', $1, 'Mizan Rahman', '1234567890', 'bKash', '01700000001', 'Mizan', 'verified')`, [owner]);
ok('verification makes the payout due', (await one('server', `select public.refresh_payouts() n`)).n === 1);
const due = await as('server', `select * from public.due_payouts('2099-01-01')`);
ok('staff see what’s due and where to send it', due.length === 1 && due[0].amount === 2100 && due[0].payout_account === '01700000001', JSON.stringify(due));
await fails('players can’t mark payouts sent', p1, `select public.mark_payout_sent('${due[0].id}', 'bKash', 'X1', 'me')`, /permission denied/);
await as('server', `select public.mark_payout_sent($1, 'bKash', 'BK-PAY-1', 'staff')`, [due[0].id]);
ok('the owner sees it sent', (await as(owner, `select status, reference from public.payouts where id = $1`, [due[0].id]))[0]?.reference === 'BK-PAY-1');
ok('players don’t see payouts', (await as(rafi, `select id from public.payouts`)).length === 0);

// Listings: open ones for anyone signed in, and the ones you’re part of whatever happened to them.
const listed = await as(asker, `select id, hold_status, release_reason, price, min_players, paid_seats from public.slot_listings(public.night_of(), public.night_of() + 14)`);
const releasedB = listed.find((l) => l.id === B.lobby_id);
ok('a player still sees a slot they paid into after it was released, and why', releasedB?.hold_status === 'released' && releasedB.release_reason === 'deadline' && releasedB.price === 2600 && releasedB.min_players === 14, JSON.stringify(releasedB));
ok('and the one they asked to join, though it’s over', !!listed.find((l) => l.id === A.lobby_id && l.hold_status === 'confirmed' && l.paid_seats === 17));
ok('a stranger sees no closed listings', !(await as(p5, `select id from public.slot_listings(public.night_of(), public.night_of() + 14)`)).some((l) => l.id === B.lobby_id || l.id === D.lobby_id));
await fails('signed out, no listings', 'anon', `select * from public.slot_listings('2026-01-01', '2026-12-31')`, /permission denied/);

// The read model's turf columns (GET /api/world) are all readable.
ok('anyone can read a turf’s photo', (await as('anon', `select photo_url from public.turfs limit 1`)).length === 1);
ok('a player can read every turf column the read model asks for', (await as(p1, `select id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng, photo_url from public.turfs limit 1`)).length === 1);

/* Auto-join and half-squad pairing (migration 020) */
const mx = Array.from({ length: 8 }, (_, i) => `00000000-0000-0000-0000-${String(300 + i).padStart(12, '0')}`);
await db.exec(`insert into auth.users (id, phone) values ${mx.map((u, i) => `('${u}', '8801900000${300 + i}')`).join(', ')}`);
for (const [i, u] of mx.entries()) await as(u, `insert into public.profiles (id, name) values ($1, $2)`, [u, `Matcher ${i}`]);
const [hb1, hb2, lead, , , , , solo] = mx;
const crew = mx.slice(3, 7);
for (const u of [hb1, hb2]) await give(u, 2000);
await db.exec(`insert into public.connections (requester_id, addressee_id, status) values ${crew.map((f) => `('${lead}', '${f}', 'accepted')`).join(', ')}`);
const mNight = (await one('anon', `select (public.night_of() + 10)::text n`)).n;
const banani = [23.7937, 90.4066];
const saveJoin = (u, party = [], km = 2) => one(u, `select public.save_auto_join($1, $2, $3, $4::smallint, null, $5::uuid[]) id`, [mNight, ...banani, km, party]).then((r) => r.id);
const joinOf = (id) => one('server', `select * from public.auto_joins where id = $1`, [id]);

await fails('you bring only players you’re connected with', lead, `select public.save_auto_join('${mNight}', 23.79, 90.41, 2::smallint, null, '{${solo}}')`, /connected with/);
await fails('a search needs a radius from the list', lead, `select public.save_auto_join('${mNight}', 23.79, 90.41, 3::smallint)`, /2, 5, 10 or 20/);
const squadJoin = await saveJoin(lead, crew);
ok('with no game yet, a half-squad’s search waits', (await joinOf(squadJoin)).status === 'waiting' && (await joinOf(squadJoin)).request_id === null);
ok('only you see your search', (await as(hb1, `select id from public.auto_joins where id = $1`, [squadJoin])).length === 0);

// H1: one paid, 9 seats left. H2: six paid, 4 left: fuller, but no room for 5.
const H1 = await holdAndPay(hb1, 'f-banani', mNight, '5-a-side');
const H2 = await one(hb2, `select * from public.hold_slot('f-banani', $1, 21::smallint, '5-a-side')`, [mNight]);
await payPoints(hb2, H2.share_id);
for (const u of squad.slice(1, 6)) await payPoints(u, await approve(hb2, await ask(u, H2.lobby_id)));
ok('the games are open with 9 and 4 seats', (await one(p5, `select needed from public.lobbies where id = $1`, [H1.lobby_id])).needed === 9 && (await one(p5, `select needed from public.lobbies where id = $1`, [H2.lobby_id])).needed === 4);
await fails('players can’t run the matcher', lead, `select public.fire_auto_joins()`, /permission denied/);
await fails('players can’t ask for someone else', solo, `select public.ask_seat('${H1.lobby_id}', '${lead}', '{}', '')`, /permission denied/);
const tickAsked = (await one('server', `select public.fire_auto_joins() ids`)).ids;
ok('tick fires the search', tickAsked.length === 1);
const fired = await joinOf(squadJoin);
ok('tick names the ask it made, for the booker’s push', tickAsked[0] === fired.request_id);
const squadAsk = await one('server', `select * from public.seat_requests where id = $1`, [fired.request_id]);
ok('a half-squad is matched only to a game with room for all five', fired.status === 'fired' && squadAsk.lobby_id === H1.lobby_id && squadAsk.kind === 'ask' && squadAsk.status === 'pending', JSON.stringify(squadAsk));
ok('the ask brings the four friends', squadAsk.party.length === 4 && /me and 4 friends/.test(squadAsk.note));
ok('a fired search fires once', (await one('server', `select public.fire_auto_joins() ids`)).ids.length === 0);
await approve(hb1, squadAsk.id);
const crewSeats = await as('server', `select s.status, q.kind, q.status as rq from public.booking_shares s join public.seat_requests q on q.id = s.request_id where s.booking_id = $1 and s.profile_id = any ($2::uuid[])`, [H1.booking_id, crew]);
ok('the booker’s yes gives each friend a seat to pay', crewSeats.length === 4 && crewSeats.every((s) => s.status === 'pending' && s.kind === 'invite' && s.rq === 'approved'), JSON.stringify(crewSeats));
for (const u of [lead, ...crew]) await give(u, 1000);
for (const u of [lead, ...crew]) await payPoints(u, (await one('server', `select id from public.booking_shares where booking_id = $1 and profile_id = $2 and status = 'pending'`, [H1.booking_id, u])).id);
ok('the half-squad paired with the booker’s game: 6 paid', (await one(p5, `select needed from public.lobbies where id = $1`, [H1.lobby_id])).needed === 4);

// A solo search: the game it fills most (H2 has 4 left; H1 now 4 too, so the earlier one).
const soloJoin = await saveJoin(solo);
const soloAsk = await one('server', `select lobby_id, party from public.seat_requests where id = $1`, [(await joinOf(soloJoin)).request_id]);
ok('a game that fits when you save is asked straight away', soloAsk.lobby_id === H1.lobby_id && soloAsk.party.length === 0, JSON.stringify(soloAsk));

// Cancelling, and searches whose night is over.
const spare = (await one(lead, `select public.save_auto_join($1, $2, $3, 20::smallint, '7-a-side') id`, [mNight, ...banani])).id;
ok('no game in your format: it waits', (await joinOf(spare)).status === 'waiting');
await as(solo, `select public.cancel_auto_join($1)`, [spare]);
ok('only you cancel your search', (await joinOf(spare)).status === 'waiting');
await as(lead, `select public.cancel_auto_join($1)`, [spare]);
ok('cancelled', (await joinOf(spare)).status === 'cancelled');
await db.exec(`insert into public.auto_joins (id, profile_id, night, lat, lng, radius_km) values ('aj-old', '${lead}', public.night_of() - 1, 23.79, 90.41, 2)`);
await as('server', `select public.fire_auto_joins()`);
ok('a search for a night that’s over expires', (await joinOf('aj-old')).status === 'expired');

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
