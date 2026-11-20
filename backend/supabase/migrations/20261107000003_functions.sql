-- LineUp: the things the app asks the server to do.
--
-- Each one checks who's asking and what they're allowed to change, takes
-- prices from the database instead of the app, and fails with a message a
-- person can act on. They run as the table owner, so they work under RLS
-- without opening tables up to direct writes.

/* ---------- Time ---------- */

-- The turf night a moment belongs to: before 6am counts as the night before. Dhaka time.
create function public.night_of(at timestamptz default now()) returns date
language sql stable set search_path = '' as $$
  select ((at at time zone 'Asia/Dhaka') - interval '6 hours')::date;
$$;

-- When a slot on a night starts. A 1am slot is the next calendar day.
create function public.slot_start(n date, h smallint) returns timestamptz
language sql stable set search_path = '' as $$
  select ((n + case when h < 6 then 1 else 0 end)::timestamp + make_interval(hours => h)) at time zone 'Asia/Dhaka';
$$;

create function public.me() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  u uuid := auth.uid();
begin
  if u is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  return u;
end $$;

create function public.normal_phone(p text) returns text
language sql immutable set search_path = '' as $$
  -- 01712345678, 8801712345678 and +880 1712-345678 all become +8801712345678.
  select '+880' || right(regexp_replace(p, '\D', '', 'g'), 10);
$$;

/* ---------- Turfs and staff ---------- */

-- Run a listed turf. Signing in with the number on its listing proves it's
-- yours; otherwise LineUp reviews the claim.
create function public.claim_turf(t text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  mine text;
  listed text;
begin
  select contact_phone into listed from public.turfs where id = t;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.turf_staff where turf_id = t and profile_id = u) then
    return 'approved';
  end if;
  select phone into mine from public.profiles where id = u;
  if listed is not null and mine = public.normal_phone(listed) then
    insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
    update public.profiles set role = 'owner' where id = u;
    return 'approved';
  end if;
  insert into public.turf_claims (turf_id, profile_id, phone) values (t, u, mine) on conflict (turf_id, profile_id) do nothing;
  return 'pending';
end $$;

