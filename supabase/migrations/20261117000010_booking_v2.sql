-- Booking v2.
--
-- Points are gone. Every pitch is paid in equal shares, each player paying
-- their own through the gateway, so nobody books a pitch alone:
--   * Squad: you hold a slot and bring friends. It's confirmed when every share is paid.
--   * Kickoff: a team brings all but two players a side; LineUp adds two solo
--     players to each side. Another team takes the other half.
-- Discounts are LineUp's: ৳50 off your first booking, ৳50 more for bringing
-- 10 friends, and credit for captains whose Kickoff takes in solo players.
-- Accounts are a username. Turf schedules mirror to Google Calendar.

/* ---------- Points are gone ---------- */

drop function public.pay_with_wallet(public.payment_purpose, text, integer);
drop function public.buy_at_turf(text, jsonb, double precision, double precision);
drop view public.wallet_balances;
drop table public.wallet_ledger;
alter table public.shop_orders alter column paid_with set default 'wallet';

alter type public.payment_purpose add value if not exists 'share';

-- Money the gateway took that LineUp owes back (refunds go out through the
-- gateway's merchant panel or refund API, never as in-app balance).
alter table public.payments add column refund_due boolean not null default false;
alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('eps', 'wallet', 'cash', 'credit'));

/* ---------- Usernames, referrals, Facebook friends ---------- */

alter table public.profiles
  add column referred_by uuid references public.profiles (id) on delete set null,
  add column facebook_id text unique,
  -- Set when you connect Facebook and verify your number, which inviting needs.
  add column verified_at timestamptz,
  -- Kept off the client: an account reusing another's phone, email or
  -- Facebook can't book or invite until then.
  add column banned_until timestamptz;
create unique index profiles_handle_ci on public.profiles (lower(handle));

-- Friends: from Facebook (friends who also use LineUp), or from a referral link.
create table public.friends (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  via text not null check (via in ('facebook', 'referral')),
  created_at timestamptz not null default now(),
  primary key (profile_id, friend_id),
  check (profile_id <> friend_id)
);
alter table public.friends enable row level security;
create policy "You see your friends" on public.friends for select to authenticated using (profile_id = (select auth.uid()));


/* ---------- One person, one account ---------- */

-- Hashes of the phone, email and Facebook account behind each profile. Nobody
-- reads this table; it only answers "has another account used this already?".
-- Rows outlive a deleted account, so deleting and signing up again counts too.
create table public.identity_claims (
  kind text not null check (kind in ('phone', 'email', 'facebook')),
  value_hash text not null,
  profile_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (kind, value_hash)
);
alter table public.identity_claims enable row level security;

-- What the sign-in knows about you, hashed.
create function public.identity_of(who uuid) returns table (kind text, value_hash text)
language sql stable security definer set search_path = '' as $$
  select 'phone', encode(sha256(convert_to(regexp_replace(x.phone, '\D', '', 'g'), 'UTF8')), 'hex')
  from auth.users x where x.id = who and coalesce(x.phone, '') <> ''
  union all
  select 'email', encode(sha256(convert_to(lower(trim(x.email)), 'UTF8')), 'hex')
  from auth.users x where x.id = who and coalesce(x.email, '') <> ''
  union all
  select 'facebook', encode(sha256(convert_to(i.provider_id, 'UTF8')), 'hex')
  from auth.identities i where i.user_id = who and i.provider = 'facebook';
$$;

-- Records your phone, email and Facebook as yours. Any of them already used
-- by another account means this one is a repeat: no booking or inviting for
-- three days, and its sign-up bonus goes. Nothing is said about why.
create function public.claim_identity(who uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  repeat boolean := false;
begin
  for r in select * from public.identity_of(who) loop
    if exists (select 1 from public.identity_claims c where c.kind = r.kind and c.value_hash = r.value_hash and c.profile_id is distinct from who) then
      repeat := true;
    else
      insert into public.identity_claims (kind, value_hash, profile_id) values (r.kind, r.value_hash, who) on conflict do nothing;
    end if;
  end loop;
  if repeat then
    update public.profiles set banned_until = greatest(coalesce(banned_until, now()), now() + interval '3 days') where id = who;
    insert into public.credits (profile_id, amount, kind, title)
    select who, -c.amount, 'revoked', 'Sign-up bonus withdrawn'
    from public.credits c
    where c.profile_id = who and c.kind = 'welcome'
      and not exists (select 1 from public.credits d where d.profile_id = who and d.kind = 'revoked');
  end if;
  return repeat;
end $$;

-- Every booking and invite checks this first.
create function public.assert_good_standing() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.banned_until > now()) then
    raise exception 'This account can''t do that right now. Try again later' using errcode = '42501';
  end if;
end $$;

-- Inviting friends needs a verified account: Facebook connected and a phone number confirmed.
create function public.assert_verified() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_good_standing();
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.verified_at is not null) then
    raise exception 'Connect Facebook and verify your number to invite friends' using errcode = '42501';
  end if;
end $$;

