-- LineUp, part 11: scheduled jobs (module: jobs).
--
-- A scheduler (pg_cron + pg_net, Vercel Cron or anything that can send an
-- HTTPS request) calls POST /api/jobs/<name> with CRON_SECRET every few
-- minutes. The server does the work through the functions below, then
-- records the run here, so "when did refunds last run, and did it work?"
-- has an answer.
--
--   tick       QRs nobody paid go back on sale at every machine, not only
--              at the ones still polling; results nobody disputed count.
--   refunds    a paid drink that never dropped (the machine went offline,
--              or its report never reached us) goes back as points.
--   reconcile  checkout payments whose confirmation never reached us are
--              asked about again (in the server: it calls the gateways).

/* ---------- Last runs ---------- */

create table public.jobs (
  name text primary key check (name ~ '^[a-z][a-z-]{1,29}$'),
  last_started_at timestamptz,
  last_finished_at timestamptz,
  -- The last run that worked, so a job failing for hours shows as such.
  last_ok_at timestamptz,
  -- Null when the last run worked.
  last_error text check (char_length(last_error) <= 500),
  -- What the last run did: { "expiredVends": 2, ... }.
  last_result jsonb,
  runs integer not null default 0,
  failures integer not null default 0
);
-- Only the server reads or writes it (no policies; service_role bypasses RLS).
alter table public.jobs enable row level security;
revoke all on public.jobs from public, anon, authenticated;
grant all on public.jobs to service_role;

create function public.record_job(job text, started timestamptz, result jsonb, error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.jobs as j (name, last_started_at, last_finished_at, last_ok_at, last_error, last_result, runs, failures)
  values (job, started, now(), case when error is null then now() end, left(error, 500), result, 1, case when error is null then 0 else 1 end)
  on conflict (name) do update set
    last_started_at = excluded.last_started_at,
    last_finished_at = excluded.last_finished_at,
    last_ok_at = coalesce(excluded.last_ok_at, j.last_ok_at),
    last_error = excluded.last_error,
    -- A failed run keeps the last good result beside its error.
    last_result = coalesce(excluded.last_result, j.last_result),
    runs = j.runs + 1,
    failures = j.failures + excluded.failures;
end $$;

/* ---------- Open vend orders, found without reading them all ---------- */

-- Orders still waiting on a payment or a drop are few; the rest are history.
create index shop_orders_open on public.shop_orders (created_at)
  where machine_id is not null and status in ('awaiting_payment', 'paid', 'dispensing');
-- When reconcile last asked the gateway about a pending payment. Each run
-- takes the ones asked about longest ago, so a pile of abandoned checkouts
-- can't keep it from reaching the newer ones.
alter table public.payments add column checked_at timestamptz;
create index payments_pending on public.payments (checked_at nulls first, created_at) where status = 'pending';

/* ---------- tick: QRs nobody paid, at every machine ---------- */

-- expire_vends(m) runs whenever a machine polls or someone buys from it. A
-- machine that went offline with a QR on its screen never polls again, so
-- its drink would stay held. This frees them all. Returns how many.
create function public.expire_all_vends() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  x record;
  n integer := 0;
begin
  for x in
    select id, machine_id from public.shop_orders
    where machine_id is not null and status = 'awaiting_payment' and created_at < now() - public.vend_window()
    order by created_at
  loop
    -- The same lock start_vend takes: never while someone's at that screen.
    perform pg_advisory_xact_lock(hashtextextended(x.machine_id, 43));
    if exists (select 1 from public.shop_orders where id = x.id and status = 'awaiting_payment') then
      perform public.release_vend(x.id, 'cancelled');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

/* ---------- refunds: paid, never dropped ---------- */

-- When the job gave the money back, so a drop reported afterwards can be
-- squared (machine_report below).
alter table public.shop_orders add column auto_refunded_at timestamptz;

-- How long a paid drink may wait for its machine before the buyer gets the
-- money back. The machine drops a paid order on its next poll, or at once
-- over Bluetooth, so half an hour means it isn't coming.
create function public.vend_refund_after() returns interval language sql immutable as $$ select interval '30 minutes' $$;

-- Paid (or started dropping) but no word from the machine since: give the
-- money back as points and take the order off the machine's list. Returns
-- how many. The turf still sees each one, and its stock, in the shop.
create function public.refund_stuck_vends(after interval default public.vend_refund_after()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  x record;
  n integer := 0;
begin
  for x in
    select o.id from public.shop_orders o
    left join public.payments p on p.id = o.payment_id
    where o.machine_id is not null and o.status in ('paid', 'dispensing')
      and coalesce(p.paid_at, o.created_at) < now() - after
    order by o.created_at
  loop
    -- release_vend re-reads the order under a row lock: a drop reported in
    -- the meantime wins, and nothing is refunded twice.
    if exists (select 1 from public.shop_orders where id = x.id and status in ('paid', 'dispensing')) then
      perform public.release_vend(x.id, 'failed');
      update public.shop_orders set auto_refunded_at = now() where id = x.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- What the machine did with an order (as in part 6), plus one case: the
-- money went back (refund_stuck_vends) and then the machine, back online,
-- says it dropped the drink after all. The buyer has their drink, so the
-- refund is taken back, once.
create or replace function public.machine_report(m text, o text, event text, note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  x public.shop_orders;
begin
  if event = 'fault' then
    update public.vending_machines set fault = left(coalesce(note, 'Needs a look'), 60) where id = m;
  elsif event = 'ok' then
    update public.vending_machines set fault = null where id = m;
  end if;
  if o is null then
    return null;
  end if;
  select * into x from public.shop_orders where id = o and machine_id = m for update;
  if not found then
    raise exception 'That order isn''t for this machine' using errcode = 'P0002';
  end if;
  if event = 'vending' and x.status = 'paid' then
    update public.shop_orders set status = 'dispensing' where id = o;
    return 'dispensing';
  elsif event = 'dispensed' and x.status in ('paid', 'dispensing') then
    update public.shop_orders set status = 'dispensed', dispensed_at = now() where id = o;
    return 'dispensed';
  elsif event = 'dispensed' and x.status = 'failed' and x.auto_refunded_at is not null then
    update public.shop_orders set status = 'dispensed', dispensed_at = now(), auto_refunded_at = null where id = o;
    if x.profile_id is not null then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
      values (x.profile_id, -x.total, 'shop', 'The machine dropped your drink after all', 'Wallet', x.payment_id);
    end if;
    return 'dispensed';
  elsif event in ('failed', 'fault') and x.status in ('paid', 'dispensing') then
    perform public.release_vend(o, 'failed');
    return 'failed';
  end if;
  -- Retries of something already recorded are fine.
  return x.status;
end $$;

/* ---------- Privileges ---------- */

revoke execute on function
  public.record_job(text, timestamptz, jsonb, text), public.expire_all_vends(),
  public.vend_refund_after(), public.refund_stuck_vends(interval), public.machine_report(text, text, text, text)
from public, anon, authenticated;
grant execute on function
  public.record_job(text, timestamptz, jsonb, text), public.expire_all_vends(),
  public.vend_refund_after(), public.refund_stuck_vends(interval), public.machine_report(text, text, text, text),
  public.confirm_overdue_results()
to service_role;
