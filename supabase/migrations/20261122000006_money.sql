-- LineUp database · Money
--
-- Every taka: payments through EPS or at the desk, LineUp credit, LineUp's cancellation fee, refunds owed back, and payouts to turfs.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- TABLE: payments
CREATE TABLE IF NOT EXISTS public.payments (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text,
    profile_id uuid,
    purpose public.payment_purpose NOT NULL,
    amount integer NOT NULL,
    method public.pay_method NOT NULL,
    provider text NOT NULL,
    status public.payment_status DEFAULT 'pending'::public.payment_status NOT NULL,
    merchant_txn_id text,
    provider_txn_id text,
    payer text NOT NULL,
    description text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone,
    booking_id text,
    order_id text,
    CONSTRAINT payments_amount_check CHECK (((amount >= 1) AND (amount <= 1000000))),
    CONSTRAINT payments_provider_check CHECK ((provider = ANY (ARRAY['eps'::text, 'cash'::text]))),
    -- A payment pays for exactly what its purpose says: a share or a whole booking, a drink, or money handed over at the desk.
    CONSTRAINT payments_pays_for_check CHECK ((((purpose = ANY (ARRAY['share'::public.payment_purpose, 'booking'::public.payment_purpose])) = (booking_id IS NOT NULL)) AND ((purpose = 'vend'::public.payment_purpose) = (order_id IS NOT NULL))))
);

REVOKE ALL ON TABLE public.payments FROM anon, authenticated;

-- FUNCTION: apply_payment(public.payments)
CREATE OR REPLACE FUNCTION public.apply_payment(p public.payments) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p.purpose::text = 'share' then
    perform public.share_paid(p.booking_id, p.profile_id, p,
      coalesce((select -sum(c.amount)::integer from public.credits c where c.payment_id = p.id and c.kind = 'spent'), 0));
  elsif p.purpose = 'booking' then
    update public.bookings set paid = true, paid_method = p.method, paid_at = now() where id = p.booking_id;
  elsif p.purpose = 'vend' then
    update public.shop_orders set status = 'paid' where id = p.order_id and status = 'awaiting_payment';
    -- Paid after the QR ran out: the money goes back.
    if not found then
      perform public.queue_refund(p.id, p.amount, 'Paid after the drink''s code ran out');
    end if;
  end if;
end $$;

REVOKE ALL ON FUNCTION public.apply_payment(p public.payments) FROM PUBLIC, anon, authenticated;