-- After connecting Facebook and confirming your number by SMS.
create function public.verify_identity() returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  if not exists (select 1 from auth.identities i where i.user_id = u and i.provider = 'facebook') then
    raise exception 'Connect Facebook first' using errcode = '22023';
  end if;
  if coalesce((select x.phone from auth.users x where x.id = u), '') = '' then
    raise exception 'Verify your phone number first' using errcode = '22023';
  end if;
  update public.profiles set facebook_id = coalesce(facebook_id, (select i.provider_id from auth.identities i where i.user_id = u and i.provider = 'facebook' limit 1)) where id = u;
  perform public.claim_identity(u);
  update public.profiles set verified_at = coalesce(verified_at, now()) where id = u;
  return 'verified';
end $$;

-- Whether you can invite yet. Says nothing about standing.
create function public.am_i_verified() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.verified_at is not null from public.profiles p where p.id = auth.uid()), false);
$$;

/* ---------- Discount credit ---------- */

-- Taka off future shares. LineUp pays it: the turf always gets the full share.
create table public.credits (
  id text primary key default gen_random_uuid()::text,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount <> 0),
  kind text not null check (kind in ('welcome', 'referral', 'kickoff', 'spent', 'returned', 'revoked')),
  title text not null check (char_length(title) between 1 and 120),
  booking_id text references public.bookings (id) on delete set null,
  payment_id text references public.payments (id) on delete set null,
  created_at timestamptz not null default now()
);
create index credits_profile on public.credits (profile_id, created_at desc);
-- The welcome and the 10-friend bonus are once each.
create unique index credits_once on public.credits (profile_id, kind) where kind in ('welcome', 'referral');
alter table public.credits enable row level security;
create policy "You see your credit" on public.credits for select to authenticated using (profile_id = (select auth.uid()));

create function public.credit_balance(u uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(c.amount), 0)::integer from public.credits c where c.profile_id = u;
$$;

/* ---------- Turf schedules: blocks and Google Calendar ---------- */

-- Time the turf can't sell: events the owner adds to the turf's Google
-- calendar, or blocks added in the app.
create table public.turf_blocks (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  title text not null default 'Blocked' check (char_length(title) between 1 and 120),
  source text not null default 'owner' check (source in ('owner', 'calendar')),
  -- The Google Calendar event id, for calendar blocks.
  external_id text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (turf_id, external_id)
);
create index turf_blocks_turf on public.turf_blocks (turf_id, starts_at);
alter table public.turf_blocks enable row level security;
create policy "Staff see their blocks" on public.turf_blocks for select to authenticated using (public.is_turf_staff(turf_id));
create policy "Staff add blocks" on public.turf_blocks for insert to authenticated with check (public.is_turf_staff(turf_id) and source = 'owner');
create policy "Staff remove their blocks" on public.turf_blocks for delete to authenticated using (public.is_turf_staff(turf_id) and source = 'owner');