-- List a new turf you run.
create function public.register_turf(
  name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision,
  formats public.pitch_format[] default '{5-a-side}', rooftop boolean default false
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  t text;
begin
  insert into public.turfs (name, area, address, price_per_hour, slot_hours, lat, lng, formats, rooftop, contact_phone)
  values (name, area, address, price, hours, lat, lng, formats, rooftop, (select phone from public.profiles where id = u))
  returning id into t;
  insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
  update public.profiles set role = 'owner' where id = u;
  return t;
end $$;

-- Which slots are free on a night. Public, and says nothing about who booked.
create function public.turf_night(t text, n date default null)
returns table (hour smallint, taken boolean, team_id text, lobby_id text)
language sql stable security definer set search_path = '' as $$
  select h.hour,
    b.id is not null,
    b.team_id,
    l.id
  from public.turfs x
  cross join lateral unnest(x.slot_hours) as h(hour)
  left join public.bookings b on b.turf_id = x.id and b.night = coalesce(n, public.night_of()) and b.hour = h.hour and b.cancelled_at is null
  left join public.lobbies l on l.turf_id = x.id and l.night = coalesce(n, public.night_of()) and l.hour = h.hour and l.status = 'open'
  where x.id = t
  order by case when h.hour < 6 then h.hour + 24 else h.hour end;
$$;

-- Tonight's free and taken slots at every turf, for the map and the turf list.
create function public.turf_nights(n date default null)
returns table (turf_id text, hour smallint, taken boolean, team_id text, lobby_id text)
language sql stable security definer set search_path = '' as $$
  select x.id, h.hour, b.id is not null, b.team_id, l.id
  from public.turfs x
  cross join lateral unnest(x.slot_hours) as h(hour)
  left join public.bookings b on b.turf_id = x.id and b.night = coalesce(n, public.night_of()) and b.hour = h.hour and b.cancelled_at is null
  left join public.lobbies l on l.turf_id = x.id and l.night = coalesce(n, public.night_of()) and l.hour = h.hour and l.status = 'open';
$$;

/* ---------- Referees ---------- */

-- Add a referee to a turf's staff by their mobile number. If they already
-- referee elsewhere, the turf is added to what they cover.
create function public.add_referee(t text, name text, phone text, fee integer default 400) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  p text := public.normal_phone(phone);
  r text;
begin
  if not public.is_turf_staff(t) then
    raise exception 'Only the turf''s staff add referees' using errcode = '42501';
  end if;
  select id into r from public.referees where referees.phone = p;
  if r is null then
    insert into public.referees (name, phone, fee, created_by, profile_id)
    values (trim(add_referee.name), p, fee, u, (select id from public.profiles where profiles.phone = p))
    returning id into r;
  end if;
  insert into public.referee_turfs (referee_id, turf_id) values (r, t) on conflict do nothing;
  return r;
end $$;

-- A turf's referees, with their numbers, for its staff.
create function public.turf_referees(t text)
returns table (id text, name text, phone text, fee integer, rating numeric, ratings integer, linked boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_turf_staff(t) then
    raise exception 'Only the turf''s staff see referee numbers' using errcode = '42501';
  end if;
  return query
    select r.id, r.name, r.phone, r.fee, r.rating, r.ratings, r.profile_id is not null
    from public.referees r join public.referee_turfs rt on rt.referee_id = r.id
    where rt.turf_id = t
    order by r.name;
end $$;

create function public.assign_referee(b text, r text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null;
  if not found or not public.is_turf_staff(k.turf_id) then
    raise exception 'Only the turf''s staff assign referees' using errcode = '42501';
  end if;
  update public.bookings set referee_id = r where id = b;
exception when unique_violation then
  raise exception 'That referee already has a match at this hour' using errcode = '23505';
end $$;

create function public.assign_fixture_referee(f text, r text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.fixtures x where x.id = f and public.is_turf_staff(x.turf_id)) then
    raise exception 'Only the organiser assigns referees' using errcode = '42501';
  end if;
  update public.fixtures set referee_id = r where id = f;
end $$;

/* ---------- Bookings ---------- */

-- Book a slot. The price is the turf's, not the app's. Staff can book at the
-- desk for someone without the app by passing a label.
create function public.book_slot(t text, n date, h smallint, team text default null, label text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.turfs;
  staff boolean := public.is_turf_staff(t);
  b text;
  name text;
begin
  select * into x from public.turfs where id = t;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if not (h = any (x.slot_hours)) then
    raise exception 'The turf doesn''t sell that hour' using errcode = '22023';
  end if;
  if public.slot_start(n, h) < now() then
    raise exception 'That slot has already started' using errcode = '22023';
  end if;
  if team is not null and not staff and not exists (select 1 from public.team_members m where m.team_id = team and m.profile_id = u) then
    raise exception 'You can only book for a team you play for' using errcode = '42501';
  end if;
  if exists (select 1 from public.lobbies l where l.turf_id = t and l.night = n and l.hour = h and l.status = 'open' and l.host_id <> u) then
    raise exception 'Someone is filling an open game in that slot' using errcode = '23505';
  end if;

  name := coalesce(
    nullif(trim(book_slot.label), ''),
    (select tm.name from public.teams tm where tm.id = team),
    (select p.name from public.profiles p where p.id = u)
  );
  begin
    insert into public.bookings (turf_id, night, hour, price, team_id, booked_by, label)
    values (t, n, h, x.price_per_hour, team, case when staff and book_slot.label is not null then null else u end, name)
    returning id into b;
  exception when unique_violation then
    raise exception 'Someone just booked that slot' using errcode = '23505';
  end;

  if not (staff and book_slot.label is not null) then
    insert into public.booking_players (booking_id, profile_id, added_by) values (b, u, u);
  end if;
  if team is not null then
    insert into public.booking_players (booking_id, profile_id, added_by)
    select b, m.profile_id, u from public.team_members m where m.team_id = team
    on conflict do nothing;
  end if;
  return b;
end $$;

-- Cancel before kick-off. Anything paid online goes back to the booker's LineUp balance.
create function public.cancel_booking(b text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null for update;
  if not found or not (k.booked_by = u or public.is_turf_staff(k.turf_id)) then
    raise exception 'Only whoever booked it or the turf can cancel' using errcode = '42501';
  end if;
  if public.slot_start(k.night, k.hour) < now() then
    raise exception 'The slot has started, so it can''t be cancelled' using errcode = '22023';
  end if;
  update public.bookings set cancelled_at = now(), referee_id = null where id = b;
  if k.paid and k.booked_by is not null and k.paid_method is distinct from 'Cash' then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    values (k.booked_by, k.price, 'refund', 'Refund: ' || k.label || ' booking', 'Wallet');
  end if;
end $$;

-- The turf took the slot fee in person.
create function public.mark_booking_paid(b text, method public.pay_method default 'Cash') returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null for update;
  if not found or not public.is_turf_staff(k.turf_id) then
    raise exception 'Only the turf''s staff mark bookings paid' using errcode = '42501';
  end if;
  if k.paid then
    return;
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, payer, description, paid_at)
  values (k.turf_id, k.booked_by, 'booking', k.id, k.price, method, 'cash', 'paid', k.label, 'Booking ' || k.hour || ':00', now());
  update public.bookings set paid = true, paid_method = method, paid_at = now() where id = b;
end $$;

create function public.add_booking_player(b text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null;
  if not found or not (k.booked_by = u or public.is_turf_staff(k.turf_id) or (k.referee_id is not null and k.referee_id = public.my_referee_id())) then
    raise exception 'Only whoever booked it, the referee or the turf adds players' using errcode = '42501';
  end if;
  insert into public.booking_players (booking_id, profile_id, added_by) values (b, p, u) on conflict do nothing;
end $$;

-- You're at the pitch. Checked against the turf's location and the slot time.
create function public.check_in(b text, lat double precision, lng double precision) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  x public.turfs;
  metres double precision;
  starts timestamptz;
begin
  select * into k from public.bookings where id = b and cancelled_at is null;
  if not found or not exists (select 1 from public.booking_players p where p.booking_id = b and p.profile_id = u) then
    raise exception 'You''re not on this booking' using errcode = '42501';
  end if;
  select * into x from public.turfs where id = k.turf_id;
  starts := public.slot_start(k.night, k.hour);
  if now() < starts - interval '45 minutes' or now() > starts + interval '75 minutes' then
    raise exception 'Check-in opens 45 minutes before kick-off' using errcode = '22023';
  end if;
  -- Haversine, in metres.
  metres := 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat - x.lat) / 2), 2) + cos(radians(x.lat)) * cos(radians(lat)) * power(sin(radians(lng - x.lng) / 2), 2)
  ));
  if metres > 250 then
    raise exception 'You''re % m from the turf. Check in when you get there', round(metres)::int using errcode = '22023';
  end if;
  update public.booking_players set checked_in_at = coalesce(checked_in_at, now()) where booking_id = b and profile_id = u;
