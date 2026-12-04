-- module: matchmaking
-- LineUp, part 18: penalties — no-shows and owner late cancels.
-- Plan: docs/CHECKPOINT-REWRITE.md, phase 3.
--
-- No-show: a player who paid and hadn't checked in when check-in closes
-- (kick-off + 75 minutes) gets no settlement refund, and their reliability
-- (games turned up ÷ games paid) drops. So the refund now waits for check-in:
-- settle_shared parks it in pending_refund, check-in pays it, and
-- detect_no_shows splits what's left 75% squad points / 25% LineUp.
--
-- Owner late cancel: declining a confirmed game gives every paid seat bonus
-- points (a tenth of the share) and drops the turf in search for two weeks.

/* ---------- Schema ---------- */

alter table public.booking_shares
  add column pending_refund integer not null default 0 check (pending_refund >= 0),
  add column no_show boolean; -- null until check-in closes
alter table public.bookings add column no_shows_at timestamptz;
alter table public.profiles add column reliability smallint not null default 100 check (reliability between 0 and 100);
alter table public.turfs add column demoted_until timestamptz;

alter table public.lineup_revenue drop constraint lineup_revenue_kind_check;
alter table public.lineup_revenue add constraint lineup_revenue_kind_check
  check (kind in ('substitute', 'late_join', 'no_show'));

alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check
  check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund', 'shop', 'share', 'sub_split', 'bonus'));

-- Readable like the rest of a card and a turf; only the server writes them.
grant select (reliability) on public.profiles to anon, authenticated;
grant select (demoted_until) on public.turfs to anon, authenticated;

/* ---------- Paying a settlement refund ---------- */

