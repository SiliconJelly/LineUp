/**
 * Times the read model's hot queries under row level security, at the size of
 * a busy year, in an in-memory Postgres (PGlite).
 *
 *   npm run bench:db
 *
 * It applies the migrations and seed, adds a year of synthetic activity across
 * the seed's turfs (players, bookings and who played in them, payments, shop
 * orders, ledger rows, games), then runs the same queries GET /api/world runs,
 * as a player and as a turf owner, with EXPLAIN ANALYZE. It prints each one's
 * time and whether it read a whole hot table (a sequential scan), and fails if
 * any query reads a whole hot table, reads many rows only to throw them away
 * (a policy checked row by row), or takes longer than its budget. PGlite is
 * single-threaded WebAssembly, so the times are pessimistic; what matters is
 * that each query reaches its rows through an index.
 */
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite();
await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key, phone text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  create publication supabase_realtime;
`);
for (const f of readdirSync(`${root}/supabase/migrations`).sort()) await db.exec(readFileSync(`${root}/supabase/migrations/${f}`, 'utf8'));
await db.exec(readFileSync(`${root}/supabase/seed.sql`, 'utf8'));

const PEOPLE = 2000;
const t0 = Date.now();
// A busy year: every evening slot at every turf booked, six named players each,
// a payment per booking plus top-ups, drinks, ledger rows and games.
await db.exec(`
  insert into auth.users (id)
    select ('00000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid from generate_series(1, ${PEOPLE}) g;
  insert into public.profiles (id, name, role)
    select id, 'Player ' || right(id::text, 4), 'player' from auth.users;
  create temp table bench_turfs as select id, row_number() over (order by id) - 1 as n from public.turfs;
  -- The owner (person 2) runs the first turf.
  insert into public.turf_staff (turf_id, profile_id) select id, '00000000-0000-0000-0000-000000000002' from bench_turfs where n = 0;

  insert into public.bookings (id, turf_id, night, hour, price, booked_by, label, paid, created_at)
    select 'bk-' || t.n || '-' || d || '-' || h, t.id, current_date + d, h, 2000,
      ('00000000-0000-0000-0000-' || lpad(to_hex(1 + abs(hashint4(t.n::int * 100000 + d * 100 + h)) % ${PEOPLE}), 12, '0'))::uuid,
      'Team', d < 0, now() + d * interval '1 day'
    from bench_turfs t, generate_series(-365, 14) d, generate_series(16, 23) h;
  insert into public.booking_players (booking_id, profile_id)
    select distinct b.id, ('00000000-0000-0000-0000-' || lpad(to_hex(1 + abs(hashint4(hashtext(b.id) + k)) % ${PEOPLE}), 12, '0'))::uuid
    from public.bookings b, generate_series(1, 6) k;

  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description, created_at, paid_at)
    select b.turf_id, b.booked_by, 'booking', b.id, 2000, 'bKash', 'sslcommerz', 'paid', 'b' || abs(hashtext(b.id)) || row_number() over (), 'Team', 'Booking', b.created_at, b.created_at
    from public.bookings b where b.paid;
  insert into public.payments (profile_id, purpose, amount, method, provider, status, merchant_txn_id, payer, description, created_at, paid_at)
    select ('00000000-0000-0000-0000-' || lpad(to_hex(1 + g % ${PEOPLE}), 12, '0'))::uuid, 'topup', 500, 'Bangla QR', 'banglaqr',
      case when g % 5 = 0 then 'pending' else 'paid' end::public.payment_status, 't' || g, 'Player', 'Top up', now() - (g % 365) * interval '1 day', now()
    from generate_series(1, 40000) g;
  insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id, created_at)
    select p.profile_id, p.amount, 'topup', 'Top up', 'Bangla QR', p.id, p.created_at from public.payments p where p.purpose = 'topup' and p.status = 'paid';
  insert into public.shop_orders (turf_id, profile_id, lines, total, status, code, created_at)
    select t.id, ('00000000-0000-0000-0000-' || lpad(to_hex(1 + g % ${PEOPLE}), 12, '0'))::uuid, '[]', 60, 'dispensed', lpad((g % 10000)::text, 4, '0'),
      now() - (g % 365) * interval '1 day'
    from generate_series(1, 30000) g join bench_turfs t on t.n = g % 10;
  insert into public.games (id, booking_id, turf_id, run_by, format, mode, side_a, side_b, status, result, started_at)
    select 'g-' || b.id, b.id, b.turf_id, b.booked_by, '5-a-side', '{}',
      array[b.booked_by], array[('00000000-0000-0000-0000-' || lpad(to_hex(1 + abs(hashtext(b.id)) % ${PEOPLE}), 12, '0'))::uuid],
      'finished', 'confirmed', b.created_at
    from public.bookings b where b.night < current_date and b.hour = 20;
  analyze;
