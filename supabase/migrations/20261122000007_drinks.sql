-- LineUp database · Drinks
--
-- Vending at the turf: machines paired to a turf, what each sells, and a drinks order from QR to dropped can.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: cancel_vend(text)
CREATE OR REPLACE FUNCTION public.cancel_vend(o text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from public.shop_orders where id = o and profile_id = public.me() and status = 'awaiting_payment') then
    raise exception 'That order can''t be cancelled' using errcode = '42501';
  end if;
  perform public.release_vend(o, 'cancelled');
end $$;

REVOKE ALL ON FUNCTION public.cancel_vend(o text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: claim_machine(text, text, text, text)
CREATE OR REPLACE FUNCTION public.claim_machine(m text, pairing text, t text, label text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.claim_machine(m text, pairing text, t text, label text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: expire_vends(text)
CREATE OR REPLACE FUNCTION public.expire_vends(m text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  o text;
begin
  for o in select id from public.shop_orders
    where machine_id = m and status = 'awaiting_payment' and created_at < now() - public.vend_window()
  loop
    perform public.release_vend(o, 'cancelled');
  end loop;
end $$;

REVOKE ALL ON FUNCTION public.expire_vends(m text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: item_machine_same_turf()
CREATE OR REPLACE FUNCTION public.item_machine_same_turf() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.machine_id is not null and not exists (
    select 1 from public.vending_machines m where m.id = new.machine_id and m.turf_id = new.turf_id
  ) then
    raise exception 'That machine isn''t at this turf' using errcode = '22023';
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.item_machine_same_turf() FROM PUBLIC, anon, authenticated;

-- FUNCTION: log_vend_step()
CREATE OR REPLACE FUNCTION public.log_vend_step() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.vend_events (order_id, status) values (new.id, new.status);
  end if;
  return null;
end $$;

REVOKE ALL ON FUNCTION public.log_vend_step() FROM PUBLIC, anon, authenticated;

-- FUNCTION: machine_next(text, text)
CREATE OR REPLACE FUNCTION public.machine_next(m text, fw text DEFAULT NULL::text) RETURNS TABLE(cmd text, order_id text, slot text, amount integer, txn text, label text, code text, turf_name text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.machine_next(m text, fw text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: machine_report(text, text, text, text)
CREATE OR REPLACE FUNCTION public.machine_report(m text, o text, event text, note text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.machine_report(m text, o text, event text, note text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: mark_order(text, text)
CREATE OR REPLACE FUNCTION public.mark_order(o text, next text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    perform public.queue_refund(x.payment_id, x.total, 'The turf refunded your drink');
  else
    raise exception 'That order can''t be marked %', next using errcode = '42501';
  end if;
  update public.shop_orders set status = next where id = o;
end $$;

REVOKE ALL ON FUNCTION public.mark_order(o text, next text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: release_vend(text, text)
CREATE OR REPLACE FUNCTION public.release_vend(o text, next text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.shop_orders;
begin
  select * into x from public.shop_orders where id = o for update;
  if not found or x.status not in ('awaiting_payment', 'paid', 'dispensing') then
    return;
  end if;
  update public.shop_orders set status = next where id = o;
  if x.status = 'awaiting_payment' then
    -- The payment stays pending: if it's paid late anyway, apply_payment sends the money back.
    update public.turf_items set stock = stock + 1 where id = x.lines -> 0 ->> 'item_id';
  elsif x.payment_id is not null then
    -- Paid but nothing dropped: the money goes back.
    perform public.queue_refund(x.payment_id, x.total, 'The machine couldn''t drop your drink');
  end if;
end $$;

REVOKE ALL ON FUNCTION public.release_vend(o text, next text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: start_vend(text, text, public.pay_method)
CREATE OR REPLACE FUNCTION public.start_vend(m text, item text, method public.pay_method DEFAULT 'bKash'::public.pay_method) RETURNS TABLE(order_id text, payment_id text, merchant_txn_id text, amount integer, slot text, code text, status text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  if method in ('Cash', 'Card') then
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

  insert into public.shop_orders (turf_id, profile_id, lines, total, status, code, machine_id)
  values (t.id, u, jsonb_build_array(jsonb_build_object('item_id', it.id, 'qty', 1)), it.price, 'awaiting_payment', c, m)
  returning id into o;
  insert into public.payments (turf_id, profile_id, purpose, order_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (t.id, u, 'vend', o, it.price, method, 'eps', 'pending', txn,
    coalesce((select '@' || handle from public.profiles where id = u), 'LineUp player'), t.name || ': ' || it.name)
  returning id into pid;
  update public.shop_orders set payment_id = pid where id = o;
  return query select o, pid, txn, it.price, it.slot, c, 'awaiting_payment'::text;
end $$;

REVOKE ALL ON FUNCTION public.start_vend(m text, item text, method public.pay_method) FROM PUBLIC, anon, authenticated;

-- FUNCTION: vend_payment_failed()
CREATE OR REPLACE FUNCTION public.vend_payment_failed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.purpose = 'vend' and new.status = 'failed' and old.status = 'pending' then
    perform public.release_vend(new.order_id, 'failed');
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.vend_payment_failed() FROM PUBLIC, anon, authenticated;

-- FUNCTION: vend_window()
CREATE OR REPLACE FUNCTION public.vend_window() RETURNS interval
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select interval '3 minutes' $$;

REVOKE ALL ON FUNCTION public.vend_window() FROM PUBLIC, anon, authenticated;

-- TABLE: machine_keys
CREATE TABLE IF NOT EXISTS public.machine_keys (
    machine_id text NOT NULL,
    secret text NOT NULL,
    pairing_code text,
    CONSTRAINT machine_keys_pairing_code_check CHECK ((pairing_code ~ '^[0-9]{6}$'::text)),
    CONSTRAINT machine_keys_secret_check CHECK ((char_length(secret) >= 32))
);

REVOKE ALL ON TABLE public.machine_keys FROM anon, authenticated;

-- TABLE: shop_orders
CREATE TABLE IF NOT EXISTS public.shop_orders (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    profile_id uuid,
    lines jsonb NOT NULL,
    total integer NOT NULL,
    status text DEFAULT 'paid'::text NOT NULL,
    code text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    machine_id text,
    payment_id text,
    dispensed_at timestamp with time zone,
    CONSTRAINT shop_orders_code_check CHECK ((code ~ '^[0-9]{4}$'::text)),
    CONSTRAINT shop_orders_lines_check CHECK ((jsonb_typeof(lines) = 'array'::text)),
    CONSTRAINT shop_orders_status_check CHECK ((status = ANY (ARRAY['awaiting_payment'::text, 'paid'::text, 'dispensing'::text, 'dispensed'::text, 'failed'::text, 'cancelled'::text, 'collected'::text, 'returned'::text, 'refunded'::text]))),
    CONSTRAINT shop_orders_total_check CHECK ((total > 0))
);

REVOKE ALL ON TABLE public.shop_orders FROM anon, authenticated;

-- TABLE: turf_items
CREATE TABLE IF NOT EXISTS public.turf_items (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    detail text DEFAULT ''::text NOT NULL,
    price integer NOT NULL,
    stock integer DEFAULT 0 NOT NULL,
    art text DEFAULT 'ball'::text NOT NULL,
    tone text DEFAULT 'violet'::text NOT NULL,
    sizes text[] DEFAULT '{}'::text[] NOT NULL,
    machine text,
    slot text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    machine_id text,
    CONSTRAINT turf_items_art_check CHECK ((art = ANY (ARRAY['boot'::text, 'shirt'::text, 'ball'::text, 'gloves'::text, 'bib'::text, 'can'::text, 'bottle'::text, 'cone'::text, 'redbull'::text, 'monster'::text]))),
    CONSTRAINT turf_items_detail_check CHECK ((char_length(detail) <= 80)),
    CONSTRAINT turf_items_kind_check CHECK ((kind = ANY (ARRAY['rental'::text, 'drink'::text]))),
    CONSTRAINT turf_items_machine_check CHECK ((char_length(machine) <= 30)),
    CONSTRAINT turf_items_name_check CHECK (((char_length(name) >= 2) AND (char_length(name) <= 40))),
    CONSTRAINT turf_items_price_check CHECK (((price >= 1) AND (price <= 10000))),
    CONSTRAINT turf_items_slot_check CHECK ((char_length(slot) <= 6)),
    CONSTRAINT turf_items_stock_check CHECK (((stock >= 0) AND (stock <= 10000))),
    CONSTRAINT turf_items_tone_check CHECK ((tone = ANY (ARRAY['volt'::text, 'carbon'::text, 'violet'::text, 'ocean'::text, 'teal'::text, 'coral'::text, 'berry'::text, 'turf'::text, 'ember'::text, 'sun'::text])))
);

REVOKE ALL ON TABLE public.turf_items FROM anon, authenticated;

-- TABLE: vend_events
CREATE TABLE IF NOT EXISTS public.vend_events (
    id bigint NOT NULL,
    order_id text NOT NULL,
    status text NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.vend_events FROM anon, authenticated;

-- TABLE: vending_machines
CREATE TABLE IF NOT EXISTS public.vending_machines (
    id text NOT NULL,
    turf_id text,
    name text DEFAULT 'Drinks machine'::text NOT NULL,
    model text DEFAULT 'LineUp V1, ESP32-S3'::text NOT NULL,
    firmware text,
    fault text,
    last_seen_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    spot text,
    temp_c numeric(4,1),
    CONSTRAINT vending_machines_fault_check CHECK ((char_length(fault) <= 60)),
    CONSTRAINT vending_machines_firmware_check CHECK ((char_length(firmware) <= 20)),
    CONSTRAINT vending_machines_id_check CHECK ((id ~ '^vm-[a-z0-9-]{2,24}$'::text)),
    CONSTRAINT vending_machines_name_check CHECK (((char_length(name) >= 2) AND (char_length(name) <= 30))),
    CONSTRAINT vending_machines_spot_check CHECK (((char_length(spot) >= 2) AND (char_length(spot) <= 60))),
    CONSTRAINT vending_machines_temp_c_check CHECK (((temp_c >= ('-10'::integer)::numeric) AND (temp_c <= (40)::numeric)))
);

REVOKE ALL ON TABLE public.vending_machines FROM anon, authenticated;

-- CONSTRAINT: machine_keys machine_keys_pkey
ALTER TABLE ONLY public.machine_keys
    ADD CONSTRAINT machine_keys_pkey PRIMARY KEY (machine_id);

-- CONSTRAINT: shop_orders shop_orders_pkey
ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_pkey PRIMARY KEY (id);

-- CONSTRAINT: turf_items turf_items_pkey
ALTER TABLE ONLY public.turf_items
    ADD CONSTRAINT turf_items_pkey PRIMARY KEY (id);

-- CONSTRAINT: vend_events vend_events_pkey
ALTER TABLE ONLY public.vend_events
    ADD CONSTRAINT vend_events_pkey PRIMARY KEY (id);

-- CONSTRAINT: vending_machines vending_machines_pkey
ALTER TABLE ONLY public.vending_machines
    ADD CONSTRAINT vending_machines_pkey PRIMARY KEY (id);

-- INDEX: shop_orders_machine
CREATE INDEX shop_orders_machine ON public.shop_orders USING btree (machine_id, status, created_at);

-- INDEX: shop_orders_profile
CREATE INDEX shop_orders_profile ON public.shop_orders USING btree (profile_id, created_at DESC);

-- INDEX: shop_orders_turf
CREATE INDEX shop_orders_turf ON public.shop_orders USING btree (turf_id, created_at DESC);

-- INDEX: turf_items_turf
CREATE INDEX turf_items_turf ON public.turf_items USING btree (turf_id);

-- INDEX: vend_events_order
CREATE INDEX vend_events_order ON public.vend_events USING btree (order_id, at);

-- INDEX: vending_machines_turf
CREATE INDEX vending_machines_turf ON public.vending_machines USING btree (turf_id);

-- TRIGGER: payments payments_vend_failed
CREATE OR REPLACE TRIGGER payments_vend_failed AFTER UPDATE OF status ON public.payments FOR EACH ROW EXECUTE FUNCTION public.vend_payment_failed();

-- TRIGGER: shop_orders shop_orders_steps
CREATE OR REPLACE TRIGGER shop_orders_steps AFTER INSERT OR UPDATE OF status ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION public.log_vend_step();

-- TRIGGER: shop_orders shop_orders_touch
CREATE OR REPLACE TRIGGER shop_orders_touch BEFORE UPDATE ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- TRIGGER: turf_items turf_items_machine
CREATE OR REPLACE TRIGGER turf_items_machine BEFORE INSERT OR UPDATE OF machine_id, turf_id ON public.turf_items FOR EACH ROW EXECUTE FUNCTION public.item_machine_same_turf();

-- FK CONSTRAINT: machine_keys machine_keys_machine_id_fkey
ALTER TABLE ONLY public.machine_keys
    ADD CONSTRAINT machine_keys_machine_id_fkey FOREIGN KEY (machine_id) REFERENCES public.vending_machines(id) ON DELETE CASCADE;

-- FK CONSTRAINT: payments payments_order_id_fkey
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.shop_orders(id) ON DELETE SET NULL;

-- FK CONSTRAINT: shop_orders shop_orders_machine_id_fkey
ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_machine_id_fkey FOREIGN KEY (machine_id) REFERENCES public.vending_machines(id) ON DELETE SET NULL;

-- FK CONSTRAINT: shop_orders shop_orders_payment_id_fkey
ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE SET NULL;

-- FK CONSTRAINT: shop_orders shop_orders_profile_id_fkey
ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: shop_orders shop_orders_turf_id_fkey
ALTER TABLE ONLY public.shop_orders
    ADD CONSTRAINT shop_orders_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: turf_items turf_items_machine_id_fkey
ALTER TABLE ONLY public.turf_items
    ADD CONSTRAINT turf_items_machine_id_fkey FOREIGN KEY (machine_id) REFERENCES public.vending_machines(id) ON DELETE SET NULL;

-- FK CONSTRAINT: turf_items turf_items_turf_id_fkey
ALTER TABLE ONLY public.turf_items
    ADD CONSTRAINT turf_items_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: vend_events vend_events_order_id_fkey
ALTER TABLE ONLY public.vend_events
    ADD CONSTRAINT vend_events_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.shop_orders(id) ON DELETE CASCADE;

-- FK CONSTRAINT: vending_machines vending_machines_turf_id_fkey
ALTER TABLE ONLY public.vending_machines
    ADD CONSTRAINT vending_machines_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE SET NULL;

-- POLICY: vending_machines Anyone sees a turf's machines
CREATE POLICY "Anyone sees a turf's machines" ON public.vending_machines FOR SELECT TO authenticated, anon USING ((turf_id IS NOT NULL));

-- POLICY: turf_items Anyone sees what a turf sells
CREATE POLICY "Anyone sees what a turf sells" ON public.turf_items FOR SELECT TO authenticated, anon USING (active);

-- POLICY: shop_orders Buyers and the turf see an order
CREATE POLICY "Buyers and the turf see an order" ON public.shop_orders FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_turf_staff(turf_id)));

-- POLICY: vend_events Buyers and the turf see an order's steps
CREATE POLICY "Buyers and the turf see an order's steps" ON public.vend_events FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.shop_orders o
  WHERE ((o.id = vend_events.order_id) AND ((o.profile_id = ( SELECT auth.uid() AS uid)) OR public.is_turf_staff(o.turf_id))))));

-- POLICY: turf_items Staff add to their turf's shelf
CREATE POLICY "Staff add to their turf's shelf" ON public.turf_items FOR INSERT TO authenticated WITH CHECK (public.is_turf_staff(turf_id));

-- POLICY: turf_items Staff change their turf's shelf
CREATE POLICY "Staff change their turf's shelf" ON public.turf_items FOR UPDATE TO authenticated USING (public.is_turf_staff(turf_id)) WITH CHECK (public.is_turf_staff(turf_id));

-- POLICY: vending_machines Staff rename their machines
CREATE POLICY "Staff rename their machines" ON public.vending_machines FOR UPDATE TO authenticated USING (public.is_turf_staff(turf_id)) WITH CHECK (public.is_turf_staff(turf_id));

-- POLICY: turf_items Staff see their turf's whole shelf
CREATE POLICY "Staff see their turf's whole shelf" ON public.turf_items FOR SELECT TO authenticated USING (public.is_turf_staff(turf_id));

-- ROW SECURITY: machine_keys
ALTER TABLE public.machine_keys ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: shop_orders
ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turf_items
ALTER TABLE public.turf_items ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: vend_events
ALTER TABLE public.vend_events ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: vending_machines
ALTER TABLE public.vending_machines ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION cancel_vend(o text)
REVOKE ALL ON FUNCTION public.cancel_vend(o text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancel_vend(o text) TO service_role;

-- ACL: FUNCTION claim_machine(m text, pairing text, t text, label text)
REVOKE ALL ON FUNCTION public.claim_machine(m text, pairing text, t text, label text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_machine(m text, pairing text, t text, label text) TO service_role;

-- ACL: FUNCTION expire_vends(m text)
REVOKE ALL ON FUNCTION public.expire_vends(m text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.expire_vends(m text) TO service_role;

-- ACL: FUNCTION item_machine_same_turf()
REVOKE ALL ON FUNCTION public.item_machine_same_turf() FROM PUBLIC;
GRANT ALL ON FUNCTION public.item_machine_same_turf() TO service_role;

-- ACL: FUNCTION log_vend_step()
REVOKE ALL ON FUNCTION public.log_vend_step() FROM PUBLIC;
GRANT ALL ON FUNCTION public.log_vend_step() TO service_role;

-- ACL: FUNCTION machine_next(m text, fw text)
REVOKE ALL ON FUNCTION public.machine_next(m text, fw text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.machine_next(m text, fw text) TO service_role;

-- ACL: FUNCTION machine_report(m text, o text, event text, note text)
REVOKE ALL ON FUNCTION public.machine_report(m text, o text, event text, note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.machine_report(m text, o text, event text, note text) TO service_role;

-- ACL: FUNCTION mark_order(o text, next text)
REVOKE ALL ON FUNCTION public.mark_order(o text, next text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_order(o text, next text) TO service_role;

-- ACL: FUNCTION release_vend(o text, next text)
REVOKE ALL ON FUNCTION public.release_vend(o text, next text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.release_vend(o text, next text) TO service_role;

-- ACL: FUNCTION start_vend(m text, item text, method public.pay_method)
REVOKE ALL ON FUNCTION public.start_vend(m text, item text, method public.pay_method) FROM PUBLIC;
GRANT ALL ON FUNCTION public.start_vend(m text, item text, method public.pay_method) TO service_role;

-- ACL: FUNCTION vend_payment_failed()
REVOKE ALL ON FUNCTION public.vend_payment_failed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.vend_payment_failed() TO service_role;

-- ACL: FUNCTION vend_window()
REVOKE ALL ON FUNCTION public.vend_window() FROM PUBLIC;
GRANT ALL ON FUNCTION public.vend_window() TO service_role;

-- ACL: TABLE machine_keys
GRANT ALL ON TABLE public.machine_keys TO service_role;

-- ACL: TABLE shop_orders
GRANT ALL ON TABLE public.shop_orders TO service_role;

-- ACL: TABLE turf_items
GRANT ALL ON TABLE public.turf_items TO service_role;














-- ACL: TABLE vend_events
GRANT ALL ON TABLE public.vend_events TO service_role;

-- ACL: TABLE vending_machines
GRANT ALL ON TABLE public.vending_machines TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.vending_machines IS 'Drinks · a vending machine and the turf it''s paired with';
COMMENT ON TABLE public.machine_keys IS 'Drinks · a machine''s signing key and pairing code (server only)';
COMMENT ON TABLE public.turf_items IS 'Drinks · what a turf sells or rents, with stock and which machine slot';
COMMENT ON TABLE public.shop_orders IS 'Drinks · one order, from waiting for payment to dropped';
COMMENT ON TABLE public.vend_events IS 'Drinks · each step an order went through';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.shop_orders TO authenticated;
GRANT SELECT ON TABLE public.turf_items TO anon;
GRANT SELECT ON TABLE public.turf_items TO authenticated;
GRANT SELECT ON TABLE public.vend_events TO authenticated;
GRANT SELECT ON TABLE public.vending_machines TO anon;
GRANT SELECT ON TABLE public.vending_machines TO authenticated;
GRANT INSERT (art, detail, kind, machine, machine_id, name, price, sizes, slot, stock, tone, turf_id) ON TABLE public.turf_items TO authenticated;
GRANT UPDATE (active, detail, machine, machine_id, name, price, sizes, slot, stock) ON TABLE public.turf_items TO authenticated;
GRANT UPDATE (name, spot) ON TABLE public.vending_machines TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_vend(o text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_machine(m text, pairing text, t text, label text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_order(o text, next text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_vend(m text, item text, method pay_method) TO authenticated;
