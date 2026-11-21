-- Money, done properly.
--
-- Owners keep 100% of every game played on their turf. LineUp's only fee
-- (until owner subscriptions in v3) is ৳50 a player when a team cancels a
-- booked game 48 hours or more ahead. Cancelling later refunds nothing: what
-- each player paid becomes credit at that turf for 30 days. Either way the
-- team gets 30 days of priority there: a day's head start on each newly
-- opened night. Single players' money is never refunded.
--
-- Also here: a refund queue the server works through, LineUp's own fee
-- ledger, owner payouts, admins, and a record of every scheduled job.

/* ---------- Turf settings ---------- */

alter table public.turfs
  add column cancel_hours smallint not null default 48 check (cancel_hours between 0 and 168),
  add column cancel_fee integer not null default 50 check (cancel_fee between 0 and 1000);
grant select (cancel_hours, cancel_fee) on public.turfs to anon, authenticated;

/* ---------- Admins ---------- */

-- LineUp's own staff. Kept apart from profiles.role, which players can edit.
create table public.admins (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.profile_id = auth.uid());
$$;

create function public.assert_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only LineUp staff can do that' using errcode = '42501';
  end if;
end $$;

/* ---------- LineUp's fees ---------- */

-- LineUp's income, kept apart from turf money so the bank trail is clean.
create table public.fees (
  id text primary key default gen_random_uuid()::text,
  kind text not null check (kind in ('cancellation')),
  amount integer not null check (amount > 0),
  booking_id text references public.bookings (id) on delete set null,
  profile_id uuid references public.profiles (id) on delete set null,
  payment_id text references public.payments (id) on delete set null,
  created_at timestamptz not null default now()
);
create index fees_created on public.fees (created_at desc);
alter table public.fees enable row level security;
create policy "You see fees you paid" on public.fees for select to authenticated using (profile_id = (select auth.uid()) or public.is_admin());

/* ---------- Refunds ---------- */

alter table public.payments add column refunded integer not null default 0 check (refunded >= 0);

