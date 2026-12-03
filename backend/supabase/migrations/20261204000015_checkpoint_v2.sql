-- module: matchmaking
-- LineUp, part 15: checkpoint v2 — time lanes, threshold confirmation, upfront
-- pricing. Plan: docs/CHECKPOINT-REWRITE.md, phase 1.
--
-- Three lanes based on how far away kick-off is when the slot is held:
--   PLANNED     >48 h   checkpoint 24 h before kick-off
--   SHORT_NOTICE 6–48 h  checkpoint halfway, clamped to 23:00–08:00 curfew (Asia/Dhaka)
--   KICKOFF     <6 h    checkpoint 30 min after held
--
-- Confirmation: 10 or more paid = confirmed; 9 or fewer at checkpoint = released.
-- Pricing: everyone pays ceil(price / 10) upfront; at settlement the fair share
-- (ceil(price / actual_count)) is computed and the difference refunded as cash.

/* ---------- Fix: drop the old 9-arg register_turf left behind by migration 014 ---------- */
drop function if exists public.register_turf(text, text, text, integer, smallint[], double precision, double precision, public.pitch_format[], boolean);

/* ---------- Schema ---------- */

alter table public.bookings
  add column lane text check (lane in ('planned', 'short_notice', 'kickoff')),
  add column confirm_threshold smallint not null default 10 check (confirm_threshold between 2 and 22);

-- Add 'settlement' to the allowed refund reasons.
alter table public.booking_shares drop constraint booking_shares_refund_reason_check;
alter table public.booking_shares add constraint booking_shares_refund_reason_check
  check (refund_reason in ('deadline', 'declined', 'cancelled', 'left', 'replaced', 'filled', 'late', 'settlement'));
alter table public.refunds drop constraint refunds_reason_check;
alter table public.refunds add constraint refunds_reason_check
  check (reason in ('deadline', 'declined', 'cancelled', 'left', 'replaced', 'filled', 'late', 'settlement'));