-- Sends amt of a paid share back the way it was paid.
create function public.pay_share_refund(s text, amt integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.booking_shares;
  p public.payments;
begin
  select * into x from public.booking_shares where id = s;
  select * into p from public.payments where id = x.payment_id;
  if amt <= 0 or not found or p.status <> 'paid' then
    return;
  end if;
  if p.provider in ('wallet', 'cash') then
    if x.profile_id is not null then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
      select x.profile_id, amt, 'refund',
        'Settlement: ' || (select count(*) from public.booking_shares o where o.booking_id = k.id and o.status = 'paid' and not o.late_join)
          || ' played at ' || t.name,
        'Wallet', p.id
      from public.bookings k join public.turfs t on t.id = k.turf_id where k.id = x.booking_id;
    end if;
  else
    insert into public.refunds (payment_id, share_id, profile_id, amount, reason, via)
    values (p.id, x.id, x.profile_id, amt, 'settlement',
      case p.provider when 'sslcommerz' then 'sslcommerz' when 'bkash' then 'bkash' else 'manual' end)
    on conflict (payment_id) do nothing;
  end if;
end $$;

/* ---------- settle_shared: the refund waits for check-in ---------- */

create or replace function public.settle_shared(b text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  players integer;
  fair_share integer;
  refund_each integer;
  squad_pts integer;
  lineup_cut integer;
  s public.booking_shares;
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

  select count(*)::int into players from public.booking_shares s2 where s2.booking_id = b and s2.status = 'paid';
  if players <= 0 then
    update public.bookings set settled_at = now() where id = b;
    return 0;
  end if;
  fair_share := ceil(k.price::numeric / players)::int;
  refund_each := greatest(k.share - fair_share, 0);

  -- The first confirm_threshold to pay get the overpayment back; the rest
  -- are substitutes whose surplus goes 75% squad points / 25% LineUp.
  for s in
    select s3.* from public.booking_shares s3
    where s3.booking_id = b and s3.status = 'paid'
    order by s3.paid_at, s3.id
  loop
    seat_num := seat_num + 1;
    if seat_num <= k.confirm_threshold then
      if refund_each > 0 then
        if s.guest_name is null and s.profile_id is not null then
          -- Paid out when they check in (below, or check_in/mark_arrived later).
          update public.booking_shares set rebate = refund_each, pending_refund = refund_each where id = s.id;
        else
          -- A guest can't check in: whoever paid for them gets it now.
          update public.booking_shares set rebate = refund_each where id = s.id;
          perform public.pay_share_refund(s.id, refund_each);
        end if;
      end if;
    elsif refund_each > 0 then
      squad_pts := floor(refund_each * 3.0 / 4)::int;
      lineup_cut := refund_each - squad_pts;
      update public.booking_shares set rebate = 0, pending_sub_points = squad_pts where id = s.id;
      if lineup_cut > 0 then
        insert into public.lineup_revenue (booking_id, share_id, amount, kind)
        values (b, s.id, lineup_cut, 'substitute');
      end if;
    end if;
  end loop;

  update public.bookings set settled_at = now() where id = b;
  -- Check-in opens before kick-off: whoever is already here gets theirs now.
  perform public.release_sub_points(b, bp.profile_id)
  from public.booking_players bp
  where bp.booking_id = b and bp.checked_in_at is not null;
  update public.lobbies set status = 'booked', needed = 0 where booking_id = b and shared;
  return refund_each * least(players, k.confirm_threshold);
end $$;

/* ---------- Check-in pays the waiting refund, then releases sub points ---------- */

-- Called on check-in (check_in, mark_arrived, settle_shared, take_share).
create or replace function public.release_sub_points(b text, sub_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  mine public.booking_shares;
  sub_share public.booking_shares;
  pts integer;
  recipients integer;
  per_player integer;
  leftover integer;
begin
  select * into k from public.bookings where id = b;
  if not found or k.settled_at is null then return 0; end if;

  -- Their own settlement refund, if it was waiting on them.
  select * into mine from public.booking_shares
  where booking_id = b and profile_id = sub_id and guest_name is null and status = 'paid' and pending_refund > 0
  for update;
  if found then
    update public.booking_shares set pending_refund = 0 where id = mine.id;
    perform public.pay_share_refund(mine.id, mine.pending_refund);
  end if;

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

/* ---------- No-shows: when check-in closes ---------- */

-- For each settled game whose check-in has closed (kick-off + 75 minutes,
-- as in check_in): every paid player who didn't check in is a no-show. Their
-- waiting refund goes 75% to the players who turned up as points, 25% to
-- LineUp; their substitute points nobody released go to LineUp. Then the
-- reliability of everyone judged is recounted. Returns games judged.
create function public.detect_no_shows() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  forfeit integer;
  stranded integer;
  showed integer;
  squad integer;
  per_player integer;
  leftover integer;
  n integer := 0;
begin
  for k in
    select * from public.bookings
    where settled_at is not null and no_shows_at is null
      and public.slot_start(night, hour) + interval '75 minutes' <= now()
    order by night, hour
    for update
  loop
    update public.booking_shares s set no_show = not exists (
      select 1 from public.booking_players bp
      where bp.booking_id = k.id and bp.profile_id = s.profile_id and bp.checked_in_at is not null)
    where s.booking_id = k.id and s.status = 'paid' and s.guest_name is null and s.profile_id is not null;

    select coalesce(sum(pending_refund), 0)::int, coalesce(sum(pending_sub_points), 0)::int into forfeit, stranded
    from public.booking_shares where booking_id = k.id and no_show;
    update public.booking_shares set rebate = case when pending_refund > 0 then 0 else rebate end, pending_refund = 0, pending_sub_points = 0
    where booking_id = k.id and no_show and (pending_refund > 0 or pending_sub_points > 0);

    select count(*)::int into showed from public.booking_shares where booking_id = k.id and no_show = false;
    squad := case when showed > 0 then floor(forfeit * 3.0 / 4)::int else 0 end;
    if forfeit + stranded - squad > 0 then
      insert into public.lineup_revenue (booking_id, amount, kind) values (k.id, forfeit + stranded - squad, 'no_show');
    end if;
    if squad > 0 then
      per_player := squad / showed;
      leftover := squad % showed;
      with ordered as (
        select s.profile_id, row_number() over (order by s.paid_at, s.id) as rn
        from public.booking_shares s where s.booking_id = k.id and s.no_show = false
      )
      insert into public.wallet_ledger (profile_id, amount, kind, title, method)
      select o.profile_id, per_player + case when o.rn <= leftover then 1 else 0 end, 'sub_split',
        'A no-show''s share at ' || (select t.name from public.turfs t where t.id = k.turf_id), 'LineUp'
      from ordered o
      where per_player > 0 or o.rn <= leftover;
    end if;

    update public.profiles p set reliability = r.pct
    from (
      select s.profile_id, round(100.0 * count(*) filter (where not s.no_show) / count(*))::smallint as pct
      from public.booking_shares s
      where s.no_show is not null and s.profile_id in (
        select s2.profile_id from public.booking_shares s2 where s2.booking_id = k.id and s2.no_show is not null)
      group by s.profile_id
    ) r
    where p.id = r.profile_id;

    update public.bookings set no_shows_at = now() where id = k.id;
    n := n + 1;
  end loop;
  return n;
end $$;

/* ---------- decline_hold: a late cancel costs the turf ---------- */

create or replace function public.decline_hold(b text, reason text) returns void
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
  -- Confirmed = past the checkpoint (or filled before it): players counted on it.
  if k.hold_status = 'confirmed' then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select s.profile_id, ceil(k.share / 10.0)::int, 'bonus', 'Bonus points: ' || t.name || ' cancelled your game', 'LineUp'
    from public.booking_shares s join public.turfs t on t.id = k.turf_id
    where s.booking_id = b and s.status in ('paid', 'given_up') and s.profile_id is not null;
    update public.turfs set demoted_until = greatest(coalesce(demoted_until, now()), now()) + interval '14 days'
    where id = k.turf_id;
  end if;
  perform public.release_hold(b, 'declined', why);
end $$;

/* ---------- Grants ---------- */

revoke execute on function public.pay_share_refund(text, integer), public.detect_no_shows() from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