-- The Google calendar LineUp keeps for a turf, shared with the owner's address.
create table public.turf_calendars (
  turf_id text primary key references public.turfs (id) on delete cascade,
  calendar_id text not null,
  share_with text not null check (share_with ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  synced_at timestamptz
);
alter table public.turf_calendars enable row level security;
create policy "Staff see their calendar" on public.turf_calendars for select to authenticated using (public.is_turf_staff(turf_id));

/* ---------- Bookings in shares ---------- */

alter table public.bookings
  add column kind text not null default 'desk' check (kind in ('desk', 'squad', 'kickoff')),
  add column per_side smallint check (per_side between 5 and 7),
  add column minutes smallint not null default 60 check (minutes in (60, 90)),
  add column status text not null default 'confirmed' check (status in ('forming', 'confirmed', 'cancelled')),
  add column hold_until timestamptz,
  add column share integer check (share > 0),
  add column team_b text references public.teams (id) on delete set null,
  -- What each side wears. A team plays in its own colours.
  add column kit_a text check (kit_a ~ '^#[0-9A-Fa-f]{6}$'),
  add column kit_b text check (kit_b ~ '^#[0-9A-Fa-f]{6}$');

alter table public.booking_players
  add column side public.side,
  add column via text not null default 'friend' check (via in ('host', 'friend', 'team', 'solo')),
  add column team_id text references public.teams (id) on delete set null,
  add column paid_at timestamptz,
  add column payment_id text references public.payments (id) on delete set null,
  add column credit integer not null default 0 check (credit >= 0),
  -- A solo player LineUp added pays by then, or the spot goes to the next one.
  add column pay_by timestamptz,
  -- Where they play and the number on their back. LineUp picks both as they
  -- arrive; the organiser rearranges, and each player can change their own.
  add column position public.position,
  add column shirt smallint check (shirt between 1 and 99);

-- Links that put a friend into a booking, one per side for Kickoff.
create table public.booking_invites (
  code text primary key check (code ~ '^[a-z0-9]{8}$'),
  booking_id text not null references public.bookings (id) on delete cascade,
  side public.side
);
alter table public.booking_invites enable row level security;
create policy "People in a booking see its links" on public.booking_invites for select to authenticated using (public.can_see_booking(booking_id));

-- Players waiting for a Kickoff spot.
create table public.solo_requests (
  id text primary key default gen_random_uuid()::text,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  night date not null,
  hour_from smallint not null check (hour_from between 0 and 23),
  hour_to smallint not null check (hour_to between 0 and 23),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  position public.position,
  -- How far they'll travel. LineUp picks the pitch.
  max_km smallint not null default 10 check (max_km between 2 and 30),
  status text not null default 'waiting' check (status in ('waiting', 'matched', 'cancelled')),
  booking_id text references public.bookings (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index solo_one_per_night on public.solo_requests (profile_id, night) where status = 'waiting';
alter table public.solo_requests enable row level security;
create policy "You see your requests" on public.solo_requests for select to authenticated using (profile_id = (select auth.uid()));

-- Kickoff: each side brings this many and LineUp adds two solo players.
create function public.team_core(per_side smallint) returns smallint
language sql immutable as $$ select (per_side - 2)::smallint $$;

-- Taka of credit a captain earns for each solo player their side takes in.
create function public.kickoff_credit() returns integer language sql immutable as $$ select 20 $$;

-- The minutes a slot covers, as a time range.
create function public.slot_range(n date, h smallint, minutes smallint) returns tstzrange
language sql stable set search_path = '' as $$
  select tstzrange(public.slot_start(n, h), public.slot_start(n, h) + make_interval(mins => minutes), '[)');
$$;

-- Lets go of holds that ran out and solo spots nobody paid for. Anything paid
-- for a booking that fell through is marked for refund through the gateway.
create function public.expire_holds() returns integer
language plpgsql security definer set search_path = '' as $$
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

-- Cancels a booking and owes everyone back what they paid.
create function public.drop_booking(b text, why text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.bookings set status = 'cancelled', cancelled_at = now(), referee_id = null, hold_until = null where id = b;
  update public.payments set refund_due = true where purpose in ('share', 'booking') and ref_id = b and status = 'paid' and provider = 'eps';
  -- Credit used on it comes back.
  insert into public.credits (profile_id, amount, kind, title, booking_id)
  select p.profile_id, p.credit, 'returned', 'Back from a cancelled game: ' || why, b
  from public.booking_players p where p.booking_id = b and p.credit > 0;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
end $$;

-- What a turf has on a night, hour by hour: free, held by a forming game,
-- booked, blocked on its calendar, or already started.
create function public.turf_availability(t text, n date)
returns table (hour smallint, state text, minutes_free smallint)
language plpgsql stable security definer set search_path = '' as $$
declare
  x public.turfs;
  h smallint;
  r tstzrange;
  st text;
begin
  select * into x from public.turfs where id = t;
  if not found then
    return;
  end if;
  foreach h in array x.slot_hours loop
    r := public.slot_range(n, h, 60::smallint);
    st := 'free';
    if lower(r) < now() then
      st := 'past';
    elsif exists (select 1 from public.turf_blocks k where k.turf_id = t and tstzrange(k.starts_at, k.ends_at) && r) then
      st := 'blocked';
    elsif exists (
      select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null and k.status = 'confirmed'
        and public.slot_range(k.night, k.hour, k.minutes) && r
    ) then
      st := 'booked';
    elsif exists (
      select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null and k.status = 'forming'
        and public.slot_range(k.night, k.hour, k.minutes) && r
    ) or exists (select 1 from public.lobbies l where l.turf_id = t and l.night = n and l.hour = h and l.status = 'open') then
      st := 'held';
    end if;
    hour := h;
    state := st;
    -- A 90-minute game also needs the next hour free.
    minutes_free := case when st <> 'free' then 0
      when (h + 1) % 24 = any (x.slot_hours) and not exists (
        select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null
          and public.slot_range(k.night, k.hour, k.minutes) && public.slot_range(n, h, 90::smallint))
        and not exists (select 1 from public.turf_blocks k where k.turf_id = t and tstzrange(k.starts_at, k.ends_at) && public.slot_range(n, h, 90::smallint))
      then 90 else 60 end;
    return next;
  end loop;
end $$;

create function public.new_invite(b text, s public.side) returns text
language plpgsql security definer set search_path = '' as $$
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

-- Hold a slot for a squad or a Kickoff. You pay your share next; until you
-- do, the hold lasts 30 minutes.
create function public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text default null)
returns table (booking_id text, invite_code text, share integer)
language plpgsql security definer set search_path = '' as $$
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
  if per_side not between 5 and 7 or minutes not in (60, 90) then
    raise exception 'Pick 5, 6 or 7 a side, for an hour or an hour and a half' using errcode = '22023';
  end if;
  select * into x from public.turfs where id = t and verified_at is not null;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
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

  price := round(x.price_per_hour * minutes / 60.0)::integer;
  each_share := ceil(price::numeric / (2 * per_side))::integer;
  label := coalesce((select tm.name from public.teams tm where tm.id = team), (select '@' || p.handle from public.profiles p where p.id = u), 'LineUp squad');
  begin
    insert into public.bookings (turf_id, night, hour, price, team_id, booked_by, label, kind, per_side, minutes, status, hold_until, share, paid)
    values (t, n, h, price, team, u, label, kind, per_side, minutes, 'forming', now() + interval '30 minutes', each_share, false)
    returning id into b;
  exception when unique_violation then
    raise exception 'Someone just took that slot' using errcode = '23505';
  end;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id) values (b, u, u, 'A', 'host', team);
  return query select b, public.new_invite(b, case when kind = 'kickoff' then 'A'::public.side else null end), each_share;
end $$;

-- Join from a friend's link. Squads balance the sides; a Kickoff link is for one side.
create function public.join_booking(code text) returns text
language plpgsql security definer set search_path = '' as $$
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
  on conflict do nothing;
  insert into public.friends (profile_id, friend_id, via)
  select k.booked_by, u, 'referral' where k.booked_by is not null and k.booked_by <> u
  on conflict do nothing;
  perform public.match_solos();
  return k.id;
end $$;

-- A captain adds teammates straight from the team, without a link.
create function public.add_teammates(b text, players uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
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
  where (k.kind = 'squad' and exists (select 1 from public.friends f where f.profile_id = u and f.friend_id = m.profile_id))
     or (t is not null and exists (select 1 from public.team_members tm where tm.team_id = t and tm.profile_id = m.profile_id))
  on conflict do nothing;
  perform public.match_solos();
end $$;

-- Another team takes on a Kickoff: the other half of the pitch.
create function public.take_on_kickoff(b text, team text) returns text
language plpgsql security definer set search_path = '' as $$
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

-- A player with no team asks for a Kickoff spot on a night, within 30 km.
create function public.request_solo(n date, hour_from smallint, hour_to smallint, lat double precision, lng double precision, pos public.position default null, km smallint default 10)
returns text
language plpgsql security definer set search_path = '' as $$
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

create function public.cancel_solo(r text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.solo_requests set status = 'cancelled' where id = r and profile_id = public.me() and status = 'waiting';
end $$;

-- Puts waiting solo players into Kickoff sides whose team has all its players,
-- nearest first, within 30 km and the hours they asked for. Each has 30
-- minutes to pay their share.
create function public.match_solos() returns integer
language plpgsql security definer set search_path = '' as $$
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
        values (k.id, q.profile_id, s, 'solo', least(now() + interval '30 minutes', public.slot_start(k.night, k.hour)));
        update public.solo_requests set status = 'matched', booking_id = k.id where id = q.id;
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return n;
end $$;

-- What your share costs right now, after your credit. Credit covers up to the
-- whole share; the turf still gets all of it.
create function public.share_quote(b text)
returns table (amount integer, credit integer, turf_id text, description text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  c integer;
begin
  select * into k from public.bookings where id = b;
  if not found or k.status <> 'forming'
    or not exists (select 1 from public.booking_players p where p.booking_id = b and p.profile_id = u and p.paid_at is null) then
    return;
  end if;
  c := least(greatest(public.credit_balance(u), 0), k.share);
  return query select k.share - c, c, k.turf_id,
    (select x.name from public.turfs x where x.id = k.turf_id) || ', ' || to_char(k.night, 'DD Mon') || ' ' || lpad(k.hour::text, 2, '0') || ':00 share';
end $$;

-- Marks your share paid: by the gateway (a payment), or entirely by credit.
-- When every share is in, the slot is booked.
create function public.share_paid(b text, who uuid, pay public.payments, used integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  paid_count integer;
  first boolean;
begin
  select * into k from public.bookings where id = b for update;
  if k.status <> 'forming' then
    -- Too late: the money goes back.
    if pay.id is not null then
      update public.payments set refund_due = true where id = pay.id;
    end if;
    if used > 0 then
      insert into public.credits (profile_id, amount, kind, title, booking_id) values (who, used, 'returned', 'Back: the game was already settled', b);
    end if;
    return;
  end if;
  first := not exists (select 1 from public.booking_players p where p.booking_id = b and p.paid_at is not null);
  update public.booking_players set paid_at = now(), payment_id = pay.id, credit = used, pay_by = null
  where booking_id = b and profile_id = who and paid_at is null;
  -- The host paying means it's on: hold the slot until three hours before kick-off.
  if first and who = k.booked_by then
    update public.bookings set hold_until = greatest(now() + interval '30 minutes', public.slot_start(k.night, k.hour) - interval '3 hours') where id = b;
  end if;
  select count(*) into paid_count from public.booking_players p where p.booking_id = b and p.paid_at is not null;
  if paid_count >= 2 * k.per_side then
    update public.bookings set status = 'confirmed', paid = true, paid_method = coalesce(pay.method, 'Bank'), paid_at = now(), hold_until = null where id = b;
    -- Captains earn credit for each solo player their side took in.
    insert into public.credits (profile_id, amount, kind, title, booking_id)
    select tm.captain_id, count(*) * public.kickoff_credit(), 'kickoff', 'Kickoff: ' || count(*) || ' solo players joined ' || tm.name, b
    from public.booking_players p join public.teams tm on tm.id = case p.side when 'A' then k.team_id else k.team_b end
    where p.booking_id = b and p.via = 'solo' and k.kind = 'kickoff'
    group by tm.captain_id, tm.name;
  end if;
end $$;

-- Pay your share with credit alone, when it covers all of it.
create function public.pay_share_with_credit(b text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q record;
begin
  perform public.assert_good_standing();
  perform pg_advisory_xact_lock(hashtextextended(u::text, 44));
  select * into q from public.share_quote(b);
  if q.credit is null then
    raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
  end if;
  if q.amount > 0 then
    raise exception 'Your credit covers ৳% of it. Pay the rest with bKash, Nagad or a card', q.credit using errcode = '22023';
  end if;
  insert into public.credits (profile_id, amount, kind, title, booking_id) values (u, -q.credit, 'spent', q.description, b);
  perform public.share_paid(b, u, null::public.payments, q.credit);
end $$;

-- The gateway quote: a share is priced after credit; top-ups are gone.
create or replace function public.payment_quote(purpose public.payment_purpose, ref text, asked integer)
returns table (amount integer, turf_id text, description text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  if purpose::text = 'share' then
    return query select q.amount, q.turf_id, q.description from public.share_quote(ref) q where q.amount > 0;
  elsif purpose = 'booking' then
    return query
      select k.price, k.turf_id, 'Booking ' || lpad(k.hour::text, 2, '0') || ':00, ' || to_char(k.night, 'DD Mon')
      from public.bookings k
      where k.id = ref and k.kind = 'desk' and k.cancelled_at is null and not k.paid and public.can_see_booking(k.id);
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
  elsif purpose = 'desk' then
    if asked is null or asked < 10 or asked > 100000 then
      raise exception 'Pay between ৳10 and ৳1,00,000' using errcode = '22023';
    end if;
    return query select asked, t.id, 'Paid at the desk: ' || t.name from public.turfs t where t.id = ref;
  elsif purpose = 'topup' then
    raise exception 'LineUp has no balance to top up. Pay for your game directly' using errcode = '22023';
  end if;
end $$;

-- Starting a share payment sets aside the credit it uses, so two payments
-- can't spend the same credit. A failed payment gives it back.
create or replace function public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method default 'Bank', asked integer default null)
returns table (payment_id text, merchant_txn_id text, amount integer, description text)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q record;
  sq record;
  pid text;
  txn text := to_char(now() at time zone 'Asia/Dhaka', 'YYMMDDHH24MISS')
    || lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 10000000)::text, 7, '0');
begin
  if purpose::text = 'share' then
    perform public.assert_good_standing();
    perform pg_advisory_xact_lock(hashtextextended(u::text, 44));
    perform public.expire_holds();
    select * into sq from public.share_quote(ref);
    if sq.amount is null then
      raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
    end if;
    if sq.amount = 0 then
      raise exception 'Your credit covers this share. Use it instead' using errcode = '22023';
    end if;
  end if;
  select * into q from public.payment_quote(purpose, ref, asked);
  if q.amount is null then
    raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (q.turf_id, u, purpose, ref, q.amount, method, 'eps', 'pending', txn,
    coalesce((select '@' || handle from public.profiles where id = u), 'LineUp player'), q.description)
  returning id into pid;
  if purpose::text = 'share' then
    if sq.credit > 0 then
      insert into public.credits (profile_id, amount, kind, title, booking_id, payment_id) values (u, -sq.credit, 'spent', q.description, ref, pid);
    end if;
  end if;
  return query select pid, txn, q.amount, q.description;
end $$;

-- A failed share payment hands back the credit it set aside.
create function public.share_payment_failed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'failed' and old.status = 'pending' then
    delete from public.credits where payment_id = new.id and kind = 'spent';
  end if;
  return new;
end $$;
create trigger payments_share_failed after update of status on public.payments
  for each row execute function public.share_payment_failed();

-- What a settled payment pays for.
create or replace function public.apply_payment(p public.payments) returns void
language plpgsql security definer set search_path = '' as $$
declare
  pl public.plans;
begin
  if p.purpose::text = 'share' then
    perform public.share_paid(p.ref_id, p.profile_id, p,
      coalesce((select -sum(c.amount)::integer from public.credits c where c.payment_id = p.id and c.kind = 'spent'), 0));
  elsif p.purpose = 'booking' then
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
  elsif p.purpose = 'vend' then
    update public.shop_orders set status = 'paid' where id = p.ref_id and status = 'awaiting_payment';
    -- Paid after the QR ran out: the money goes back.
    if not found then
      update public.payments set refund_due = true where id = p.id;
    end if;
  end if;
end $$;

-- Cancel before kick-off. Paid shares are refunded through the gateway.
create or replace function public.cancel_booking(b text) returns void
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
  perform public.drop_booking(b, 'cancelled by ' || case when k.booked_by = u then 'the host' else 'the turf' end);
end $$;

-- Leave a game before you've paid.
create function public.leave_booking(b text) returns void
language plpgsql security definer set search_path = '' as $$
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

-- Walk-ins at the desk stay the turf's own: staff only.
create or replace function public.book_slot(t text, n date, h smallint, team text default null, label text default null) returns text
language plpgsql security definer set search_path = '' as $$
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
    values (t, n, h, x.price_per_hour, team, coalesce(nullif(trim(book_slot.label), ''), 'Walk-in'), 'desk')
    returning id into b;
  exception when unique_violation then
    raise exception 'Someone just booked that slot' using errcode = '23505';
  end;
  return b;
end $$;

-- Drinks: points are gone, so every drink is paid in a wallet or bank app.
create or replace function public.mark_order(o text, next text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.shop_orders;
  staff boolean;
  line jsonb;
begin
  select * into x from public.shop_orders where id = o for update;
  if not found then
    raise exception 'Unknown order' using errcode = 'P0002';
  end if;
  staff := public.is_turf_staff(x.turf_id);
  if next = 'dispensed' and x.status = 'paid' and (staff or x.profile_id = u) then
    null;
  elsif next = 'collected' and x.status = 'paid' and staff then
    null;
  elsif next = 'refunded' and x.status = 'paid' and staff then
    for line in select * from jsonb_array_elements(x.lines) loop
      update public.turf_items set stock = stock + (line ->> 'qty')::int where id = line ->> 'item_id';
    end loop;
    update public.payments set refund_due = true where id = x.payment_id and status = 'paid';
  else
    raise exception 'That order can''t be marked %', next using errcode = '42501';
  end if;
  update public.shop_orders set status = next where id = o;
end $$;

-- Drinks are paid in a wallet or bank app only.
create or replace function public.start_vend(m text, item text, method public.pay_method default 'bKash')
returns table (order_id text, payment_id text, merchant_txn_id text, amount integer, slot text, code text, status text)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  vm public.vending_machines;
  t public.turfs;
  it public.turf_items;
  busy public.shop_orders;
  o text;
  pid text;
  c text := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::int & 2147483647) % 10000)::text, 4, '0');
  txn text := to_char(now() at time zone 'Asia/Dhaka', 'YYMMDDHH24MISS')
    || lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 10000000)::text, 7, '0');
begin
  select * into vm from public.vending_machines where id = m and turf_id is not null;
  if not found then
    raise exception 'That machine isn''t on LineUp' using errcode = 'P0002';
  end if;
  select * into t from public.turfs where id = vm.turf_id and verified_at is not null;
  if not found then
    raise exception 'That turf isn''t on LineUp yet' using errcode = 'P0002';
  end if;
  if vm.fault is not null then
    raise exception 'This machine needs a look from the turf: %', vm.fault using errcode = '22023';
  end if;
  if method in ('Cash', 'Card', 'LineUp wallet') then
    raise exception 'Pay with bKash, Nagad, Rocket or a bank app' using errcode = '22023';
  end if;
  -- One customer at the screen at a time.
  perform pg_advisory_xact_lock(hashtextextended(m, 43));
  perform public.expire_vends(m);
  select * into busy from public.shop_orders s where s.machine_id = m and s.status = 'awaiting_payment' order by s.created_at desc limit 1;
  if found then
    if busy.profile_id = u then
      perform public.release_vend(busy.id, 'cancelled');
    else
      raise exception 'Someone''s paying at this machine. Try again in a minute' using errcode = '22023';
    end if;
  end if;
  select * into it from public.turf_items i where i.id = item and i.machine_id = m and i.kind = 'drink' and i.active for update;
  if not found then
    raise exception 'That isn''t in this machine' using errcode = 'P0002';
  end if;
  if it.stock < 1 then
    raise exception '% just ran out', it.name using errcode = '22023';
  end if;
  -- Held for you until you pay, or until the QR runs out.
  update public.turf_items set stock = stock - 1 where id = it.id;

  insert into public.shop_orders (turf_id, profile_id, lines, total, status, code, machine_id, paid_with)
  values (t.id, u, jsonb_build_array(jsonb_build_object('item_id', it.id, 'qty', 1)), it.price, 'awaiting_payment', c, m, 'wallet')
  returning id into o;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (t.id, u, 'vend', o, it.price, method, 'eps', 'pending', txn,
    coalesce((select '@' || handle from public.profiles where id = u), 'LineUp player'), t.name || ': ' || it.name)
  returning id into pid;
  update public.shop_orders set payment_id = pid where id = o;
  return query select o, pid, txn, it.price, it.slot, c, 'awaiting_payment'::text;
end $$;


/* ---------- Accounts ---------- */

create function public.username_ok(username text) returns text
language sql immutable as $$
  select case
    when username !~ '^[a-z0-9_.]{3,20}$' then 'Use 3 to 20 lowercase letters, numbers, dots or underscores'
    when username ~ '^[._]|[._]$' then 'Start and end with a letter or number'
    when username in ('lineup', 'admin', 'support', 'help', 'owner', 'turf', 'kickoff', 'official', 'staff', 'team', 'null', 'undefined') then 'That one is reserved'
    else null end;
$$;

-- Is a username free? Anyone can ask, before signing up.
create function public.username_free(username text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.username_ok(lower(username)) is null
    and not exists (select 1 from public.profiles p where lower(p.handle) = lower(username) and p.id is distinct from auth.uid());
$$;

-- Your username is your whole profile name. A referral code is the username
-- of whoever invited you; both of you become friends, you get ৳50 off your
-- first booking, and they get ৳50 more once 10 friends have joined.
create function public.claim_username(username text, referral text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  h text := lower(trim(username));
  why text := public.username_ok(h);
  referrer uuid;
  joined integer;
begin
  if why is not null then
    raise exception '%', why using errcode = '22023';
  end if;
  if not public.username_free(h) then
    raise exception '@% is taken', h using errcode = '23505';
  end if;
  insert into public.profiles (id, name, handle) values (u, h, h)
  on conflict (id) do update set handle = excluded.handle, name = excluded.name;

  insert into public.credits (profile_id, amount, kind, title) values (u, 50, 'welcome', 'Sign-up bonus: ৳50 off your first booking')
  on conflict do nothing;
  -- A Facebook (or email) another account already used makes this a repeat.
  if public.claim_identity(u) then
    return h;
  end if;

  select p.id into referrer from public.profiles p where lower(p.handle) = lower(trim(coalesce(referral, ''))) and p.id <> u;
  if referrer is not null and (select referred_by from public.profiles where id = u) is null then
    update public.profiles set referred_by = referrer where id = u;
    insert into public.friends (profile_id, friend_id, via) values (u, referrer, 'referral'), (referrer, u, 'referral') on conflict do nothing;
    select count(*) into joined from public.profiles p where p.referred_by = referrer and p.banned_until is null;
    if joined >= 10 then
      insert into public.credits (profile_id, amount, kind, title) values (referrer, 50, 'referral', '10 friends joined: ৳50 more off')
      on conflict do nothing;
    end if;
  end if;
  return h;
end $$;

-- Remembers which Facebook account you signed in with, from the sign-in itself.
create function public.link_facebook() returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  f text;
begin
  select i.provider_id into f from auth.identities i where i.user_id = u and i.provider = 'facebook' order by i.created_at desc limit 1;
  if f is null then
    raise exception 'Sign in with Facebook first' using errcode = '22023';
  end if;
  update public.profiles set facebook_id = f where id = u;
  return f;
end $$;

-- Facebook only tells an app about friends who also use it. Those become your
-- LineUp friends, ready to invite.
create function public.add_facebook_friends(ids text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  n integer;
begin
  if (select facebook_id from public.profiles where id = u) is null then
    raise exception 'Connect Facebook first' using errcode = '22023';
  end if;
  with found as (
    select p.id from public.profiles p where p.facebook_id = any (ids[1:5000]) and p.id <> u
  ), added as (
    insert into public.friends (profile_id, friend_id, via) select u, id, 'facebook' from found
    on conflict do nothing returning friend_id
  )
  select count(*) into n from added;
  insert into public.friends (profile_id, friend_id, via)
  select p.id, u, 'facebook' from public.profiles p where p.facebook_id = any (ids[1:5000]) and p.id <> u
  on conflict do nothing;
  return n;
end $$;

-- Your friends with their usernames, for inviting.
create function public.my_friends() returns table (profile_id uuid, handle text, pos public.position, via text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.handle, p.position, f.via from public.friends f join public.profiles p on p.id = f.friend_id
  where f.profile_id = auth.uid() and p.handle is not null order by p.handle;
$$;

-- How far you are towards the 10-friend bonus.
create function public.my_referrals() returns table (joined integer, goal integer, rewarded boolean)
language sql stable security definer set search_path = '' as $$
  select (select count(*)::integer from public.profiles p where p.referred_by = auth.uid()), 10,
    exists (select 1 from public.credits c where c.profile_id = auth.uid() and c.kind = 'referral');
$$;

-- Open Kickoffs near you that need a team to take them on.
create function public.kickoff_board(here_lat double precision, here_lng double precision)
returns table (booking_id text, turf_id text, night date, hour smallint, minutes smallint, per_side smallint, share integer, team_id text, team_b text, players integer, metres integer)
language sql stable security definer set search_path = '' as $$
  select b.id, b.turf_id, b.night, b.hour, b.minutes, b.per_side, b.share, b.team_id, b.team_b,
    (select count(*)::integer from public.booking_players p where p.booking_id = b.id),
    public.metres_between(here_lat, here_lng, t.lat, t.lng)::integer
  from public.bookings b join public.turfs t on t.id = b.turf_id
  where b.kind = 'kickoff' and b.status = 'forming' and b.cancelled_at is null and b.hold_until > now()
    and public.metres_between(here_lat, here_lng, t.lat, t.lng) <= 30000
  order by b.night, b.hour;
$$;


-- Kickoff, organised by LineUp: a captain says when, how many a side and how
-- far they'll go. LineUp takes on a nearby team that's waiting for opponents,
-- or holds the nearest free pitch in those hours and waits for one.
create function public.find_kickoff(team text, n date, from_hour smallint, to_hour smallint, side_size smallint, game_minutes smallint, here_lat double precision, here_lng double precision, km smallint default 10)
returns text
language plpgsql security definer set search_path = '' as $$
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


/* ---------- Lineups: kits, positions and shirt numbers ---------- */

-- A side's shape: one keeper, then defence, midfield and attack.
create function public.formation(per_side smallint) returns public.position[]
language sql immutable as $$
  select (case per_side
    when 5 then array['GK', 'DEF', 'DEF', 'MID', 'FWD']
    when 6 then array['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD']
    else array['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'] end)::public.position[];
$$;

-- The kit colours the app offers.
create function public.kit_palette() returns text[] language sql immutable as $$
  select array['#C6F432', '#8B6CFF', '#F5F7F2', '#FF4D5E', '#3DDC8A', '#4F8BFF', '#FF5FB0', '#2A2F2A', '#2CCFD1'];
$$;

-- Two kits that tell the sides apart: a team in its own colours, otherwise picked at random.
create function public.booking_kits() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger bookings_kits before insert or update of team_b on public.bookings
  for each row execute function public.booking_kits();

-- The open spot in a side's formation for a player: theirs if it's free, then keeper, otherwise any at random.
create function public.open_position(b text, s public.side, who uuid, per_side smallint) returns public.position
language sql volatile security definer set search_path = '' as $$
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

-- A free number on a side: keepers wear 1 when they can, everyone else a random one.
create function public.open_shirt(b text, s public.side, who uuid, pos public.position) returns smallint
language sql volatile security definer set search_path = '' as $$
  select n::smallint from generate_series(case when pos = 'GK' then 1 else 2 end, 99) n
  where not exists (select 1 from public.booking_players x where x.booking_id = b and x.side = s and x.shirt = n and x.profile_id <> who)
  order by (n = 1) desc, random()
  limit 1;
$$;

-- Everyone who joins gets a position and a number straight away. Moving
-- sides picks new ones, unless they were set in the same change.
create function public.lineup_slot() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger booking_players_lineup before insert or update of side, position, shirt on public.booking_players
  for each row execute function public.lineup_slot();

-- Who arranges a side: the host for a squad game, each captain for their own Kickoff side.
create function public.organises(k public.bookings, s public.side) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when k.kind = 'squad' then k.booked_by = auth.uid()
    when s = 'A' then k.team_id is not null and public.is_team_captain(k.team_id)
    else k.team_b is not null and public.is_team_captain(k.team_b) end;
$$;

-- Change a player's position, number or (squad only) side. Organisers move
-- anyone on their side; every player can set their own position and number.
-- A number someone else wears is swapped with them.
create function public.set_spot(b text, who uuid, pos public.position default null, num smallint default null, to_side public.side default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  p public.booking_players;
  s public.side;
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
  if num is not null then
    update public.booking_players x set shirt = p.shirt where x.booking_id = b and x.side = s and x.shirt = num and x.profile_id <> who;
  end if;
  update public.booking_players x
  set side = s, position = coalesce(pos, case when s <> p.side then null else p.position end), shirt = coalesce(num, case when s <> p.side then null else p.shirt end)
  where x.booking_id = b and x.profile_id = who;
end $$;

-- An organiser picks their side's kit. The two sides can't match.
create function public.set_kit(b text, s public.side, kit text) returns void
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- Shuffle: LineUp deals out positions and numbers again, and for a squad the
-- sides too. A Kickoff captain shuffles their own side.
create function public.shuffle_lineup(b text) returns void
language plpgsql security definer set search_path = '' as $$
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

/* ---------- Privileges ---------- */

revoke execute on function public.credit_balance(uuid), public.expire_holds(), public.drop_booking(text, text), public.turf_availability(text, date),
  public.new_invite(text, public.side), public.hold_slot(text, date, smallint, smallint, smallint, text, text), public.join_booking(text),
  public.add_teammates(text, uuid[]), public.take_on_kickoff(text, text), public.request_solo(date, smallint, smallint, double precision, double precision, public.position, smallint),
  public.cancel_solo(text), public.match_solos(), public.share_quote(text), public.share_paid(text, uuid, public.payments, integer),
  public.pay_share_with_credit(text), public.leave_booking(text), public.username_free(text), public.claim_username(text, text),
  public.link_facebook(), public.add_facebook_friends(text[]), public.my_friends(), public.my_referrals(),
  public.kickoff_board(double precision, double precision), public.share_payment_failed(),
  public.identity_of(uuid), public.claim_identity(uuid), public.assert_good_standing(), public.assert_verified(), public.verify_identity(), public.am_i_verified(),
  public.find_kickoff(text, date, smallint, smallint, smallint, smallint, double precision, double precision, smallint),
  public.booking_kits(), public.open_position(text, public.side, uuid, smallint), public.open_shirt(text, public.side, uuid, public.position),
  public.lineup_slot(), public.organises(public.bookings, public.side),
  public.set_spot(text, uuid, public.position, smallint, public.side), public.set_kit(text, public.side, text), public.shuffle_lineup(text) from public, anon, authenticated;

grant execute on function public.turf_availability(text, date), public.username_free(text) to anon, authenticated;
grant execute on function public.hold_slot(text, date, smallint, smallint, smallint, text, text), public.join_booking(text),
  public.add_teammates(text, uuid[]), public.take_on_kickoff(text, text), public.request_solo(date, smallint, smallint, double precision, double precision, public.position, smallint),
  public.cancel_solo(text), public.share_quote(text), public.pay_share_with_credit(text), public.leave_booking(text),
  public.claim_username(text, text), public.link_facebook(), public.add_facebook_friends(text[]), public.my_friends(), public.my_referrals(),
  public.kickoff_board(double precision, double precision), public.verify_identity(), public.am_i_verified(),
  public.find_kickoff(text, date, smallint, smallint, smallint, smallint, double precision, double precision, smallint),
  public.set_spot(text, uuid, public.position, smallint, public.side), public.set_kit(text, public.side, text), public.shuffle_lineup(text) to authenticated;
grant execute on all functions in schema public to service_role;

grant select on public.friends, public.credits, public.turf_blocks, public.turf_calendars, public.booking_invites, public.solo_requests to authenticated;
grant insert (turf_id, starts_at, ends_at, title) on public.turf_blocks to authenticated;
grant delete on public.turf_blocks to authenticated;
grant all on public.identity_claims, public.friends, public.credits, public.turf_blocks, public.turf_calendars, public.booking_invites, public.solo_requests to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.credits;
  end if;
end $$;

/* ---------- Scheduled jobs ---------- */

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('lineup-expire-holds', '* * * * *', 'select public.expire_holds()');
    perform cron.schedule('lineup-match-solos', '*/2 * * * *', 'select public.match_solos()');
  end if;
end $$;
