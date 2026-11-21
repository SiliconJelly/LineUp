-- Structure the database enforces itself, plus what each kind of user needs.
--
--  1. Two games can't overlap on one pitch, whatever the code does. (Before,
--     only "one booking per hour" was a database rule; a 90-minute game and
--     the hour after it were kept apart by checks that could race.)
--  2. One shirt number per side, one side per player, payments tied to the
--     thing they pay for.
--  3. A record of who did what (audit_log) and a reliability record per player.
--  4. Notifications: tokens, preferences and an outbox the server sends from.
--  5. Entry codes: a unique QR for every player, scanned at the gate.
--  6. A log of every drinks-machine order's steps.
--
-- Nothing here changes what an existing screen reads.

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

/* ---------- 1. A pitch can't be double-booked ---------- */

-- Bangladesh has no daylight saving, so the start of a slot never moves.
-- Declared immutable so it can sit in a generated column.
create function public.slot_at(n date, h smallint) returns timestamptz
language sql immutable set search_path = '' as $$
  select ((n + case when h < 6 then 1 else 0 end)::timestamp + make_interval(hours => h::integer)) at time zone 'Asia/Dhaka';
$$;

create function public.slot_until(n date, h smallint, m smallint) returns timestamptz
language sql immutable set search_path = '' as $$
  select public.slot_at(n, h) + make_interval(mins => m::integer);
$$;

alter table public.bookings
  add column starts_at timestamptz generated always as (public.slot_at(night, hour)) stored,
  add column ends_at timestamptz generated always as (public.slot_until(night, hour, minutes)) stored;

alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (turf_id with =, tstzrange(starts_at, ends_at) with &&) where (cancelled_at is null);

/* ---------- 2. Lineups and payments ---------- */

-- One shirt number per side of a game.
create unique index booking_players_shirt on public.booking_players (booking_id, side, shirt) where side is not null and shirt is not null;

-- Every payment points at the thing it pays for (ref_id stays for entries).
alter table public.payments
  add column booking_id text references public.bookings (id) on delete set null,
  add column membership_id text references public.memberships (id) on delete set null,
  add column order_id text references public.shop_orders (id) on delete set null;
create index payments_booking on public.payments (booking_id) where booking_id is not null;

create function public.payment_keys() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.purpose::text in ('share', 'booking') then
    new.booking_id := new.ref_id;
  elsif new.purpose::text = 'membership' then
    new.membership_id := new.ref_id;
  elsif new.purpose::text = 'vend' then
    new.order_id := new.ref_id;
  end if;
  return new;
end $$;
create trigger payments_keys before insert on public.payments for each row execute function public.payment_keys();

-- Points are gone, and so is the wallet that held them.
alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check check (provider in ('eps', 'cash', 'credit'));

-- One side per player in a game. The arrays on games stay what the app reads;
-- this is the same fact, indexed by player.
create table public.game_players (
  game_id text not null references public.games (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  side public.side not null,
  primary key (game_id, profile_id)
);
create index game_players_profile on public.game_players (profile_id);
alter table public.game_players enable row level security;
create policy "Anyone follows a game's players" on public.game_players for select to anon, authenticated using (true);
grant select on public.game_players to anon, authenticated;
grant all on public.game_players to service_role;

create function public.sync_game_players() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.game_players where game_id = new.id;
  insert into public.game_players (game_id, profile_id, side)
  select new.id, x.id, x.s
  from (select unnest(new.side_a) as id, 'A'::public.side as s union all select unnest(new.side_b), 'B'::public.side) x
  join public.profiles p on p.id = x.id;
  return new;
end $$;
create trigger games_players after insert or update of side_a, side_b on public.games for each row execute function public.sync_game_players();

-- Swapping numbers now goes through a free moment, which the unique index needs.
create or replace function public.set_spot(b text, who uuid, pos public.position default null, num smallint default null, to_side public.side default null)
returns void
language plpgsql security definer set search_path = '' as $$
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

/* ---------- 3. Who did what, and who shows up ---------- */

create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- Null when the server did it.
  actor uuid,
  action text not null,
  subject_table text not null,
  subject_id text,
  before jsonb,
  after jsonb
);
create index audit_log_subject on public.audit_log (subject_table, subject_id, at desc);
alter table public.audit_log enable row level security;
create policy "Admins read the audit log" on public.audit_log for select to authenticated using (public.is_admin());
grant select on public.audit_log to authenticated;
grant all on public.audit_log to service_role;

-- Logs a change to a table that moves money, grants access or judges people.
-- The first trigger argument names the column that identifies the row.
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and o = n then
    return null;
  end if;
  insert into public.audit_log (actor, action, subject_table, subject_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(n ->> tg_argv[0], o ->> tg_argv[0]), o, n);
  return null;
