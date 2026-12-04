-- Matching (docs/CHECKPOINT-REWRITE.md phase 5): auto-join and half-squad pairing.
--
-- An auto-join is a saved search: "find me a game that night, within N km,
-- for me and these friends". Saving it, and every tick after, matches it to
-- the open shared game with room for the whole party that it fills best
-- (nearest first), then asks to join for you. The booker still approves every
-- ask; when they say yes, each friend gets a pre-approved seat to pay for.
--
-- A party of 4 or 5 friends plus you is a half-squad. It only matches a game
-- with room for all of you, and prefers the one you'd fill: that pairs your
-- half with the half that's holding the slot.

alter table public.seat_requests add column party uuid[] not null default '{}';

create table public.auto_joins (
  id text primary key default gen_random_uuid()::text,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Friends coming with you (connections only). Up to 5: a half-squad with you.
  party uuid[] not null default '{}' check (cardinality(party) <= 5),
  night date not null,
  -- null: any format.
  format public.pitch_format,
  -- The search's centre, rounded to about a kilometre. Only you see it.
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  radius_km smallint not null check (radius_km in (2, 5, 10, 20)),
  status text not null default 'waiting' check (status in ('waiting', 'fired', 'cancelled', 'expired')),
  request_id text references public.seat_requests (id) on delete set null,
  fired_at timestamptz,
  created_at timestamptz not null default now()
);
create index auto_joins_profile on public.auto_joins (profile_id, status);
create index auto_joins_request on public.auto_joins (request_id) where request_id is not null;
create index auto_joins_waiting on public.auto_joins (created_at) where status = 'waiting';
alter table public.auto_joins enable row level security;
create policy "You see your auto-joins" on public.auto_joins for select to authenticated using (profile_id = (select auth.uid()));
grant select on public.auto_joins to authenticated;
grant all on public.auto_joins to service_role;

/* ---------- Asking, for anyone (the tick job asks for an auto-join's owner) ---------- */

create function public.ask_seat(l text, u uuid, friends uuid[], words text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  x public.lobbies;
  k public.bookings;
  r text;
begin
  select * into x from public.lobbies where id = l;
  if not found or not x.shared then
    raise exception 'That game isn''t taking requests' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = x.booking_id for update;
  if k.hold_status not in ('held', 'confirmed') or x.status <> 'open' then
    raise exception 'That game isn''t taking players any more' using errcode = '22023';
  end if;
  if public.slot_deadline(k) <= now() then
    raise exception 'That game ran out of time to fill' using errcode = '22023';
  end if;
  if k.booked_by = u then
    raise exception 'It''s your game' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_shares s where s.booking_id = k.id and s.profile_id = u and s.guest_name is null and s.status in ('paid', 'given_up')) then
    raise exception 'You''re already in this game' using errcode = '22023';
  end if;
  if public.blocked_from_slot(k.id, u) or exists (select 1 from unnest(friends) f where public.blocked_from_slot(k.id, f)) then
    raise exception 'You can''t join this game' using errcode = '42501';
  end if;
  if not public.slot_has_room(k) then
    raise exception 'That game is full' using errcode = '23505';
  end if;
  select q.id into r from public.seat_requests q where q.lobby_id = l and q.profile_id = u and q.status in ('pending', 'approved');
  if r is not null then
    return r;
  end if;
  if (select count(*) from public.seat_requests q where q.profile_id = u and q.kind = 'ask' and q.status = 'pending') >= 3 then
    raise exception 'You have 3 requests waiting. Wait for an answer, or withdraw one' using errcode = '22023';
  end if;
  insert into public.seat_requests (lobby_id, booking_id, profile_id, kind, note, expires_at, party)
  values (l, k.id, u, 'ask', left(trim(coalesce(words, '')), 140), least(now() + public.ask_window(), public.slot_deadline(k)), coalesce(friends, '{}'))
  returning id into r;
  return r;
end $$;

create or replace function public.request_seat(l text, note text default '') returns text
language plpgsql security definer set search_path = '' as $$
begin
  return public.ask_seat(l, public.me(), '{}', request_seat.note);
end $$;

-- The booker said yes to an ask that brings friends: each gets a pre-approved seat to pay.
-- A friend who is blocked, already in, or already asking is left as they are.
create function public.seat_party() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  p uuid;
  r text;
begin
  select * into k from public.bookings where id = new.booking_id;
  foreach p in array new.party loop
    continue when public.blocked_from_slot(k.id, p)
      or exists (select 1 from public.booking_shares s where s.booking_id = k.id and s.profile_id = p and s.guest_name is null and s.status in ('pending', 'paid', 'given_up'))
      or exists (select 1 from public.seat_requests q where q.lobby_id = new.lobby_id and q.profile_id = p and q.status in ('pending', 'approved'));
    insert into public.seat_requests (lobby_id, booking_id, profile_id, kind, status, note, expires_at, decided_at)
    values (new.lobby_id, k.id, p, 'invite', 'approved', 'With your squad', least(now() + public.share_pay_window(), public.slot_deadline(k)), now())
    returning id into r;
    perform public.open_seat(k, p, r);
  end loop;
  return null;
