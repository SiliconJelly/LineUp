-- module: matchmaking
-- LineUp, part 16: settlement v2 — substitute split, late joiner half-price,
-- QR check-in gates substitute points.
-- Plan: docs/CHECKPOINT-REWRITE.md, phase 2.
--
-- Substitute = any player above the confirm_threshold (10). Their surplus
-- (share - fair_share) is split: 75% as squad points (pending check-in),
-- 25% to LineUp. Non-substitutes still get the surplus as a cash refund
-- (Phase 1 behavior).
--
-- Late joiner = joins 15+ minutes after kick-off, pays half the fair share.
-- The entire late-join payment goes 75/25 (the turf is already paid).
--
-- QR check-in gates: substitute points are stored as pending_sub_points and
-- released to the squad only when the substitute checks in.

/* ---------- Schema ---------- */

alter table public.booking_shares
  add column late_join boolean not null default false,
  add column pending_sub_points integer not null default 0 check (pending_sub_points >= 0);

-- LineUp's 25% cut from substitutes and late joiners.
create table public.lineup_revenue (
  id text primary key default gen_random_uuid()::text,
  booking_id text not null references public.bookings (id) on delete cascade,
  share_id text references public.booking_shares (id) on delete set null,
  amount integer not null check (amount > 0),
  kind text not null check (kind in ('substitute', 'late_join')),
  created_at timestamptz not null default now()
);
create index lineup_revenue_booking on public.lineup_revenue (booking_id);
create index lineup_revenue_share on public.lineup_revenue (share_id);
-- Server only: no policies, so players and owners see nothing.
alter table public.lineup_revenue enable row level security;

-- wallet_ledger: add 'sub_split' for squad points from a substitute's check-in.
alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check
  check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund', 'shop', 'share', 'sub_split'));

grant all on public.lineup_revenue to service_role;

/* ---------- Rewrite settle_shared: substitute 75/25 split ---------- */

