-- module: payments
-- LineUp, part 9: three ways to pay online (EPS is gone).
--
--   sslcommerz  SSLCommerz's hosted checkout: bKash, Nagad, Rocket, cards, banks.
--   bkash       bKash's own tokenized checkout, straight to the bKash app.
--   banglaqr    A Bangla QR (Bangladesh Bank's interoperable QR) paid from any
--               bank or wallet app: points top-ups and the drinks machines.
--               The QR's acquirer tells the server, which settles it.
--
-- The money rules don't change: start_payment prices it, settle_payment
-- records the confirmed answer exactly once. What's new: each payment says
-- which gateway takes it, and only that gateway's confirmation settles it.
-- merchant_txn_id is our id for the payment everywhere (SSLCommerz's tran_id,
-- bKash's merchantInvoiceNumber, the QR's reference label). gateway_ref is the
-- gateway's id for the attempt (bKash's paymentId); provider_txn_id is the id
-- of the money movement once it's paid (bank_tran_id, trxID, the acquirer's).

alter table public.payments drop constraint payments_provider_check;
update public.payments
  set provider = case when method = 'Bangla QR' or purpose = 'vend' then 'banglaqr' else 'sslcommerz' end
  where provider = 'eps';
alter table public.payments add constraint payments_provider_check
  check (provider in ('sslcommerz', 'bkash', 'banglaqr', 'wallet', 'cash'));
alter table public.payments add column gateway_ref text check (char_length(gateway_ref) <= 100);

-- Access tokens the server holds for a gateway (bKash allows only two new
-- tokens an hour, so every server instance must share one). Server only.
create table public.gateway_tokens (
  gateway text primary key check (gateway in ('bkash')),
  token text not null,
  refresh_token text,
  expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.gateway_tokens enable row level security;
revoke all on public.gateway_tokens from public, anon, authenticated;
grant all on public.gateway_tokens to service_role;

-- Starts an online payment: records it as pending at the server's price, for
-- the gateway that will take it, and returns our id for it.
drop function public.start_payment(public.payment_purpose, text, public.pay_method, integer);
create function public.start_payment(
  purpose public.payment_purpose, ref text, method public.pay_method default 'Bank', asked integer default null, gateway text default null
)
returns table (payment_id text, merchant_txn_id text, amount integer, description text)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  q record;
  pid text;
  -- A Bangla QR is paid from any bank or wallet app and settled by the QR's
  -- acquirer; everything else opens a gateway's checkout (SSLCommerz unless
  -- the server says bKash).
  via text := coalesce(gateway, case when method = 'Bangla QR' then 'banglaqr' else 'sslcommerz' end);
  -- Digits only, which every gateway accepts: Dhaka time, then 7 digits from a strong random source,
  -- generated here so nobody can pick (or guess ahead) another payment's id.
  txn text := to_char(now() at time zone 'Asia/Dhaka', 'YYMMDDHH24MISS')
    || lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint) % 10000000)::text, 7, '0');
begin
  if via not in ('sslcommerz', 'bkash', 'banglaqr') then
    raise exception 'Pay through SSLCommerz, bKash or Bangla QR' using errcode = '22023';
  end if;
  if via = 'bkash' then
    method := 'bKash';
  elsif via = 'banglaqr' then
    method := 'Bangla QR';
  end if;
  select * into q from public.payment_quote(purpose, ref, asked);
  if q.amount is null then
    raise exception 'There''s nothing to pay for that' using errcode = 'P0002';
  end if;
  insert into public.payments (turf_id, profile_id, purpose, ref_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (q.turf_id, u, purpose, ref, q.amount, method, via, 'pending', txn,
    coalesce((select name from public.profiles where id = u), 'LineUp player'), q.description)
  returning id into pid;
  return query select pid, txn, q.amount, q.description;
end $$;

-- A gateway says it was paid. Only the server calls this, after asking the
-- gateway itself; it's safe to call more than once for the same payment.
drop function public.settle_payment(text, boolean, text, integer, public.pay_method);
create function public.settle_payment(
  txn text, ok boolean, provider_ref text default null, paid_amount integer default null, paid_method public.pay_method default null,
  via text default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
begin
  select * into p from public.payments where merchant_txn_id = txn for update;
  if not found then
    raise exception 'Unknown payment' using errcode = 'P0002';
  end if;
  -- A confirmation only counts from the gateway the payment went to: a Bangla
  -- QR acquirer can't settle a bKash checkout, nor the other way round.
  if via is not null and via <> p.provider then
    raise exception 'That payment isn''t paid through %', via using errcode = '42501';
  end if;
  if p.status <> 'pending' then
    return p.status::text;
  end if;
  if ok and paid_amount is not null and paid_amount <> p.amount then
    raise exception 'The gateway reports ৳% for a ৳% payment', paid_amount, p.amount using errcode = '22023';
  end if;
  if not ok then
    update public.payments set status = 'failed' where id = p.id;
    return 'failed';
  end if;
  -- The gateway says which wallet, card or bank it was, once it's paid.
  update public.payments set status = 'paid', paid_at = now(), provider_txn_id = provider_ref, method = coalesce(paid_method, method)
  where id = p.id returning * into p;
  perform public.apply_payment(p);
  return 'paid';
end $$;

-- Buying from a drinks machine with a wallet app: the machine shows a Bangla QR.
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
  values (t.id, u, 'vend', o, it.price, method, 'banglaqr', 'pending', txn,
    coalesce((select name from public.profiles where id = u), 'LineUp player'), t.name || ': ' || it.name)
  returning id into pid;
  update public.shop_orders set payment_id = pid where id = o;
  return query select o, pid, txn, it.price, it.slot, c, 'awaiting_payment'::text;
end $$;

revoke execute on function
  public.start_payment(public.payment_purpose, text, public.pay_method, integer, text),
  public.settle_payment(text, boolean, text, integer, public.pay_method, text)
from public, anon, authenticated;
grant execute on function
  public.start_payment(public.payment_purpose, text, public.pay_method, integer, text),
  public.settle_payment(text, boolean, text, integer, public.pay_method, text)
to service_role;
grant execute on function public.start_payment(public.payment_purpose, text, public.pay_method, integer, text) to authenticated;