`);
const count = async (t) => (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n;
const sizes = Object.fromEntries(await Promise.all(['bookings', 'booking_players', 'payments', 'wallet_ledger', 'shop_orders', 'games'].map(async (t) => [t, await count(t)])));
console.log(`Synthetic year in ${((Date.now() - t0) / 1000).toFixed(1)}s:`, Object.entries(sizes).map(([k, v]) => `${k} ${v.toLocaleString()}`).join(', '), '\n');

const PLAYER = '00000000-0000-0000-0000-000000000001';
const OWNER = '00000000-0000-0000-0000-000000000002';
const TURF = (await db.query('select id from bench_turfs where n = 0')).rows[0].id;
const SINCE = (await db.query(`select (current_date - 70)::text d`)).rows[0].d;
const NIGHT = (await db.query(`select current_date::text d`)).rows[0].d;

/** Hot tables: reading one whole is a bug at this size. */
const HOT = ['bookings', 'booking_players', 'payments', 'wallet_ledger', 'shop_orders', 'games'];
function scans(plan, out = []) {
  if (plan['Node Type'] === 'Seq Scan' && HOT.includes(plan['Relation Name'])) out.push(plan['Relation Name']);
  for (const p of plan.Plans ?? []) scans(p, out);
  return out;
}
/** Rows a query read and threw away (often a policy checked row by row): the cost that grows with the city, whatever the machine. */
function discarded(plan) {
  return (plan['Rows Removed by Filter'] ?? 0) * (plan['Actual Loops'] ?? 1) + (plan.Plans ?? []).reduce((a, p) => a + discarded(p), 0);
}

const PLANS = process.argv.includes('--plans');

/** Runs a query as a signed-in person (RLS applies), or as the server (the settle functions run that way). */
async function explain(who, sql, params = []) {
  await db.exec('begin');
  try {
    if (who === 'server') await db.exec('set local role service_role');
    else {
      await db.exec('set local role authenticated');
      await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who]);
    }
    const r = await db.query(`explain (analyze, format json) ${sql}`, params);
    const n = await db.query(`select count(*)::int n from (${sql}) q`, params);
    const text = PLANS ? (await db.query(`explain (analyze, costs off) ${sql}`, params)).rows.map((x) => `      ${x['QUERY PLAN']}`).join('\n') : '';
    return { plan: r.rows[0]['QUERY PLAN'][0], rows: n.rows[0].n, text };
  } finally {
    await db.exec('rollback');
  }
}

/** The world's hot queries, as world.service.ts sends them (PostgREST turns each into one select). */
const queries = (uid, turf) => [
  { name: 'bookings since 70 nights ago', sql: `select * from public.visible_bookings($1::date)`, params: [SINCE], budget: 150 },
  { name: 'booking players for those', sql: `select * from public.visible_booking_players($1::date)`, params: [SINCE], budget: 250 },
  {
    name: 'paid payments, last 120 days',
    sql: `select * from public.payments where status = 'paid' and created_at >= now() - interval '120 days' and (profile_id = $1${turf ? ' or turf_id = $2' : ''})`,
    params: turf ? [uid, turf] : [uid],
    budget: 150,
  },
  {
    name: 'shop orders, last 14 days',
    sql: `select * from public.shop_orders where created_at >= now() - interval '14 days' and (profile_id = $1${turf ? ' or turf_id = $2' : ''})`,
    params: turf ? [uid, turf] : [uid],
    budget: 100,
  },
  { name: 'ledger, newest 300', sql: `select * from public.wallet_ledger order by created_at desc limit 300`, budget: 100 },
  { name: 'my games, newest 100', sql: `select * from public.games where run_by = $1 or side_a @> array[$1::uuid] or side_b @> array[$1::uuid] order by started_at desc limit 100`, params: [uid], budget: 150 },
  { name: 'tonight’s open games', sql: `select * from public.lobbies where night = $1 and status in ('open', 'booked')`, params: [NIGHT], budget: 50 },
  // settle_payment() and the vend settlement, which run as the server.
  { name: 'a payment by its id (settle, verify)', as: 'server', sql: `select * from public.payments where merchant_txn_id = 't777'`, budget: 20 },
  { name: 'credits for a payment (settle)', as: 'server', sql: `select id from public.wallet_ledger where payment_id = (select id from public.payments where merchant_txn_id = 't777')`, budget: 20 },
  { name: 'orders paid by a payment (vend settle)', as: 'server', sql: `select id from public.shop_orders where payment_id = (select id from public.payments where merchant_txn_id = 't777')`, budget: 20 },
  // The scheduled jobs (migration 011), as the server: only open orders and pending payments, never the history.
  { name: 'QRs nobody paid, every machine (tick)', as: 'server', sql: `select id, machine_id from public.shop_orders where machine_id is not null and status = 'awaiting_payment' and created_at < now() - interval '3 minutes' order by created_at`, budget: 20 },
  {
    name: 'paid drinks that never dropped (refunds)',
    as: 'server',
    sql: `select o.id from public.shop_orders o left join public.payments p on p.id = o.payment_id where o.machine_id is not null and o.status in ('paid', 'dispensing') and coalesce(p.paid_at, o.created_at) < now() - interval '30 minutes' order by o.created_at`,
    budget: 20,
  },
  {
    name: 'checkouts to ask about again (reconcile)',
    as: 'server',
    sql: `select merchant_txn_id, provider, gateway_ref from public.payments where status = 'pending' and provider in ('sslcommerz', 'bkash') and created_at < now() - interval '5 minutes' and created_at > now() - interval '3 days' order by checked_at asc nulls first, created_at asc limit 50`,
    budget: 20,
  },
];

let failed = 0;
for (const [who, uid, turf] of [
  ['player', PLAYER, null],
  ['owner', OWNER, TURF],
]) {
  console.log(`As a ${who}:`);
  for (const q of queries(uid, turf)) {
    const { plan, rows, text } = await explain(q.as ?? uid, q.sql, q.params);
    const ms = plan['Execution Time'];
    const seq = [...new Set(scans(plan.Plan))];
    const waste = discarded(plan.Plan);
    const wasteful = waste > Math.max(1000, 5 * rows);
    const bad = seq.length > 0 || wasteful || ms > q.budget;
    if (bad) failed++;
    console.log(`  ${bad ? '✗' : '✓'} ${q.name.padEnd(40)} ${ms.toFixed(1).padStart(7)} ms  ${String(rows).padStart(6)} rows${seq.length ? `  reads all of ${seq.join(', ')}` : ''}${wasteful ? `  read ${waste} rows it threw away` : ''}${ms > q.budget ? `  over ${q.budget} ms` : ''}`);
    if (text) console.log(text);
  }
}
console.log(failed ? `\n${failed} slow or unindexed` : '\nEvery hot query reaches its rows through an index.');
process.exit(failed ? 1 : 0);