-- Backfill existing shared bookings (all were >3 h, so they're 'planned' by old rules).
update public.bookings set lane = 'planned' where mode = 'shared' and lane is null;

-- Extend the shape check: a shared booking must have a lane.
alter table public.bookings drop constraint bookings_shared_shape;
alter table public.bookings add constraint bookings_shared_shape check (
  (mode = 'whole') = (hold_status is null)
  and (mode = 'whole' or (format is not null and share is not null and max_players >= min_players and lane is not null))
);

/* ---------- Lane and checkpoint computation ---------- */

-- The checkpoint time for a slot, given when it was held and when it kicks off.
-- Asia/Dhaka = UTC+6, no DST.
create function public.checkpoint_at(held timestamptz, kick timestamptz) returns timestamptz
language plpgsql immutable set search_path = '' as $$
declare
  gap interval := kick - held;
  halfway timestamptz;
  dhaka_hour int;
begin
  if gap > interval '48 hours' then
    -- PLANNED: 24 hours before kick-off.
    return kick - interval '24 hours';
  elsif gap > interval '6 hours' then
    -- SHORT NOTICE: halfway between held and kick-off, clamped to curfew.
    halfway := held + gap / 2;
    dhaka_hour := extract(hour from halfway at time zone 'Asia/Dhaka')::int;
    if dhaka_hour >= 23 or dhaka_hour < 8 then
      -- Clamp: if past 23:00, push to 08:00 next morning.
      -- If before 08:00, push to 08:00 same day.
      halfway := date_trunc('day', halfway at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'
                 + case when dhaka_hour >= 23 then interval '1 day 8 hours' else interval '8 hours' end;
    end if;
    return halfway;
  else
    -- KICK-OFF: 30 minutes after held.
    return held + interval '30 minutes';
  end if;
end $$;

-- Which lane a slot belongs to.
create function public.slot_lane(held timestamptz, kick timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case
    when kick - held > interval '48 hours' then 'planned'
    when kick - held > interval '6 hours' then 'short_notice'
    else 'kickoff'
  end;
$$;

/* ---------- Rewrite hold_slot ---------- */

-- Replace the fill_window (48 h flat) with per-lane checkpoint.
-- Pricing: ceil(price / 10) for everyone upfront.
create or replace function public.hold_slot(
  t text, n date, h smallint, format public.pitch_format default null,
  level text default 'Casual', wants public.position[] default '{}', note text default ''
) returns table (booking_id text, lobby_id text, share_id text, amount integer)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.turfs;
  f public.pitch_format;
  mn smallint;
  threshold smallint := 10;
  per integer;
  starts timestamptz := public.slot_start(n, h);
  ln text;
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
  if exists (select 1 from public.bookings k where k.booked_by = u and k.hold_status = 'pending' and k.cancelled_at is null) then
    raise exception 'Pay for the slot you''re holding first, or let it lapse (15 minutes)' using errcode = '22023';
  end if;
  if exists (select 1 from public.lobbies o where o.turf_id = t and o.night = n and o.hour = h and o.status = 'open' and o.host_id <> u) then
    raise exception 'Someone is filling an open game in that slot' using errcode = '23505';
  end if;

  mn := public.min_players(f);
  -- Upfront pricing: everyone pays ceil(price / threshold).
  per := ceil(x.price_per_hour::numeric / threshold)::int;
  -- Lane determined by time-to-kickoff at hold time.
  ln := public.slot_lane(now(), starts);
  begin
    insert into public.bookings (turf_id, night, hour, price, booked_by, label, mode, hold_status, format, min_players, max_players, share, lane, confirm_threshold)
    values (t, n, h, x.price_per_hour, u, left(coalesce((select p.name from public.profiles p where p.id = u), 'LineUp'), 50) || '''s game',
      'shared', 'pending', f, mn, mn, per, ln, threshold)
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

/* ---------- Rewrite take_share: confirmation = paid_count >= threshold ---------- */

create or replace function public.take_share(p public.payments) returns void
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
    or (k.hold_status = 'pending' and (x.profile_id is distinct from k.booked_by or x.guest_name is not null))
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
      perform public.refund_payment(p.id, x.id, why);
    end if;
    return;
  end if;

  update public.booking_shares set status = 'paid', paid_at = now(), payment_id = p.id where id = x.id;
  if k.hold_status = 'pending' then
    -- The checkpoint clock starts now, using the lane's formula.
    update public.bookings set
      hold_status = 'held', held_at = now(),
      pay_by = public.checkpoint_at(now(), public.slot_start(k.night, k.hour))
    where id = k.id
    returning * into k;
  end if;
  if x.profile_id is not null and x.guest_name is null then
    insert into public.lobby_players (lobby_id, profile_id, joined_at, invited)
    select l.id, x.profile_id, now(), false from public.lobbies l where l.booking_id = k.id and l.shared
    on conflict (lobby_id, profile_id) do update set joined_at = now(), invited = false;
    insert into public.booking_players (booking_id, profile_id, added_by) values (k.id, x.profile_id, k.booked_by) on conflict do nothing;
  end if;

  if k.hold_status = 'confirmed' then
    select s.id into g from public.booking_shares s where s.booking_id = k.id and s.status = 'given_up' order by s.paid_at, s.id limit 1;
    if g is not null then
      perform public.refund_share(g, 'replaced');
    end if;
  end if;

  select coalesce(sum(s.amount), 0)::int, count(*) filter (where s.status = 'paid')::int into total, paid_seats
  from public.booking_shares s where s.booking_id = k.id and s.status in ('paid', 'given_up');
  -- Confirmed when paid_count >= threshold (default 10).
  if k.hold_status = 'held' and paid_seats >= k.confirm_threshold then
    update public.bookings set hold_status = 'confirmed', confirmed_at = now(), paid = true, paid_at = now() where id = k.id;
    insert into public.payouts (turf_id, booking_id, amount, due_on, status)
    values (k.turf_id, k.id, k.price, public.next_working_day((now() at time zone 'Asia/Dhaka')::date),
      case when public.turf_payable(k.turf_id) then 'due' else 'held' end)
    on conflict (booking_id) do nothing;
  end if;
  if paid_seats >= k.max_players then
    update public.seat_requests r set status = 'filled', decided_at = coalesce(decided_at, now())
    where r.booking_id = k.id and (r.status = 'pending' or (r.status = 'approved' and exists (
      select 1 from public.booking_shares s where s.request_id = r.id and s.status = 'pending')));
    update public.booking_shares set status = 'lapsed' where booking_id = k.id and status = 'pending';
  end if;
  perform public.sync_slot(k.id);
end $$;

/* ---------- Rewrite settle_shared: refund overpayment as cash ---------- */

-- At kick-off, the fair share is ceil(price / paid_count). Everyone paid
-- ceil(price / 10) upfront, so each gets back (share - fair_share) as cash
-- (the way they paid), not as points. With 9 or fewer paid at the checkpoint
-- the slot is released (handled by release_shared_holds); 10+ proceeds here.
create or replace function public.settle_shared(b text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  players integer;
  total integer;
  fair_share integer;
  refund_each integer;
  s public.booking_shares;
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
    select 1 from public.booking_shares sh where sh.request_id = q.id and sh.status = 'paid')));

  select count(*)::int, coalesce(sum(s2.amount), 0)::int into players, total from public.booking_shares s2 where s2.booking_id = b and s2.status = 'paid';
  if players <= 0 then
    update public.bookings set settled_at = now() where id = b;
    return 0;
  end if;
  fair_share := ceil(k.price::numeric / players)::int;
  refund_each := greatest(k.share - fair_share, 0);
  if refund_each > 0 then
    -- Refund the overpayment as cash (not points) via the same gateway.
    for s in select s3.* from public.booking_shares s3 where s3.booking_id = b and s3.status = 'paid' and s3.payment_id is not null order by s3.paid_at, s3.id loop
      -- Create a partial refund by inserting directly into the refunds table.
      -- The original payment covers the full share; we refund only the excess.
      if refund_each > 0 then
        -- Record the rebate amount on the share for display.
        update public.booking_shares set rebate = refund_each where id = s.id;
        -- Refund the difference via the same channel as the original payment.
        declare
          p public.payments;
        begin
          select * into p from public.payments where id = s.payment_id;
          if found and p.status = 'paid' then
            if p.provider in ('wallet', 'cash') then
              -- Points/cash: straight back to the ledger.
              if s.profile_id is not null then
                insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
                values (s.profile_id, refund_each, 'refund',
                  'Settlement: ' || players || ' played at ' || (select t.name from public.turfs t where t.id = k.turf_id),
                  'Wallet', p.id);
              end if;
            else
              -- Gateway payment: queue a partial refund.
              insert into public.refunds (payment_id, share_id, profile_id, amount, reason, via)
              values (s.payment_id, s.id, s.profile_id, refund_each, 'settlement',
                case p.provider when 'sslcommerz' then 'sslcommerz' when 'bkash' then 'bkash' else 'manual' end)
              on conflict (payment_id) do nothing;
            end if;
          end if;
        end;
      end if;
    end loop;
  end if;
  update public.bookings set settled_at = now() where id = b;
  update public.lobbies set status = 'booked', needed = 0 where booking_id = b and shared;
  return refund_each * players;
end $$;

/* ---------- Rewrite slot_deadline: use checkpoint_at ---------- */

create or replace function public.slot_deadline(k public.bookings) returns timestamptz
language sql stable set search_path = '' as $$
  select case when k.hold_status = 'held' then k.pay_by else public.slot_start(k.night, k.hour) end;
$$;

/* ---------- Update visible_bookings to include lane and confirm_threshold ---------- */

drop function public.visible_bookings(date);
create function public.visible_bookings(since date)
returns table (
  id text, turf_id text, night date, hour smallint, price integer, team_id text,
  booked_by uuid, label text, referee_id text, paid boolean, cancelled_at timestamptz,
  mode text, hold_status text, format public.pitch_format, min_players smallint, max_players smallint, share integer,
  held_at timestamptz, pay_by timestamptz, confirmed_at timestamptz, released_at timestamptz,
  release_reason text, release_note text, settled_at timestamptz, lane text, confirm_threshold smallint
)
language sql stable security invoker set search_path = '' as $$
  select k.id, k.turf_id, k.night, k.hour, k.price, k.team_id, k.booked_by, k.label, k.referee_id, k.paid, k.cancelled_at,
    k.mode, k.hold_status, k.format, k.min_players, k.max_players, k.share,
    k.held_at, k.pay_by, k.confirmed_at, k.released_at, k.release_reason, k.release_note, k.settled_at,
    k.lane, k.confirm_threshold
  from public.bookings k
  where k.id in (select public.visible_booking_ids(since));
$$;

/* ---------- Update slot_listings to include lane and confirm_threshold ---------- */

drop function public.slot_listings(date, date);
create function public.slot_listings(since date, until date)
returns table (
  id text, turf_id text, night date, hour smallint, host_id uuid, format public.pitch_format, size smallint, needed smallint,
  level text, split_per_head integer, note text, wants public.position[], status text, booking_id text, hold_until timestamptz,
  created_at timestamptz, hold_status text, price integer, min_players smallint, max_players smallint, share integer,
  pay_by timestamptz, confirmed_at timestamptz, released_at timestamptz, release_reason text, release_note text, paid_seats integer,
  lane text, confirm_threshold smallint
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
    (select count(*)::int from public.booking_shares s where s.booking_id = k.id and s.status in ('paid', 'given_up')),
    k.lane, k.confirm_threshold
  from public.lobbies l
  join public.bookings k on k.id = l.booking_id
  where l.shared
    and ((l.status = 'open' and l.night between since and until) or l.booking_id in (select m.booking_id from mine m))
    and (select uid from me) is not null
  order by l.night, l.hour;
$$;

/* ---------- Revoke / grant new functions ---------- */

revoke execute on function public.checkpoint_at(timestamptz, timestamptz), public.slot_lane(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.visible_bookings(date), public.slot_listings(date, date) from public, anon;
grant execute on all functions in schema public to service_role;
grant execute on function public.visible_bookings(date), public.slot_listings(date, date) to authenticated;