create or replace function public.settle_shared(b text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  players integer;
  total integer;
  fair_share integer;
  refund_each integer;
  sub_surplus integer;
  squad_pts integer;
  lineup_cut integer;
  s public.booking_shares;
  p public.payments;
  seat_num integer := 0;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.hold_status <> 'confirmed' or k.settled_at is not null or public.slot_start(k.night, k.hour) > now() then
    return 0;
  end if;
  update public.booking_shares set status = 'paid' where booking_id = b and status = 'given_up';
  update public.booking_shares set status = 'lapsed' where booking_id = b and status = 'pending';
  update public.seat_requests q set status = 'expired', decided_at = coalesce(q.decided_at, now())
  where q.booking_id = b and (q.status = 'pending' or (q.status = 'approved' and not exists (
    select 1 from public.booking_shares sh where sh.request_id = q.id and sh.status = 'paid')));

  select count(*)::int, coalesce(sum(s2.amount), 0)::int into players, total
  from public.booking_shares s2 where s2.booking_id = b and s2.status = 'paid';
  if players <= 0 then
    update public.bookings set settled_at = now() where id = b;
    return 0;
  end if;
  fair_share := ceil(k.price::numeric / players)::int;
  refund_each := greatest(k.share - fair_share, 0);

  -- Walk every paid share in order: the first confirm_threshold are non-subs,
  -- the rest are substitutes whose surplus goes 75% squad points / 25% LineUp.
  for s in
    select s3.* from public.booking_shares s3
    where s3.booking_id = b and s3.status = 'paid'
    order by s3.paid_at, s3.id
  loop
    seat_num := seat_num + 1;
    if seat_num <= k.confirm_threshold then
      -- Non-substitute: cash refund of the overpayment (Phase 1 behavior).
      if refund_each > 0 then
        update public.booking_shares set rebate = refund_each where id = s.id;
        select p2.* into p from public.payments p2 where p2.id = s.payment_id;
        if found and p.status = 'paid' then
          if p.provider in ('wallet', 'cash') then
            if s.profile_id is not null then
              insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
              values (s.profile_id, refund_each, 'refund',
                'Settlement: ' || players || ' played at ' || (select t.name from public.turfs t where t.id = k.turf_id),
                'Wallet', p.id);
            end if;
          else
            insert into public.refunds (payment_id, share_id, profile_id, amount, reason, via)
            values (s.payment_id, s.id, s.profile_id, refund_each, 'settlement',
              case p.provider when 'sslcommerz' then 'sslcommerz' when 'bkash' then 'bkash' else 'manual' end)
            on conflict (payment_id) do nothing;
          end if;
        end if;
      end if;
    else
      -- Substitute: surplus goes 75% squad points (pending check-in) / 25% LineUp.
      sub_surplus := refund_each;
      if sub_surplus > 0 then
        squad_pts := floor(sub_surplus * 3.0 / 4)::int;
        lineup_cut := sub_surplus - squad_pts;
        update public.booking_shares set rebate = 0, pending_sub_points = squad_pts where id = s.id;
        if lineup_cut > 0 then
          insert into public.lineup_revenue (booking_id, share_id, amount, kind)
          values (b, s.id, lineup_cut, 'substitute');
        end if;
      end if;
    end if;
  end loop;

  update public.bookings set settled_at = now() where id = b;
  -- Check-in opens before kick-off: subs already here get their points released now.
  perform public.release_sub_points(b, bp.profile_id)
  from public.booking_players bp
  where bp.booking_id = b and bp.checked_in_at is not null;
  update public.lobbies set status = 'booked', needed = 0 where booking_id = b and shared;
  return refund_each * least(players, k.confirm_threshold);
end $$;

/* ---------- Release substitute points on check-in ---------- */

-- Called when a substitute checks in. Distributes their pending squad points
-- to all other paid players in the slot. No-op if no pending points.
create function public.release_sub_points(b text, sub_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  sub_share public.booking_shares;
  pts integer;
  recipients integer;
  per_player integer;
  leftover integer;
begin
  select * into k from public.bookings where id = b;
  if not found or k.settled_at is null then return 0; end if;

  -- Find the sub's paid share with pending points.
  select * into sub_share from public.booking_shares
  where booking_id = b and profile_id = sub_id and guest_name is null and status = 'paid' and pending_sub_points > 0
  order by paid_at desc limit 1
  for update;
  if not found then return 0; end if;

  pts := sub_share.pending_sub_points;
  select count(*)::int into recipients
  from public.booking_shares s
  where s.booking_id = b and s.status = 'paid' and s.id <> sub_share.id and s.profile_id is not null and s.guest_name is null;
  if recipients <= 0 then return 0; end if;

  per_player := pts / recipients;
  leftover := pts % recipients;

  -- Distribute points, earliest payers get leftover.
  with ordered as (
    select s.id, s.profile_id, row_number() over (order by s.paid_at, s.id) as rn
    from public.booking_shares s
    where s.booking_id = b and s.status = 'paid' and s.id <> sub_share.id and s.profile_id is not null and s.guest_name is null
  )
  insert into public.wallet_ledger (profile_id, amount, kind, title, method)
  select o.profile_id, per_player + case when o.rn <= leftover then 1 else 0 end, 'sub_split',
    'Substitute joined at ' || (select t.name from public.turfs t where t.id = k.turf_id), 'LineUp'
  from ordered o
  where per_player > 0 or o.rn <= leftover;

  update public.booking_shares set pending_sub_points = 0 where id = sub_share.id;
  return pts;
end $$;

/* ---------- Modify check_in: release sub points ---------- */

create or replace function public.check_in(b text, lat double precision, lng double precision) returns void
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
  perform public.release_sub_points(b, u);
end $$;

/* ---------- Modify mark_arrived: release sub points ---------- */

create or replace function public.mark_arrived(b text, p uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.add_booking_player(b, p);
  update public.booking_players set checked_in_at = coalesce(checked_in_at, now()) where booking_id = b and profile_id = p;
  -- Release substitute points if this player has any pending.
  perform public.release_sub_points(b, p);
end $$;

/* ---------- Late joiner: half price after 15 minutes of play ---------- */

-- The booker opens a late-join seat for someone after kick-off + 15 min.
-- The share is half the fair share; the entire amount goes 75/25.
create function public.open_late_seat(b text, p uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k public.bookings;
  paid_count integer;
  fair integer;
  half integer;
  s text;
begin
  select * into k from public.bookings where id = b for update;
  if not found or k.mode <> 'shared' then
    raise exception 'That game isn''t split' using errcode = 'P0002';
  end if;
  if k.booked_by is distinct from u then
    raise exception 'Only the booker opens late seats' using errcode = '42501';
  end if;
  if k.hold_status <> 'confirmed' or k.settled_at is null then
    raise exception 'The game hasn''t started yet. Invite them normally' using errcode = '22023';
  end if;
  if public.slot_start(k.night, k.hour) + interval '15 minutes' > now() then
    raise exception 'Late joins open 15 minutes after kick-off' using errcode = '22023';
  end if;
  if p = u then
    raise exception 'You''re already in' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_shares s2 where s2.booking_id = b and s2.profile_id = p and s2.guest_name is null and s2.status in ('paid', 'given_up')) then
    raise exception 'They''re already in this game' using errcode = '22023';
  end if;
  if public.blocked_from_slot(b, p) then
    return null;
  end if;
  select count(*)::int into paid_count from public.booking_shares s2 where s2.booking_id = b and s2.status = 'paid';
  if paid_count >= k.max_players then
    raise exception 'The game is full' using errcode = '23505';
  end if;
  -- Half the fair share at the time of late join.
  fair := ceil(k.price::numeric / greatest(paid_count, 1))::int;
  half := ceil(fair::numeric / 2)::int;
  insert into public.booking_shares (booking_id, profile_id, amount, pay_until, late_join)
  values (b, p, half, now() + public.share_pay_window(), true)
  returning id into s;
  return s;
end $$;

/* ---------- Modify take_share: handle late-join payments ---------- */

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
  squad_pts integer;
  lineup_cut integer;
begin
  select * into x from public.booking_shares where id = p.ref_id;
  if not found then
    perform public.refund_payment(p.id, null, 'late');
    return;
  end if;
  select * into k from public.bookings where id = x.booking_id for update;
  select * into x from public.booking_shares where id = p.ref_id for update;

  -- Late-join path: the slot is already settled, different rules.
  if x.late_join then
    if x.status <> 'pending' then
      perform public.refund_payment(p.id, null, 'late');
      return;
    end if;
    if k.hold_status <> 'confirmed' or k.settled_at is null then
      perform public.refund_payment(p.id, x.id, 'late');
      update public.booking_shares set status = 'lapsed', payment_id = p.id, refund_reason = 'late' where id = x.id;
      return;
    end if;
    -- Take the seat.
    update public.booking_shares set status = 'paid', paid_at = now(), payment_id = p.id where id = x.id;
    if x.profile_id is not null then
      insert into public.booking_players (booking_id, profile_id, added_by) values (k.id, x.profile_id, k.booked_by) on conflict do nothing;
      insert into public.lobby_players (lobby_id, profile_id, joined_at, invited)
      select l.id, x.profile_id, now(), false from public.lobbies l where l.booking_id = k.id and l.shared
      on conflict (lobby_id, profile_id) do update set joined_at = now(), invited = false;
    end if;
    -- Entire late-join payment goes 75% squad points (pending check-in) / 25% LineUp.
    squad_pts := floor(x.amount * 3.0 / 4)::int;
    lineup_cut := x.amount - squad_pts;
    update public.booking_shares set pending_sub_points = squad_pts where id = x.id;
    if lineup_cut > 0 then
      insert into public.lineup_revenue (booking_id, share_id, amount, kind)
      values (k.id, x.id, lineup_cut, 'late_join');
    end if;
    -- Already marked here before paying: release now.
    if exists (select 1 from public.booking_players bp where bp.booking_id = k.id and bp.profile_id = x.profile_id and bp.checked_in_at is not null) then
      perform public.release_sub_points(k.id, x.profile_id);
    end if;
    return;
  end if;

  -- Normal (pre-game) path: unchanged from Phase 1.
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

/* ---------- Modify payment_quote: late-join shares ---------- */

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
    -- Late-join shares can be paid on a settled slot.
    if x.late_join then
      if k.hold_status <> 'confirmed' or k.settled_at is null then
        raise exception 'That game isn''t on any more' using errcode = '22023';
      end if;
    else
      if k.hold_status not in ('pending', 'held', 'confirmed') then
        raise exception 'That game isn''t on any more' using errcode = '22023';
      end if;
      if public.slot_start(k.night, k.hour) <= now() or (k.hold_status = 'held' and k.pay_by <= now()) then
        raise exception 'That game ran out of time to fill' using errcode = '22023';
      end if;
      if not public.slot_has_room(k) then
        raise exception 'That game just filled up' using errcode = '23505';
      end if;
    end if;
    return query
      select x.amount, null::text,
        case when x.late_join then 'Half price: ' else coalesce('Seat for ' || x.guest_name || ': ', 'Your share: ') end
        || t.name || ', ' || lpad(k.hour::text, 2, '0') || ':00, ' || to_char(k.night, 'DD Mon')
      from public.turfs t where t.id = k.turf_id;
  end if;
end $$;

/* ---------- Revoke / grant new functions ---------- */

revoke execute on function public.release_sub_points(text, uuid), public.open_late_seat(text, uuid) from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
grant execute on function public.open_late_seat(text, uuid) to authenticated;
