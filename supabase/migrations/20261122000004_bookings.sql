-- LineUp database · Bookings
--
-- Booking a pitch: a squad of friends or a Kickoff (two teams plus solo players) holds a slot, everyone pays their own share, lineups and kits are dealt out, and each player gets an entry code for the gate. Open lobbies fill into a squad booking.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: add_booking_player(text, uuid)
CREATE OR REPLACE FUNCTION public.add_booking_player(b text, p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null;
  if not found or not (k.booked_by = u or public.is_turf_staff(k.turf_id)) then
    raise exception 'Only whoever booked it or the turf adds players' using errcode = '42501';
  end if;
  insert into public.booking_players (booking_id, profile_id, added_by) values (b, p, u) on conflict do nothing;
end $$;

REVOKE ALL ON FUNCTION public.add_booking_player(b text, p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: add_teammates(text, uuid[])
CREATE OR REPLACE FUNCTION public.add_teammates(b text, players uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
  s public.side;
  t text;
  room integer;
begin
  perform public.assert_verified();
  select * into k from public.bookings where id = b and status = 'forming' for update;
  if not found then
    raise exception 'That game isn''t taking players' using errcode = '22023';
  end if;
  if k.kind = 'kickoff' then
    if k.team_id is not null and public.is_team_captain(k.team_id) then
      s := 'A'; t := k.team_id;
    elsif k.team_b is not null and public.is_team_captain(k.team_b) then
      s := 'B'; t := k.team_b;
    else
      raise exception 'Only the captain adds players' using errcode = '42501';
    end if;
  elsif k.booked_by = u then
    -- A squad: friends, or teammates when it's booked for a team. Sides balance.
    s := null; t := k.team_id;
  else
    raise exception 'Only the host adds players' using errcode = '42501';
  end if;
  room := case when k.kind = 'kickoff'
    then public.team_core(k.per_side) - (select count(*) from public.booking_players p where p.booking_id = b and p.side = s and p.via <> 'solo')
    else 2 * k.per_side - (select count(*) from public.booking_players p where p.booking_id = b) end;
  if coalesce(array_length(players, 1), 0) > room then
    raise exception 'There''s room for % more', greatest(room, 0) using errcode = '22023';
  end if;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id)
  select b, m.profile_id, u,
    coalesce(s, case when (select count(*) from public.booking_players p where p.booking_id = b and p.side = 'A')
      <= (select count(*) from public.booking_players p where p.booking_id = b and p.side = 'B') then 'A'::public.side else 'B'::public.side end),
    case when k.kind = 'kickoff' then 'team' else 'friend' end,
    case when exists (select 1 from public.team_members tm where tm.team_id = t and tm.profile_id = m.profile_id) then t end
  from unnest(players) as m(profile_id)
  where (k.kind = 'squad' and exists (select 1 from public.friends f where f.profile_id = u and f.friend_id = m.profile_id and f.status = 'accepted'))
     or (t is not null and exists (select 1 from public.team_members tm where tm.team_id = t and tm.profile_id = m.profile_id))
  on conflict do nothing;
  perform public.match_solos();
end $$;

REVOKE ALL ON FUNCTION public.add_teammates(b text, players uuid[]) FROM PUBLIC, anon, authenticated;

-- FUNCTION: book_slot(text, date, smallint, text, text)
CREATE OR REPLACE FUNCTION public.book_slot(t text, n date, h smallint, team text DEFAULT NULL::text, label text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.turfs;
  b text;
begin
  if not public.is_turf_staff(t) then
    raise exception 'Book with friends or join a Kickoff: everyone pays their own share' using errcode = '42501';
  end if;
  select * into x from public.turfs where id = t;
  if not exists (select 1 from public.turf_availability(t, n) a where a.hour = h and a.state = 'free') then
    raise exception 'That slot isn''t free' using errcode = '23505';
  end if;
  begin
    insert into public.bookings (turf_id, night, hour, price, team_id, label, kind)
    values (t, n, h, public.slot_rate(t, 60), team, coalesce(nullif(trim(book_slot.label), ''), 'Walk-in'), 'desk')
    returning id into b;
  exception when unique_violation or exclusion_violation then
    raise exception 'Someone just booked that slot' using errcode = '23505';
  end;
  return b;
end $$;

REVOKE ALL ON FUNCTION public.book_slot(t text, n date, h smallint, team text, label text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: booking_kits()
CREATE OR REPLACE FUNCTION public.booking_kits() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.kind not in ('squad', 'kickoff') then
    return new;
  end if;
  if new.kit_a is null then
    new.kit_a := coalesce((select t.kit from public.teams t where t.id = new.team_id), (public.kit_palette())[1 + floor(random() * 9)::int]);
  end if;
  if tg_op = 'UPDATE' and new.team_b is distinct from old.team_b and new.team_b is not null then
    new.kit_b := (select t.kit from public.teams t where t.id = new.team_b);
  end if;
  if new.kit_b is null or lower(new.kit_b) = lower(new.kit_a) then
    new.kit_b := (select k from unnest(public.kit_palette()) k where lower(k) <> lower(new.kit_a) order by random() limit 1);
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.booking_kits() FROM PUBLIC, anon, authenticated;

-- FUNCTION: can_see_booking(text)
CREATE OR REPLACE FUNCTION public.can_see_booking(b text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.bookings k
    where k.id = b and (
      k.booked_by = (select auth.uid())
      or public.is_turf_staff(k.turf_id)
      or exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = (select auth.uid()))
      or (k.team_id is not null and exists (select 1 from public.team_members m where m.team_id = k.team_id and m.profile_id = (select auth.uid())))
    )
  );
$$;

REVOKE ALL ON FUNCTION public.can_see_booking(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: cancel_booking(text)
CREATE OR REPLACE FUNCTION public.cancel_booking(b text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
  r record;
  mine text := 'full';
  until timestamptz := now() + interval '30 days';
begin
  select * into k from public.bookings where id = b and cancelled_at is null for update;
  if not found then
    raise exception 'That game isn''t on' using errcode = 'P0002';
  end if;
  if not (k.booked_by = u or public.is_turf_staff(k.turf_id)
    or (k.kind = 'kickoff' and k.team_b is not null and public.is_team_captain(k.team_b))) then
    raise exception 'Only whoever booked it, a captain or the turf can cancel' using errcode = '42501';
  end if;
  if public.slot_at(k.night, k.hour) < now() then
    raise exception 'The slot has started, so it can''t be cancelled' using errcode = '22023';
  end if;
  -- A game still filling, or the turf calling it off: everyone gets everything back.
  if k.status = 'forming' or (public.is_turf_staff(k.turf_id) and k.booked_by is distinct from u
      and not (k.kind = 'kickoff' and k.team_b is not null and public.is_team_captain(k.team_b))) then
    perform public.drop_booking(b, 'cancelled by ' || case when k.booked_by = u then 'the host' else 'the turf' end);
    return 'full';
  end if;

  perform public.expire_reschedule_credit();
  for r in select t.*, p.payment_id pay, p.credit used from public.cancel_terms(b) t join public.booking_players p on p.booking_id = b and p.profile_id = t.profile_id loop
    if r.outcome = 'full' then
      perform public.queue_refund(r.pay, r.cash_back, 'The other team cancelled');
      perform public.return_spent(b, r.profile_id, 'Back: the other team cancelled');
    elsif r.outcome = 'refund' then
      perform public.queue_refund(r.pay, r.cash_back, 'Cancelled 48 hours or more ahead, less the ৳' || r.fee || ' fee');
      if r.fee > 0 then
        insert into public.fees (kind, amount, booking_id, profile_id, payment_id) values ('cancellation', r.fee, b, r.profile_id, r.pay);
      end if;
      -- Credit keeps whatever part of the fee the money paid didn't cover.
      perform public.return_spent(b, r.profile_id, 'Back from a cancelled game', r.used - r.credit_back);
      insert into public.reschedule_passes (profile_id, booking_id, turf_id, expires_at) values (r.profile_id, b, k.turf_id, until) on conflict do nothing;
      mine := 'refund';
    else
      if r.turf_credit > 0 then
        insert into public.credits (profile_id, amount, kind, title, booking_id, turf_id)
        values (r.profile_id, r.turf_credit, 'reschedule', 'Reschedule credit: rebook within 30 days', b, k.turf_id);
      end if;
      insert into public.reschedule_passes (profile_id, booking_id, turf_id, expires_at) values (r.profile_id, b, k.turf_id, until) on conflict do nothing;
      mine := 'credit';
    end if;
  end loop;
  update public.bookings set status = 'cancelled', cancelled_at = now(), hold_until = null where id = b;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
  return mine;
end $$;

REVOKE ALL ON FUNCTION public.cancel_booking(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: cancel_lobby(text)
CREATE OR REPLACE FUNCTION public.cancel_lobby(l text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.lobbies set status = 'cancelled' where id = l and host_id = public.me() and status = 'open';
  if not found then
    raise exception 'Only the host cancels an open game' using errcode = '42501';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.cancel_lobby(l text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: cancel_solo(text)
CREATE OR REPLACE FUNCTION public.cancel_solo(r text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  update public.solo_requests set status = 'cancelled' where id = r and profile_id = public.me() and status = 'waiting';
end $$;

REVOKE ALL ON FUNCTION public.cancel_solo(r text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: cancel_terms(text)
CREATE OR REPLACE FUNCTION public.cancel_terms(b text) RETURNS TABLE(profile_id uuid, outcome text, cash_back integer, credit_back integer, fee integer, turf_credit integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
  x public.turfs;
  early boolean;
  hit public.side;
  r record;
  f integer;
begin
  select * into k from public.bookings where id = b and cancelled_at is null;
  if not found then
    return;
  end if;
  select * into x from public.turfs where id = k.turf_id;
  early := now() <= public.slot_at(k.night, k.hour) - make_interval(hours => x.cancel_hours);
  -- Whose team is cancelling: the host's side, or a Kickoff's other captain's.
  hit := case when k.booked_by = u then 'A' when k.kind = 'kickoff' and k.team_b is not null and public.is_team_captain(k.team_b) then 'B' end;
  for r in
    select p.profile_id pid, p.side, p.via, p.credit used, coalesce(pay.amount - coalesce((select f.amount from public.refunds f where f.payment_id = pay.id and f.status = 'sent'), 0), 0) cash
    from public.booking_players p
    left join public.payments pay on pay.id = p.payment_id and pay.status = 'paid' and pay.provider = 'eps'
    where p.booking_id = b and p.paid_at is not null
  loop
    profile_id := r.pid;
    if public.is_turf_staff(k.turf_id) and hit is null or k.status = 'forming'
      or (k.kind = 'kickoff' and (r.via = 'solo' or r.side is distinct from hit)) then
      -- Not their doing, or the game was never booked: everything back.
      outcome := 'full'; cash_back := r.cash; credit_back := r.used; fee := 0; turf_credit := 0;
    elsif early then
      f := least(x.cancel_fee, r.cash + r.used);
      outcome := 'refund'; fee := least(f, r.cash); cash_back := r.cash - fee; credit_back := r.used - (f - fee); turf_credit := 0;
    else
      outcome := 'credit'; cash_back := 0; credit_back := 0; fee := 0; turf_credit := r.cash + r.used;
    end if;
    return next;
  end loop;
end $$;

REVOKE ALL ON FUNCTION public.cancel_terms(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: check_in(text, double precision, double precision)
CREATE OR REPLACE FUNCTION public.check_in(b text, lat double precision, lng double precision) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  starts := public.slot_at(k.night, k.hour);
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

REVOKE ALL ON FUNCTION public.check_in(b text, lat double precision, lng double precision) FROM PUBLIC, anon, authenticated;

-- FUNCTION: drop_booking(text, text)
CREATE OR REPLACE FUNCTION public.drop_booking(b text, why text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p record;
begin
  update public.bookings set status = 'cancelled', cancelled_at = now(), hold_until = null where id = b;
  for p in select x.id, x.amount from public.payments x where x.booking_id = b and x.status = 'paid' and x.provider = 'eps' loop
    perform public.queue_refund(p.id, p.amount, 'The game was cancelled: ' || why);
  end loop;
  for p in select x.profile_id from public.booking_players x where x.booking_id = b and x.paid_at is not null loop
    perform public.return_spent(b, p.profile_id, 'Back from a cancelled game: ' || why);
  end loop;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
end $$;

REVOKE ALL ON FUNCTION public.drop_booking(b text, why text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: expire_holds()
CREATE OR REPLACE FUNCTION public.expire_holds() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  k record;
  n integer := 0;
begin
  for k in select id from public.bookings where status = 'forming' and cancelled_at is null and hold_until < now() for update skip locked loop
    perform public.drop_booking(k.id, 'The game didn''t fill in time');
    n := n + 1;
  end loop;
  -- Solo players who didn't pay in time: their spot goes back to the queue.
  for k in
    select p.booking_id, p.profile_id from public.booking_players p join public.bookings b on b.id = p.booking_id
    where p.via = 'solo' and p.paid_at is null and p.pay_by < now() and b.status = 'forming'
  loop
    delete from public.booking_players where booking_id = k.booking_id and profile_id = k.profile_id;
    update public.solo_requests set status = 'cancelled' where booking_id = k.booking_id and profile_id = k.profile_id;
  end loop;
  return n;
end $$;

REVOKE ALL ON FUNCTION public.expire_holds() FROM PUBLIC, anon, authenticated;

-- FUNCTION: find_kickoff(text, date, smallint, smallint, smallint, smallint, double precision, double precision, smallint)
CREATE OR REPLACE FUNCTION public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint DEFAULT 10) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  k text;
  c record;
  b text;
begin
  perform public.assert_good_standing();
  if not public.is_team_captain(team) then
    raise exception 'Kickoff is for captains: pick your team' using errcode = '42501';
  end if;
  if km not between 2 and 30 then
    raise exception 'Pick a distance between 2 and 30 km' using errcode = '22023';
  end if;
  perform public.expire_holds();

  select x.id into k
  from public.bookings x join public.turfs t on t.id = x.turf_id
  where x.kind = 'kickoff' and x.status = 'forming' and x.cancelled_at is null and x.team_b is null
    and x.team_id <> find_kickoff.team and x.night = n and x.hour between from_hour and to_hour
    and x.per_side = side_size and x.minutes = game_minutes and x.hold_until > now()
    and public.metres_between(here_lat, here_lng, t.lat, t.lng) <= km * 1000
  order by public.metres_between(here_lat, here_lng, t.lat, t.lng), x.hour
  limit 1;
  if k is not null then
    perform public.take_on_kickoff(k, find_kickoff.team);
    return k;
  end if;

  for c in
    select t.id, h.h
    from public.turfs t cross join lateral unnest(t.slot_hours) as h(h)
    where t.verified_at is not null and h.h between from_hour and to_hour
      and (side_size || '-a-side')::public.pitch_format = any (t.formats)
      and public.metres_between(here_lat, here_lng, t.lat, t.lng) <= km * 1000
    order by public.metres_between(here_lat, here_lng, t.lat, t.lng), h.h
  loop
    if exists (select 1 from public.turf_availability(c.id, n) a where a.hour = c.h and a.state = 'free' and a.minutes_free >= game_minutes) then
      select x.booking_id into b from public.hold_slot(c.id, n, c.h, game_minutes, side_size, 'kickoff', find_kickoff.team) x;
      return b;
    end if;
  end loop;
  raise exception 'No pitch is free within % km then. Try a wider distance or another night', km using errcode = 'P0002';
end $$;

REVOKE ALL ON FUNCTION public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: give_entry_code()
CREATE OR REPLACE FUNCTION public.give_entry_code() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.entry_codes (booking_id, profile_id) values (new.booking_id, new.profile_id) on conflict do nothing;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.give_entry_code() FROM PUBLIC, anon, authenticated;

-- FUNCTION: has_pass(uuid, text)
CREATE OR REPLACE FUNCTION public.has_pass(u uuid, t text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.reschedule_passes r where r.profile_id = u and r.turf_id = t and r.expires_at > now());
$$;

REVOKE ALL ON FUNCTION public.has_pass(u uuid, t text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: hold_slot(text, date, smallint, smallint, smallint, text, text)
CREATE OR REPLACE FUNCTION public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text DEFAULT NULL::text) RETURNS TABLE(booking_id text, invite_code text, share integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  x public.turfs;
  b text;
  price integer;
  each_share integer;
  label text;
begin
  perform public.assert_good_standing();
  perform public.expire_holds();
  if kind not in ('squad', 'kickoff') then
    raise exception 'Book a squad game or a Kickoff' using errcode = '22023';
  end if;
  if per_side not between 5 and 7 or minutes not in (60, 90, 120) then
    raise exception 'Pick 5, 6 or 7 a side, for 1, 1½ or 2 hours' using errcode = '22023';
  end if;
  select * into x from public.turfs where id = t and verified_at is not null;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if n < public.night_of() then
    raise exception 'That night has gone' using errcode = '22023';
  end if;
  if not public.night_open_to(u, t, n) then
    raise exception 'That night isn''t open for booking yet' using errcode = '22023';
  end if;
  if not exists (select 1 from public.turf_availability(t, n) a where a.hour = h and a.state = 'free' and a.minutes_free >= minutes) then
    raise exception 'That slot isn''t free for % minutes', minutes using errcode = '23505';
  end if;
  if kind = 'kickoff' then
    if team is null or not public.is_team_captain(team) then
      raise exception 'Kickoff is for captains: pick your team' using errcode = '42501';
    end if;
  elsif team is not null and not exists (select 1 from public.team_members m where m.team_id = team and m.profile_id = u) then
    raise exception 'You can only book for a team you play for' using errcode = '42501';
  end if;

  price := public.slot_rate(t, minutes);
  each_share := ceil(price::numeric / (2 * per_side))::integer;
  label := coalesce((select tm.name from public.teams tm where tm.id = team), (select '@' || p.handle from public.profiles p where p.id = u), 'LineUp squad');
  begin
    insert into public.bookings (turf_id, night, hour, price, team_id, booked_by, label, kind, per_side, minutes, status, hold_until, share, paid)
    values (t, n, h, price, team, u, label, kind, per_side, minutes, 'forming', now() + interval '30 minutes', each_share, false)
    returning id into b;
  exception when unique_violation or exclusion_violation then
    raise exception 'Someone just took that slot' using errcode = '23505';
  end;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id) values (b, u, u, 'A', 'host', team);
  return query select b, public.new_invite(b, case when kind = 'kickoff' then 'A'::public.side else null end), each_share;
end $$;

REVOKE ALL ON FUNCTION public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: host_lobby(text, date, smallint, public.pitch_format, smallint, smallint, text, text, public.position[])
CREATE OR REPLACE FUNCTION public.host_lobby(t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint, level text DEFAULT 'Casual'::text, note text DEFAULT ''::text, wants public."position"[] DEFAULT '{}'::public."position"[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  x public.turfs;
  l text;
begin
  perform public.assert_good_standing();
  select * into x from public.turfs where id = t;
  if not found or not (h = any (x.slot_hours)) then
    raise exception 'The turf doesn''t sell that hour' using errcode = '22023';
  end if;
  if public.slot_at(n, h) < now() then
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
  values (t, n, h, u, format, size, needed, level, ceil(public.slot_rate(t, 60)::numeric / size)::int, note, wants,
    least(now() + interval '3 hours', public.slot_at(n, h) - interval '1 hour'))
  returning id into l;
  insert into public.lobby_players (lobby_id, profile_id, joined_at) values (l, u, now());
  return l;
end $$;

REVOKE ALL ON FUNCTION public.host_lobby(t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint, level text, note text, wants public."position"[]) FROM PUBLIC, anon, authenticated;

-- FUNCTION: invite_to_lobby(text, uuid)
CREATE OR REPLACE FUNCTION public.invite_to_lobby(l text, p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from public.lobbies x where x.id = l and x.host_id = public.me() and x.status = 'open') then
    raise exception 'Only the host invites people' using errcode = '42501';
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = p and k.blocked_id = auth.uid()) then
    return;
  end if;
  insert into public.lobby_players (lobby_id, profile_id, invited) values (l, p, true) on conflict do nothing;
end $$;

REVOKE ALL ON FUNCTION public.invite_to_lobby(l text, p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: join_booking(text)
CREATE OR REPLACE FUNCTION public.join_booking(code text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  i public.booking_invites;
  k public.bookings;
  s public.side;
  on_a integer;
  on_b integer;
  limit_side integer;
begin
  perform public.assert_good_standing();
  perform public.expire_holds();
  select * into i from public.booking_invites where booking_invites.code = lower(join_booking.code);
  if not found then
    raise exception 'That invite link doesn''t work any more' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = i.booking_id for update;
  if k.status <> 'forming' then
    raise exception 'That game isn''t taking players' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = u) then
    return k.id;
  end if;
  if exists (select 1 from public.blocks x join public.booking_players p on p.booking_id = k.id
    where (x.blocker_id = p.profile_id and x.blocked_id = u) or (x.blocker_id = u and x.blocked_id = p.profile_id)) then
    raise exception 'You can''t join this game' using errcode = '42501';
  end if;
  select count(*) filter (where side = 'A'), count(*) filter (where side = 'B') into on_a, on_b from public.booking_players where booking_id = k.id;
  if k.kind = 'kickoff' then
    s := i.side;
    -- Two spots a side are for solo players.
    limit_side := public.team_core(k.per_side);
    if (case s when 'A' then on_a else on_b end) - (select count(*) from public.booking_players p where p.booking_id = k.id and p.side = s and p.via = 'solo') >= limit_side then
      raise exception 'Your side has its % players. LineUp adds the last two', limit_side using errcode = '22023';
    end if;
  else
    s := case when on_a <= on_b then 'A' else 'B' end;
    if on_a + on_b >= 2 * k.per_side then
      raise exception 'That game is full' using errcode = '23505';
    end if;
  end if;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id)
  values (k.id, u, u, s, case when k.kind = 'kickoff' then 'team' else 'friend' end, case s when 'A' then k.team_id else k.team_b end);
  -- Joining from a link makes you friends with whoever sent it.
  insert into public.friends (profile_id, friend_id, via)
  select u, k.booked_by, 'referral' where k.booked_by is not null and k.booked_by <> u
  on conflict (profile_id, friend_id) do update set status = 'accepted';
  insert into public.friends (profile_id, friend_id, via)
  select k.booked_by, u, 'referral' where k.booked_by is not null and k.booked_by <> u
  on conflict (profile_id, friend_id) do update set status = 'accepted';
  perform public.match_solos();
  return k.id;
end $$;

REVOKE ALL ON FUNCTION public.join_booking(code text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: join_lobby(text)
CREATE OR REPLACE FUNCTION public.join_lobby(l text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  x public.lobbies;
  joined int;
  b text;
  side_size smallint;
  price integer;
begin
  perform public.assert_good_standing();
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

  -- A full lobby becomes a squad game like any other: held for 30 minutes while everyone pays their share.
  if joined >= x.needed then
    side_size := least(greatest(ceil(x.size / 2.0), 5), 7)::smallint;
    price := public.slot_rate(x.turf_id, 60);
    begin
      insert into public.bookings (turf_id, night, hour, price, booked_by, label, kind, per_side, minutes, status, hold_until, share)
      select x.turf_id, x.night, x.hour, price, x.host_id, coalesce('@' || p.handle, p.name) || '''s game', 'squad', side_size, 60,
        'forming', now() + interval '30 minutes', ceil(price::numeric / (2 * side_size))::integer
      from public.profiles p where p.id = x.host_id
      returning id into b;
    exception when unique_violation or exclusion_violation then
      raise exception 'The slot was booked by someone else' using errcode = '23505';
    end;
    insert into public.booking_players (booking_id, profile_id, added_by, side, via)
    select b, q.profile_id, x.host_id, case when q.n % 2 = 1 then 'A'::public.side else 'B'::public.side end,
      case when q.profile_id = x.host_id then 'host' else 'friend' end
    from (select p.profile_id, row_number() over (order by p.profile_id = x.host_id desc, p.joined_at) as n
          from public.lobby_players p where p.lobby_id = l and p.joined_at is not null) q;
    update public.lobbies set status = 'booked', booking_id = b where id = l;
    return 'booked';
  end if;
  return 'joined';
end $$;

REVOKE ALL ON FUNCTION public.join_lobby(l text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: kickoff_board(double precision, double precision)
CREATE OR REPLACE FUNCTION public.kickoff_board(here_lat double precision, here_lng double precision) RETURNS TABLE(booking_id text, turf_id text, night date, hour smallint, minutes smallint, per_side smallint, share integer, team_id text, team_b text, players integer, metres integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select b.id, b.turf_id, b.night, b.hour, b.minutes, b.per_side, b.share, b.team_id, b.team_b,
    (select count(*)::integer from public.booking_players p where p.booking_id = b.id),
    public.metres_between(here_lat, here_lng, t.lat, t.lng)::integer
  from public.bookings b join public.turfs t on t.id = b.turf_id
  where b.kind = 'kickoff' and b.status = 'forming' and b.cancelled_at is null and b.hold_until > now()
    and public.metres_between(here_lat, here_lng, t.lat, t.lng) <= 30000
  order by b.night, b.hour;
$$;

REVOKE ALL ON FUNCTION public.kickoff_board(here_lat double precision, here_lng double precision) FROM PUBLIC, anon, authenticated;

-- FUNCTION: kickoff_credit()
CREATE OR REPLACE FUNCTION public.kickoff_credit() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 20 $$;

REVOKE ALL ON FUNCTION public.kickoff_credit() FROM PUBLIC, anon, authenticated;

-- FUNCTION: leave_booking(text)
CREATE OR REPLACE FUNCTION public.leave_booking(b text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.status <> 'forming' then
    raise exception 'That game is settled' using errcode = '22023';
  end if;
  if k.booked_by = u then
    raise exception 'You''re the host: cancel the game instead' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_players p where p.booking_id = b and p.profile_id = u and p.paid_at is not null) then
    raise exception 'You''ve paid. Ask the host to cancel if you can''t make it' using errcode = '22023';
  end if;
  delete from public.booking_players where booking_id = b and profile_id = u;
  update public.solo_requests set status = 'cancelled' where booking_id = b and profile_id = u;
end $$;

REVOKE ALL ON FUNCTION public.leave_booking(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: leave_lobby(text)
CREATE OR REPLACE FUNCTION public.leave_lobby(l text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  if exists (select 1 from public.lobbies x where x.id = l and x.host_id = u) then
    raise exception 'You''re hosting. Cancel the game instead' using errcode = '22023';
  end if;
  delete from public.lobby_players p using public.lobbies x
  where p.lobby_id = l and p.profile_id = u and x.id = l and x.status = 'open';
end $$;

REVOKE ALL ON FUNCTION public.leave_lobby(l text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: lineup_slot()
CREATE OR REPLACE FUNCTION public.lineup_slot() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  k public.bookings;
  moved boolean := tg_op = 'UPDATE' and new.side is distinct from old.side;
begin
  -- Shuffle clears a side first, then deals it out again player by player.
  if current_setting('lineup.clearing', true) = 'on' then
    return new;
  end if;
  select * into k from public.bookings where id = new.booking_id;
  if k.kind not in ('squad', 'kickoff') or new.side is null then
    return new;
  end if;
  if new.position is null or (moved and new.position is not distinct from old.position) then
    new.position := public.open_position(new.booking_id, new.side, new.profile_id, k.per_side);
  end if;
  if new.shirt is null or (moved and new.shirt is not distinct from old.shirt) then
    new.shirt := public.open_shirt(new.booking_id, new.side, new.profile_id, new.position);
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.lineup_slot() FROM PUBLIC, anon, authenticated;

-- FUNCTION: mark_arrived(text, uuid)
CREATE OR REPLACE FUNCTION public.mark_arrived(b text, p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.add_booking_player(b, p);
  update public.booking_players set checked_in_at = coalesce(checked_in_at, now()) where booking_id = b and profile_id = p;
end $$;

REVOKE ALL ON FUNCTION public.mark_arrived(b text, p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: mark_booking_paid(text, public.pay_method)
CREATE OR REPLACE FUNCTION public.mark_booking_paid(b text, method public.pay_method DEFAULT 'Cash'::public.pay_method) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  insert into public.payments (turf_id, profile_id, purpose, booking_id, amount, method, provider, status, payer, description, paid_at)
  values (k.turf_id, k.booked_by, 'booking', k.id, k.price, method, 'cash', 'paid', k.label, 'Booking ' || k.hour || ':00', now());
  update public.bookings set paid = true, paid_method = method, paid_at = now() where id = b;
end $$;

REVOKE ALL ON FUNCTION public.mark_booking_paid(b text, method public.pay_method) FROM PUBLIC, anon, authenticated;

-- FUNCTION: match_solos()
CREATE OR REPLACE FUNCTION public.match_solos() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  k record;
  s public.side;
  need integer;
  q record;
  n integer := 0;
begin
  for k in
    select b.*, t.lat, t.lng from public.bookings b join public.turfs t on t.id = b.turf_id
    where b.kind = 'kickoff' and b.status = 'forming' and b.cancelled_at is null
  loop
    foreach s in array array['A', 'B']::public.side[] loop
      if s = 'B' and k.team_b is null then
        continue;
      end if;
      -- Solo spots open once the team has its core.
      if (select count(*) from public.booking_players p where p.booking_id = k.id and p.side = s and p.via <> 'solo') < public.team_core(k.per_side) then
        continue;
      end if;
      need := k.per_side - (select count(*) from public.booking_players p where p.booking_id = k.id and p.side = s);
      for q in
        select r.* from public.solo_requests r
        where r.status = 'waiting' and r.night = k.night
          and k.hour between r.hour_from and r.hour_to
          and public.metres_between(r.lat, r.lng, k.lat, k.lng) <= r.max_km * 1000
          and not exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = r.profile_id)
          and not exists (select 1 from public.blocks x join public.booking_players p on p.booking_id = k.id
            where (x.blocker_id = p.profile_id and x.blocked_id = r.profile_id) or (x.blocker_id = r.profile_id and x.blocked_id = p.profile_id))
        order by public.metres_between(r.lat, r.lng, k.lat, k.lng), r.created_at
        limit greatest(need, 0)
        for update skip locked
      loop
        insert into public.booking_players (booking_id, profile_id, side, via, pay_by)
        values (k.id, q.profile_id, s, 'solo', least(now() + interval '30 minutes', public.slot_at(k.night, k.hour)));
        update public.solo_requests set status = 'matched', booking_id = k.id where id = q.id;
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return n;
end $$;

REVOKE ALL ON FUNCTION public.match_solos() FROM PUBLIC, anon, authenticated;

-- FUNCTION: my_entry(text)
CREATE OR REPLACE FUNCTION public.my_entry(b text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select e.code from public.entry_codes e join public.bookings k on k.id = e.booking_id
  where e.booking_id = b and e.profile_id = auth.uid() and k.status = 'confirmed' and k.cancelled_at is null;
$$;

REVOKE ALL ON FUNCTION public.my_entry(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: my_passes()
CREATE OR REPLACE FUNCTION public.my_passes() RETURNS TABLE(turf_id text, expires_at timestamp with time zone, credit integer, early_night date)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select r.turf_id, max(r.expires_at), public.turf_credit(auth.uid(), r.turf_id), public.night_of() + 7
  from public.reschedule_passes r
  where r.profile_id = auth.uid() and r.expires_at > now()
  group by r.turf_id;
$$;

REVOKE ALL ON FUNCTION public.my_passes() FROM PUBLIC, anon, authenticated;

-- FUNCTION: my_reliability()
CREATE OR REPLACE FUNCTION public.my_reliability() RETURNS TABLE(booked bigint, played bigint, score integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(r.booked, 0), coalesce(r.played, 0),
    case when coalesce(r.booked, 0) = 0 then 100 else (100 * r.played / r.booked)::integer end
  from (select 1) x left join public.player_reliability r on r.profile_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.my_reliability() FROM PUBLIC, anon, authenticated;

-- FUNCTION: new_invite(text, public.side)
CREATE OR REPLACE FUNCTION public.new_invite(b text, s public.side) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  c text;
begin
  loop
    c := substr(md5(gen_random_uuid()::text), 1, 8);
    exit when char_length(c) = 8 and not exists (select 1 from public.booking_invites i where i.code = c);
  end loop;
  insert into public.booking_invites (code, booking_id, side) values (c, b, s);
  return c;
end $$;

REVOKE ALL ON FUNCTION public.new_invite(b text, s public.side) FROM PUBLIC, anon, authenticated;

-- FUNCTION: night_open_to(uuid, text, date)
CREATE OR REPLACE FUNCTION public.night_open_to(u uuid, t text, n date) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select n <= public.night_of() + 6 or (n = public.night_of() + 7 and public.has_pass(u, t));
$$;

REVOKE ALL ON FUNCTION public.night_open_to(u uuid, t text, n date) FROM PUBLIC, anon, authenticated;

-- FUNCTION: open_position(text, public.side, uuid, smallint)
CREATE OR REPLACE FUNCTION public.open_position(b text, s public.side, who uuid, per_side smallint) RETURNS public."position"
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((
    select t.p from (
      select f.p, f.i, row_number() over (partition by f.p order by f.i) as nth
      from unnest(public.formation(per_side)) with ordinality as f(p, i)
    ) t
    where t.nth > (select count(*) from public.booking_players x where x.booking_id = b and x.side = s and x.position = t.p and x.profile_id <> who)
    order by (t.p = (select pr.position from public.profiles pr where pr.id = who)) desc, (t.p = 'GK') desc, random()
    limit 1
  ), 'MID'::public.position);
$$;

REVOKE ALL ON FUNCTION public.open_position(b text, s public.side, who uuid, per_side smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: open_shirt(text, public.side, uuid, public.position)
CREATE OR REPLACE FUNCTION public.open_shirt(b text, s public.side, who uuid, pos public."position") RETURNS smallint
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select n::smallint from generate_series(case when pos = 'GK' then 1 else 2 end, 99) n
  where not exists (select 1 from public.booking_players x where x.booking_id = b and x.side = s and x.shirt = n and x.profile_id <> who)
  order by (n = 1) desc, random()
  limit 1;
$$;

REVOKE ALL ON FUNCTION public.open_shirt(b text, s public.side, who uuid, pos public."position") FROM PUBLIC, anon, authenticated;

-- TABLE: bookings
CREATE TABLE IF NOT EXISTS public.bookings (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    night date NOT NULL,
    hour smallint NOT NULL,
    price integer NOT NULL,
    team_id text,
    booked_by uuid,
    label text NOT NULL,
    paid boolean DEFAULT false NOT NULL,
    paid_method public.pay_method,
    paid_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'desk'::text NOT NULL,
    per_side smallint,
    minutes smallint DEFAULT 60 NOT NULL,
    status text DEFAULT 'confirmed'::text NOT NULL,
    hold_until timestamp with time zone,
    share integer,
    team_b text,
    kit_a text,
    kit_b text,
    starts_at timestamp with time zone GENERATED ALWAYS AS (public.slot_at(night, hour)) STORED,
    ends_at timestamp with time zone GENERATED ALWAYS AS (public.slot_until(night, hour, minutes)) STORED,
    CONSTRAINT bookings_hour_check CHECK (((hour >= 0) AND (hour <= 23))),
    CONSTRAINT bookings_kind_check CHECK ((kind = ANY (ARRAY['desk'::text, 'squad'::text, 'kickoff'::text]))),
    CONSTRAINT bookings_kit_a_check CHECK ((kit_a ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT bookings_kit_b_check CHECK ((kit_b ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT bookings_label_check CHECK (((char_length(label) >= 1) AND (char_length(label) <= 60))),
    CONSTRAINT bookings_minutes_check CHECK ((minutes = ANY (ARRAY[60, 90, 120]))),
    CONSTRAINT bookings_per_side_check CHECK (((per_side >= 5) AND (per_side <= 7))),
    CONSTRAINT bookings_price_check CHECK ((price >= 0)),
    CONSTRAINT bookings_share_check CHECK ((share > 0)),
    CONSTRAINT bookings_status_check CHECK ((status = ANY (ARRAY['forming'::text, 'confirmed'::text, 'cancelled'::text])))
);

REVOKE ALL ON TABLE public.bookings FROM anon, authenticated;

-- FUNCTION: organises(public.bookings, public.side)
CREATE OR REPLACE FUNCTION public.organises(k public.bookings, s public.side) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case
    when k.kind = 'squad' then k.booked_by = auth.uid()
    when s = 'A' then k.team_id is not null and public.is_team_captain(k.team_id)
    else k.team_b is not null and public.is_team_captain(k.team_b) end;
$$;

REVOKE ALL ON FUNCTION public.organises(k public.bookings, s public.side) FROM PUBLIC, anon, authenticated;

-- FUNCTION: request_solo(date, smallint, smallint, double precision, double precision, public.position, smallint)
CREATE OR REPLACE FUNCTION public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public."position" DEFAULT NULL::public."position", km smallint DEFAULT 10) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  r text;
begin
  perform public.assert_good_standing();
  if km not between 2 and 30 then
    raise exception 'Pick a distance between 2 and 30 km' using errcode = '22023';
  end if;
  if n < (now() at time zone 'Asia/Dhaka')::date or n > (now() at time zone 'Asia/Dhaka')::date + 7 then
    raise exception 'Pick a night in the next week' using errcode = '22023';
  end if;
  update public.solo_requests set status = 'cancelled' where profile_id = u and night = n and status = 'waiting';
  insert into public.solo_requests (profile_id, night, hour_from, hour_to, lat, lng, position, max_km)
  values (u, n, hour_from, hour_to, lat, lng, pos, km) returning id into r;
  perform public.match_solos();
  return r;
end $$;

REVOKE ALL ON FUNCTION public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public."position", km smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: scan_entry(text)
CREATE OR REPLACE FUNCTION public.scan_entry(c text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  e public.entry_codes;
  k public.bookings;
  p public.booking_players;
  who text;
begin
  select * into e from public.entry_codes where code = lower(trim(c));
  if not found then
    raise exception 'That code isn''t one of ours' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = e.booking_id;
  if not public.is_turf_staff(k.turf_id) then
    raise exception 'Only the turf can scan entry codes' using errcode = '42501';
  end if;
  if k.status <> 'confirmed' or k.cancelled_at is not null then
    raise exception 'That game isn''t booked' using errcode = '22023';
  end if;
  if now() < k.starts_at - interval '2 hours' or now() > k.ends_at then
    raise exception 'That code isn''t for now' using errcode = '22023';
  end if;
  select * into p from public.booking_players where booking_id = e.booking_id and profile_id = e.profile_id;
  select coalesce(handle, 'player') into who from public.profiles where id = e.profile_id;
  update public.entry_codes set scanned_at = coalesce(scanned_at, now()), scanned_by = coalesce(scanned_by, u) where code = e.code;
  update public.booking_players set checked_in_at = coalesce(checked_in_at, now()) where booking_id = e.booking_id and profile_id = e.profile_id;
  return jsonb_build_object(
    'player', who,
    'side', p.side,
    'repeat', e.scanned_at is not null,
    'in', jsonb_build_object(
      'A', (select count(*) from public.booking_players x where x.booking_id = e.booking_id and x.side = 'A' and x.checked_in_at is not null),
      'B', (select count(*) from public.booking_players x where x.booking_id = e.booking_id and x.side = 'B' and x.checked_in_at is not null)),
    'expected', jsonb_build_object(
      'A', (select count(*) from public.booking_players x where x.booking_id = e.booking_id and x.side = 'A'),
      'B', (select count(*) from public.booking_players x where x.booking_id = e.booking_id and x.side = 'B')));
end $$;

REVOKE ALL ON FUNCTION public.scan_entry(c text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: set_kit(text, public.side, text)
CREATE OR REPLACE FUNCTION public.set_kit(b text, s public.side, kit text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  k public.bookings;
begin
  perform public.assert_good_standing();
  select * into k from public.bookings where id = b and status <> 'cancelled';
  if not found or not public.organises(k, s) then
    raise exception 'Only the organiser picks the kit' using errcode = '42501';
  end if;
  if kit !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Pick a kit colour' using errcode = '22023';
  end if;
  if lower(kit) = lower(case s when 'A' then k.kit_b else k.kit_a end) then
    raise exception 'The other side wears that. Pick another' using errcode = '22023';
  end if;
  if s = 'A' then
    update public.bookings set kit_a = kit where id = b;
  else
    update public.bookings set kit_b = kit where id = b;
  end if;
end $_$;

REVOKE ALL ON FUNCTION public.set_kit(b text, s public.side, kit text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: set_spot(text, uuid, public.position, smallint, public.side)
CREATE OR REPLACE FUNCTION public.set_spot(b text, who uuid, pos public."position" DEFAULT NULL::public."position", num smallint DEFAULT NULL::smallint, to_side public.side DEFAULT NULL::public.side) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
  p public.booking_players;
  s public.side;
  other uuid;
begin
  perform public.assert_good_standing();
  select * into k from public.bookings where id = b and status <> 'cancelled';
  if not found then
    raise exception 'That game isn''t on' using errcode = 'P0002';
  end if;
  select * into p from public.booking_players x where x.booking_id = b and x.profile_id = who for update;
  if not found then
    raise exception 'They aren''t in this game' using errcode = 'P0002';
  end if;
  if not (public.organises(k, p.side) or who = u) then
    raise exception 'Only the organiser arranges other players' using errcode = '42501';
  end if;
  s := coalesce(to_side, p.side);
  if s <> p.side then
    if k.kind <> 'squad' or not public.organises(k, s) then
      raise exception 'Only the host moves players between sides' using errcode = '42501';
    end if;
    if (select count(*) from public.booking_players x where x.booking_id = b and x.side = s) >= k.per_side then
      raise exception 'That side is full. Move someone across first' using errcode = '22023';
    end if;
  end if;
  -- A number someone else wears is swapped with them. It can only be worn
  -- once, so each steps out of theirs before taking the other's.
  if num is not null and s = p.side and num is distinct from p.shirt then
    select x.profile_id into other from public.booking_players x where x.booking_id = b and x.side = s and x.shirt = num and x.profile_id <> who;
    if other is not null then
      update public.booking_players x set shirt = null where x.booking_id = b and x.profile_id = other;
      update public.booking_players x set shirt = null where x.booking_id = b and x.profile_id = who;
      update public.booking_players x set shirt = p.shirt where x.booking_id = b and x.profile_id = other;
    end if;
  end if;
  update public.booking_players x
  set side = s, position = coalesce(pos, case when s <> p.side then null else p.position end), shirt = coalesce(num, case when s <> p.side then null else p.shirt end)
  where x.booking_id = b and x.profile_id = who;
end $$;

REVOKE ALL ON FUNCTION public.set_spot(b text, who uuid, pos public."position", num smallint, to_side public.side) FROM PUBLIC, anon, authenticated;

-- FUNCTION: shuffle_lineup(text)
CREATE OR REPLACE FUNCTION public.shuffle_lineup(b text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  k public.bookings;
  r record;
  i integer := 0;
  mine public.side[];
begin
  perform public.assert_good_standing();
  select * into k from public.bookings where id = b and status <> 'cancelled';
  if not found then
    raise exception 'That game isn''t on' using errcode = 'P0002';
  end if;
  mine := array(select s from unnest(array['A', 'B']::public.side[]) s where public.organises(k, s));
  if cardinality(mine) = 0 then
    raise exception 'Only the organiser shuffles the lineup' using errcode = '42501';
  end if;
  perform set_config('lineup.clearing', 'on', true);
  update public.booking_players x set position = null, shirt = null where x.booking_id = b and x.side = any (mine);
  perform set_config('lineup.clearing', 'off', true);
  for r in select x.profile_id, x.side from public.booking_players x where x.booking_id = b and x.side = any (mine) order by random() loop
    i := i + 1;
    update public.booking_players x
    set side = case when k.kind = 'squad' then (case when i % 2 = 1 then 'A' else 'B' end)::public.side else r.side end
    where x.booking_id = b and x.profile_id = r.profile_id;
  end loop;
end $$;

REVOKE ALL ON FUNCTION public.shuffle_lineup(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: take_on_kickoff(text, text)
CREATE OR REPLACE FUNCTION public.take_on_kickoff(b text, team text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  perform public.assert_good_standing();
  perform public.expire_holds();
  select * into k from public.bookings where id = b for update;
  if not found or k.kind <> 'kickoff' or k.status <> 'forming' then
    raise exception 'That Kickoff isn''t open' using errcode = '22023';
  end if;
  if k.team_b is not null then
    raise exception 'Another team got there first' using errcode = '23505';
  end if;
  if not public.is_team_captain(team) or team = k.team_id then
    raise exception 'Pick a team you captain' using errcode = '42501';
  end if;
  update public.bookings set team_b = team where id = b;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id) values (b, u, u, 'B', 'host', team)
  on conflict (booking_id, profile_id) do update set side = 'B', via = 'host', team_id = team;
  return public.new_invite(b, 'B');
end $$;

REVOKE ALL ON FUNCTION public.take_on_kickoff(b text, team text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: tell_host_joined()
CREATE OR REPLACE FUNCTION public.tell_host_joined() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  b public.bookings;
  who text;
begin
  if new.via = 'host' then
    return new;
  end if;
  select * into b from public.bookings where id = new.booking_id;
  select coalesce(handle, 'Someone') into who from public.profiles where id = new.profile_id;
  if b.booked_by is not null and b.booked_by <> new.profile_id and b.status = 'forming' then
    perform public.notify(b.booked_by, 'friend_joined', '@' || who || ' joined your game', 'They have a place. Waiting on their share.', jsonb_build_object('booking_id', b.id));
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.tell_host_joined() FROM PUBLIC, anon, authenticated;

-- FUNCTION: tell_players_status()
CREATE OR REPLACE FUNCTION public.tell_players_status() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  t text;
begin
  select name into t from public.turfs where id = new.turf_id;
  if new.status = 'confirmed' and old.status = 'forming' then
    perform public.notify(p.profile_id, 'game_confirmed', 'You''re in', t || ' is booked. See you there.', jsonb_build_object('booking_id', new.id))
    from public.booking_players p where p.booking_id = new.id;
  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    perform public.notify(p.profile_id, 'game_cancelled', 'Game cancelled', 'The game at ' || t || ' won''t go ahead.', jsonb_build_object('booking_id', new.id))
    from public.booking_players p where p.booking_id = new.id;
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.tell_players_status() FROM PUBLIC, anon, authenticated;

-- FUNCTION: tell_solo_matched()
CREATE OR REPLACE FUNCTION public.tell_solo_matched() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'matched' and old.status is distinct from 'matched' then
    perform public.notify(new.profile_id, 'kickoff_matched', 'You''ve got a game', 'LineUp found you a Kickoff. Pay your share to keep your place.', jsonb_build_object('booking_id', new.booking_id));
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.tell_solo_matched() FROM PUBLIC, anon, authenticated;

-- TABLE: booking_invites
CREATE TABLE IF NOT EXISTS public.booking_invites (
    code text NOT NULL,
    booking_id text NOT NULL,
    side public.side,
    CONSTRAINT booking_invites_code_check CHECK ((code ~ '^[a-z0-9]{8}$'::text))
);

REVOKE ALL ON TABLE public.booking_invites FROM anon, authenticated;

-- TABLE: booking_players
CREATE TABLE IF NOT EXISTS public.booking_players (
    booking_id text NOT NULL,
    profile_id uuid NOT NULL,
    checked_in_at timestamp with time zone,
    added_by uuid,
    side public.side,
    via text DEFAULT 'friend'::text NOT NULL,
    team_id text,
    paid_at timestamp with time zone,
    payment_id text,
    credit integer DEFAULT 0 NOT NULL,
    pay_by timestamp with time zone,
    "position" public."position",
    shirt smallint,
    CONSTRAINT booking_players_credit_check CHECK ((credit >= 0)),
    CONSTRAINT booking_players_shirt_check CHECK (((shirt >= 1) AND (shirt <= 99))),
    CONSTRAINT booking_players_via_check CHECK ((via = ANY (ARRAY['host'::text, 'friend'::text, 'team'::text, 'solo'::text])))
);

REVOKE ALL ON TABLE public.booking_players FROM anon, authenticated;

-- TABLE: entry_codes
CREATE TABLE IF NOT EXISTS public.entry_codes (
    code text DEFAULT substr(md5((gen_random_uuid())::text), 1, 12) NOT NULL,
    booking_id text NOT NULL,
    profile_id uuid NOT NULL,
    scanned_at timestamp with time zone,
    scanned_by uuid
);

REVOKE ALL ON TABLE public.entry_codes FROM anon, authenticated;

-- TABLE: lobbies
CREATE TABLE IF NOT EXISTS public.lobbies (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    night date NOT NULL,
    hour smallint NOT NULL,
    host_id uuid NOT NULL,
    format public.pitch_format NOT NULL,
    size smallint NOT NULL,
    needed smallint NOT NULL,
    level text DEFAULT 'Casual'::text NOT NULL,
    split_per_head integer NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    wants public."position"[] DEFAULT '{}'::public."position"[] NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    booking_id text,
    hold_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lobbies_hour_check CHECK (((hour >= 0) AND (hour <= 23))),
    CONSTRAINT lobbies_level_check CHECK ((level = ANY (ARRAY['Casual'::text, 'Competitive'::text]))),
    CONSTRAINT lobbies_needed_check CHECK (((needed >= 1) AND (needed <= 21))),
    CONSTRAINT lobbies_note_check CHECK ((char_length(note) <= 200)),
    CONSTRAINT lobbies_size_check CHECK (((size >= 6) AND (size <= 22))),
    CONSTRAINT lobbies_split_per_head_check CHECK ((split_per_head >= 0)),
    CONSTRAINT lobbies_status_check CHECK ((status = ANY (ARRAY['open'::text, 'booked'::text, 'cancelled'::text])))
);

REVOKE ALL ON TABLE public.lobbies FROM anon, authenticated;

-- TABLE: lobby_players
CREATE TABLE IF NOT EXISTS public.lobby_players (
    lobby_id text NOT NULL,
    profile_id uuid NOT NULL,
    invited boolean DEFAULT false NOT NULL,
    joined_at timestamp with time zone
);

REVOKE ALL ON TABLE public.lobby_players FROM anon, authenticated;

-- VIEW: player_reliability
CREATE OR REPLACE VIEW public.player_reliability WITH (security_invoker='true') AS
 SELECT p.profile_id,
    count(*) FILTER (WHERE ((p.paid_at IS NOT NULL) AND (b.status = 'confirmed'::text) AND (b.ends_at < now()))) AS booked,
    count(*) FILTER (WHERE ((p.paid_at IS NOT NULL) AND (b.status = 'confirmed'::text) AND (b.ends_at < now()) AND (p.checked_in_at IS NOT NULL))) AS played
   FROM (public.booking_players p
     JOIN public.bookings b ON ((b.id = p.booking_id)))
  GROUP BY p.profile_id;

REVOKE ALL ON TABLE public.player_reliability FROM anon, authenticated;

-- TABLE: reschedule_passes
CREATE TABLE IF NOT EXISTS public.reschedule_passes (
    profile_id uuid NOT NULL,
    booking_id text NOT NULL,
    turf_id text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.reschedule_passes FROM anon, authenticated;

-- TABLE: solo_requests
CREATE TABLE IF NOT EXISTS public.solo_requests (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    profile_id uuid NOT NULL,
    night date NOT NULL,
    hour_from smallint NOT NULL,
    hour_to smallint NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    "position" public."position",
    max_km smallint DEFAULT 10 NOT NULL,
    status text DEFAULT 'waiting'::text NOT NULL,
    booking_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT solo_requests_hour_from_check CHECK (((hour_from >= 0) AND (hour_from <= 23))),
    CONSTRAINT solo_requests_hour_to_check CHECK (((hour_to >= 0) AND (hour_to <= 23))),
    CONSTRAINT solo_requests_lat_check CHECK (((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision))),
    CONSTRAINT solo_requests_lng_check CHECK (((lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision))),
    CONSTRAINT solo_requests_max_km_check CHECK (((max_km >= 2) AND (max_km <= 30))),
    CONSTRAINT solo_requests_status_check CHECK ((status = ANY (ARRAY['waiting'::text, 'matched'::text, 'cancelled'::text])))
);

REVOKE ALL ON TABLE public.solo_requests FROM anon, authenticated;

-- CONSTRAINT: booking_invites booking_invites_pkey
ALTER TABLE ONLY public.booking_invites
    ADD CONSTRAINT booking_invites_pkey PRIMARY KEY (code);

-- CONSTRAINT: booking_players booking_players_pkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_pkey PRIMARY KEY (booking_id, profile_id);

-- CONSTRAINT: bookings bookings_no_overlap
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (turf_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE ((cancelled_at IS NULL));

-- CONSTRAINT: bookings bookings_pkey
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);

-- CONSTRAINT: entry_codes entry_codes_booking_id_profile_id_key
ALTER TABLE ONLY public.entry_codes
    ADD CONSTRAINT entry_codes_booking_id_profile_id_key UNIQUE (booking_id, profile_id);

-- CONSTRAINT: entry_codes entry_codes_pkey
ALTER TABLE ONLY public.entry_codes
    ADD CONSTRAINT entry_codes_pkey PRIMARY KEY (code);

-- CONSTRAINT: lobbies lobbies_pkey
ALTER TABLE ONLY public.lobbies
    ADD CONSTRAINT lobbies_pkey PRIMARY KEY (id);

-- CONSTRAINT: lobby_players lobby_players_pkey
ALTER TABLE ONLY public.lobby_players
    ADD CONSTRAINT lobby_players_pkey PRIMARY KEY (lobby_id, profile_id);

-- CONSTRAINT: reschedule_passes reschedule_passes_pkey
ALTER TABLE ONLY public.reschedule_passes
    ADD CONSTRAINT reschedule_passes_pkey PRIMARY KEY (profile_id, booking_id);

-- CONSTRAINT: solo_requests solo_requests_pkey
ALTER TABLE ONLY public.solo_requests
    ADD CONSTRAINT solo_requests_pkey PRIMARY KEY (id);

-- INDEX: booking_players_profile
CREATE INDEX booking_players_profile ON public.booking_players USING btree (profile_id);

-- INDEX: booking_players_shirt
CREATE UNIQUE INDEX booking_players_shirt ON public.booking_players USING btree (booking_id, side, shirt) WHERE ((side IS NOT NULL) AND (shirt IS NOT NULL));

-- INDEX: bookings_booked_by
CREATE INDEX bookings_booked_by ON public.bookings USING btree (booked_by);

-- INDEX: bookings_team
CREATE INDEX bookings_team ON public.bookings USING btree (team_id);

-- INDEX: bookings_turf_night
CREATE INDEX bookings_turf_night ON public.bookings USING btree (turf_id, night);

-- INDEX: lobbies_open
CREATE INDEX lobbies_open ON public.lobbies USING btree (night, status);

-- INDEX: lobby_players_profile
CREATE INDEX lobby_players_profile ON public.lobby_players USING btree (profile_id);

-- INDEX: passes_turf
CREATE INDEX passes_turf ON public.reschedule_passes USING btree (profile_id, turf_id, expires_at);

-- INDEX: solo_one_per_night
CREATE UNIQUE INDEX solo_one_per_night ON public.solo_requests USING btree (profile_id, night) WHERE (status = 'waiting'::text);

-- TRIGGER: booking_players booking_players_entry
CREATE OR REPLACE TRIGGER booking_players_entry AFTER INSERT ON public.booking_players FOR EACH ROW EXECUTE FUNCTION public.give_entry_code();

-- TRIGGER: booking_players booking_players_joined
CREATE OR REPLACE TRIGGER booking_players_joined AFTER INSERT ON public.booking_players FOR EACH ROW EXECUTE FUNCTION public.tell_host_joined();

-- TRIGGER: booking_players booking_players_lineup
CREATE OR REPLACE TRIGGER booking_players_lineup BEFORE INSERT OR UPDATE OF side, "position", shirt ON public.booking_players FOR EACH ROW EXECUTE FUNCTION public.lineup_slot();

-- TRIGGER: bookings bookings_kits
CREATE OR REPLACE TRIGGER bookings_kits BEFORE INSERT OR UPDATE OF team_b ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.booking_kits();

-- TRIGGER: bookings bookings_status_told
CREATE OR REPLACE TRIGGER bookings_status_told AFTER UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.tell_players_status();

-- TRIGGER: bookings bookings_turf_verified
CREATE OR REPLACE TRIGGER bookings_turf_verified BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.turf_must_be_verified();

-- TRIGGER: lobbies lobbies_turf_verified
CREATE OR REPLACE TRIGGER lobbies_turf_verified BEFORE INSERT ON public.lobbies FOR EACH ROW EXECUTE FUNCTION public.turf_must_be_verified();

-- TRIGGER: solo_requests solo_requests_told
CREATE OR REPLACE TRIGGER solo_requests_told AFTER UPDATE OF status ON public.solo_requests FOR EACH ROW EXECUTE FUNCTION public.tell_solo_matched();

-- FK CONSTRAINT: booking_invites booking_invites_booking_id_fkey
ALTER TABLE ONLY public.booking_invites
    ADD CONSTRAINT booking_invites_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;

-- FK CONSTRAINT: booking_players booking_players_added_by_fkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: booking_players booking_players_booking_id_fkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;

-- FK CONSTRAINT: booking_players booking_players_profile_id_fkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: booking_players booking_players_team_id_fkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;

-- FK CONSTRAINT: bookings bookings_booked_by_fkey
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_booked_by_fkey FOREIGN KEY (booked_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: bookings bookings_team_b_fkey
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_team_b_fkey FOREIGN KEY (team_b) REFERENCES public.teams(id) ON DELETE SET NULL;

-- FK CONSTRAINT: bookings bookings_team_id_fkey
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE SET NULL;

-- FK CONSTRAINT: bookings bookings_turf_id_fkey
ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: entry_codes entry_codes_booking_id_fkey
ALTER TABLE ONLY public.entry_codes
    ADD CONSTRAINT entry_codes_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;

-- FK CONSTRAINT: entry_codes entry_codes_profile_id_fkey
ALTER TABLE ONLY public.entry_codes
    ADD CONSTRAINT entry_codes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: entry_codes entry_codes_scanned_by_fkey
ALTER TABLE ONLY public.entry_codes
    ADD CONSTRAINT entry_codes_scanned_by_fkey FOREIGN KEY (scanned_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: lobbies lobbies_booking_id_fkey
ALTER TABLE ONLY public.lobbies
    ADD CONSTRAINT lobbies_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- FK CONSTRAINT: lobbies lobbies_host_id_fkey
ALTER TABLE ONLY public.lobbies
    ADD CONSTRAINT lobbies_host_id_fkey FOREIGN KEY (host_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: lobbies lobbies_turf_id_fkey
ALTER TABLE ONLY public.lobbies
    ADD CONSTRAINT lobbies_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: lobby_players lobby_players_lobby_id_fkey
ALTER TABLE ONLY public.lobby_players
    ADD CONSTRAINT lobby_players_lobby_id_fkey FOREIGN KEY (lobby_id) REFERENCES public.lobbies(id) ON DELETE CASCADE;

-- FK CONSTRAINT: lobby_players lobby_players_profile_id_fkey
ALTER TABLE ONLY public.lobby_players
    ADD CONSTRAINT lobby_players_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: reschedule_passes reschedule_passes_booking_id_fkey
ALTER TABLE ONLY public.reschedule_passes
    ADD CONSTRAINT reschedule_passes_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;

-- FK CONSTRAINT: reschedule_passes reschedule_passes_profile_id_fkey
ALTER TABLE ONLY public.reschedule_passes
    ADD CONSTRAINT reschedule_passes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: reschedule_passes reschedule_passes_turf_id_fkey
ALTER TABLE ONLY public.reschedule_passes
    ADD CONSTRAINT reschedule_passes_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: solo_requests solo_requests_booking_id_fkey
ALTER TABLE ONLY public.solo_requests
    ADD CONSTRAINT solo_requests_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- FK CONSTRAINT: solo_requests solo_requests_profile_id_fkey
ALTER TABLE ONLY public.solo_requests
    ADD CONSTRAINT solo_requests_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- POLICY: bookings People in a booking see it
CREATE POLICY "People in a booking see it" ON public.bookings FOR SELECT TO authenticated USING (public.can_see_booking(id));

-- POLICY: booking_invites People in a booking see its links
CREATE POLICY "People in a booking see its links" ON public.booking_invites FOR SELECT TO authenticated USING (public.can_see_booking(booking_id));

-- POLICY: booking_players People in a booking see who's coming
CREATE POLICY "People in a booking see who's coming" ON public.booking_players FOR SELECT TO authenticated USING (public.can_see_booking(booking_id));

-- POLICY: lobbies Signed-in people see open games
CREATE POLICY "Signed-in people see open games" ON public.lobbies FOR SELECT TO authenticated USING (true);

-- POLICY: lobby_players Signed-in people see who joined
CREATE POLICY "Signed-in people see who joined" ON public.lobby_players FOR SELECT TO authenticated USING (true);

-- POLICY: entry_codes You see your own entry code
CREATE POLICY "You see your own entry code" ON public.entry_codes FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: reschedule_passes You see your passes
CREATE POLICY "You see your passes" ON public.reschedule_passes FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: solo_requests You see your requests
CREATE POLICY "You see your requests" ON public.solo_requests FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: booking_invites
ALTER TABLE public.booking_invites ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: booking_players
ALTER TABLE public.booking_players ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: bookings
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: entry_codes
ALTER TABLE public.entry_codes ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: lobbies
ALTER TABLE public.lobbies ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: lobby_players
ALTER TABLE public.lobby_players ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: reschedule_passes
ALTER TABLE public.reschedule_passes ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: solo_requests
ALTER TABLE public.solo_requests ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION add_booking_player(b text, p uuid)
REVOKE ALL ON FUNCTION public.add_booking_player(b text, p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_booking_player(b text, p uuid) TO service_role;

-- ACL: FUNCTION add_teammates(b text, players uuid[])
REVOKE ALL ON FUNCTION public.add_teammates(b text, players uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_teammates(b text, players uuid[]) TO service_role;

-- ACL: FUNCTION book_slot(t text, n date, h smallint, team text, label text)
REVOKE ALL ON FUNCTION public.book_slot(t text, n date, h smallint, team text, label text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.book_slot(t text, n date, h smallint, team text, label text) TO service_role;

-- ACL: FUNCTION booking_kits()
REVOKE ALL ON FUNCTION public.booking_kits() FROM PUBLIC;
GRANT ALL ON FUNCTION public.booking_kits() TO service_role;

-- ACL: FUNCTION can_see_booking(b text)
REVOKE ALL ON FUNCTION public.can_see_booking(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.can_see_booking(b text) TO service_role;

-- ACL: FUNCTION cancel_booking(b text)
REVOKE ALL ON FUNCTION public.cancel_booking(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_booking(b text) TO service_role;

-- ACL: FUNCTION cancel_lobby(l text)
REVOKE ALL ON FUNCTION public.cancel_lobby(l text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_lobby(l text) TO service_role;

-- ACL: FUNCTION cancel_solo(r text)
REVOKE ALL ON FUNCTION public.cancel_solo(r text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_solo(r text) TO service_role;

-- ACL: FUNCTION cancel_terms(b text)
REVOKE ALL ON FUNCTION public.cancel_terms(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_terms(b text) TO service_role;

-- ACL: FUNCTION check_in(b text, lat double precision, lng double precision)
REVOKE ALL ON FUNCTION public.check_in(b text, lat double precision, lng double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.check_in(b text, lat double precision, lng double precision) TO service_role;

-- ACL: FUNCTION drop_booking(b text, why text)
REVOKE ALL ON FUNCTION public.drop_booking(b text, why text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.drop_booking(b text, why text) TO service_role;

-- ACL: FUNCTION expire_holds()
REVOKE ALL ON FUNCTION public.expire_holds() FROM PUBLIC;
GRANT ALL ON FUNCTION public.expire_holds() TO service_role;

-- ACL: FUNCTION find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint)
REVOKE ALL ON FUNCTION public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint) TO service_role;

-- ACL: FUNCTION give_entry_code()
REVOKE ALL ON FUNCTION public.give_entry_code() FROM PUBLIC;
GRANT ALL ON FUNCTION public.give_entry_code() TO service_role;

-- ACL: FUNCTION has_pass(u uuid, t text)
REVOKE ALL ON FUNCTION public.has_pass(u uuid, t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.has_pass(u uuid, t text) TO service_role;

-- ACL: FUNCTION hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text)
REVOKE ALL ON FUNCTION public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text) TO service_role;

-- ACL: FUNCTION host_lobby(t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint, level text, note text, wants public.position[])
REVOKE ALL ON FUNCTION public.host_lobby(t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint, level text, note text, wants public."position"[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.host_lobby(t text, n date, h smallint, format public.pitch_format, size smallint, needed smallint, level text, note text, wants public."position"[]) TO service_role;

-- ACL: FUNCTION invite_to_lobby(l text, p uuid)
REVOKE ALL ON FUNCTION public.invite_to_lobby(l text, p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.invite_to_lobby(l text, p uuid) TO service_role;

-- ACL: FUNCTION join_booking(code text)
REVOKE ALL ON FUNCTION public.join_booking(code text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.join_booking(code text) TO service_role;

-- ACL: FUNCTION join_lobby(l text)
REVOKE ALL ON FUNCTION public.join_lobby(l text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.join_lobby(l text) TO service_role;

-- ACL: FUNCTION kickoff_board(here_lat double precision, here_lng double precision)
REVOKE ALL ON FUNCTION public.kickoff_board(here_lat double precision, here_lng double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.kickoff_board(here_lat double precision, here_lng double precision) TO service_role;

-- ACL: FUNCTION kickoff_credit()
GRANT ALL ON FUNCTION public.kickoff_credit() TO service_role;

-- ACL: FUNCTION leave_booking(b text)
REVOKE ALL ON FUNCTION public.leave_booking(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.leave_booking(b text) TO service_role;

-- ACL: FUNCTION leave_lobby(l text)
REVOKE ALL ON FUNCTION public.leave_lobby(l text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.leave_lobby(l text) TO service_role;

-- ACL: FUNCTION lineup_slot()
REVOKE ALL ON FUNCTION public.lineup_slot() FROM PUBLIC;
GRANT ALL ON FUNCTION public.lineup_slot() TO service_role;

-- ACL: FUNCTION mark_arrived(b text, p uuid)
REVOKE ALL ON FUNCTION public.mark_arrived(b text, p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_arrived(b text, p uuid) TO service_role;

-- ACL: FUNCTION mark_booking_paid(b text, method public.pay_method)
REVOKE ALL ON FUNCTION public.mark_booking_paid(b text, method public.pay_method) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_booking_paid(b text, method public.pay_method) TO service_role;

-- ACL: FUNCTION match_solos()
REVOKE ALL ON FUNCTION public.match_solos() FROM PUBLIC;
GRANT ALL ON FUNCTION public.match_solos() TO service_role;

-- ACL: FUNCTION my_entry(b text)
REVOKE ALL ON FUNCTION public.my_entry(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_entry(b text) TO service_role;

-- ACL: FUNCTION my_passes()
REVOKE ALL ON FUNCTION public.my_passes() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_passes() TO service_role;

-- ACL: FUNCTION my_reliability()
REVOKE ALL ON FUNCTION public.my_reliability() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_reliability() TO service_role;

-- ACL: FUNCTION new_invite(b text, s public.side)
REVOKE ALL ON FUNCTION public.new_invite(b text, s public.side) FROM PUBLIC;
GRANT ALL ON FUNCTION public.new_invite(b text, s public.side) TO service_role;

-- ACL: FUNCTION night_open_to(u uuid, t text, n date)
REVOKE ALL ON FUNCTION public.night_open_to(u uuid, t text, n date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_open_to(u uuid, t text, n date) TO service_role;

-- ACL: FUNCTION open_position(b text, s public.side, who uuid, per_side smallint)
REVOKE ALL ON FUNCTION public.open_position(b text, s public.side, who uuid, per_side smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.open_position(b text, s public.side, who uuid, per_side smallint) TO service_role;

-- ACL: FUNCTION open_shirt(b text, s public.side, who uuid, pos public.position)
REVOKE ALL ON FUNCTION public.open_shirt(b text, s public.side, who uuid, pos public."position") FROM PUBLIC;
GRANT ALL ON FUNCTION public.open_shirt(b text, s public.side, who uuid, pos public."position") TO service_role;

-- ACL: TABLE bookings
GRANT ALL ON TABLE public.bookings TO service_role;

-- ACL: FUNCTION organises(k public.bookings, s public.side)
REVOKE ALL ON FUNCTION public.organises(k public.bookings, s public.side) FROM PUBLIC;
GRANT ALL ON FUNCTION public.organises(k public.bookings, s public.side) TO service_role;

-- ACL: FUNCTION request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public.position, km smallint)
REVOKE ALL ON FUNCTION public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public."position", km smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public."position", km smallint) TO service_role;

-- ACL: FUNCTION scan_entry(c text)
REVOKE ALL ON FUNCTION public.scan_entry(c text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.scan_entry(c text) TO service_role;

-- ACL: FUNCTION set_kit(b text, s public.side, kit text)
REVOKE ALL ON FUNCTION public.set_kit(b text, s public.side, kit text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_kit(b text, s public.side, kit text) TO service_role;

-- ACL: FUNCTION set_spot(b text, who uuid, pos public.position, num smallint, to_side public.side)
REVOKE ALL ON FUNCTION public.set_spot(b text, who uuid, pos public."position", num smallint, to_side public.side) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_spot(b text, who uuid, pos public."position", num smallint, to_side public.side) TO service_role;

-- ACL: FUNCTION shuffle_lineup(b text)
REVOKE ALL ON FUNCTION public.shuffle_lineup(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.shuffle_lineup(b text) TO service_role;

-- ACL: FUNCTION take_on_kickoff(b text, team text)
REVOKE ALL ON FUNCTION public.take_on_kickoff(b text, team text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.take_on_kickoff(b text, team text) TO service_role;

-- ACL: FUNCTION tell_host_joined()
REVOKE ALL ON FUNCTION public.tell_host_joined() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tell_host_joined() TO service_role;

-- ACL: FUNCTION tell_players_status()
REVOKE ALL ON FUNCTION public.tell_players_status() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tell_players_status() TO service_role;

-- ACL: FUNCTION tell_solo_matched()
REVOKE ALL ON FUNCTION public.tell_solo_matched() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tell_solo_matched() TO service_role;

-- ACL: TABLE booking_invites
GRANT ALL ON TABLE public.booking_invites TO service_role;

-- ACL: TABLE booking_players
GRANT ALL ON TABLE public.booking_players TO service_role;

-- ACL: TABLE entry_codes
GRANT ALL ON TABLE public.entry_codes TO service_role;

-- ACL: TABLE lobbies
GRANT ALL ON TABLE public.lobbies TO service_role;

-- ACL: TABLE lobby_players
GRANT ALL ON TABLE public.lobby_players TO service_role;

-- ACL: TABLE player_reliability
GRANT ALL ON TABLE public.player_reliability TO service_role;

-- ACL: TABLE reschedule_passes
GRANT ALL ON TABLE public.reschedule_passes TO service_role;

-- ACL: TABLE solo_requests
GRANT ALL ON TABLE public.solo_requests TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.bookings IS 'Booking · one game on one pitch at one time; forming until every share is paid, then confirmed';
COMMENT ON TABLE public.booking_players IS 'Booking · a player''s spot in a game: side, position, shirt, and their paid share';
COMMENT ON TABLE public.booking_invites IS 'Booking · an invite link into a game (or into one side of a Kickoff)';
COMMENT ON TABLE public.entry_codes IS 'Booking · a player''s code the turf scans at the gate';
COMMENT ON TABLE public.solo_requests IS 'Booking · a solo player waiting for a Kickoff in a time window and radius';
COMMENT ON TABLE public.reschedule_passes IS 'Booking · 30 days of priority at a turf after a team cancels';
COMMENT ON TABLE public.lobbies IS 'Booking · an open game a host posts for others to join; full lobbies become a squad booking';
COMMENT ON TABLE public.lobby_players IS 'Booking · who joined or was invited to an open game';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.booking_invites TO authenticated;
GRANT SELECT ON TABLE public.booking_players TO authenticated;
GRANT SELECT ON TABLE public.bookings TO authenticated;
GRANT SELECT ON TABLE public.entry_codes TO authenticated;
GRANT SELECT ON TABLE public.lobbies TO authenticated;
GRANT SELECT ON TABLE public.lobby_players TO authenticated;
GRANT SELECT ON TABLE public.reschedule_passes TO authenticated;
GRANT SELECT ON TABLE public.solo_requests TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_booking_player(b text, p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_teammates(b text, players uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.book_slot(t text, n date, h smallint, team text, label text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_see_booking(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_booking(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_lobby(l text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_solo(r text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_terms(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_in(b text, lat double precision, lng double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.host_lobby(t text, n date, h smallint, format pitch_format, size smallint, needed smallint, level text, note text, wants "position"[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invite_to_lobby(l text, p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_booking(code text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_lobby(l text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.kickoff_board(here_lat double precision, here_lng double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_booking(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_lobby(l text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_arrived(b text, p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_booking_paid(b text, method pay_method) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_entry(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_passes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_reliability() TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos "position", km smallint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scan_entry(c text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_kit(b text, s side, kit text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_spot(b text, who uuid, pos "position", num smallint, to_side side) TO authenticated;
GRANT EXECUTE ON FUNCTION public.shuffle_lineup(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.take_on_kickoff(b text, team text) TO authenticated;