-- FUNCTION: approve_payout(text)
CREATE OR REPLACE FUNCTION public.approve_payout(bt text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.assert_admin();
  update public.payout_batches set status = 'approved', approved_at = now() where id = bt and status = 'draft';
  if not found then
    raise exception 'Only a draft payout can be approved' using errcode = '22023';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.approve_payout(bt text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: build_payout(text, date, date)
CREATE OR REPLACE FUNCTION public.build_payout(t text, from_night date, to_night date) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    and k.night between from_night and to_night and k.starts_at < now()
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
    and p.purpose::text in ('vend', 'desk', 'booking')
    and public.night_of(p.paid_at) between from_night and to_night
  on conflict (kind, ref_id) do nothing;

  insert into public.payout_lines (batch_id, kind, ref_id, amount, note)
  select bt, 'refund', r.id, -r.amount, 'Refund: ' || p.description
  from public.refunds r join public.payments p on p.id = r.payment_id
  where p.turf_id = t and r.status = 'sent' and p.purpose::text in ('vend', 'desk', 'booking')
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

REVOKE ALL ON FUNCTION public.build_payout(t text, from_night date, to_night date) FROM PUBLIC, anon, authenticated;

-- FUNCTION: claim_refunds(integer)
CREATE OR REPLACE FUNCTION public.claim_refunds(n integer DEFAULT 20) RETURNS TABLE(refund_id text, payment_id text, amount integer, merchant_txn_id text, provider_txn_id text, paid_amount integer, method public.pay_method)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.claim_refunds(n integer) FROM PUBLIC, anon, authenticated;

-- FUNCTION: credit_balance(uuid)
CREATE OR REPLACE FUNCTION public.credit_balance(u uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(sum(c.amount), 0)::integer from public.credits c where c.profile_id = u and c.turf_id is null;
$$;

REVOKE ALL ON FUNCTION public.credit_balance(u uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: discard_payout(text)
CREATE OR REPLACE FUNCTION public.discard_payout(bt text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.assert_admin();
  delete from public.payout_batches where id = bt and status = 'draft';
  if not found then
    raise exception 'Only a draft payout can be discarded' using errcode = '22023';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.discard_payout(bt text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: expire_reschedule_credit()
CREATE OR REPLACE FUNCTION public.expire_reschedule_credit() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.expire_reschedule_credit() FROM PUBLIC, anon, authenticated;

-- FUNCTION: mark_payout_sent(text, text)
CREATE OR REPLACE FUNCTION public.mark_payout_sent(bt text, ref text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.mark_payout_sent(bt text, ref text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: mark_refund_sent(text, text)
CREATE OR REPLACE FUNCTION public.mark_refund_sent(r text, ref text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.assert_admin();
  if coalesce(trim(ref), '') = '' then
    raise exception 'Add the EPS refund reference' using errcode = '22023';
  end if;
  return public.refund_result(r, 'sent', trim(ref), null);
end $$;

REVOKE ALL ON FUNCTION public.mark_refund_sent(r text, ref text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: money_health()
CREATE OR REPLACE FUNCTION public.money_health() RETURNS TABLE(check_name text, count integer, amount integer, ok boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.money_health() FROM PUBLIC, anon, authenticated;

-- FUNCTION: pay_share_with_credit(text)
CREATE OR REPLACE FUNCTION public.pay_share_with_credit(b text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.pay_share_with_credit(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: payment_quote(public.payment_purpose, text, integer)
CREATE OR REPLACE FUNCTION public.payment_quote(purpose public.payment_purpose, ref text, asked integer) RETURNS TABLE(amount integer, turf_id text, description text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  if purpose::text = 'share' then
    return query select q.amount, q.turf_id, q.description from public.share_quote(ref) q where q.amount > 0;
  elsif purpose = 'booking' then
    return query
      select k.price, k.turf_id, 'Booking ' || lpad(k.hour::text, 2, '0') || ':00, ' || to_char(k.night, 'DD Mon')
      from public.bookings k
      where k.id = ref and k.kind = 'desk' and k.cancelled_at is null and not k.paid and public.can_see_booking(k.id);
  elsif purpose = 'desk' then
    if asked is null or asked < 10 or asked > 100000 then
      raise exception 'Pay between ৳10 and ৳1,00,000' using errcode = '22023';
    end if;
    return query select asked, t.id, 'Paid at the desk: ' || t.name from public.turfs t where t.id = ref;
  end if;
end $$;

REVOKE ALL ON FUNCTION public.payment_quote(purpose public.payment_purpose, ref text, asked integer) FROM PUBLIC, anon, authenticated;

-- FUNCTION: queue_refund(text, integer, text)
CREATE OR REPLACE FUNCTION public.queue_refund(pay text, amt integer, why text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if amt is null or amt <= 0 then
    return;
  end if;
  insert into public.refunds (payment_id, amount, reason)
  select p.id, least(amt, p.amount), why from public.payments p
  where p.id = pay and p.status = 'paid' and p.provider = 'eps'
  on conflict (payment_id) do nothing;
end $$;

REVOKE ALL ON FUNCTION public.queue_refund(pay text, amt integer, why text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: refund_result(text, text, text, text)
CREATE OR REPLACE FUNCTION public.refund_result(r text, outcome text, ref text DEFAULT NULL::text, err text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    update public.payments set status = 'refunded' where id = x.payment_id and amount <= x.amount;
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

REVOKE ALL ON FUNCTION public.refund_result(r text, outcome text, ref text, err text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: return_spent(text, uuid, text, integer, text)
CREATE OR REPLACE FUNCTION public.return_spent(b text, who uuid, why text, keep integer DEFAULT 0, pay text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.return_spent(b text, who uuid, why text, keep integer, pay text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: settle_payment(text, boolean, text, integer, public.pay_method)
CREATE OR REPLACE FUNCTION public.settle_payment(txn text, ok boolean, provider_ref text DEFAULT NULL::text, paid_amount integer DEFAULT NULL::integer, paid_method public.pay_method DEFAULT NULL::public.pay_method) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p public.payments;
begin
  select * into p from public.payments where merchant_txn_id = txn for update;
  if not found then
    raise exception 'Unknown payment' using errcode = 'P0002';
  end if;
  if p.status <> 'pending' then
    return p.status::text;
  end if;
  if ok and paid_amount is not null and paid_amount <> p.amount then
    raise exception 'EPS reports ৳% for a ৳% payment', paid_amount, p.amount using errcode = '22023';
  end if;
  if not ok then
    update public.payments set status = 'failed' where id = p.id;
    return 'failed';
  end if;
  -- EPS says which wallet, card or bank it was, once it's paid.
  update public.payments set status = 'paid', paid_at = now(), provider_txn_id = provider_ref, method = coalesce(paid_method, method)
  where id = p.id returning * into p;
  perform public.apply_payment(p);
  return 'paid';
end $$;

REVOKE ALL ON FUNCTION public.settle_payment(txn text, ok boolean, provider_ref text, paid_amount integer, paid_method public.pay_method) FROM PUBLIC, anon, authenticated;

-- FUNCTION: share_paid(text, uuid, public.payments, integer)
CREATE OR REPLACE FUNCTION public.share_paid(b text, who uuid, pay public.payments, used integer) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    update public.bookings set hold_until = greatest(now() + interval '30 minutes', k.starts_at - interval '3 hours') where id = b;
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

REVOKE ALL ON FUNCTION public.share_paid(b text, who uuid, pay public.payments, used integer) FROM PUBLIC, anon, authenticated;

-- FUNCTION: share_payment_failed()
CREATE OR REPLACE FUNCTION public.share_payment_failed() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'failed' and old.status = 'pending' then
    delete from public.credits where payment_id = new.id and kind = 'spent';
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.share_payment_failed() FROM PUBLIC, anon, authenticated;

-- FUNCTION: share_quote(text)
CREATE OR REPLACE FUNCTION public.share_quote(b text) RETURNS TABLE(amount integer, credit integer, turf_id text, description text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.share_quote(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: spend_credit(uuid, text, text, integer, text, text)
CREATE OR REPLACE FUNCTION public.spend_credit(u uuid, b text, t text, total integer, pay text, title text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

REVOKE ALL ON FUNCTION public.spend_credit(u uuid, b text, t text, total integer, pay text, title text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: start_payment(public.payment_purpose, text, public.pay_method, integer)
CREATE OR REPLACE FUNCTION public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method DEFAULT 'Bank'::public.pay_method, asked integer DEFAULT NULL::integer) RETURNS TABLE(payment_id text, merchant_txn_id text, amount integer, description text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  insert into public.payments (turf_id, profile_id, purpose, booking_id, amount, method, provider, status, merchant_txn_id, payer, description)
  values (q.turf_id, u, purpose, case when purpose::text in ('share', 'booking') then ref end, q.amount, method, 'eps', 'pending', txn,
    coalesce((select '@' || handle from public.profiles where id = u), 'LineUp player'), q.description)
  returning id into pid;
  if purpose::text = 'share' then
    if sq.credit > 0 then
      perform public.spend_credit(u, ref, sq.turf_id, sq.credit, pid, q.description);
    end if;
  end if;
  return query select pid, txn, q.amount, q.description;
end $$;

REVOKE ALL ON FUNCTION public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method, asked integer) FROM PUBLIC, anon, authenticated;

-- FUNCTION: tell_refund_sent()
CREATE OR REPLACE FUNCTION public.tell_refund_sent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  who uuid;
begin
  if new.status = 'sent' and old.status <> 'sent' then
    select profile_id into who from public.payments where id = new.payment_id;
    perform public.notify(who, 'refund_sent', 'Refund sent', '৳' || new.amount || ' is on its way back to you.', jsonb_build_object('payment_id', new.payment_id));
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.tell_refund_sent() FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_credit(uuid, text)
CREATE OR REPLACE FUNCTION public.turf_credit(u uuid, t text) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when public.has_pass(u, t)
    then greatest(coalesce((select sum(c.amount) from public.credits c where c.profile_id = u and c.turf_id = t), 0), 0)::integer
    else 0 end;
$$;

REVOKE ALL ON FUNCTION public.turf_credit(u uuid, t text) FROM PUBLIC, anon, authenticated;

-- TABLE: credits
CREATE TABLE IF NOT EXISTS public.credits (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    profile_id uuid NOT NULL,
    amount integer NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    booking_id text,
    payment_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    turf_id text,
    CONSTRAINT credits_amount_check CHECK ((amount <> 0)),
    CONSTRAINT credits_kind_check CHECK ((kind = ANY (ARRAY['welcome'::text, 'referral'::text, 'kickoff'::text, 'spent'::text, 'returned'::text, 'revoked'::text, 'reschedule'::text, 'expired'::text]))),
    CONSTRAINT credits_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 120)))
);

REVOKE ALL ON TABLE public.credits FROM anon, authenticated;

-- TABLE: fees
CREATE TABLE IF NOT EXISTS public.fees (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    kind text NOT NULL,
    amount integer NOT NULL,
    booking_id text,
    profile_id uuid,
    payment_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fees_amount_check CHECK ((amount > 0)),
    CONSTRAINT fees_kind_check CHECK ((kind = 'cancellation'::text))
);

REVOKE ALL ON TABLE public.fees FROM anon, authenticated;

-- TABLE: payout_batches
CREATE TABLE IF NOT EXISTS public.payout_batches (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    period_from date NOT NULL,
    period_to date NOT NULL,
    amount integer DEFAULT 0 NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    bank_ref text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    approved_at timestamp with time zone,
    sent_at timestamp with time zone,
    CONSTRAINT payout_batches_check CHECK ((period_to >= period_from)),
    CONSTRAINT payout_batches_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'approved'::text, 'sent'::text])))
);

REVOKE ALL ON TABLE public.payout_batches FROM anon, authenticated;

-- TABLE: payout_lines
CREATE TABLE IF NOT EXISTS public.payout_lines (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    batch_id text NOT NULL,
    kind text NOT NULL,
    ref_id text NOT NULL,
    amount integer NOT NULL,
    note text NOT NULL,
    CONSTRAINT payout_lines_kind_check CHECK ((kind = ANY (ARRAY['booking'::text, 'expired_credit'::text, 'payment'::text, 'refund'::text])))
);

REVOKE ALL ON TABLE public.payout_lines FROM anon, authenticated;

-- TABLE: refunds
CREATE TABLE IF NOT EXISTS public.refunds (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    payment_id text NOT NULL,
    amount integer NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    attempts smallint DEFAULT 0 NOT NULL,
    claimed_at timestamp with time zone,
    provider_ref text,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT refunds_amount_check CHECK ((amount > 0)),
    CONSTRAINT refunds_reason_check CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 200))),
    CONSTRAINT refunds_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sending'::text, 'manual'::text, 'sent'::text, 'failed'::text])))
);

REVOKE ALL ON TABLE public.refunds FROM anon, authenticated;

-- CONSTRAINT: credits credits_pkey
ALTER TABLE ONLY public.credits
    ADD CONSTRAINT credits_pkey PRIMARY KEY (id);

-- CONSTRAINT: fees fees_pkey
ALTER TABLE ONLY public.fees
    ADD CONSTRAINT fees_pkey PRIMARY KEY (id);

-- CONSTRAINT: payments payments_merchant_txn_id_key
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_merchant_txn_id_key UNIQUE (merchant_txn_id);

-- CONSTRAINT: payments payments_pkey
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

-- CONSTRAINT: payout_batches payout_batches_pkey
ALTER TABLE ONLY public.payout_batches
    ADD CONSTRAINT payout_batches_pkey PRIMARY KEY (id);

-- CONSTRAINT: payout_lines payout_lines_kind_ref_id_key
ALTER TABLE ONLY public.payout_lines
    ADD CONSTRAINT payout_lines_kind_ref_id_key UNIQUE (kind, ref_id);

-- CONSTRAINT: payout_lines payout_lines_pkey
ALTER TABLE ONLY public.payout_lines
    ADD CONSTRAINT payout_lines_pkey PRIMARY KEY (id);

-- CONSTRAINT: refunds refunds_payment_id_key
ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_payment_id_key UNIQUE (payment_id);

-- CONSTRAINT: refunds refunds_pkey
ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_pkey PRIMARY KEY (id);

-- INDEX: credits_once
CREATE UNIQUE INDEX credits_once ON public.credits USING btree (profile_id, kind) WHERE (kind = ANY (ARRAY['welcome'::text, 'referral'::text]));

-- INDEX: credits_profile
CREATE INDEX credits_profile ON public.credits USING btree (profile_id, created_at DESC);

-- INDEX: credits_turf
CREATE INDEX credits_turf ON public.credits USING btree (profile_id, turf_id) WHERE (turf_id IS NOT NULL);

-- INDEX: fees_created
CREATE INDEX fees_created ON public.fees USING btree (created_at DESC);

-- INDEX: payments_booking
CREATE INDEX payments_booking ON public.payments USING btree (booking_id) WHERE (booking_id IS NOT NULL);

-- INDEX: payments_profile
CREATE INDEX payments_profile ON public.payments USING btree (profile_id, created_at DESC);

-- INDEX: payments_turf
CREATE INDEX payments_turf ON public.payments USING btree (turf_id, created_at DESC);

-- INDEX: payout_batches_turf
CREATE INDEX payout_batches_turf ON public.payout_batches USING btree (turf_id, period_from DESC);

-- INDEX: payout_lines_batch
CREATE INDEX payout_lines_batch ON public.payout_lines USING btree (batch_id);

-- INDEX: refunds_open
CREATE INDEX refunds_open ON public.refunds USING btree (status, created_at) WHERE (status <> 'sent'::text);

-- TRIGGER: payout_batches audit_payout_batches
CREATE OR REPLACE TRIGGER audit_payout_batches AFTER INSERT OR DELETE OR UPDATE ON public.payout_batches FOR EACH ROW EXECUTE FUNCTION public.audit_row('id');

-- TRIGGER: refunds audit_refunds
CREATE OR REPLACE TRIGGER audit_refunds AFTER INSERT OR DELETE OR UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.audit_row('id');

-- TRIGGER: payments payments_share_failed
CREATE OR REPLACE TRIGGER payments_share_failed AFTER UPDATE OF status ON public.payments FOR EACH ROW EXECUTE FUNCTION public.share_payment_failed();

-- TRIGGER: refunds refunds_told
CREATE OR REPLACE TRIGGER refunds_told AFTER UPDATE OF status ON public.refunds FOR EACH ROW EXECUTE FUNCTION public.tell_refund_sent();

-- FK CONSTRAINT: booking_players booking_players_payment_id_fkey
ALTER TABLE ONLY public.booking_players
    ADD CONSTRAINT booking_players_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE SET NULL;

-- FK CONSTRAINT: credits credits_booking_id_fkey
ALTER TABLE ONLY public.credits
    ADD CONSTRAINT credits_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- FK CONSTRAINT: credits credits_payment_id_fkey
ALTER TABLE ONLY public.credits
    ADD CONSTRAINT credits_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE SET NULL;

-- FK CONSTRAINT: credits credits_profile_id_fkey
ALTER TABLE ONLY public.credits
    ADD CONSTRAINT credits_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: credits credits_turf_id_fkey
ALTER TABLE ONLY public.credits
    ADD CONSTRAINT credits_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: fees fees_booking_id_fkey
ALTER TABLE ONLY public.fees
    ADD CONSTRAINT fees_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- FK CONSTRAINT: fees fees_payment_id_fkey
ALTER TABLE ONLY public.fees
    ADD CONSTRAINT fees_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE SET NULL;

-- FK CONSTRAINT: fees fees_profile_id_fkey
ALTER TABLE ONLY public.fees
    ADD CONSTRAINT fees_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: payments payments_booking_id_fkey
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;

-- FK CONSTRAINT: payments payments_profile_id_fkey
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: payments payments_turf_id_fkey
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE SET NULL;

-- FK CONSTRAINT: payout_batches payout_batches_turf_id_fkey
ALTER TABLE ONLY public.payout_batches
    ADD CONSTRAINT payout_batches_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE RESTRICT;

-- FK CONSTRAINT: payout_lines payout_lines_batch_id_fkey
ALTER TABLE ONLY public.payout_lines
    ADD CONSTRAINT payout_lines_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.payout_batches(id) ON DELETE CASCADE;

-- FK CONSTRAINT: refunds refunds_payment_id_fkey
ALTER TABLE ONLY public.refunds
    ADD CONSTRAINT refunds_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.payments(id) ON DELETE RESTRICT;

-- POLICY: payments Staff and the payer see a payment
CREATE POLICY "Staff and the payer see a payment" ON public.payments FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR ((turf_id IS NOT NULL) AND public.is_turf_staff(turf_id))));

-- POLICY: payout_lines Staff see their payout lines
CREATE POLICY "Staff see their payout lines" ON public.payout_lines FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.payout_batches x
  WHERE ((x.id = payout_lines.batch_id) AND (public.is_turf_staff(x.turf_id) OR public.is_admin())))));

-- POLICY: payout_batches Staff see their payouts
CREATE POLICY "Staff see their payouts" ON public.payout_batches FOR SELECT TO authenticated USING ((public.is_turf_staff(turf_id) OR public.is_admin()));

-- POLICY: fees You see fees you paid
CREATE POLICY "You see fees you paid" ON public.fees FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_admin()));

-- POLICY: refunds You see refunds of your payments
CREATE POLICY "You see refunds of your payments" ON public.refunds FOR SELECT TO authenticated USING ((public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.payments p
  WHERE ((p.id = refunds.payment_id) AND (p.profile_id = ( SELECT auth.uid() AS uid)))))));

-- POLICY: credits You see your credit
CREATE POLICY "You see your credit" ON public.credits FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: credits
ALTER TABLE public.credits ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: fees
ALTER TABLE public.fees ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: payments
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: payout_batches
ALTER TABLE public.payout_batches ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: payout_lines
ALTER TABLE public.payout_lines ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: refunds
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;

-- ACL: TABLE payments
GRANT ALL ON TABLE public.payments TO service_role;

-- ACL: FUNCTION apply_payment(p public.payments)
REVOKE ALL ON FUNCTION public.apply_payment(p public.payments) FROM PUBLIC;
GRANT ALL ON FUNCTION public.apply_payment(p public.payments) TO service_role;

-- ACL: FUNCTION approve_payout(bt text)
REVOKE ALL ON FUNCTION public.approve_payout(bt text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.approve_payout(bt text) TO service_role;

-- ACL: FUNCTION build_payout(t text, from_night date, to_night date)
REVOKE ALL ON FUNCTION public.build_payout(t text, from_night date, to_night date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.build_payout(t text, from_night date, to_night date) TO service_role;

-- ACL: FUNCTION claim_refunds(n integer)
REVOKE ALL ON FUNCTION public.claim_refunds(n integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_refunds(n integer) TO service_role;

-- ACL: FUNCTION credit_balance(u uuid)
REVOKE ALL ON FUNCTION public.credit_balance(u uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.credit_balance(u uuid) TO service_role;

-- ACL: FUNCTION discard_payout(bt text)
REVOKE ALL ON FUNCTION public.discard_payout(bt text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.discard_payout(bt text) TO service_role;

-- ACL: FUNCTION expire_reschedule_credit()
REVOKE ALL ON FUNCTION public.expire_reschedule_credit() FROM PUBLIC;
GRANT ALL ON FUNCTION public.expire_reschedule_credit() TO service_role;

-- ACL: FUNCTION mark_payout_sent(bt text, ref text)
REVOKE ALL ON FUNCTION public.mark_payout_sent(bt text, ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_payout_sent(bt text, ref text) TO service_role;

-- ACL: FUNCTION mark_refund_sent(r text, ref text)
REVOKE ALL ON FUNCTION public.mark_refund_sent(r text, ref text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.mark_refund_sent(r text, ref text) TO service_role;

-- ACL: FUNCTION money_health()
REVOKE ALL ON FUNCTION public.money_health() FROM PUBLIC;
GRANT ALL ON FUNCTION public.money_health() TO service_role;

-- ACL: FUNCTION pay_share_with_credit(b text)
REVOKE ALL ON FUNCTION public.pay_share_with_credit(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pay_share_with_credit(b text) TO service_role;

-- ACL: FUNCTION payment_quote(purpose public.payment_purpose, ref text, asked integer)
REVOKE ALL ON FUNCTION public.payment_quote(purpose public.payment_purpose, ref text, asked integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.payment_quote(purpose public.payment_purpose, ref text, asked integer) TO service_role;

-- ACL: FUNCTION queue_refund(pay text, amt integer, why text)
REVOKE ALL ON FUNCTION public.queue_refund(pay text, amt integer, why text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.queue_refund(pay text, amt integer, why text) TO service_role;

-- ACL: FUNCTION refund_result(r text, outcome text, ref text, err text)
REVOKE ALL ON FUNCTION public.refund_result(r text, outcome text, ref text, err text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.refund_result(r text, outcome text, ref text, err text) TO service_role;

-- ACL: FUNCTION return_spent(b text, who uuid, why text, keep integer, pay text)
REVOKE ALL ON FUNCTION public.return_spent(b text, who uuid, why text, keep integer, pay text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.return_spent(b text, who uuid, why text, keep integer, pay text) TO service_role;

-- ACL: FUNCTION settle_payment(txn text, ok boolean, provider_ref text, paid_amount integer, paid_method public.pay_method)
REVOKE ALL ON FUNCTION public.settle_payment(txn text, ok boolean, provider_ref text, paid_amount integer, paid_method public.pay_method) FROM PUBLIC;
GRANT ALL ON FUNCTION public.settle_payment(txn text, ok boolean, provider_ref text, paid_amount integer, paid_method public.pay_method) TO service_role;

-- ACL: FUNCTION share_paid(b text, who uuid, pay public.payments, used integer)
REVOKE ALL ON FUNCTION public.share_paid(b text, who uuid, pay public.payments, used integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.share_paid(b text, who uuid, pay public.payments, used integer) TO service_role;

-- ACL: FUNCTION share_payment_failed()
REVOKE ALL ON FUNCTION public.share_payment_failed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.share_payment_failed() TO service_role;

-- ACL: FUNCTION share_quote(b text)
REVOKE ALL ON FUNCTION public.share_quote(b text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.share_quote(b text) TO service_role;

-- ACL: FUNCTION spend_credit(u uuid, b text, t text, total integer, pay text, title text)
REVOKE ALL ON FUNCTION public.spend_credit(u uuid, b text, t text, total integer, pay text, title text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.spend_credit(u uuid, b text, t text, total integer, pay text, title text) TO service_role;

-- ACL: FUNCTION start_payment(purpose public.payment_purpose, ref text, method public.pay_method, asked integer)
REVOKE ALL ON FUNCTION public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method, asked integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.start_payment(purpose public.payment_purpose, ref text, method public.pay_method, asked integer) TO service_role;

-- ACL: FUNCTION tell_refund_sent()
REVOKE ALL ON FUNCTION public.tell_refund_sent() FROM PUBLIC;
GRANT ALL ON FUNCTION public.tell_refund_sent() TO service_role;

-- ACL: FUNCTION turf_credit(u uuid, t text)
REVOKE ALL ON FUNCTION public.turf_credit(u uuid, t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.turf_credit(u uuid, t text) TO service_role;

-- ACL: TABLE credits
GRANT ALL ON TABLE public.credits TO service_role;

-- ACL: TABLE fees
GRANT ALL ON TABLE public.fees TO service_role;

-- ACL: TABLE payout_batches
GRANT ALL ON TABLE public.payout_batches TO service_role;

-- ACL: TABLE payout_lines
GRANT ALL ON TABLE public.payout_lines TO service_role;

-- ACL: TABLE refunds
GRANT ALL ON TABLE public.refunds TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.payments IS 'Money · one payment, tied to exactly what it pays for (a share, a booking, a drink, or money at the desk)';
COMMENT ON TABLE public.credits IS 'Money · LineUp credit given or spent; a player''s balance is the sum';
COMMENT ON TABLE public.fees IS 'Money · LineUp''s ৳50 cut when a team cancels early';
COMMENT ON TABLE public.refunds IS 'Money · money owed back on a payment, and whether it has been sent';
COMMENT ON TABLE public.payout_batches IS 'Money · one payout to a turf for a period';
COMMENT ON TABLE public.payout_lines IS 'Money · what makes up a payout: games played, expired credit, desk and drinks sales, refunds';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.credits TO authenticated;
GRANT SELECT ON TABLE public.fees TO authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;
GRANT SELECT ON TABLE public.payout_batches TO authenticated;
GRANT SELECT ON TABLE public.payout_lines TO authenticated;
GRANT SELECT ON TABLE public.refunds TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_payout(bt text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.build_payout(t text, from_night date, to_night date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.discard_payout(bt text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_payout_sent(bt text, ref text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_refund_sent(r text, ref text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.money_health() TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_share_with_credit(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.share_quote(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_payment(purpose payment_purpose, ref text, method pay_method, asked integer) TO authenticated;