-- One refund per payment, worked through by the server. EPS hasn't published
-- a refund API yet, so until it's wired in a refund waits as 'manual' for
-- LineUp staff to send from the EPS merchant panel and mark sent.
create table public.refunds (
  id text primary key default gen_random_uuid()::text,
  payment_id text not null unique references public.payments (id) on delete restrict,
  amount integer not null check (amount > 0),
  reason text not null check (char_length(reason) between 1 and 200),
  status text not null default 'queued' check (status in ('queued', 'sending', 'manual', 'sent', 'failed')),
  attempts smallint not null default 0,
  claimed_at timestamptz,
  provider_ref text,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index refunds_open on public.refunds (status, created_at) where status <> 'sent';
alter table public.refunds enable row level security;
create policy "You see refunds of your payments" on public.refunds for select to authenticated
  using (public.is_admin() or exists (select 1 from public.payments p where p.id = payment_id and p.profile_id = (select auth.uid())));

-- Owes back part or all of a payment. The first amount asked for stands.
create function public.queue_refund(pay text, amt integer, why text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if amt is null or amt <= 0 then
    return;
  end if;
  insert into public.refunds (payment_id, amount, reason)
  select p.id, least(amt, p.amount - p.refunded), why from public.payments p
  where p.id = pay and p.status = 'paid' and p.provider = 'eps' and p.amount - p.refunded > 0
  on conflict (payment_id) do nothing;
  update public.payments set refund_due = true where id = pay and status = 'paid' and provider = 'eps' and not refund_due;
end $$;

-- Anything that marks a payment refund_due (a game that fell through, a drink
-- paid too late) queues the whole of it, unless a refund is already queued.
create function public.refund_due_queues() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.refund_due and not old.refund_due and new.status = 'paid' and new.provider = 'eps' and new.amount > new.refunded then
    insert into public.refunds (payment_id, amount, reason) values (new.id, new.amount - new.refunded, 'Owed back')
    on conflict (payment_id) do nothing;
  end if;
  return new;
end $$;
create trigger payments_refund_due after update of refund_due on public.payments
  for each row execute function public.refund_due_queues();

-- Payments flagged before this migration.
insert into public.refunds (payment_id, amount, reason)
select id, amount - refunded, 'Owed back' from public.payments
where refund_due and status = 'paid' and provider = 'eps' and amount > refunded
on conflict (payment_id) do nothing;

-- The server takes a batch of refunds to send. One that's been 'sending' for
-- ten minutes is taken again: the server died mid-way.
create function public.claim_refunds(n integer default 20)
returns table (refund_id text, payment_id text, amount integer, merchant_txn_id text, provider_txn_id text, paid_amount integer, method public.pay_method)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  with picked as (
    select r.id from public.refunds r
    where r.status = 'queued' or (r.status = 'sending' and r.claimed_at < now() - interval '10 minutes')
    order by r.created_at
    limit greatest(n, 1)
    for update skip locked
  ), upd as (
    update public.refunds r set status = 'sending', attempts = r.attempts + 1, claimed_at = now()
    from picked where r.id = picked.id
    returning r.id, r.payment_id, r.amount
  )
  select upd.id, upd.payment_id, upd.amount, p.merchant_txn_id, p.provider_txn_id, p.amount, p.method
  from upd join public.payments p on p.id = upd.payment_id;
end $$;

-- What happened when the server tried: 'sent', 'manual' (no refund API: staff
-- send it by hand) or 'error' (tried again later, five times at most).
create function public.refund_result(r text, outcome text, ref text default null, err text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  x public.refunds;
begin
  select * into x from public.refunds where id = r for update;
  if not found then
    raise exception 'Unknown refund' using errcode = 'P0002';
  end if;
  if x.status = 'sent' then
    return 'sent';
  end if;
  if outcome = 'sent' then
    update public.refunds set status = 'sent', sent_at = now(), provider_ref = ref, last_error = null where id = r;
    update public.payments set refunded = refunded + x.amount where id = x.payment_id;
    update public.payments set status = 'refunded', refund_due = false where id = x.payment_id and refunded >= amount;
    update public.payments set refund_due = false where id = x.payment_id;
    return 'sent';
  elsif outcome = 'manual' then
    update public.refunds set status = 'manual', last_error = err where id = r;
    return 'manual';
  elsif outcome = 'error' then
    update public.refunds set status = case when x.attempts >= 5 then 'failed' else 'queued' end, last_error = err where id = r;
    return case when x.attempts >= 5 then 'failed' else 'queued' end;
  end if;
  raise exception 'Say sent, manual or error' using errcode = '22023';
end $$;

-- LineUp staff, after sending a refund from the EPS merchant panel.
create function public.mark_refund_sent(r text, ref text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_admin();
  if coalesce(trim(ref), '') = '' then
    raise exception 'Add the EPS refund reference' using errcode = '22023';
  end if;
  return public.refund_result(r, 'sent', trim(ref), null);
end $$;

/* ---------- Credit, by turf ---------- */

-- Reschedule credit is spendable only at one turf, while that turf's pass lasts.
alter table public.credits add column turf_id text references public.turfs (id) on delete cascade;
alter table public.credits drop constraint credits_kind_check;
alter table public.credits add constraint credits_kind_check
  check (kind in ('welcome', 'referral', 'kickoff', 'spent', 'returned', 'revoked', 'reschedule', 'expired'));
create index credits_turf on public.credits (profile_id, turf_id) where turf_id is not null;

-- 30 days after a team cancels a booked game: priority at that turf, and any
-- reschedule credit is spendable there. One row per player per game.
create table public.reschedule_passes (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  booking_id text not null references public.bookings (id) on delete cascade,
  turf_id text not null references public.turfs (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, booking_id)
);
create index passes_turf on public.reschedule_passes (profile_id, turf_id, expires_at);
alter table public.reschedule_passes enable row level security;
create policy "You see your passes" on public.reschedule_passes for select to authenticated using (profile_id = (select auth.uid()));

create function public.has_pass(u uuid, t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reschedule_passes r where r.profile_id = u and r.turf_id = t and r.expires_at > now());
$$;

-- Credit you can spend anywhere.
create or replace function public.credit_balance(u uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(c.amount), 0)::integer from public.credits c where c.profile_id = u and c.turf_id is null;
$$;

-- Credit you can spend at this turf only, while your pass there lasts.
create function public.turf_credit(u uuid, t text) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.has_pass(u, t)
    then greatest(coalesce((select sum(c.amount) from public.credits c where c.profile_id = u and c.turf_id = t), 0), 0)::integer
    else 0 end;
$$;

-- Reschedule credit whose pass ran out goes to the turf (paid out with its bookings).
create function public.expire_reschedule_credit() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select c.profile_id, c.turf_id, sum(c.amount)::integer bal
    from public.credits c where c.turf_id is not null
    group by c.profile_id, c.turf_id
    having sum(c.amount) > 0 and not public.has_pass(c.profile_id, c.turf_id)
  loop
    insert into public.credits (profile_id, amount, kind, title, turf_id)
    values (r.profile_id, -r.bal, 'expired', 'Reschedule credit ran out', r.turf_id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Takes `total` off your credit for a share: turf credit first, then the rest.
create function public.spend_credit(u uuid, b text, t text, total integer, pay text, title text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  from_turf integer := least(public.turf_credit(u, t), total);
begin
  if from_turf > 0 then
    insert into public.credits (profile_id, amount, kind, title, booking_id, payment_id, turf_id) values (u, -from_turf, 'spent', title, b, pay, t);
  end if;
  if total - from_turf > 0 then
    insert into public.credits (profile_id, amount, kind, title, booking_id, payment_id) values (u, -(total - from_turf), 'spent', title, b, pay);
  end if;
end $$;

-- Gives back the credit a player spent on a game, to the place it came from,
-- less `keep` (taken from credit you can spend anywhere first).
create function public.return_spent(b text, who uuid, why text, keep integer default 0, pay text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  take integer;
begin
  for r in
    select c.turf_id, -sum(c.amount)::integer amt from public.credits c
    where c.booking_id = b and c.profile_id = who and c.kind = 'spent' and (pay is null or c.payment_id = pay)
    group by c.turf_id having sum(c.amount) < 0
    order by (c.turf_id is null) desc
  loop
    take := least(greatest(keep, 0), r.amt);
    keep := keep - take;
    if r.amt - take > 0 then
      insert into public.credits (profile_id, amount, kind, title, booking_id, turf_id) values (who, r.amt - take, 'returned', why, b, r.turf_id);
    end if;
  end loop;
end $$;

/* ---------- Shares, with turf credit ---------- */

create or replace function public.share_quote(b text)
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
  c := least(public.turf_credit(u, k.turf_id) + greatest(public.credit_balance(u), 0), k.share);
  return query select k.share - c, c, k.turf_id,
    (select x.name from public.turfs x where x.id = k.turf_id) || ', ' || to_char(k.night, 'DD Mon') || ' ' || lpad(k.hour::text, 2, '0') || ':00 share';
end $$;

create or replace function public.pay_share_with_credit(b text) returns void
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
  perform public.spend_credit(u, b, q.turf_id, q.credit, null, q.description);
  perform public.share_paid(b, u, null::public.payments, q.credit);
end $$;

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
      perform public.spend_credit(u, ref, sq.turf_id, sq.credit, pid, q.description);
    end if;
  end if;
  return query select pid, txn, q.amount, q.description;
end $$;

-- As before, plus: a second payment for a share already paid (two taps, two
-- tabs) is refunded, and credit comes back to where it was spent.
create or replace function public.share_paid(b text, who uuid, pay public.payments, used integer) returns void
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
      perform public.queue_refund(pay.id, pay.amount, 'The game was already settled');
      perform public.return_spent(b, who, 'Back: the game was already settled', 0, pay.id);
    end if;
    return;
  end if;
  first := not exists (select 1 from public.booking_players p where p.booking_id = b and p.paid_at is not null);
  update public.booking_players set paid_at = now(), payment_id = pay.id, credit = used, pay_by = null
  where booking_id = b and profile_id = who and paid_at is null;
  if not found then
    -- Already paid, or no longer in the game.
    if pay.id is not null then
      perform public.queue_refund(pay.id, pay.amount, 'Paid twice for one share');
      perform public.return_spent(b, who, 'Back: you had already paid', 0, pay.id);
    end if;
    return;
  end if;
  -- The host paying means it's on: hold the slot until three hours before kick-off.
  if first and who = k.booked_by then
    update public.bookings set hold_until = greatest(now() + interval '30 minutes', public.slot_start(k.night, k.hour) - interval '3 hours') where id = b;
  end if;
  select count(*) into paid_count from public.booking_players p where p.booking_id = b and p.paid_at is not null;
  if paid_count >= 2 * k.per_side then
    update public.bookings set status = 'confirmed', paid = true, paid_method = coalesce(pay.method, 'Bank'), paid_at = now(), hold_until = null where id = b;
    insert into public.credits (profile_id, amount, kind, title, booking_id)
    select tm.captain_id, count(*) * public.kickoff_credit(), 'kickoff', 'Kickoff: ' || count(*) || ' solo players joined ' || tm.name, b
    from public.booking_players p join public.teams tm on tm.id = case p.side when 'A' then k.team_id else k.team_b end
    where p.booking_id = b and p.via = 'solo' and k.kind = 'kickoff'
    group by tm.captain_id, tm.name;
  end if;
end $$;

-- A game that falls through (didn't fill, or the turf cancelled): everyone gets
-- everything back, money through the gateway and credit to where it was spent.
create or replace function public.drop_booking(b text, why text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  update public.bookings set status = 'cancelled', cancelled_at = now(), referee_id = null, hold_until = null where id = b;
  update public.payments set refund_due = true where purpose in ('share', 'booking') and ref_id = b and status = 'paid' and provider = 'eps';
  for p in select x.profile_id from public.booking_players x where x.booking_id = b and x.paid_at is not null loop
    perform public.return_spent(b, p.profile_id, 'Back from a cancelled game: ' || why);
  end loop;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
end $$;

/* ---------- Cancelling ---------- */

-- What cancelling would mean for each player who has paid, right now.
create function public.cancel_terms(b text)
returns table (profile_id uuid, outcome text, cash_back integer, credit_back integer, fee integer, turf_credit integer)
language plpgsql stable security definer set search_path = '' as $$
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
  early := now() <= public.slot_start(k.night, k.hour) - make_interval(hours => x.cancel_hours);
  -- Whose team is cancelling: the host's side, or a Kickoff's other captain's.
  hit := case when k.booked_by = u then 'A' when k.kind = 'kickoff' and k.team_b is not null and public.is_team_captain(k.team_b) then 'B' end;
  for r in
    select p.profile_id pid, p.side, p.via, p.credit used, coalesce(pay.amount - pay.refunded, 0) cash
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

-- The host (or, in a Kickoff, either captain) cancels before kick-off, or the
-- turf does. Returns 'full', 'refund' or 'credit': what the cancelling team got.
drop function public.cancel_booking(text);
create function public.cancel_booking(b text) returns text
language plpgsql security definer set search_path = '' as $$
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
  if public.slot_start(k.night, k.hour) < now() then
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
  update public.bookings set status = 'cancelled', cancelled_at = now(), referee_id = null, hold_until = null where id = b;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
  return mine;
end $$;

/* ---------- Booking window and priority ---------- */

-- Nights open a week ahead. The newest night opens a day early to anyone
-- holding a reschedule pass at that turf.
create function public.night_open_to(u uuid, t text, n date) returns boolean
language sql stable security definer set search_path = '' as $$
  select n <= public.night_of() + 6 or (n = public.night_of() + 7 and public.has_pass(u, t));
$$;

create or replace function public.hold_slot(t text, n date, h smallint, minutes smallint, per_side smallint, kind text, team text default null)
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

-- Your passes and the credit on them, for the Book screen.
create function public.my_passes()
returns table (turf_id text, expires_at timestamptz, credit integer, early_night date)
language sql stable security definer set search_path = '' as $$
  select r.turf_id, max(r.expires_at), public.turf_credit(auth.uid(), r.turf_id), public.night_of() + 7
  from public.reschedule_passes r
  where r.profile_id = auth.uid() and r.expires_at > now()
  group by r.turf_id;
$$;

/* ---------- Owner payouts ---------- */

create table public.payout_batches (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete restrict,
  period_from date not null,
  period_to date not null,
  amount integer not null default 0,
  status text not null default 'draft' check (status in ('draft', 'approved', 'sent')),
  bank_ref text,
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  sent_at timestamptz,
  check (period_to >= period_from)
);
create index payout_batches_turf on public.payout_batches (turf_id, period_from desc);

-- Each line is paid once, ever: unique across batches.
create table public.payout_lines (
  id text primary key default gen_random_uuid()::text,
  batch_id text not null references public.payout_batches (id) on delete cascade,
  kind text not null check (kind in ('booking', 'expired_credit', 'payment', 'refund')),
  ref_id text not null,
  amount integer not null,
  note text not null,
  unique (kind, ref_id)
);
create index payout_lines_batch on public.payout_lines (batch_id);

alter table public.payout_batches enable row level security;
alter table public.payout_lines enable row level security;
create policy "Staff see their payouts" on public.payout_batches for select to authenticated using (public.is_turf_staff(turf_id) or public.is_admin());
create policy "Staff see their payout lines" on public.payout_lines for select to authenticated
  using (exists (select 1 from public.payout_batches x where x.id = batch_id and (public.is_turf_staff(x.turf_id) or public.is_admin())));

-- Everything owed to a turf for a period that hasn't been paid yet: the full
-- value of every game played (cash and credit alike: LineUp funds credit),
-- reschedule credit that ran out, and money paid in the app for memberships,
-- drinks and the desk, less what was refunded. Fees stay with LineUp.
create function public.build_payout(t text, from_night date, to_night date) returns text
language plpgsql security definer set search_path = '' as $$
declare
  bt text;
  total integer;
begin
  perform public.assert_admin();
  if to_night < from_night then
    raise exception 'The period ends before it starts' using errcode = '22023';
  end if;
  insert into public.payout_batches (turf_id, period_from, period_to) values (t, from_night, to_night) returning id into bt;

  insert into public.payout_lines (batch_id, kind, ref_id, amount, note)
  select bt, 'booking', k.id, k.share * (select count(*) from public.booking_players p where p.booking_id = k.id and p.paid_at is not null)::integer,
    initcap(k.kind) || ' ' || to_char(k.night, 'DD Mon') || ' ' || lpad(k.hour::text, 2, '0') || ':00'
  from public.bookings k
  where k.turf_id = t and k.kind in ('squad', 'kickoff') and k.status = 'confirmed' and k.cancelled_at is null
    and k.night between from_night and to_night and public.slot_start(k.night, k.hour) < now()
  on conflict (kind, ref_id) do nothing;

  insert into public.payout_lines (batch_id, kind, ref_id, amount, note)
  select bt, 'expired_credit', c.id, -c.amount, 'Unused reschedule credit'
  from public.credits c
  where c.turf_id = t and c.kind = 'expired' and public.night_of(c.created_at) between from_night and to_night
  on conflict (kind, ref_id) do nothing;

  insert into public.payout_lines (batch_id, kind, ref_id, amount, note)
  select bt, 'payment', p.id, p.amount, p.description
  from public.payments p
  where p.turf_id = t and p.provider = 'eps' and p.status in ('paid', 'refunded')
    and p.purpose::text in ('membership', 'vend', 'desk', 'booking', 'entry')
    and public.night_of(p.paid_at) between from_night and to_night
  on conflict (kind, ref_id) do nothing;

  insert into public.payout_lines (batch_id, kind, ref_id, amount, note)
  select bt, 'refund', r.id, -r.amount, 'Refund: ' || p.description
  from public.refunds r join public.payments p on p.id = r.payment_id
  where p.turf_id = t and r.status = 'sent' and p.purpose::text in ('membership', 'vend', 'desk', 'booking', 'entry')
    and public.night_of(r.sent_at) <= to_night
    -- A refund is taken off only once its payment has been paid out.
    and exists (select 1 from public.payout_lines l where l.kind = 'payment' and l.ref_id = p.id)
  on conflict (kind, ref_id) do nothing;

  select coalesce(sum(l.amount), 0)::integer into total from public.payout_lines l where l.batch_id = bt;
  if not exists (select 1 from public.payout_lines l where l.batch_id = bt) then
    delete from public.payout_batches where id = bt;
    raise exception 'Nothing is owed to that turf for those nights' using errcode = 'P0002';
  end if;
  update public.payout_batches set amount = total where id = bt;
  return bt;
end $$;

create function public.approve_payout(bt text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_admin();
  update public.payout_batches set status = 'approved', approved_at = now() where id = bt and status = 'draft';
  if not found then
    raise exception 'Only a draft payout can be approved' using errcode = '22023';
  end if;
end $$;

create function public.mark_payout_sent(bt text, ref text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_admin();
  if coalesce(trim(ref), '') = '' then
    raise exception 'Add the bank transfer reference' using errcode = '22023';
  end if;
  update public.payout_batches set status = 'sent', sent_at = now(), bank_ref = trim(ref) where id = bt and status = 'approved';
  if not found then
    raise exception 'Approve the payout before marking it sent' using errcode = '22023';
  end if;
end $$;

-- A draft that's wrong: throw it away, and its lines can be paid in another.
create function public.discard_payout(bt text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_admin();
  delete from public.payout_batches where id = bt and status = 'draft';
  if not found then
    raise exception 'Only a draft payout can be discarded' using errcode = '22023';
  end if;
end $$;

/* ---------- Scheduled jobs ---------- */

create table public.job_runs (
  id bigint generated always as identity primary key,
  name text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  detail text
);
create index job_runs_name on public.job_runs (name, started_at desc);
alter table public.job_runs enable row level security;
create policy "Admins see job runs" on public.job_runs for select to authenticated using (public.is_admin());

-- The server's own jobs (refunds, payment checks) record themselves here too.
create function public.record_job(job text, success boolean, info text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.job_runs (name, finished_at, ok, detail) values (job, now(), success, left(info, 2000));
  delete from public.job_runs where started_at < now() - interval '14 days';
$$;

-- Every database job, each on its own so one failing doesn't stop the rest.
-- pg_cron runs them where it's available; the server's /api/jobs/tick route
-- runs them too, so they never depend on one scheduler.
create function public.run_jobs() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  out jsonb := '{}';
  j text;
  n integer;
begin
  foreach j in array array['expire_holds', 'match_solos', 'confirm_overdue_results', 'expire_reschedule_credit'] loop
    begin
      execute format('select public.%I()', j) into n;
      perform public.record_job(j, true, coalesce(n, 0)::text);
      out := out || jsonb_build_object(j, n);
    exception when others then
      perform public.record_job(j, false, sqlerrm);
      out := out || jsonb_build_object(j, sqlerrm);
    end;
  end loop;
  return out;
end $$;

-- What staff should look at: money stuck or owed, and jobs that stopped.
create function public.money_health()
returns table (check_name text, count integer, amount integer, ok boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_admin();
  return query select 'Payments pending over an hour', count(*)::integer, coalesce(sum(p.amount), 0)::integer, count(*) = 0
    from public.payments p where p.status = 'pending' and p.provider = 'eps' and p.created_at < now() - interval '1 hour';
  return query select 'Refunds to send by hand', count(*)::integer, coalesce(sum(r.amount), 0)::integer, count(*) = 0
    from public.refunds r where r.status = 'manual';
  return query select 'Refunds that failed', count(*)::integer, coalesce(sum(r.amount), 0)::integer, count(*) = 0
    from public.refunds r where r.status = 'failed';
  return query select 'Players with negative credit', count(*)::integer, coalesce(sum(x.bal), 0)::integer, count(*) = 0
    from (select c.profile_id, sum(c.amount)::integer bal from public.credits c group by c.profile_id, c.turf_id having sum(c.amount) < 0) x;
  return query select 'Jobs not run in 10 minutes', count(*)::integer, 0, count(*) = 0
    from unnest(array['expire_holds', 'match_solos']) j(name)
    where not exists (select 1 from public.job_runs r where r.name = j.name and r.ok and r.started_at > now() - interval '10 minutes');
end $$;

/* ---------- Privileges ---------- */

revoke execute on function public.is_admin(), public.assert_admin(), public.queue_refund(text, integer, text), public.refund_due_queues(),
  public.claim_refunds(integer), public.refund_result(text, text, text, text), public.mark_refund_sent(text, text),
  public.has_pass(uuid, text), public.turf_credit(uuid, text), public.expire_reschedule_credit(),
  public.spend_credit(uuid, text, text, integer, text, text), public.return_spent(text, uuid, text, integer, text),
  public.cancel_terms(text), public.cancel_booking(text), public.night_open_to(uuid, text, date), public.my_passes(),
  public.build_payout(text, date, date), public.approve_payout(text), public.mark_payout_sent(text, text), public.discard_payout(text),
  public.record_job(text, boolean, text), public.run_jobs(), public.money_health() from public, anon, authenticated;

grant execute on function public.is_admin(), public.cancel_terms(text), public.cancel_booking(text), public.my_passes(),
  public.mark_refund_sent(text, text), public.build_payout(text, date, date), public.approve_payout(text),
  public.mark_payout_sent(text, text), public.discard_payout(text), public.money_health() to authenticated;
grant execute on all functions in schema public to service_role;

grant select on public.fees, public.refunds, public.reschedule_passes, public.payout_batches, public.payout_lines, public.job_runs to authenticated;
grant all on public.admins, public.fees, public.refunds, public.reschedule_passes, public.payout_batches, public.payout_lines, public.job_runs to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('lineup-expire-credit', '17 * * * *', 'select public.expire_reschedule_credit()');
  end if;
end $$;
