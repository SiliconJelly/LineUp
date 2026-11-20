-- LineUp, part 6: vending machines at the turf, paid straight from a wallet app.
--
-- A drinks machine is an ESP32-S3 with a screen, a coil motor per slot and a
-- drop sensor (firmware/lineup-vend). A player picks a drink in LineUp; the
-- server prices it, opens a pending payment, and gives the machine a dynamic
-- Bangla QR for that exact amount with the payment's reference inside. The
-- player pays it from bKash, Nagad, Rocket or any bank app by scanning the
-- machine's screen. When the payment settles, the machine gets a vend ticket
-- signed with its own key, drops the drink and reports back.
--
-- The phone can carry the QR and the ticket over Bluetooth, so a machine with
-- no internet still sells. Points work too, and skip the wallet app entirely.

alter type public.payment_purpose add value if not exists 'vend';

/* ---------- Machines ---------- */

create table public.vending_machines (
  -- Printed on the machine, in its NFC tag and in its Bluetooth name.
  id text primary key check (id ~ '^vm-[a-z0-9-]{2,24}$'),
  -- Empty until a turf pairs it with the code on its screen.
  turf_id text references public.turfs (id) on delete set null,
  name text not null default 'Drinks machine' check (char_length(name) between 2 and 30),
  model text not null default 'LineUp V1, ESP32-S3',
  firmware text check (char_length(firmware) <= 20),
  -- The machine says it's broken (jammed motor, door open). Offline is worked
  -- out from last_seen_at, since a machine that's off can't say so.
  fault text check (char_length(fault) <= 60),
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index vending_machines_turf on public.vending_machines (turf_id);
alter table public.vending_machines enable row level security;
create policy "Anyone sees a turf's machines" on public.vending_machines for select to anon, authenticated using (turf_id is not null);
create policy "Staff rename their machines" on public.vending_machines for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));
grant select on public.vending_machines to anon, authenticated;
grant update (name) on public.vending_machines to authenticated;
grant all on public.vending_machines to service_role;

-- Each machine's signing key, and the one-time code it shows until a turf
-- pairs it. Only the server reads these: they never reach a phone.
create table public.machine_keys (
  machine_id text primary key references public.vending_machines (id) on delete cascade,
  secret text not null check (char_length(secret) >= 32),
  pairing_code text check (pairing_code ~ '^[0-9]{6}$')
);
alter table public.machine_keys enable row level security;
revoke all on public.machine_keys from public, anon, authenticated;
grant all on public.machine_keys to service_role;

/* ---------- What's in each machine ---------- */

alter table public.turf_items add column machine_id text references public.vending_machines (id) on delete set null;
grant insert (machine_id) on public.turf_items to authenticated;
grant update (machine_id) on public.turf_items to authenticated;
alter table public.turf_items drop constraint turf_items_art_check;
alter table public.turf_items add constraint turf_items_art_check
  check (art in ('boot', 'shirt', 'ball', 'gloves', 'bib', 'can', 'bottle', 'cone', 'redbull'));
alter table public.turf_items drop constraint turf_items_tone_check;
alter table public.turf_items add constraint turf_items_tone_check
  check (tone in ('volt', 'carbon', 'violet', 'ocean', 'teal', 'coral', 'berry', 'turf', 'ember', 'sun'));

-- A drink can only sit in a machine at its own turf.
create function public.item_machine_same_turf() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.machine_id is not null and not exists (
    select 1 from public.vending_machines m where m.id = new.machine_id and m.turf_id = new.turf_id
  ) then
    raise exception 'That machine isn''t at this turf' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger turf_items_machine before insert or update of machine_id, turf_id on public.turf_items
  for each row execute function public.item_machine_same_turf();

/* ---------- Vend orders ---------- */

alter table public.shop_orders
  add column machine_id text references public.vending_machines (id) on delete set null,
  add column payment_id text references public.payments (id) on delete set null,
  add column paid_with text not null default 'points' check (paid_with in ('points', 'wallet')),
  add column dispensed_at timestamptz;
alter table public.shop_orders drop constraint shop_orders_status_check;
alter table public.shop_orders add constraint shop_orders_status_check check (status in (
  -- Vending: waiting for the wallet app, paid, dropping, done, or not.
  'awaiting_payment', 'paid', 'dispensing', 'dispensed', 'failed', 'cancelled',
  -- Desk rentals.
  'collected', 'returned', 'refunded'
));
create index shop_orders_machine on public.shop_orders (machine_id, status, created_at);

