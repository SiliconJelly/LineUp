-- module: matchmaking (with payments and turfs)
-- LineUp, part 12: shared slots. Plan and rules: docs/SOLO-PLAY.md.
--
-- One player holds a turf slot by paying only their share: the price ÷ the
-- minimum number of players (2 × the format), rounded up. LineUp holds the
-- money. The booker approves everyone who asks; each approved player has
-- 30 minutes to pay the same share. The full price must be in within 48 hours
-- of the first share settling (and never later than 2 hours before
-- kick-off), or the hold ends and every share goes back the way it was paid.
-- Paid in full, the slot is confirmed and LineUp pays the turf the next
-- working day. Extra players (up to the booker's maximum) pay the same share;
-- at kick-off the money above the price, and only that, goes back to everyone
-- who paid, equally, as points. No fee.
--
--   share            ceil(price / min_players), fixed when the slot is held
--   hold_status      pending (the booker's share isn't paid yet, 15 minutes)
--                    → held (filling, until pay_by) → confirmed (paid in full)
--                    or released (back on sale: unpaid, deadline, cancelled, declined)
--   booking_shares   one row per seat: the player's own, or a guest they pay for
--   seat_requests    asks (player → slot) and invites (booker → player)
--   refunds          cash back through the gateway it came from (points
--                    payments go straight back to the ledger instead)
--   payouts          what LineUp owes each turf
--
-- Every function that changes a slot locks its booking row first, so two
-- payments, an approval and the deadline can't interleave.

-- Kept at the top: a new enum value can't be used in the transaction that
-- adds it, so 'share' appears only inside plpgsql bodies below (as in part 6).
alter type public.payment_purpose add value if not exists 'share';

/* ---------- Bookings: whole (as before) or shared ---------- */

alter table public.bookings
  add column mode text not null default 'whole' check (mode in ('whole', 'shared')),
  add column hold_status text check (hold_status in ('pending', 'held', 'confirmed', 'released')),
  add column format public.pitch_format,
  add column min_players smallint check (min_players between 2 and 22),
  add column max_players smallint check (max_players between 2 and 22),
  -- Each player's share in taka, fixed when the slot is held.
  add column share integer check (share > 0),
  -- When the booker's share settled: the 48-hour clock starts here.
  add column held_at timestamptz,
  add column pay_by timestamptz,
  add column confirmed_at timestamptz,
  add column released_at timestamptz,
  add column release_reason text check (release_reason in ('unpaid', 'deadline', 'cancelled', 'declined')),
  -- The turf's words when it declines, shown to the players.
  add column release_note text check (char_length(release_note) <= 200),
  -- Rebates paid out at kick-off.
  add column settled_at timestamptz,
  add constraint bookings_shared_shape check (
    (mode = 'whole') = (hold_status is null)
    and (mode = 'whole' or (format is not null and share is not null and max_players >= min_players))
  );
-- What the jobs look for: holds waiting on a payment or a deadline, and confirmed slots to settle.
create index bookings_holds on public.bookings (pay_by) where hold_status in ('pending', 'held');
create index bookings_to_settle on public.bookings (night, hour) where hold_status = 'confirmed' and settled_at is null;

-- A shared slot's lobby is its public listing: size = the maximum, needed =
-- the seats still open (0 when full), split_per_head = the share,
-- hold_until = the deadline.
alter table public.lobbies add column shared boolean not null default false;
alter table public.lobbies drop constraint lobbies_needed_check;
alter table public.lobbies add constraint lobbies_needed_check check (needed between 0 and 21);

/* ---------- Requests, seats, refunds, payouts ---------- */

create table public.seat_requests (
  id text primary key default gen_random_uuid()::text,
  lobby_id text not null references public.lobbies (id) on delete cascade,
  booking_id text not null references public.bookings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('ask', 'invite')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'expired', 'withdrawn', 'filled')),
  note text not null default '' check (char_length(note) <= 140),
  expires_at timestamptz not null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index seat_requests_one_open on public.seat_requests (lobby_id, profile_id) where status in ('pending', 'approved');
create index seat_requests_profile on public.seat_requests (profile_id, status);
create index seat_requests_booking on public.seat_requests (booking_id, status);
create index seat_requests_waiting on public.seat_requests (expires_at) where status = 'pending';

create table public.booking_shares (
  id text primary key default gen_random_uuid()::text,
  booking_id text not null references public.bookings (id) on delete cascade,
  -- Whoever pays. Kept as null if they delete their account: the money stays counted.
  profile_id uuid references public.profiles (id) on delete set null,
  -- A seat paid for a friend who isn't on LineUp.
  guest_name text check (char_length(guest_name) between 1 and 40),
  request_id text references public.seat_requests (id) on delete set null,
  amount integer not null check (amount > 0),
  payment_id text references public.payments (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'given_up', 'lapsed', 'refunding', 'refunded')),
  -- 30 minutes after approval, or the deadline if sooner.
  pay_until timestamptz not null,
  paid_at timestamptz,
  -- Points given back at kick-off.
  rebate integer not null default 0 check (rebate >= 0),
  refund_reason text check (refund_reason in ('deadline', 'declined', 'cancelled', 'left', 'replaced', 'filled', 'late')),
  created_at timestamptz not null default now()
);
create index booking_shares_booking on public.booking_shares (booking_id, status);
create index booking_shares_profile on public.booking_shares (profile_id);
create index booking_shares_payment on public.booking_shares (payment_id) where payment_id is not null;
create index booking_shares_request on public.booking_shares (request_id) where request_id is not null;
create index booking_shares_waiting on public.booking_shares (pay_until) where status = 'pending';
-- One seat of your own per slot (guests aside).
create unique index booking_shares_one_seat on public.booking_shares (booking_id, profile_id)
  where guest_name is null and status in ('pending', 'paid', 'given_up');

-- Cash back. One row per payment, ever: the job claims a row before it calls the gateway.
create table public.refunds (
  id text primary key default gen_random_uuid()::text,
  payment_id text not null unique references public.payments (id) on delete restrict,
  share_id text references public.booking_shares (id) on delete set null,
  profile_id uuid references public.profiles (id) on delete set null,
  amount integer not null check (amount > 0),
  reason text not null check (reason in ('deadline', 'declined', 'cancelled', 'left', 'replaced', 'filled', 'late')),
  -- Bangla QR has no refund API until there's an acquirer, so staff send those.
  via text not null check (via in ('sslcommerz', 'bkash', 'manual')),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'done', 'failed')),
  attempts smallint not null default 0,
  -- The gateway's id for the refund (SSLCommerz's refund_ref_id, bKash's refundTrxID), or staff's reference.
  gateway_ref text check (char_length(gateway_ref) <= 100),
  last_error text check (char_length(last_error) <= 300),
  next_try_at timestamptz,
  claimed_at timestamptz,
  checked_at timestamptz,
  sent_at timestamptz,
  done_at timestamptz,
  done_by text check (char_length(done_by) <= 60),
  created_at timestamptz not null default now()
);
create index refunds_share on public.refunds (share_id) where share_id is not null;
create index refunds_profile on public.refunds (profile_id, created_at desc);
create index refunds_open on public.refunds (status, created_at) where status <> 'done';