end $$;

create trigger audit_payout_batches after insert or update or delete on public.payout_batches for each row execute function public.audit_row('id');
create trigger audit_refunds after insert or update or delete on public.refunds for each row execute function public.audit_row('id');
create trigger audit_admins after insert or update or delete on public.admins for each row execute function public.audit_row('profile_id');
create trigger audit_owner_kyc after insert or update or delete on public.owner_kyc for each row execute function public.audit_row('id');
create trigger audit_turf_staff after insert or update or delete on public.turf_staff for each row execute function public.audit_row('turf_id');

-- Standing changes (a repeat-account ban, verification) leave a trace too.
create function public.audit_standing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.banned_until is distinct from old.banned_until or new.verified_at is distinct from old.verified_at then
    insert into public.audit_log (actor, action, subject_table, subject_id, before, after)
    values (auth.uid(), 'standing', 'profiles', new.id::text,
      jsonb_build_object('banned_until', old.banned_until, 'verified_at', old.verified_at),
      jsonb_build_object('banned_until', new.banned_until, 'verified_at', new.verified_at));
  end if;
  return null;
end $$;
create trigger audit_profile_standing after update of banned_until, verified_at on public.profiles for each row execute function public.audit_standing();

-- Whether you turn up. Booked = a paid place in a game that has been played.
-- Hosts will see this once it's decided who may; until then it's yours alone.
create view public.player_reliability with (security_invoker = true) as
select
  p.profile_id,
  count(*) filter (where p.paid_at is not null and b.status = 'confirmed' and b.ends_at < now()) as booked,
  count(*) filter (where p.paid_at is not null and b.status = 'confirmed' and b.ends_at < now() and p.checked_in_at is not null) as played
from public.booking_players p
join public.bookings b on b.id = p.booking_id
group by p.profile_id;
revoke all on public.player_reliability from public, anon, authenticated;
grant select on public.player_reliability to service_role;

create function public.my_reliability() returns table (booked bigint, played bigint, score integer)
language sql stable security definer set search_path = '' as $$
  select coalesce(r.booked, 0), coalesce(r.played, 0),
    case when coalesce(r.booked, 0) = 0 then 100 else (100 * r.played / r.booked)::integer end
  from (select 1) x left join public.player_reliability r on r.profile_id = auth.uid();
$$;

/* ---------- 4. Notifications ---------- */

create table public.push_tokens (
  token text primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'web')),
  updated_at timestamptz not null default now()
);
create index push_tokens_profile on public.push_tokens (profile_id);
alter table public.push_tokens enable row level security;
create policy "You see your own devices" on public.push_tokens for select to authenticated using (profile_id = (select auth.uid()));
create policy "You remove your own devices" on public.push_tokens for delete to authenticated using (profile_id = (select auth.uid()));
grant select, delete on public.push_tokens to authenticated;
grant all on public.push_tokens to service_role;

-- One row per kind you've switched off or on. No row means on.
create table public.notification_prefs (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (char_length(kind) between 1 and 40),
  enabled boolean not null,
  primary key (profile_id, kind)
);
alter table public.notification_prefs enable row level security;
create policy "You manage your own preferences" on public.notification_prefs for all to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
grant select, insert, update, delete on public.notification_prefs to authenticated;
grant all on public.notification_prefs to service_role;

-- What to tell people. Triggers fill it; the server sends from it and marks
-- each one sent. Kept for 30 days as the notification list in the app.
create table public.notifications (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  sent_at timestamptz,
  error text
);
create index notifications_mine on public.notifications (profile_id, created_at desc);
create index notifications_unsent on public.notifications (created_at) where sent_at is null;
alter table public.notifications enable row level security;
create policy "You read your own notifications" on public.notifications for select to authenticated using (profile_id = (select auth.uid()));
create policy "You mark them read" on public.notifications for update to authenticated using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;