-- How long a QR stays on the machine's screen before it gives up.
create function public.vend_window() returns interval language sql immutable as $$ select interval '3 minutes' $$;

-- Ends a vend that won't happen. Unpaid: the drink goes back on sale. Paid but
-- the machine couldn't drop it: the buyer gets their money back as points.
create function public.release_vend(o text, next text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.shop_orders;
begin
  select * into x from public.shop_orders where id = o for update;
  if not found or x.status not in ('awaiting_payment', 'paid', 'dispensing') then
    return;
  end if;
  update public.shop_orders set status = next where id = o;
  if x.status = 'awaiting_payment' then
    -- The payment stays pending: if the wallet app pays it late anyway,
    -- apply_payment keeps the money as points.
    update public.turf_items set stock = stock + 1 where id = x.lines -> 0 ->> 'item_id';
  elsif x.profile_id is not null then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method, payment_id)
    values (x.profile_id, x.total, 'refund', 'The machine couldn''t drop your drink', 'Wallet', x.payment_id);
  end if;
end $$;

-- QRs nobody paid in time.
create function public.expire_vends(m text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o text;
begin
  for o in select id from public.shop_orders
    where machine_id = m and status = 'awaiting_payment' and created_at < now() - public.vend_window()
  loop
    perform public.release_vend(o, 'cancelled');
  end loop;
end $$;

-- Buy one drink from a machine. With LineUp points it's paid on the spot. With
-- a wallet app it waits: the machine shows a Bangla QR for this order and the
-- drink is held for you for three minutes.
create function public.start_vend(m text, item text, method public.pay_method default 'bKash')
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
  balance integer;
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
  if method in ('Cash', 'Card') then
    raise exception 'Pay with bKash, Nagad, Rocket, a bank app or points' using errcode = '22023';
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

  if method = 'LineUp wallet' then
    perform pg_advisory_xact_lock(hashtextextended(u::text, 42));
    select coalesce(sum(w.amount), 0) into balance from public.wallet_ledger w where w.profile_id = u;
    if balance < it.price then
      raise exception 'You need % more points', it.price - balance using errcode = '22023';
    end if;
    insert into public.shop_orders (turf_id, profile_id, lines, total, status, code, machine_id, paid_with)
    values (t.id, u, jsonb_build_array(jsonb_build_object('item_id', it.id, 'qty', 1)), it.price, 'paid', c, m, 'points')
    returning id into o;
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    values (u, -it.price, 'shop', t.name || ': ' || it.name, 'Wallet');
    return query select o, null::text, null::text, it.price, it.slot, c, 'paid'::text;
    return;
  end if;

  insert into public.shop_orders (turf_id, profile_id, lines, total, status, code, machine_id, paid_with)
  values (t.id, u, jsonb_build_array(jsonb_build_object('item_id', it.id, 'qty', 1)), it.price, 'awaiting_payment', c, m, 'wallet')
  returning id into o;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (t.id, u, 'vend', o, it.price, method, 'eps', 'pending', txn,
    coalesce((select name from public.profiles where id = u), 'LineUp player'), t.name || ': ' || it.name)
  returning id into pid;
  update public.shop_orders set payment_id = pid where id = o;
  return query select o, pid, txn, it.price, it.slot, c, 'awaiting_payment'::text;
end $$;

-- Changed your mind before paying.
create function public.cancel_vend(o text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.shop_orders where id = o and profile_id = public.me() and status = 'awaiting_payment') then
    raise exception 'That order can''t be cancelled' using errcode = '42501';
  end if;
  perform public.release_vend(o, 'cancelled');
end $$;

-- Money landed: unlock the drink. Paid after the QR ran out or was cancelled?
-- Nobody loses: it's kept as points.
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
  end if;
end $$;

-- The wallet or bank says the payment failed: the drink goes back on sale.
create function public.vend_payment_failed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.purpose = 'vend' and new.status = 'failed' and old.status = 'pending' then
    perform public.release_vend(new.ref_id, 'failed');
  end if;
  return new;
end $$;
create trigger payments_vend_failed after update of status on public.payments
  for each row execute function public.vend_payment_failed();

/* ---------- The machine's side (server only) ---------- */

-- The machine checks in every couple of seconds: what should it do now?
-- A paid order comes first (drop it), then an unpaid one (show its QR).
create function public.machine_next(m text, fw text default null)
returns table (cmd text, order_id text, slot text, amount integer, txn text, label text, code text, turf_name text)
language plpgsql security definer set search_path = '' as $$
begin
  update public.vending_machines set last_seen_at = now(), firmware = coalesce(fw, firmware) where id = m;
  if not found then
    raise exception 'Unknown machine' using errcode = 'P0002';
  end if;
  perform public.expire_vends(m);
  return query
    select 'vend'::text, o.id, i.slot, o.total, null::text, i.name, o.code, t.name
    from public.shop_orders o
    join public.turf_items i on i.id = o.lines -> 0 ->> 'item_id'
    join public.turfs t on t.id = o.turf_id
    where o.machine_id = m and o.status in ('paid', 'dispensing')
    order by o.created_at limit 1;
  if found then
    return;
  end if;
  return query
    select 'show'::text, o.id, i.slot, o.total, p.merchant_txn_id, i.name, o.code, t.name
    from public.shop_orders o
    join public.payments p on p.id = o.payment_id
    join public.turf_items i on i.id = o.lines -> 0 ->> 'item_id'
    join public.turfs t on t.id = o.turf_id
    where o.machine_id = m and o.status = 'awaiting_payment'
    order by o.created_at desc limit 1;
  if found then
    return;
  end if;
  return query select 'idle'::text, null::text, null::text, null::integer, null::text, null::text, null::text, null::text;
end $$;

-- What the machine did with an order: started the motor, dropped it, or couldn't.
create function public.machine_report(m text, o text, event text, note text default null) returns text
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
  elsif event in ('failed', 'fault') and x.status in ('paid', 'dispensing') then
    perform public.release_vend(o, 'failed');
    return 'failed';
  end if;
  -- Retries of something already recorded are fine.
  return x.status;
end $$;

/* ---------- Pairing ---------- */

-- A turf pairs a new machine with the six digits on its screen.
create function public.claim_machine(m text, pairing text, t text, label text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  vm public.vending_machines;
begin
  if not public.is_turf_staff(t) then
    raise exception 'Only the turf adds machines' using errcode = '42501';
  end if;
  select * into vm from public.vending_machines where id = lower(trim(m)) for update;
  if not found or not exists (select 1 from public.machine_keys k where k.machine_id = vm.id and k.pairing_code = pairing) then
    raise exception 'That machine id and code don''t match. Check the machine''s screen' using errcode = '22023';
  end if;
  if vm.turf_id is not null and vm.turf_id <> t then
    raise exception 'That machine belongs to another turf' using errcode = '42501';
  end if;
  update public.vending_machines set turf_id = t, name = coalesce(nullif(trim(label), ''), name) where id = vm.id;
  update public.machine_keys set pairing_code = null where machine_id = vm.id;
  -- Loaded like the turf's other machine, empty until the owner counts what went in.
  if not exists (select 1 from public.turf_items where machine_id = vm.id) then
    insert into public.turf_items (turf_id, kind, name, detail, price, stock, art, tone, machine, slot, machine_id)
    select distinct on (i.slot) t, 'drink', i.name, i.detail, i.price, 0, i.art, i.tone, left(coalesce(nullif(trim(label), ''), vm.name), 30), i.slot, vm.id
    from public.turf_items i
    where i.turf_id = t and i.kind = 'drink' and i.active and i.slot is not null
    order by i.slot, i.created_at;
  end if;
end $$;

/* ---------- Realtime and privileges ---------- */

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.vending_machines;
  end if;
end $$;

revoke execute on function
  public.item_machine_same_turf(), public.vend_window(), public.release_vend(text, text), public.expire_vends(text),
  public.start_vend(text, text, public.pay_method), public.cancel_vend(text), public.vend_payment_failed(),
  public.machine_next(text, text), public.machine_report(text, text, text, text), public.claim_machine(text, text, text, text)
from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

grant execute on function
  public.start_vend(text, text, public.pay_method), public.cancel_vend(text), public.claim_machine(text, text, text, text)
to authenticated;
-- Not granted: machine_next and machine_report are the machine's, through the
-- server's IoT routes, which check each request is signed with that machine's key.