end $$;

-- The referee, the turf or whoever booked marks someone as here.
create function public.mark_arrived(b text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.add_booking_player(b, p);
  update public.booking_players set checked_in_at = coalesce(checked_in_at, now()) where booking_id = b and profile_id = p;
end $$;

/* ---------- Results ---------- */

create function public.finalize_game(g text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.games;
begin
  update public.games set result = 'confirmed', confirmed_at = now() where id = g returning * into x;
  if x.fixture_id is not null then
    update public.fixtures set status = 'finished', home_score = x.score_a, away_score = x.score_b where id = x.fixture_id;
  end if;
end $$;

-- The referee hands in the result. Nothing in the timeline changes after this.
create function public.submit_result(g text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.games;
begin
  select * into x from public.games where id = g for update;
  if not found or x.run_by is distinct from u then
    raise exception 'Only the referee hands in the result' using errcode = '42501';
  end if;
  if x.result <> 'pending' then
    return;
  end if;
  update public.games set
    status = 'finished',
    ended_at = coalesce(ended_at, now()),
    running_since = null,
    result = 'submitted',
    submitted_at = now()
  where id = g;
end $$;

-- A captain signs off the result for their side, or disputes it. Once both
-- sides confirm, it counts for everyone's stats.
create function public.confirm_result(g text, verdict text default 'confirm', note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.games;
  f public.fixtures;
  mine public.side;
  needed int;
  done int;
begin
  if verdict not in ('confirm', 'dispute') then
    raise exception 'Confirm or dispute' using errcode = '22023';
  end if;
  select * into x from public.games where id = g for update;
  if not found or x.result <> 'submitted' then
    raise exception 'There''s no result waiting for sign-off' using errcode = '22023';
  end if;

  if x.fixture_id is not null then
    select * into f from public.fixtures where id = x.fixture_id;
    mine := case
      when exists (select 1 from public.teams t where t.id = f.home_id and t.captain_id = u) then 'A'
      when exists (select 1 from public.teams t where t.id = f.away_id and t.captain_id = u) then 'B'
    end;
  else
    mine := case when u = any (x.side_a) then 'A' when u = any (x.side_b) then 'B' end;
  end if;
  if mine is null then
    raise exception 'Only the two captains sign off a result' using errcode = '42501';
  end if;

  begin
    insert into public.game_confirmations (game_id, side, profile_id, verdict, note) values (g, mine, u, verdict, note);
  exception when unique_violation then
    raise exception 'Your side already signed off' using errcode = '23505';
  end;

  if verdict = 'dispute' then
    update public.games set result = 'disputed' where id = g;
    return 'disputed';
  end if;

  -- A pickup side with nobody on it has no one to sign off.
  needed := case when x.fixture_id is not null then 2
    else (cardinality(x.side_a) > 0)::int + (cardinality(x.side_b) > 0)::int end;
  select count(*) into done from public.game_confirmations c where c.game_id = g and c.verdict = 'confirm';
  if done >= needed then
    perform public.finalize_game(g);
    return 'confirmed';
  end if;
  return 'submitted';
end $$;

-- The turf settles a dispute: keep the referee's result, or send it back to them.
create function public.resolve_dispute(g text, keep boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.games;
begin
  select * into x from public.games where id = g for update;
  if not found or x.result <> 'disputed' or not public.is_turf_staff(x.turf_id) then
    raise exception 'Only the turf settles a disputed result' using errcode = '42501';
  end if;
  if keep then
    perform public.finalize_game(g);
  else
    delete from public.game_confirmations where game_id = g;
    update public.games set result = 'pending', submitted_at = null where id = g;
  end if;
end $$;

-- Results nobody disputed within a day count anyway. Run every 15 minutes by pg_cron.
create function public.confirm_overdue_results() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  g text;
  n integer := 0;
begin
  for g in select id from public.games where result = 'submitted' and submitted_at < now() - interval '24 hours' loop
    perform public.finalize_game(g);
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.pick_best(g text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.games;
begin
  select * into x from public.games where id = g;
  if not found or x.run_by is distinct from public.me() or x.result not in ('pending', 'submitted') then
    raise exception 'Only the referee picks the best player, before the result is confirmed' using errcode = '42501';
  end if;
  if not (p = any (x.side_a) or p = any (x.side_b)) then
    raise exception 'Pick someone who played' using errcode = '22023';
  end if;
  update public.games set best_id = p where id = g;
end $$;

/* ---------- Open games ---------- */

create function public.host_lobby(
  t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint,
  level text default 'Casual', note text default '', wants public.position[] default '{}'
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.turfs;
  l text;
begin
  select * into x from public.turfs where id = t;
  if not found or not (h = any (x.slot_hours)) then
    raise exception 'The turf doesn''t sell that hour' using errcode = '22023';
  end if;
  if public.slot_start(n, h) < now() then
    raise exception 'That slot has already started' using errcode = '22023';
  end if;
  if needed >= size then
    raise exception 'You''re in the game too, so you need fewer players than its size' using errcode = '22023';
  end if;
  if exists (select 1 from public.bookings b where b.turf_id = t and b.night = n and b.hour = h and b.cancelled_at is null)
    or exists (select 1 from public.lobbies o where o.turf_id = t and o.night = n and o.hour = h and o.status = 'open') then
    raise exception 'That slot is taken' using errcode = '23505';
  end if;
  insert into public.lobbies (turf_id, night, hour, host_id, format, size, needed, level, split_per_head, note, wants, hold_until)
  values (t, n, h, u, format, size, needed, level, ceil(x.price_per_hour::numeric / size)::int, note, wants,
    least(now() + interval '3 hours', public.slot_start(n, h) - interval '1 hour'))
  returning id into l;
  insert into public.lobby_players (lobby_id, profile_id, joined_at) values (l, u, now());
  return l;
end $$;

-- Join an open game. The last player to join books the slot for everyone.
create function public.join_lobby(l text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.lobbies;
  joined int;
  b text;
begin
  select * into x from public.lobbies where id = l for update;
  if not found or x.status <> 'open' then
    raise exception 'That game isn''t open any more' using errcode = '22023';
  end if;
  if exists (select 1 from public.blocks k where (k.blocker_id = x.host_id and k.blocked_id = u) or (k.blocker_id = u and k.blocked_id = x.host_id)) then
    raise exception 'You can''t join this game' using errcode = '42501';
  end if;
  if exists (select 1 from public.lobby_players p where p.lobby_id = l and p.profile_id = u and p.joined_at is not null) then
    return 'joined';
  end if;
  select count(*) into joined from public.lobby_players p where p.lobby_id = l and p.joined_at is not null;
  if joined - 1 >= x.needed then
    raise exception 'That game just filled up' using errcode = '23505';
  end if;
  insert into public.lobby_players (lobby_id, profile_id, joined_at, invited) values (l, u, now(), false)
  on conflict (lobby_id, profile_id) do update set joined_at = now(), invited = false;

  if joined >= x.needed then
    begin
      insert into public.bookings (turf_id, night, hour, price, booked_by, label)
      select x.turf_id, x.night, x.hour, t.price_per_hour, x.host_id, p.name || '''s game'
      from public.turfs t, public.profiles p where t.id = x.turf_id and p.id = x.host_id
      returning id into b;
    exception when unique_violation then
      raise exception 'The slot was booked by someone else' using errcode = '23505';
    end;
    insert into public.booking_players (booking_id, profile_id, added_by)
    select b, p.profile_id, x.host_id from public.lobby_players p where p.lobby_id = l and p.joined_at is not null;
    update public.lobbies set status = 'booked', booking_id = b where id = l;
    return 'booked';
  end if;
  return 'joined';
end $$;

create function public.leave_lobby(l text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  if exists (select 1 from public.lobbies x where x.id = l and x.host_id = u) then
    raise exception 'You''re hosting. Cancel the game instead' using errcode = '22023';
  end if;
  delete from public.lobby_players p using public.lobbies x
  where p.lobby_id = l and p.profile_id = u and x.id = l and x.status = 'open';
end $$;

create function public.cancel_lobby(l text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.lobbies set status = 'cancelled' where id = l and host_id = public.me() and status = 'open';
  if not found then
    raise exception 'Only the host cancels an open game' using errcode = '42501';
  end if;
end $$;

create function public.invite_to_lobby(l text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.lobbies x where x.id = l and x.host_id = public.me() and x.status = 'open') then
    raise exception 'Only the host invites people' using errcode = '42501';
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = p and k.blocked_id = auth.uid()) then
    return;
  end if;
  insert into public.lobby_players (lobby_id, profile_id, invited) values (l, p, true) on conflict do nothing;
end $$;

/* ---------- Teams and cups ---------- */

-- A captain says yes to someone who asked to join.
create function public.accept_team_request(t text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_team_captain(t) then
    raise exception 'Only the captain adds players' using errcode = '42501';
  end if;
  delete from public.team_requests where team_id = t and profile_id = p;
  if not found then
    raise exception 'They didn''t ask to join' using errcode = 'P0002';
  end if;
  insert into public.team_members (team_id, profile_id) values (t, p) on conflict do nothing;
  update public.teams set open_spots = greatest(open_spots - 1, 0) where id = t;
end $$;

-- Enter your team in a cup. The entry fee is paid separately, as purpose 'entry'.
create function public.register_team(tr text, team text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  x public.tournaments;
begin
  if not public.is_team_captain(team) then
    raise exception 'Only the captain enters the team' using errcode = '42501';
  end if;
  select * into x from public.tournaments where id = tr for update;
  if not found or x.status <> 'registering' or (x.closes_on is not null and x.closes_on < public.night_of()) then
    raise exception 'Registration is closed' using errcode = '22023';
  end if;
  if (select count(*) from public.tournament_teams where tournament_id = tr) >= x.max_teams then
    raise exception 'The cup is full' using errcode = '23505';
  end if;
  insert into public.tournament_teams (tournament_id, team_id, paid) values (tr, team, x.entry_fee = 0) on conflict do nothing;
  return x.entry_fee = 0;
end $$;

/* ---------- Chat and safety ---------- */

create function public.open_dm(other uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k text;
  c text;
begin
  if other = u then
    raise exception 'That''s you' using errcode = '22023';
  end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = other and b.blocked_id = u) or (b.blocker_id = u and b.blocked_id = other)) then
    raise exception 'You can''t message this player' using errcode = '42501';
  end if;
  k := least(u::text, other::text) || ':' || greatest(u::text, other::text);
  insert into public.chats (kind, dm_key) values ('dm', k) on conflict (dm_key) do nothing;
  select id into c from public.chats where dm_key = k;
  insert into public.chat_members (chat_id, profile_id) values (c, u), (c, other) on conflict do nothing;
  return c;
end $$;

-- Block someone: their messages disappear for you, and you leave any DM and connection with them.
create function public.block_user(p uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  insert into public.blocks (blocker_id, blocked_id) values (u, p) on conflict do nothing;
  delete from public.connections where (requester_id = u and addressee_id = p) or (requester_id = p and addressee_id = u);
end $$;

/* ---------- Memberships ---------- */

-- Join a turf's plan from its sign-up page. Pay with purpose 'membership'.
create function public.join_turf(plan text, name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.plans;
  m text;
begin
  select * into x from public.plans where id = plan and active;
  if not found then
    raise exception 'That plan isn''t available' using errcode = 'P0002';
  end if;
  select id into m from public.memberships where turf_id = x.turf_id and profile_id = u;
  if m is not null then
    update public.memberships set plan_id = plan where id = m;
    return m;
  end if;
  insert into public.memberships (turf_id, plan_id, profile_id, name, phone, paid_until)
  values (x.turf_id, plan, u, trim(join_turf.name), coalesce((select phone from public.profiles where id = u), ''), now())
  returning id into m;
  return m;
end $$;

/* ---------- Money ---------- */

-- What something costs, from the database. The app's number is never used for
-- bookings, memberships or cup entries.
create function public.payment_quote(purpose public.payment_purpose, ref text, asked integer)
returns table (amount integer, turf_id text, description text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  if purpose = 'booking' then
    return query
      select k.price, k.turf_id, 'Booking ' || lpad(k.hour::text, 2, '0') || ':00, ' || to_char(k.night, 'DD Mon')
      from public.bookings k
      where k.id = ref and k.cancelled_at is null and not k.paid and public.can_see_booking(k.id);
  elsif purpose = 'membership' then
    return query
      select p.price, m.turf_id, p.name
      from public.memberships m join public.plans p on p.id = m.plan_id
      where m.id = ref and (m.profile_id = u or public.is_turf_staff(m.turf_id));
  elsif purpose = 'entry' then
    return query
      select x.entry_fee, x.turf_id, 'Entry: ' || x.name
      from public.tournaments x join public.tournament_teams tt on tt.tournament_id = x.id
      where x.id = split_part(ref, ':', 1) and tt.team_id = split_part(ref, ':', 2) and not tt.paid
        and public.is_team_captain(tt.team_id) and x.entry_fee > 0;
  elsif purpose = 'topup' then
    if asked is null or asked < 50 or asked > 50000 then
      raise exception 'Top up between ৳50 and ৳50,000' using errcode = '22023';
    end if;
    return query select asked, null::text, 'LineUp balance top-up'::text;
  elsif purpose = 'desk' then
    if asked is null or asked < 10 or asked > 100000 then
      raise exception 'Pay between ৳10 and ৳1,00,000' using errcode = '22023';
    end if;
    return query select asked, t.id, 'Paid at the desk: ' || t.name from public.turfs t where t.id = ref;
  end if;
end $$;

-- What a settled payment pays for.
create function public.apply_payment(p public.payments) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pl public.plans;
begin
  if p.purpose = 'booking' then
    update public.bookings set paid = true, paid_method = p.method, paid_at = now() where id = p.ref_id;
  elsif p.purpose = 'membership' then
    select pl2.* into pl from public.plans pl2 join public.memberships m on m.plan_id = pl2.id where m.id = p.ref_id;
    if pl.kind = 'monthly' then
      update public.memberships set paid_until = greatest(paid_until, now()) + interval '30 days' where id = p.ref_id;
    else
      update public.memberships set games_left = coalesce(games_left, 0) + pl.games, paid_until = greatest(paid_until, now()) + interval '90 days' where id = p.ref_id;
    end if;
  elsif p.purpose = 'entry' then
    update public.tournament_teams set paid = true
    where tournament_id = split_part(p.ref_id, ':', 1) and team_id = split_part(p.ref_id, ':', 2);
  elsif p.purpose = 'topup' and p.profile_id is not null then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
    values (p.profile_id, p.amount, 'topup', 'Top-up', p.method::text, p.id);
  end if;
end $$;

-- Starts an online payment: records it as pending at the server's price and
-- returns the id to send to EPS. Called by the app's payment API route.
create function public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method default 'Bank', asked integer default null)
returns table (payment_id text, merchant_txn_id text, amount integer, description text)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q record;
  pid text;
  -- Digits only, as EPS expects: Dhaka time, then 7 digits from a strong random source,
  -- generated here so nobody can pick (or guess ahead) another payment's id.
  txn text := to_char(now() at time zone 'Asia/Dhaka', 'YYMMDDHH24MISS')
    || lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 10000000)::text, 7, '0');
begin
  select * into q from public.payment_quote(purpose, ref, asked);
  if q.amount is null then
    raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (q.turf_id, u, purpose, ref, q.amount, method, 'eps', 'pending', txn,
    coalesce((select name from public.profiles where id = u), 'LineUp player'), q.description)
  returning id into pid;
  return query select pid, txn, q.amount, q.description;
end $$;

-- The gateway says how it went. Only the server calls this, after asking EPS
-- itself; it's safe to call more than once for the same payment.
create function public.settle_payment(
  txn text, ok boolean, provider_ref text default null, paid_amount integer default null, paid_method public.pay_method default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
begin
  select * into p from public.payments where merchant_txn_id = txn for update;
  if not found then
    raise exception 'Unknown payment' using errcode = 'P0002';
  end if;
  if p.status <> 'pending' then
    return p.status::text;
  end if;
  if ok and paid_amount is not null and paid_amount <> p.amount then
    raise exception 'EPS reports ৳% for a ৳% payment', paid_amount, p.amount using errcode = '22023';
  end if;
  if not ok then
    update public.payments set status = 'failed' where id = p.id;
    return 'failed';
  end if;
  -- EPS says which wallet, card or bank it was, once it's paid.
  update public.payments set status = 'paid', paid_at = now(), provider_txn_id = provider_ref, method = coalesce(paid_method, method)
  where id = p.id returning * into p;
  perform public.apply_payment(p);
  return 'paid';
end $$;

-- Pay from your LineUp balance.
create function public.pay_with_wallet(purpose public.payment_purpose, ref text, asked integer default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q record;
  balance integer;
  p public.payments;
begin
  if purpose = 'topup' then
    raise exception 'Top up with bKash, Nagad, a card or your bank' using errcode = '22023';
  end if;
  -- One wallet spend at a time per person, so two taps can't overdraw.
  perform pg_advisory_xact_lock(hashtextextended(u::text, 42));
  select * into q from public.payment_quote(purpose, ref, asked);
  if q.amount is null then
    raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
  end if;
  select coalesce(sum(amount), 0) into balance from public.wallet_ledger where profile_id = u;
  if balance < q.amount then
    raise exception 'Your balance is ৳%. Top up ৳% more', balance, q.amount - balance using errcode = '22023';
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, payer, description, paid_at)
  values (q.turf_id, u, purpose, ref, q.amount, 'LineUp wallet', 'wallet', 'paid',
    coalesce((select name from public.profiles where id = u), 'LineUp player'), q.description, now())
  returning * into p;
  insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
  values (u, -q.amount, case purpose when 'desk' then 'qr' else purpose::text end, q.description, 'Wallet', p.id);
  perform public.apply_payment(p);
  return p.id;
end $$;

-- The turf took a membership fee at the desk.
create function public.record_cash_payment(m text, method public.pay_method default 'Cash') returns text
language plpgsql security definer set search_path = '' as $$
declare
  q record;
  x public.memberships;
  p public.payments;
begin
  select * into x from public.memberships where id = m;
  if not found or not public.is_turf_staff(x.turf_id) then
    raise exception 'Only the turf''s staff record desk payments' using errcode = '42501';
  end if;
  select * into q from public.payment_quote('membership', m, null);
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, payer, description, paid_at)
  values (x.turf_id, x.profile_id, 'membership', m, q.amount, method, 'cash', 'paid', x.name, q.description, now())
  returning * into p;
  perform public.apply_payment(p);
  return p.id;
end $$;

/* ---------- Account ---------- */

-- Delete your account and everything personal. Games you played keep their
-- scores with your name removed, and turfs keep their payment records.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  update public.referees set profile_id = null where profile_id = u;
  update public.games set side_a = array_remove(side_a, u), side_b = array_remove(side_b, u) where u = any (side_a) or u = any (side_b);
  delete from auth.users where id = u;
end $$;

/* ---------- Function privileges ---------- */
-- Functions are callable by nobody unless listed here.

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- Used inside policies, so every role that reads those tables needs them.
grant execute on function
  public.is_turf_staff(text), public.my_referee_id(), public.is_chat_member(text), public.is_team_captain(text),
  public.can_see_booking(text), public.can_edit_game(text), public.can_run_game(text, text)
to anon, authenticated;

grant execute on function public.night_of(timestamptz), public.slot_start(date, smallint), public.turf_night(text, date), public.turf_nights(date) to anon, authenticated;

grant execute on function
  public.me(), public.normal_phone(text),
  public.claim_turf(text),
  public.register_turf(text, text, text, integer, smallint[], double precision, double precision, public.pitch_format[], boolean),
  public.add_referee(text, text, text, integer), public.turf_referees(text),
  public.assign_referee(text, text), public.assign_fixture_referee(text, text),
  public.book_slot(text, date, smallint, text, text), public.cancel_booking(text), public.mark_booking_paid(text, public.pay_method),
  public.add_booking_player(text, uuid), public.check_in(text, double precision, double precision), public.mark_arrived(text, uuid),
  public.submit_result(text), public.confirm_result(text, text, text), public.resolve_dispute(text, boolean), public.pick_best(text, uuid),
  public.host_lobby(text, date, smallint, public.pitch_format, smallint, smallint, text, text, public.position[]),
  public.join_lobby(text), public.leave_lobby(text), public.cancel_lobby(text), public.invite_to_lobby(text, uuid),
  public.accept_team_request(text, uuid), public.register_team(text, text),
  public.open_dm(uuid), public.block_user(uuid),
  public.join_turf(text, text),
  public.start_payment(public.payment_purpose, text, public.pay_method, integer),
  public.pay_with_wallet(public.payment_purpose, text, integer),
  public.record_cash_payment(text, public.pay_method),
  public.delete_my_account()
to authenticated;
-- Not granted: finalize_game, confirm_overdue_results, payment_quote, apply_payment and
-- settle_payment run only inside other functions, on a schedule, or from the server.
