-- LineUp: indexes and read paths for the queries every app open runs.
--
-- Measured with `npm run bench:db` (a year of activity across the seed's
-- turfs, under row level security). Two kinds of fix:
--
-- 1. Every foreign key gets an index. Without one, a settlement that looks up
--    "the order this payment paid for" reads the whole table, and deleting a
--    profile or a turf scans every table that points at it. test:db checks
--    that no foreign key is left without one.
--
-- 2. visible_bookings(since): the bookings a person can see, reached through
--    the indexed paths can_see_booking() already names. A plain
--    "bookings since 70 nights ago" read every booking in the city in that
--    window and ran can_see_booking() on each (6,800 rows to return 19 for a
--    player, 430 ms). This finds the candidates by index first. It is
--    security invoker: row level security still applies to what it returns,
--    so it can only ever narrow what the caller sees, never widen it. test:db
--    checks it returns exactly the bookings RLS shows, for every kind of user.

/* ---------- 1. An index for every foreign key ---------- */

create index blocks_blocked_id on public.blocks (blocked_id);
create index booking_players_added_by on public.booking_players (added_by);
create index connections_addressee_id on public.connections (addressee_id);
create index fixtures_home_id on public.fixtures (home_id);
create index fixtures_away_id on public.fixtures (away_id);
create index fixtures_turf_id on public.fixtures (turf_id);
create index game_confirmations_profile_id on public.game_confirmations (profile_id);
create index game_events_in_id on public.game_events (in_id) where in_id is not null;
create index game_events_victim_id on public.game_events (victim_id) where victim_id is not null;
create index games_best_id on public.games (best_id) where best_id is not null;
create index games_referee_id on public.games (referee_id) where referee_id is not null;
create index games_turf_id on public.games (turf_id);
create index lobbies_booking_id on public.lobbies (booking_id) where booking_id is not null;
create index lobbies_host_id on public.lobbies (host_id);
create index lobbies_turf_id on public.lobbies (turf_id);
create index memberships_plan_id on public.memberships (plan_id);
create index messages_from_id on public.messages (from_id);
create index owner_kyc_profile_id on public.owner_kyc (profile_id);
create index plans_turf_id on public.plans (turf_id);
create index referees_created_by on public.referees (created_by);
create index reports_reporter_id on public.reports (reporter_id);
create index shop_orders_payment_id on public.shop_orders (payment_id) where payment_id is not null;
create index team_requests_profile_id on public.team_requests (profile_id);
create index teams_captain_id on public.teams (captain_id);
create index tournament_teams_team_id on public.tournament_teams (team_id);
create index tournaments_created_by on public.tournaments (created_by);
create index tournaments_turf_id on public.tournaments (turf_id);
create index turf_claims_profile_id on public.turf_claims (profile_id);
create index turf_items_machine_id on public.turf_items (machine_id) where machine_id is not null;
create index wallet_ledger_payment_id on public.wallet_ledger (payment_id) where payment_id is not null;

/* ---------- 2. The bookings a person can see ---------- */

-- The same five ways in as can_see_booking(): they booked it, they run the
-- turf, they referee it, they're on its list, or it's their team's. Each is
-- an index lookup. It returns only ids of bookings the caller can see.
create function public.visible_booking_ids(since date) returns setof text
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as uid, public.my_referee_id() as ref),
  candidates as (
    select b.id from public.bookings b, me where b.booked_by = me.uid and b.night >= since
    union
    select b.id from public.turf_staff s join public.bookings b on b.turf_id = s.turf_id and b.night >= since, me where s.profile_id = me.uid
    union
    select b.id from public.bookings b, me where me.ref is not null and b.referee_id = me.ref and b.night >= since
    union
    select p.booking_id from public.booking_players p, me where p.profile_id = me.uid
    union
    select b.id from public.team_members m join public.bookings b on b.team_id = m.team_id and b.night >= since, me where m.profile_id = me.uid
  )
  select k.id from public.bookings k
  where k.id in (select c.id from candidates c) and k.night >= since and k.cancelled_at is null;
$$;

-- The caller's bookings from a night on, not cancelled. Security invoker, so
-- the bookings policy still applies to every row it returns.
create function public.visible_bookings(since date)
returns table (
  id text, turf_id text, night date, hour smallint, price integer, team_id text,
  booked_by uuid, label text, referee_id text, paid boolean, cancelled_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select k.id, k.turf_id, k.night, k.hour, k.price, k.team_id, k.booked_by, k.label, k.referee_id, k.paid, k.cancelled_at
  from public.bookings k
  where k.id in (select public.visible_booking_ids(since));
$$;

-- Who's on the list for those bookings. The booking_players policy is
-- can_see_booking(booking_id) on every row, which for a turf's 70 nights is
-- thousands of calls; this checks once per booking instead (the same rule,
-- proved equal by test:db), so it is security definer.
create function public.visible_booking_players(since date)
returns table (booking_id text, profile_id uuid, checked_in_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.booking_id, p.profile_id, p.checked_in_at
  from public.booking_players p
  where p.booking_id in (select public.visible_booking_ids(since));
$$;

revoke execute on function public.visible_booking_ids(date), public.visible_bookings(date), public.visible_booking_players(date) from public, anon;
grant execute on function public.visible_booking_ids(date), public.visible_bookings(date), public.visible_booking_players(date) to authenticated;