create table public.payouts (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete restrict,
  booking_id text not null unique references public.bookings (id) on delete restrict,
  amount integer not null check (amount > 0),
  -- The next working day (Sunday to Thursday) after the slot was confirmed.
  due_on date not null,
  -- held: the turf's owner isn't verified yet. clawed_back: sent, then the turf declined the slot.
  status text not null default 'due' check (status in ('due', 'held', 'sent', 'cancelled', 'clawed_back')),
  method text check (char_length(method) <= 30),
  reference text check (char_length(reference) <= 100),
  sent_at timestamptz,
  sent_by text check (char_length(sent_by) <= 60),
  created_at timestamptz not null default now()
);
create index payouts_turf on public.payouts (turf_id, due_on desc);
create index payouts_open on public.payouts (due_on) where status in ('due', 'held');

-- Ledger: paying a share from points.
alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check
  check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund', 'shop', 'share'));

/* ---------- Who sees what ---------- */

create function public.is_booker(b text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bookings k where k.id = b and k.booked_by = (select auth.uid()));
$$;

alter table public.seat_requests enable row level security;
alter table public.booking_shares enable row level security;
alter table public.refunds enable row level security;
alter table public.payouts enable row level security;

create policy "The asker and the booker see a request" on public.seat_requests for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_booker(booking_id));
create policy "The payer and the slot's people see its seats" on public.booking_shares for select to authenticated
  using (profile_id = (select auth.uid()) or public.can_see_booking(booking_id));
create policy "You see your refunds" on public.refunds for select to authenticated
  using (profile_id = (select auth.uid()));
create policy "Staff see their turf's payouts" on public.payouts for select to authenticated
  using (public.is_turf_staff(turf_id));

grant select on public.seat_requests, public.booking_shares, public.payouts to authenticated;
grant select (id, payment_id, share_id, profile_id, amount, reason, via, status, created_at, done_at) on public.refunds to authenticated;
grant all on public.seat_requests, public.booking_shares, public.refunds, public.payouts to service_role;

/* ---------- Clocks and sizes ---------- */

create function public.share_pay_window() returns interval language sql immutable as $$ select interval '30 minutes' $$;
create function public.hold_pay_window() returns interval language sql immutable as $$ select interval '15 minutes' $$;
create function public.fill_window() returns interval language sql immutable as $$ select interval '48 hours' $$;
create function public.ask_window() returns interval language sql immutable as $$ select interval '2 hours' $$;

-- Two full sides: 5-a-side 10, 6-a-side 12, 7-a-side 14.
create function public.min_players(f public.pitch_format) returns smallint
language sql immutable set search_path = '' as $$
  select (2 * split_part(f::text, '-', 1)::int)::smallint;
$$;

-- Bangladesh's working week is Sunday to Thursday.
create function public.next_working_day(d date) returns date
language sql immutable set search_path = '' as $$
  select d + case extract(isodow from d)::int when 4 then 3 when 5 then 2 else 1 end;
$$;

-- The turf can be paid: its owner's verification is approved.
create function public.turf_payable(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.owner_kyc k where k.turf_id = t and k.status = 'verified');
$$;

-- The moment a seat must be paid by, or a request answered by: the deadline
-- while it's filling, kick-off once it's confirmed.
create function public.slot_deadline(k public.bookings) returns timestamptz
language sql stable set search_path = '' as $$
  select case when k.hold_status = 'held' then k.pay_by else public.slot_start(k.night, k.hour) end;
$$;

-- Is there a seat for one more payer? A seat given up after confirmation
-- counts as free: the newcomer takes it.
create function public.slot_has_room(k public.bookings) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.booking_shares s where s.booking_id = k.id and s.status in ('paid', 'given_up')) < k.max_players
    or exists (select 1 from public.booking_shares s where s.booking_id = k.id and s.status = 'given_up');
$$;