-- A device registers (or moves to this account, if it was someone else's).
create function public.register_push_token(t text, platform text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
begin
  insert into public.push_tokens (token, profile_id, platform) values (t, u, platform)
  on conflict (token) do update set profile_id = u, platform = excluded.platform, updated_at = now();
end $$;

create function public.notify(p uuid, k text, title text, body text, data jsonb default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p is null or exists (select 1 from public.notification_prefs x where x.profile_id = p and x.kind = k and not x.enabled) then
    return;
  end if;
  insert into public.notifications (profile_id, kind, title, body, data) values (p, k, title, body, data);
end $$;

-- A friend takes a place in your game.
create function public.tell_host_joined() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger booking_players_joined after insert on public.booking_players for each row execute function public.tell_host_joined();

-- The game fills, or falls through.
create function public.tell_players_status() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger bookings_status_told after update of status on public.bookings for each row execute function public.tell_players_status();

-- A solo player is placed in a game.
create function public.tell_solo_matched() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'matched' and old.status is distinct from 'matched' then
    perform public.notify(new.profile_id, 'kickoff_matched', 'You''ve got a game', 'LineUp found you a Kickoff. Pay your share to keep your place.', jsonb_build_object('booking_id', new.booking_id));
  end if;
  return new;
end $$;
create trigger solo_requests_told after update of status on public.solo_requests for each row execute function public.tell_solo_matched();

-- A refund has gone out.
create function public.tell_refund_sent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  who uuid;
begin
  if new.status = 'sent' and old.status <> 'sent' then
    select profile_id into who from public.payments where id = new.payment_id;
    perform public.notify(who, 'refund_sent', 'Refund sent', '৳' || new.amount || ' is on its way back to you.', jsonb_build_object('payment_id', new.payment_id));
  end if;
  return new;
end $$;
create trigger refunds_told after update of status on public.refunds for each row execute function public.tell_refund_sent();

/* ---------- 5. Entry codes ---------- */

-- Each place in a game has its own code, shown as a QR. The turf scans it at
-- the gate; the count per side is what the turf checks against.
create table public.entry_codes (
  code text primary key default substr(md5(gen_random_uuid()::text), 1, 12),
  booking_id text not null references public.bookings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  scanned_at timestamptz,
  scanned_by uuid references public.profiles (id) on delete set null,
  unique (booking_id, profile_id)
);
alter table public.entry_codes enable row level security;
create policy "You see your own entry code" on public.entry_codes for select to authenticated using (profile_id = (select auth.uid()));
grant select on public.entry_codes to authenticated;
grant all on public.entry_codes to service_role;

create function public.give_entry_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.entry_codes (booking_id, profile_id) values (new.booking_id, new.profile_id) on conflict do nothing;
  return new;
end $$;
create trigger booking_players_entry after insert on public.booking_players for each row execute function public.give_entry_code();

insert into public.entry_codes (booking_id, profile_id) select booking_id, profile_id from public.booking_players on conflict do nothing;

-- Your code for a game, once it's booked.
create function public.my_entry(b text) returns text
language sql stable security definer set search_path = '' as $$
  select e.code from public.entry_codes e join public.bookings k on k.id = e.booking_id
  where e.booking_id = b and e.profile_id = auth.uid() and k.status = 'confirmed' and k.cancelled_at is null;
$$;

-- The turf scans a code at the gate: marks the player arrived and says who
-- they are and how many are in from each side.
create function public.scan_entry(c text) returns jsonb
language plpgsql security definer set search_path = '' as $$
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

/* ---------- 6. Every step of a drinks order ---------- */

create table public.vend_events (
  id bigint generated always as identity primary key,
  order_id text not null references public.shop_orders (id) on delete cascade,
  status text not null,
  at timestamptz not null default now()
);
create index vend_events_order on public.vend_events (order_id, at);
alter table public.vend_events enable row level security;
create policy "Buyers and the turf see an order's steps" on public.vend_events for select to authenticated
  using (exists (select 1 from public.shop_orders o where o.id = order_id and (o.profile_id = (select auth.uid()) or public.is_turf_staff(o.turf_id))));
grant select on public.vend_events to authenticated;
grant all on public.vend_events to service_role;

create function public.log_vend_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.vend_events (order_id, status) values (new.id, new.status);
  end if;
  return null;
end $$;
create trigger shop_orders_steps after insert or update of status on public.shop_orders for each row execute function public.log_vend_step();

/* ---------- Privileges ---------- */

revoke execute on function public.slot_at(date, smallint), public.slot_until(date, smallint, smallint), public.payment_keys(), public.sync_game_players(),
  public.audit_row(), public.audit_standing(), public.my_reliability(), public.register_push_token(text, text), public.notify(uuid, text, text, text, jsonb),
  public.tell_host_joined(), public.tell_players_status(), public.tell_solo_matched(), public.tell_refund_sent(),
  public.give_entry_code(), public.my_entry(text), public.scan_entry(text), public.log_vend_step() from public, anon, authenticated;
grant execute on function public.slot_at(date, smallint), public.slot_until(date, smallint, smallint), public.my_reliability(),
  public.register_push_token(text, text), public.my_entry(text), public.scan_entry(text) to authenticated;
grant execute on all functions in schema public to service_role;