end $$;
create trigger seat_requests_party after update of status on public.seat_requests
  for each row when (new.status = 'approved' and old.status = 'pending' and cardinality(new.party) > 0)
  execute function public.seat_party();

/* ---------- Auto-join ---------- */

-- Finds the best game for one saved search and asks to join it. False when nothing fits yet.
create function public.fire_auto_join(a public.auto_joins) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  l text;
  r text;
begin
  select x.id into l
  from public.lobbies x
  join public.bookings k on k.id = x.booking_id
  join public.turfs t on t.id = x.turf_id
  where x.shared and x.status = 'open' and x.night = a.night
    and k.hold_status in ('held', 'confirmed')
    and public.slot_deadline(k) > now() and public.slot_start(x.night, x.hour) > now()
    and (a.format is null or x.format = a.format)
    and x.needed >= 1 + cardinality(a.party)
    and k.booked_by <> a.profile_id and not (k.booked_by = any (a.party))
    and public.metres_between(a.lat, a.lng, t.lat, t.lng) <= a.radius_km * 1000
    -- A game that already answered (or that you left) isn't asked again.
    and not exists (select 1 from public.seat_requests q where q.lobby_id = x.id and q.profile_id = a.profile_id)
    and not exists (select 1 from public.booking_shares s where s.booking_id = k.id and s.profile_id = any (a.profile_id || a.party))
    and not public.blocked_from_slot(k.id, a.profile_id)
    and not exists (select 1 from unnest(a.party) f where public.blocked_from_slot(k.id, f))
  -- The game you'd fill most, then the nearest, then the earliest.
  order by x.needed, public.metres_between(a.lat, a.lng, t.lat, t.lng), public.slot_start(x.night, x.hour)
  limit 1;
  if l is null then
    return false;
  end if;
  begin
    r := public.ask_seat(l, a.profile_id, a.party,
      case when cardinality(a.party) = 0 then 'Auto-join' else 'Auto-join: me and ' || cardinality(a.party) || ' friends' end);
  exception when others then
    -- e.g. 3 asks already waiting: the next tick tries again.
    return false;
  end;
  update public.auto_joins set status = 'fired', request_id = r, fired_at = now() where id = a.id;
  return true;
end $$;

-- tick: searches whose night is over expire; the rest are matched. Returns how many fired.
create function public.fire_auto_joins() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  a public.auto_joins;
  n integer := 0;
begin
  update public.auto_joins set status = 'expired' where status = 'waiting' and public.slot_start(night, 5::smallint) <= now();
  for a in select * from public.auto_joins where status = 'waiting' order by created_at for update skip locked loop
    if public.fire_auto_join(a) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

create function public.save_auto_join(n date, lat double precision, lng double precision, km smallint, f public.pitch_format default null, party uuid[] default '{}')
returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  friends uuid[] := array(select distinct m from unnest(coalesce(party, '{}')) m where m <> u);
  a public.auto_joins;
begin
  if n is null or n < public.night_of() or n > public.night_of() + 14 then
    raise exception 'Pick a night in the next two weeks' using errcode = '22023';
  end if;
  if km is null or km not in (2, 5, 10, 20) then
    raise exception 'Pick 2, 5, 10 or 20 km' using errcode = '22023';
  end if;
  if lat is null or lng is null or lat not between -90 and 90 or lng not between -180 and 180 then
    raise exception 'We need to know roughly where you are' using errcode = '22023';
  end if;
  if cardinality(friends) > 5 then
    raise exception 'Up to 5 friends: that''s a half-squad with you' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(friends) m where not exists (
    select 1 from public.connections c
    where c.status = 'accepted' and ((c.requester_id = u and c.addressee_id = m) or (c.addressee_id = u and c.requester_id = m)))) then
    raise exception 'You can only bring players you''re connected with' using errcode = '42501';
  end if;
  if (select count(*) from public.auto_joins x where x.profile_id = u and x.status = 'waiting') >= 3 then
    raise exception 'You''re already looking for 3 games. Cancel one first' using errcode = '22023';
  end if;
  insert into public.auto_joins (profile_id, party, night, format, lat, lng, radius_km)
  values (u, friends, n, f, round(lat::numeric, 2), round(lng::numeric, 2), km)
  returning * into a;
  -- A game that fits right now is asked straight away.
  perform public.fire_auto_join(a);
  return a.id;
end $$;

create function public.cancel_auto_join(id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  update public.auto_joins x set status = 'cancelled' where x.id = cancel_auto_join.id and x.profile_id = u and x.status = 'waiting';
end $$;

/* ---------- Grants ---------- */

revoke execute on function public.ask_seat(text, uuid, uuid[], text), public.seat_party(),
  public.fire_auto_join(public.auto_joins), public.fire_auto_joins()
  from public, anon, authenticated;
revoke execute on function public.save_auto_join(date, double precision, double precision, smallint, public.pitch_format, uuid[]),
  public.cancel_auto_join(text) from public, anon;
grant execute on function public.save_auto_join(date, double precision, double precision, smallint, public.pitch_format, uuid[]),
  public.cancel_auto_join(text) to authenticated;
grant execute on all functions in schema public to service_role;