-- Someone blocked the player, or the player blocked someone, among the booker and the paid players.
create function public.blocked_from_slot(b text, p uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with people as (
    select k.booked_by as id from public.bookings k where k.id = b
    union
    select s.profile_id from public.booking_shares s where s.booking_id = b and s.status in ('paid', 'given_up') and s.profile_id is not null
  )
  select exists (
    select 1 from public.blocks x
    where (x.blocker_id = p and x.blocked_id in (select id from people))
       or (x.blocked_id = p and x.blocker_id in (select id from people))
  );
$$;

-- The listing follows the slot: its size, open seats, share and deadline.
create function public.sync_slot(b text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.lobbies l set
    size = k.max_players,
    needed = greatest(k.max_players - (select count(*) from public.booking_shares s where s.booking_id = b and s.status = 'paid'), 0),
    split_per_head = k.share,
    hold_until = coalesce(k.pay_by, l.hold_until)
  from public.bookings k
  where k.id = b and l.booking_id = b and l.shared;
end $$;

/* ---------- Refunds: the one place money goes back ---------- */

-- Gives a payment back the way it came. Points: straight back to the ledger.
-- A gateway: queued for the refunds job (manual for a Bangla QR). Returns
-- 'refunded' or 'refunding'. Never twice for the same payment.
create function public.refund_payment(pid text, share text, why text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  r public.refunds;
begin
  select * into p from public.payments where id = pid for update;
  if not found then
    return 'refunded';
  end if;
  select * into r from public.refunds where payment_id = pid;
  if found then
    return case when r.status = 'done' then 'refunded' else 'refunding' end;
  end if;
  if p.status <> 'paid' then
    return 'refunded';
  end if;
  if p.provider in ('wallet', 'cash') then
    if p.profile_id is not null then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
      values (p.profile_id, p.amount, 'refund', 'Back to your points: ' || p.description, 'Wallet', p.id);
    end if;
    update public.payments set status = 'refunded' where id = pid;
    return 'refunded';
  end if;
  insert into public.refunds (payment_id, share_id, profile_id, amount, reason, via)
  values (pid, share, p.profile_id, p.amount, why,
    case p.provider when 'sslcommerz' then 'sslcommerz' when 'bkash' then 'bkash' else 'manual' end);
  return 'refunding';
end $$;

-- Gives a paid seat's share back, and takes the player off the list when
-- they're leaving a slot that's still on.
create function public.refund_share(s text, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.booking_shares;
  outcome text := 'refunded';
begin
  select * into x from public.booking_shares where id = s for update;
  if not found or x.status not in ('paid', 'given_up') then
    return;
  end if;
  if x.payment_id is not null then
    outcome := public.refund_payment(x.payment_id, s, why);
  end if;
  update public.booking_shares set status = outcome, refund_reason = why where id = s;
  if why in ('left', 'replaced') and x.profile_id is not null and x.guest_name is null then
    delete from public.lobby_players p using public.lobbies l
      where l.booking_id = x.booking_id and l.shared and p.lobby_id = l.id and p.profile_id = x.profile_id;
    delete from public.booking_players where booking_id = x.booking_id and profile_id = x.profile_id;
    update public.seat_requests set status = 'withdrawn', decided_at = coalesce(decided_at, now())
      where booking_id = x.booking_id and profile_id = x.profile_id and status in ('pending', 'approved');
  end if;
end $$;

-- Ends a hold: the slot goes back on sale and every paid share goes back the
-- way it was paid. Nothing here becomes points.
create function public.release_hold(b text, why text, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  s text;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.hold_status is null or k.hold_status = 'released' then
    return;
  end if;
  update public.bookings set
    hold_status = 'released', released_at = now(), release_reason = why, release_note = left(note, 200),
    cancelled_at = now(), referee_id = null
  where id = b;
  for s in select id from public.booking_shares where booking_id = b and status in ('paid', 'given_up') order by paid_at loop
    perform public.refund_share(s, why);
  end loop;
  update public.booking_shares set status = 'lapsed' where booking_id = b and status = 'pending';
  update public.seat_requests set status = 'expired', decided_at = coalesce(decided_at, now())
    where booking_id = b and status in ('pending', 'approved');
  update public.lobbies set status = 'cancelled' where booking_id = b and shared;
  -- Not sent yet: it won't be. Already sent: taken off the turf's next payout.
  update public.payouts set status = case status when 'sent' then 'clawed_back' else 'cancelled' end
    where booking_id = b and status in ('due', 'held', 'sent');
end $$;

/* ---------- Holding a slot ---------- */

create function public.hold_slot(
  t text, n date, h smallint, format public.pitch_format default null,
  level text default 'Casual', wants public.position[] default '{}', note text default ''
) returns table (booking_id text, lobby_id text, share_id text, amount integer)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.turfs;
  f public.pitch_format;
  mn smallint;
  per integer;
  starts timestamptz := public.slot_start(n, h);
  bk text;
  lb text;
  sh text;
begin
  select * into x from public.turfs where id = t;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if not (h = any (x.slot_hours)) then
    raise exception 'The turf doesn''t sell that hour' using errcode = '22023';
  end if;
  if starts < now() + interval '3 hours' then
    raise exception 'Split a slot at least 3 hours before kick-off, so there''s time to fill it. Book the whole slot instead' using errcode = '22023';
  end if;
  f := coalesce(hold_slot.format, x.formats[1]);
  if not (f = any (x.formats)) then
    raise exception 'This turf doesn''t have a % pitch', f using errcode = '22023';
  end if;
  if hold_slot.level not in ('Casual', 'Competitive') then
    raise exception 'Pick Casual or Competitive' using errcode = '22023';
  end if;
  -- One unpaid hold at a time, so nobody locks slots without paying.
  if exists (select 1 from public.bookings k where k.booked_by = u and k.hold_status = 'pending' and k.cancelled_at is null) then
    raise exception 'Pay for the slot you''re holding first, or let it lapse (15 minutes)' using errcode = '22023';
  end if;
  if exists (select 1 from public.lobbies o where o.turf_id = t and o.night = n and o.hour = h and o.status = 'open' and o.host_id <> u) then
    raise exception 'Someone is filling an open game in that slot' using errcode = '23505';
  end if;

  mn := public.min_players(f);
  per := ceil(x.price_per_hour::numeric / mn)::int;
  begin
    insert into public.bookings (turf_id, night, hour, price, booked_by, label, mode, hold_status, format, min_players, max_players, share)
    values (t, n, h, x.price_per_hour, u, left(coalesce((select p.name from public.profiles p where p.id = u), 'LineUp'), 50) || '''s game',
      'shared', 'pending', f, mn, mn, per)
    returning id into bk;
  exception when unique_violation then
    raise exception 'Someone just booked that slot' using errcode = '23505';
  end;
  insert into public.lobbies (turf_id, night, hour, host_id, format, size, needed, level, split_per_head, note, wants, booking_id, hold_until, shared)
  values (t, n, h, u, f, mn, mn, hold_slot.level, per, left(coalesce(hold_slot.note, ''), 200), coalesce(hold_slot.wants, '{}'), bk,
    now() + public.hold_pay_window(), true)
  returning id into lb;
  insert into public.booking_shares (booking_id, profile_id, amount, pay_until)
  values (bk, u, per, now() + public.hold_pay_window())
  returning id into sh;
  return query select bk, lb, sh, per;
end $$;

-- A settled share payment. Takes the seat if there's still one to take;
-- otherwise the money goes straight back the way it came.
create function public.take_share(p public.payments) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.booking_shares;
  k public.bookings;
  room boolean;
  open_hold boolean;
  why text;
  g text;
  total integer;
  paid_seats integer;
begin
  select * into x from public.booking_shares where id = p.ref_id;
  if not found then
    perform public.refund_payment(p.id, null, 'late');
    return;
  end if;
  select * into k from public.bookings where id = x.booking_id for update;
  select * into x from public.booking_shares where id = p.ref_id for update;
  room := public.slot_has_room(k);
  open_hold := k.hold_status in ('pending', 'held', 'confirmed')
    and public.slot_start(k.night, k.hour) > now()
    and (k.hold_status <> 'held' or k.pay_by > now());

  if x.status not in ('pending', 'lapsed') or not open_hold or not room
    -- Only the booker's own share can start a hold.
    or (k.hold_status = 'pending' and (x.profile_id is distinct from k.booked_by or x.guest_name is not null))
    -- Your own seat is already taken care of by another share.
    or (x.guest_name is null and exists (
      select 1 from public.booking_shares o
      where o.booking_id = k.id and o.profile_id = x.profile_id and o.guest_name is null and o.id <> x.id and o.status in ('pending', 'paid', 'given_up')
    )) then
    why := case when x.status in ('pending', 'lapsed') and open_hold and not room then 'filled'
                when x.status not in ('pending', 'lapsed') then 'filled'
                else 'late' end;
    if x.status in ('pending', 'lapsed') then
      update public.booking_shares set
        status = public.refund_payment(p.id, x.id, why),
        payment_id = p.id, refund_reason = why
      where id = x.id;
      update public.seat_requests set status = case when why = 'filled' then 'filled' else 'expired' end, decided_at = coalesce(decided_at, now())
        where id = x.request_id and status in ('pending', 'approved');
    else
      -- A second payment for a seat that's already paid.
      perform public.refund_payment(p.id, x.id, why);
    end if;
    return;
  end if;

  update public.booking_shares set status = 'paid', paid_at = now(), payment_id = p.id where id = x.id;
  if k.hold_status = 'pending' then
    -- The 48-hour clock starts now. It never runs past 2 hours before kick-off.
    update public.bookings set
      hold_status = 'held', held_at = now(),
      pay_by = least(now() + public.fill_window(), public.slot_start(k.night, k.hour) - interval '2 hours')
    where id = k.id
    returning * into k;
  end if;
  if x.profile_id is not null and x.guest_name is null then
    insert into public.lobby_players (lobby_id, profile_id, joined_at, invited)
    select l.id, x.profile_id, now(), false from public.lobbies l where l.booking_id = k.id and l.shared
    on conflict (lobby_id, profile_id) do update set joined_at = now(), invited = false;
    insert into public.booking_players (booking_id, profile_id, added_by) values (k.id, x.profile_id, k.booked_by) on conflict do nothing;
  end if;

  -- After confirmation, a newcomer takes a seat someone gave up, and its owner gets their share back.
  if k.hold_status = 'confirmed' then
    select s.id into g from public.booking_shares s where s.booking_id = k.id and s.status = 'given_up' order by s.paid_at, s.id limit 1;
    if g is not null then
      perform public.refund_share(g, 'replaced');
    end if;
  end if;

  select coalesce(sum(s.amount), 0)::int, count(*) filter (where s.status = 'paid')::int into total, paid_seats
  from public.booking_shares s where s.booking_id = k.id and s.status in ('paid', 'given_up');
  -- Paid in full: confirmed, and the turf is paid the next working day.
  if k.hold_status = 'held' and total >= k.price then
    update public.bookings set hold_status = 'confirmed', confirmed_at = now(), paid = true, paid_at = now() where id = k.id;
    insert into public.payouts (turf_id, booking_id, amount, due_on, status)
    values (k.turf_id, k.id, k.price, public.next_working_day((now() at time zone 'Asia/Dhaka')::date),
      case when public.turf_payable(k.turf_id) then 'due' else 'held' end)
    on conflict (booking_id) do nothing;
  end if;
  -- Full: everyone still waiting hears the game filled up.
  if paid_seats >= k.max_players then
    update public.seat_requests r set status = 'filled', decided_at = coalesce(decided_at, now())
    where r.booking_id = k.id and (r.status = 'pending' or (r.status = 'approved' and exists (
      select 1 from public.booking_shares s where s.request_id = r.id and s.status = 'pending')));
    update public.booking_shares set status = 'lapsed' where booking_id = k.id and status = 'pending';
  end if;
  perform public.sync_slot(k.id);
end $$;

/* ---------- Asking, approving, inviting ---------- */

create function public.request_seat(l text, note text default '') returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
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
  if public.blocked_from_slot(k.id, u) then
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
  insert into public.seat_requests (lobby_id, booking_id, profile_id, kind, note, expires_at)
  values (l, k.id, u, 'ask', left(trim(coalesce(request_seat.note, '')), 140), least(now() + public.ask_window(), public.slot_deadline(k)))
  returning id into r;
  return r;
end $$;

create function public.withdraw_seat_request(r text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q public.seat_requests;
begin
  select * into q from public.seat_requests where id = r;
  if not found or q.profile_id <> u then
    raise exception 'Only whoever asked can withdraw it' using errcode = '42501';
  end if;
  perform 1 from public.bookings where id = q.booking_id for update;
  select * into q from public.seat_requests where id = r for update;
  if q.status not in ('pending', 'approved') then
    return;
  end if;
  if exists (select 1 from public.booking_shares s where s.request_id = r and s.status in ('paid', 'given_up')) then
    raise exception 'You''re in this game. Leave it from the game instead' using errcode = '22023';
  end if;
  update public.seat_requests set status = 'withdrawn', decided_at = coalesce(decided_at, now()) where id = r;
  update public.booking_shares set status = 'lapsed' where request_id = r and status = 'pending';
end $$;

-- A new approved seat: the player has 30 minutes (or until the deadline) to pay.
create function public.open_seat(k public.bookings, p uuid, r text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s text;
begin
  insert into public.booking_shares (booking_id, profile_id, request_id, amount, pay_until)
  values (k.id, p, r, k.share, least(now() + public.share_pay_window(), public.slot_deadline(k)))
  returning id into s;
  -- The first approval wins: their other asks for that night are withdrawn.
  update public.seat_requests q set status = 'withdrawn', decided_at = now()
  where q.profile_id = p and q.status = 'pending' and q.kind = 'ask' and q.id <> r
    and q.booking_id in (select b.id from public.bookings b where b.night = k.night);
  return s;
end $$;

create function public.answer_seat_request(r text, approve boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q public.seat_requests;
  k public.bookings;
begin
  select * into q from public.seat_requests where id = r;
  if not found then
    raise exception 'That request isn''t there any more' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = q.booking_id for update;
  if k.booked_by is distinct from u then
    raise exception 'Only the booker answers requests' using errcode = '42501';
  end if;
  select * into q from public.seat_requests where id = r for update;
  if q.status = 'approved' and approve then
    return (select s.id from public.booking_shares s where s.request_id = r order by s.created_at desc limit 1);
  end if;
  if q.status <> 'pending' then
    raise exception 'That request isn''t waiting any more' using errcode = '22023';
  end if;
  if q.expires_at <= now() then
    update public.seat_requests set status = 'expired', decided_at = now() where id = r;
    raise exception 'That request ran out of time' using errcode = '22023';
  end if;
  if not approve then
    update public.seat_requests set status = 'declined', decided_at = now() where id = r;
    return null;
  end if;
  if k.hold_status not in ('held', 'confirmed') or public.slot_deadline(k) <= now() then
    raise exception 'The game isn''t taking players any more' using errcode = '22023';
  end if;
  if not public.slot_has_room(k) then
    raise exception 'The game is full. Raise the maximum to take more players' using errcode = '23505';
  end if;
  if public.blocked_from_slot(k.id, q.profile_id) then
    update public.seat_requests set status = 'declined', decided_at = now() where id = r;
    raise exception 'This player can''t join this game' using errcode = '42501';
  end if;
  update public.seat_requests set status = 'approved', decided_at = now() where id = r;
  return public.open_seat(k, q.profile_id, r);
end $$;

-- An invite is pre-approved: the player just pays.
create function public.invite_to_slot(l text, p uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.lobbies;
  k public.bookings;
  q public.seat_requests;
  r text;
begin
  select * into x from public.lobbies where id = l;
  if not found or not x.shared then
    raise exception 'That game isn''t taking players' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = x.booking_id for update;
  if k.booked_by is distinct from u then
    raise exception 'Only the booker invites people' using errcode = '42501';
  end if;
  if k.hold_status not in ('held', 'confirmed') or x.status <> 'open' or public.slot_deadline(k) <= now() then
    raise exception 'The game isn''t taking players any more' using errcode = '22023';
  end if;
  if p = u then
    raise exception 'You''re already in' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_shares s where s.booking_id = k.id and s.profile_id = p and s.guest_name is null and s.status in ('paid', 'given_up')) then
    raise exception 'They''re already in this game' using errcode = '22023';
  end if;
  -- Said nothing about a block: the invite just never arrives.
  if public.blocked_from_slot(k.id, p) then
    return null;
  end if;
  if not public.slot_has_room(k) then
    raise exception 'The game is full. Raise the maximum to take more players' using errcode = '23505';
  end if;
  if (select count(*) from public.seat_requests i where i.booking_id = k.id and i.kind = 'invite' and i.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'That''s a lot of invites in an hour. Give people time to answer' using errcode = '22023';
  end if;
  select * into q from public.seat_requests i where i.lobby_id = l and i.profile_id = p and i.status in ('pending', 'approved');
  if found and q.status = 'approved' then
    return q.id;
  elsif found then
    -- They already asked: inviting them is a yes.
    update public.seat_requests set status = 'approved', decided_at = now() where id = q.id;
    perform public.open_seat(k, p, q.id);
    return q.id;
  end if;
  insert into public.seat_requests (lobby_id, booking_id, profile_id, kind, status, expires_at, decided_at)
  values (l, k.id, p, 'invite', 'approved', least(now() + public.share_pay_window(), public.slot_deadline(k)), now())
  returning id into r;
  perform public.open_seat(k, p, r);
  return r;
end $$;

/* ---------- The booker's and players' other moves ---------- */

create function public.set_max_players(b text, n smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  seats integer;
  top smallint;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' or k.booked_by is distinct from u then
    raise exception 'Only the booker sets the number of players' using errcode = '42501';
  end if;
  if k.hold_status not in ('pending', 'held', 'confirmed') or public.slot_start(k.night, k.hour) <= now() then
    raise exception 'The game isn''t taking players any more' using errcode = '22023';
  end if;
  top := least(k.min_players + 8, 22);
  select count(*) into seats from public.booking_shares s where s.booking_id = b and s.status in ('paid', 'given_up');
  if n < k.min_players then
    raise exception 'At least % players: that''s two full sides', k.min_players using errcode = '22023';
  end if;
  if n > top then
    raise exception 'Up to % players, so there are at most % subs', top, top - k.min_players using errcode = '22023';
  end if;
  if n < seats then
    raise exception '% have paid already. Pick at least %', seats, seats using errcode = '22023';
  end if;
  update public.bookings set max_players = n where id = b;
  perform public.sync_slot(b);
end $$;

-- Pay an extra share for a friend who isn't on LineUp.
create function public.pay_for_friend(b text, guest text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  s text;
  who text := trim(coalesce(guest, ''));
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' then
    raise exception 'That game isn''t split' using errcode = 'P0002';
  end if;
  if k.booked_by is distinct from u and not exists (
    select 1 from public.booking_shares x where x.booking_id = b and x.profile_id = u and x.guest_name is null and x.status in ('paid', 'given_up')) then
    raise exception 'Join the game first, then you can pay for a friend' using errcode = '42501';
  end if;
  if k.hold_status not in ('held', 'confirmed') or public.slot_deadline(k) <= now() then
    raise exception 'The game isn''t taking players any more' using errcode = '22023';
  end if;
  if char_length(who) not between 1 and 40 then
    raise exception 'Add your friend''s name (up to 40 letters)' using errcode = '22023';
  end if;
  if not public.slot_has_room(k) then
    raise exception 'The game is full. The booker can raise the maximum' using errcode = '23505';
  end if;
  if (select count(*) from public.booking_shares x where x.booking_id = b and x.profile_id = u and x.guest_name is not null and x.status = 'pending') >= 3 then
    raise exception 'Pay for the friends you added first' using errcode = '22023';
  end if;
  insert into public.booking_shares (booking_id, profile_id, guest_name, amount, pay_until)
  values (b, u, who, k.share, least(now() + public.share_pay_window(), public.slot_deadline(k)))
  returning id into s;
  return s;
end $$;

-- Before confirmation: leave and get your share back the way you paid.
create function public.leave_slot(b text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  s text;
  any_seat boolean := false;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' then
    raise exception 'That game isn''t split' using errcode = 'P0002';
  end if;
  if k.booked_by = u then
    raise exception 'You booked it. Cancel the slot instead, and everyone gets their money back' using errcode = '22023';
  end if;
  if k.hold_status = 'confirmed' then
    raise exception 'It''s confirmed, so shares aren''t refunded now. Give up your seat: if someone takes it, you get your share back' using errcode = '22023';
  end if;
  if k.hold_status not in ('pending', 'held') then
    return;
  end if;
  for s in select id from public.booking_shares where booking_id = b and profile_id = u and status = 'paid' order by paid_at loop
    perform public.refund_share(s, 'left');
    any_seat := true;
  end loop;
  update public.booking_shares set status = 'lapsed' where booking_id = b and profile_id = u and status = 'pending';
  update public.seat_requests set status = 'withdrawn', decided_at = coalesce(decided_at, now())
    where booking_id = b and profile_id = u and status in ('pending', 'approved');
  if any_seat then
    delete from public.lobby_players p using public.lobbies l where l.booking_id = b and l.shared and p.lobby_id = l.id and p.profile_id = u;
    delete from public.booking_players where booking_id = b and profile_id = u;
  end if;
  perform public.sync_slot(b);
end $$;

-- After confirmation: put your seat up. When someone else pays for it, your share comes back.
create function public.give_up_seat(b text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' then
    raise exception 'That game isn''t split' using errcode = 'P0002';
  end if;
  if k.hold_status = 'held' then
    raise exception 'It isn''t confirmed yet, so just leave: you get your share back' using errcode = '22023';
  end if;
  if k.hold_status <> 'confirmed' or public.slot_start(k.night, k.hour) <= now() then
    raise exception 'The game isn''t taking players any more' using errcode = '22023';
  end if;
  update public.booking_shares set status = 'given_up'
  where booking_id = b and profile_id = u and guest_name is null and status = 'paid';
  if not found then
    raise exception 'You don''t have a seat to give up' using errcode = '22023';
  end if;
  perform public.sync_slot(b);
end $$;

-- The turf can't take the slot after all (closed, maintenance). An
-- exception, not an approval step: everyone is refunded in full.
create function public.decline_hold(b text, reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  why text := trim(coalesce(reason, ''));
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' or not public.is_turf_staff(k.turf_id) then
    raise exception 'Only the turf''s staff decline a hold' using errcode = '42501';
  end if;
  if k.hold_status not in ('pending', 'held', 'confirmed') then
    raise exception 'That slot isn''t held any more' using errcode = '22023';
  end if;
  if public.slot_start(k.night, k.hour) <= now() then
    raise exception 'The slot has started' using errcode = '22023';
  end if;
  if char_length(why) not between 3 and 200 then
    raise exception 'Say why in a few words. The players see it' using errcode = '22023';
  end if;
  perform public.release_hold(b, 'declined', why);
end $$;

/* ---------- Jobs: deadlines, kick-off, payouts ---------- */

-- Holds whose booker never paid (15 minutes), and holds that didn't fill by
-- their deadline. Returns how many were released.
create function public.release_shared_holds() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  b text;
  n integer := 0;
begin
  for b in select id from public.bookings where hold_status = 'pending' and created_at < now() - public.hold_pay_window() order by created_at loop
    perform public.release_hold(b, 'unpaid');
    n := n + 1;
  end loop;
  for b in select id from public.bookings where hold_status = 'held' and pay_by <= now() order by pay_by loop
    perform public.release_hold(b, 'deadline');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Approvals nobody paid for in time, and asks nobody answered. Returns how many.
create function public.expire_seats() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  lapsed integer;
  expired integer;
begin
  with gone as (
    update public.booking_shares s set status = 'lapsed'
    where s.status = 'pending' and s.pay_until <= now()
      and not exists (select 1 from public.bookings k where k.id = s.booking_id and k.hold_status = 'pending')
    returning s.request_id
  )
  update public.seat_requests q set status = 'expired', decided_at = coalesce(q.decided_at, now())
  from gone where q.id = gone.request_id and q.status = 'approved';
  get diagnostics lapsed = row_count;
  update public.seat_requests set status = 'expired', decided_at = now() where status = 'pending' and expires_at <= now();
  get diagnostics expired = row_count;
  return lapsed + expired;
end $$;

-- Kick-off of a confirmed slot: the money above the price goes back to
-- everyone who paid, equally, as points. Rounding leftovers go to whoever
-- paid earliest, so it all comes back. Returns the rebate total.
create function public.settle_shared(b text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  players integer;
  total integer;
  surplus integer;
  each_gets integer;
  leftover integer;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.hold_status <> 'confirmed' or k.settled_at is not null or public.slot_start(k.night, k.hour) > now() then
    return 0;
  end if;
  -- Nobody took a given-up seat: its owner paid and stays counted.
  update public.booking_shares set status = 'paid' where booking_id = b and status = 'given_up';
  update public.booking_shares set status = 'lapsed' where booking_id = b and status = 'pending';
  update public.seat_requests q set status = 'expired', decided_at = coalesce(q.decided_at, now())
  where q.booking_id = b and (q.status = 'pending' or (q.status = 'approved' and not exists (
    select 1 from public.booking_shares s where s.request_id = q.id and s.status = 'paid')));
  select count(*)::int, coalesce(sum(s.amount), 0)::int into players, total from public.booking_shares s where s.booking_id = b and s.status = 'paid';
  surplus := greatest(total - k.price, 0);
  if surplus > 0 and players > 0 then
    each_gets := surplus / players;
    leftover := surplus % players;
    with ordered as (
      select s.id, row_number() over (order by s.paid_at, s.id) as rn from public.booking_shares s where s.booking_id = b and s.status = 'paid'
    )
    update public.booking_shares s set rebate = each_gets + case when o.rn <= leftover then 1 else 0 end
    from ordered o where s.id = o.id;
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select s.profile_id, s.rebate, 'split',
      'Points back: ' || players || ' played at ' || (select t.name from public.turfs t where t.id = k.turf_id), 'LineUp'
    from public.booking_shares s
    where s.booking_id = b and s.status = 'paid' and s.rebate > 0 and s.profile_id is not null;
  end if;
  update public.bookings set settled_at = now() where id = b;
  update public.lobbies set status = 'booked', needed = 0 where booking_id = b and shared;
  return surplus;
end $$;

create function public.settle_shared_slots() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  b text;
  n integer := 0;
begin
  for b in select id from public.bookings
    where hold_status = 'confirmed' and settled_at is null and public.slot_start(night, hour) <= now()
    order by night, hour
  loop
    perform public.settle_shared(b);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Payouts waiting on the owner's verification become due once it's approved.
create function public.refresh_payouts() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  update public.payouts set status = 'due' where status = 'held' and public.turf_payable(turf_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- What LineUp owes turfs today, with where to send it. For staff.
create function public.due_payouts(on_day date default null)
returns table (id text, turf_id text, turf text, booking_id text, amount integer, due_on date, payout_method text, payout_account text, payout_name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.turf_id, t.name, p.booking_id, p.amount, p.due_on, k.payout_method, k.payout_account, k.payout_name
  from public.payouts p
  join public.turfs t on t.id = p.turf_id
  left join lateral (
    select o.payout_method, o.payout_account, o.payout_name from public.owner_kyc o
    where o.turf_id = p.turf_id and o.status = 'verified' order by o.reviewed_at desc nulls last limit 1
  ) k on true
  where p.status = 'due' and p.due_on <= coalesce(on_day, (now() at time zone 'Asia/Dhaka')::date)
  order by p.due_on, p.created_at;
$$;

create function public.mark_payout_sent(payout text, method text, reference text, by text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.payouts;
begin
  select * into x from public.payouts where id = payout for update;
  if not found then
    raise exception 'Unknown payout' using errcode = 'P0002';
  end if;
  if x.status = 'sent' then
    return;
  end if;
  if x.status <> 'due' then
    raise exception 'That payout is %, not due', x.status using errcode = '22023';
  end if;
  if char_length(trim(coalesce(reference, ''))) < 3 then
    raise exception 'Add the bank or bKash reference' using errcode = '22023';
  end if;
  update public.payouts set status = 'sent', method = left(mark_payout_sent.method, 30), reference = left(trim(mark_payout_sent.reference), 100),
    sent_at = now(), sent_by = left(by, 60)
  where id = payout;
end $$;

/* ---------- Jobs: sending gateway refunds (backend/src/modules/payments/refunds.service.ts) ---------- */

-- Takes refunds to send now (queued, or failed and due a retry), marking each
-- 'sending' so no other run sends it too. The job calls the gateway once per row.
create function public.claim_refunds(n integer default 20)
returns table (id text, payment_id text, share_id text, amount integer, via text, attempts smallint,
  provider text, provider_txn_id text, gateway_ref text, merchant_txn_id text, payment_gateway_ref text)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id from public.refunds r
    where r.via <> 'manual'
      and (r.status = 'queued' or (r.status = 'failed' and r.next_try_at is not null and r.next_try_at <= now() and r.attempts < 8))
    order by r.created_at
    limit n
    for update skip locked
  ), claimed as (
    update public.refunds r set status = 'sending', claimed_at = now(), attempts = r.attempts + 1
    from picked where r.id = picked.id
    returning r.*
  )
  select c.id, c.payment_id, c.share_id, c.amount, c.via, c.attempts, p.provider, p.provider_txn_id, c.gateway_ref, p.merchant_txn_id,
    p.gateway_ref
  from claimed c join public.payments p on p.id = c.payment_id;
$$;

-- Refunds to ask the gateway about: accepted but not finished, or claimed
-- ten minutes ago with no answer recorded (the call's outcome is unknown, so
-- it's checked, never sent again).
create function public.refunds_to_check(n integer default 20)
returns table (id text, payment_id text, share_id text, amount integer, via text, status text, attempts smallint,
  provider text, provider_txn_id text, gateway_ref text, merchant_txn_id text, payment_gateway_ref text)
language sql security definer set search_path = '' as $$
  with picked as (
    select r.id from public.refunds r
    where r.via <> 'manual' and (r.status = 'sent' or (r.status = 'sending' and r.claimed_at < now() - interval '10 minutes'))
    order by r.checked_at nulls first, r.created_at
    limit n
    for update skip locked
  ), touched as (
    update public.refunds r set checked_at = now() from picked where r.id = picked.id returning r.*
  )
  select t.id, t.payment_id, t.share_id, t.amount, t.via, t.status, t.attempts, p.provider, p.provider_txn_id, t.gateway_ref, p.merchant_txn_id,
    p.gateway_ref
  from touched t join public.payments p on p.id = t.payment_id;
$$;

create function public.refund_sent(refund text, ref text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.refunds set status = 'sent', gateway_ref = coalesce(left(ref, 100), gateway_ref), sent_at = coalesce(sent_at, now()), last_error = null
  where id = refund and status in ('sending', 'sent', 'failed');
end $$;

-- The money is back with the payer.
create function public.refund_done(refund text, ref text default null, by text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.refunds;
begin
  update public.refunds set status = 'done', done_at = now(), gateway_ref = coalesce(left(ref, 100), gateway_ref), done_by = left(by, 60), last_error = null
  where id = refund and status <> 'done'
  returning * into r;
  if not found then
    return;
  end if;
  update public.payments set status = 'refunded' where id = r.payment_id and status = 'paid';
  update public.booking_shares set status = 'refunded' where id = r.share_id and payment_id = r.payment_id and status = 'refunding';
end $$;

create function public.refund_failed(refund text, error text, retry boolean default true) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.refunds set
    status = 'failed',
    last_error = left(error, 300),
    -- 5, 10, 20… minutes, up to about five hours; nothing more without staff.
    next_try_at = case when retry then now() + interval '5 minutes' * power(2, least(attempts, 6)) end
  where id = refund and status <> 'done';
end $$;

-- Staff sent it by hand (a Bangla QR payment, or one a gateway couldn't take).
create function public.mark_refund_done(refund text, reference text, by text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if char_length(trim(coalesce(reference, ''))) < 3 then
    raise exception 'Add the reference for the money you sent back' using errcode = '22023';
  end if;
  if not exists (select 1 from public.refunds where id = refund) then
    raise exception 'Unknown refund' using errcode = 'P0002';
  end if;
  perform public.refund_done(refund, trim(reference), coalesce(by, 'staff'));
end $$;

/* ---------- Paying for a share ---------- */

-- What something costs, from the database (as in part 3), plus a share.
create or replace function public.payment_quote(purpose public.payment_purpose, ref text, asked integer)
returns table (amount integer, turf_id text, description text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.booking_shares;
  k public.bookings;
begin
  if purpose = 'booking' then
    return query
      select b.price, b.turf_id, 'Booking ' || lpad(b.hour::text, 2, '0') || ':00, ' || to_char(b.night, 'DD Mon')
      from public.bookings b
      where b.id = ref and b.cancelled_at is null and not b.paid and b.mode = 'whole' and public.can_see_booking(b.id);
  elsif purpose = 'membership' then
    return query
      select p.price, m.turf_id, p.name
      from public.memberships m join public.plans p on p.id = m.plan_id
      where m.id = ref and (m.profile_id = u or public.is_turf_staff(m.turf_id));
  elsif purpose = 'entry' then
    return query
      select tr.entry_fee, tr.turf_id, 'Entry: ' || tr.name
      from public.tournaments tr join public.tournament_teams tt on tt.tournament_id = tr.id
      where tr.id = split_part(ref, ':', 1) and tt.team_id = split_part(ref, ':', 2) and not tt.paid
        and public.is_team_captain(tt.team_id) and tr.entry_fee > 0;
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
  elsif purpose = 'share' then
    select * into x from public.booking_shares s where s.id = ref;
    if not found or x.profile_id is distinct from u then
      return;
    end if;
    select * into k from public.bookings b where b.id = x.booking_id;
    if x.status in ('paid', 'given_up') then
      raise exception 'You''ve paid for this seat already' using errcode = '22023';
    end if;
    if x.status <> 'pending' or x.pay_until <= now() then
      raise exception 'The time to pay for this seat ran out. Ask to join again' using errcode = '22023';
    end if;
    if k.hold_status not in ('pending', 'held', 'confirmed') then
      raise exception 'That game isn''t on any more' using errcode = '22023';
    end if;
    if public.slot_start(k.night, k.hour) <= now() or (k.hold_status = 'held' and k.pay_by <= now()) then
      raise exception 'That game ran out of time to fill' using errcode = '22023';
    end if;
    if not public.slot_has_room(k) then
      raise exception 'That game just filled up' using errcode = '23505';
    end if;
    -- LineUp holds the money until the slot is paid in full, so it isn't the turf's payment.
    return query
      select x.amount, null::text,
        coalesce('Seat for ' || x.guest_name || ': ', 'Your share: ') || t.name || ', ' || lpad(k.hour::text, 2, '0') || ':00, ' || to_char(k.night, 'DD Mon')
      from public.turfs t where t.id = k.turf_id;
  end if;
end $$;

-- What a settled payment pays for (as in part 6), plus a share.
create or replace function public.apply_payment(p public.payments) returns void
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
  elsif p.purpose = 'vend' then
    update public.shop_orders set status = 'paid' where id = p.ref_id and status = 'awaiting_payment';
    if not found and p.profile_id is not null then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
      values (p.profile_id, p.amount, 'topup', 'Late machine payment, kept as points', p.method::text, p.id);
    end if;
  elsif p.purpose = 'share' then
    perform public.take_share(p);
  end if;
end $$;

/* ---------- Old paths that meet a shared slot ---------- */

-- Cancel before kick-off (as in part 3). A shared slot the booker cancels
-- before it's confirmed is released, and every share goes back the way it came.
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
  if k.mode = 'shared' then
    if k.booked_by is distinct from u then
      raise exception 'Players paid LineUp for this slot. Decline the hold instead, and they''re refunded' using errcode = '22023';
    end if;
    if k.hold_status = 'confirmed' then
      raise exception 'It''s confirmed and paid in full, so it can''t be cancelled. Give up your seat instead' using errcode = '22023';
    end if;
    perform public.release_hold(b, 'cancelled');
    return;
  end if;
  update public.bookings set cancelled_at = now(), referee_id = null where id = b;
  if k.paid and k.booked_by is not null and k.paid_method is distinct from 'Cash' then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    values (k.booked_by, k.price, 'refund', 'Refund: ' || k.label || ' booking', 'Wallet');
  end if;
end $$;

-- The turf took the slot fee in person (as in part 3). Not for a shared slot: LineUp collects that.
create or replace function public.mark_booking_paid(b text, method public.pay_method default 'Cash') returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
begin
  select * into k from public.bookings where id = b and cancelled_at is null for update;
  if not found or not public.is_turf_staff(k.turf_id) then
    raise exception 'Only the turf''s staff mark bookings paid' using errcode = '42501';
  end if;
  if k.mode = 'shared' then
    raise exception 'The players pay LineUp for this slot, and LineUp pays you' using errcode = '22023';
  end if;
  if k.paid then
    return;
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, payer, description, paid_at)
  values (k.turf_id, k.booked_by, 'booking', k.id, k.price, method, 'cash', 'paid', k.label, 'Booking ' || k.hour || ':00', now());
  update public.bookings set paid = true, paid_method = method, paid_at = now() where id = b;
end $$;

-- Joining an open game (as in part 3). A shared slot's booker approves everyone.
create or replace function public.join_lobby(l text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.lobbies;
  joined int;
  b text;
begin
  select * into x from public.lobbies where id = l for update;
  if found and x.shared then
    raise exception 'Ask to join: the booker approves everyone' using errcode = '22023';
  end if;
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

create or replace function public.leave_lobby(l text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.lobbies;
begin
  select * into x from public.lobbies where id = l;
  if found and x.shared then
    perform public.leave_slot(x.booking_id);
    return;
  end if;
  if found and x.host_id = u then
    raise exception 'You''re hosting. Cancel the game instead' using errcode = '22023';
  end if;
  delete from public.lobby_players p using public.lobbies o
  where p.lobby_id = l and p.profile_id = u and o.id = l and o.status = 'open';
end $$;

create or replace function public.cancel_lobby(l text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.lobbies;
begin
  select * into x from public.lobbies where id = l;
  if found and x.shared then
    perform public.cancel_booking(x.booking_id);
    return;
  end if;
  update public.lobbies set status = 'cancelled' where id = l and host_id = public.me() and status = 'open';
  if not found then
    raise exception 'Only the host cancels an open game' using errcode = '42501';
  end if;
end $$;

create or replace function public.invite_to_lobby(l text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.lobbies x where x.id = l and x.shared) then
    perform public.invite_to_slot(l, p);
    return;
  end if;
  if not exists (select 1 from public.lobbies x where x.id = l and x.host_id = public.me() and x.status = 'open') then
    raise exception 'Only the host invites people' using errcode = '42501';
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = p and k.blocked_id = auth.uid()) then
    return;
  end if;
  insert into public.lobby_players (lobby_id, profile_id, invited) values (l, p, true) on conflict do nothing;
end $$;

-- The caller's bookings (as in part 10), now with how a shared slot is doing.
drop function public.visible_bookings(date);
create function public.visible_bookings(since date)
returns table (
  id text, turf_id text, night date, hour smallint, price integer, team_id text,
  booked_by uuid, label text, referee_id text, paid boolean, cancelled_at timestamptz,
  mode text, hold_status text, format public.pitch_format, min_players smallint, max_players smallint, share integer,
  held_at timestamptz, pay_by timestamptz, confirmed_at timestamptz, released_at timestamptz,
  release_reason text, release_note text, settled_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select k.id, k.turf_id, k.night, k.hour, k.price, k.team_id, k.booked_by, k.label, k.referee_id, k.paid, k.cancelled_at,
    k.mode, k.hold_status, k.format, k.min_players, k.max_players, k.share,
    k.held_at, k.pay_by, k.confirmed_at, k.released_at, k.release_reason, k.release_note, k.settled_at
  from public.bookings k
  where k.id in (select public.visible_booking_ids(since));
$$;

-- Shared listings for the deck and the slot screen: every open one between
-- two nights, plus any the caller has a seat or a request in (full, confirmed
-- or released too), with the slot's public state. Says nothing about who
-- paid: that's booking_shares, under its own policy.
create function public.slot_listings(since date, until date)
returns table (
  id text, turf_id text, night date, hour smallint, host_id uuid, format public.pitch_format, size smallint, needed smallint,
  level text, split_per_head integer, note text, wants public.position[], status text, booking_id text, hold_until timestamptz,
  created_at timestamptz, hold_status text, price integer, min_players smallint, max_players smallint, share integer,
  pay_by timestamptz, confirmed_at timestamptz, released_at timestamptz, release_reason text, release_note text, paid_seats integer
)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as uid),
  mine as (
    select s.booking_id from public.booking_shares s, me where s.profile_id = me.uid and s.created_at > now() - interval '30 days'
    union
    select q.booking_id from public.seat_requests q, me where q.profile_id = me.uid and q.created_at > now() - interval '30 days'
  )
  select l.id, l.turf_id, l.night, l.hour, l.host_id, l.format, l.size, l.needed, l.level, l.split_per_head, l.note, l.wants, l.status,
    l.booking_id, l.hold_until, l.created_at, k.hold_status, k.price, k.min_players, k.max_players, k.share, k.pay_by,
    k.confirmed_at, k.released_at, k.release_reason, k.release_note,
    (select count(*)::int from public.booking_shares s where s.booking_id = k.id and s.status in ('paid', 'given_up'))
  from public.lobbies l
  join public.bookings k on k.id = l.booking_id
  where l.shared
    and ((l.status = 'open' and l.night between since and until) or l.booking_id in (select m.booking_id from mine m))
    and (select uid from me) is not null
  order by l.night, l.hour;
$$;

/* ---------- Realtime and privileges ---------- */

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.booking_shares, public.seat_requests, public.refunds, public.payouts;
  end if;
end $$;

-- New functions are callable by everyone until revoked; nobody calls these unless granted below.
revoke execute on function
  public.is_booker(text), public.share_pay_window(), public.hold_pay_window(), public.fill_window(), public.ask_window(),
  public.min_players(public.pitch_format), public.next_working_day(date), public.turf_payable(text),
  public.slot_deadline(public.bookings), public.slot_has_room(public.bookings), public.blocked_from_slot(text, uuid), public.sync_slot(text),
  public.refund_payment(text, text, text), public.refund_share(text, text), public.release_hold(text, text, text),
  public.hold_slot(text, date, smallint, public.pitch_format, text, public.position[], text), public.take_share(public.payments),
  public.request_seat(text, text), public.withdraw_seat_request(text), public.open_seat(public.bookings, uuid, text),
  public.answer_seat_request(text, boolean), public.invite_to_slot(text, uuid), public.set_max_players(text, smallint),
  public.pay_for_friend(text, text), public.leave_slot(text), public.give_up_seat(text), public.decline_hold(text, text),
  public.release_shared_holds(), public.expire_seats(), public.settle_shared(text), public.settle_shared_slots(), public.refresh_payouts(),
  public.due_payouts(date), public.mark_payout_sent(text, text, text, text),
  public.claim_refunds(integer), public.refunds_to_check(integer), public.refund_sent(text, text), public.refund_done(text, text, text),
  public.refund_failed(text, text, boolean), public.mark_refund_done(text, text, text),
  public.payment_quote(public.payment_purpose, text, integer), public.apply_payment(public.payments),
  public.visible_bookings(date), public.slot_listings(date, date)
from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- Used inside policies.
grant execute on function public.is_booker(text) to authenticated;
grant execute on function
  public.hold_slot(text, date, smallint, public.pitch_format, text, public.position[], text),
  public.request_seat(text, text), public.withdraw_seat_request(text),
  public.answer_seat_request(text, boolean), public.invite_to_slot(text, uuid), public.set_max_players(text, smallint),
  public.pay_for_friend(text, text), public.leave_slot(text), public.give_up_seat(text), public.decline_hold(text, text),
  public.visible_bookings(date), public.slot_listings(date, date)
to authenticated;
-- Not granted: the refund, release, settlement and payout functions run only
-- inside the functions above, from the jobs, or from staff scripts on the server.
