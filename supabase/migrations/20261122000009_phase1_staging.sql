-- LineUp database · Phase 1 on staging
--
-- Booking without money, and invite links that can't be guessed, replayed after
-- they expire, or read back from the database.
--
-- 1. Demo reservations. While app_settings.demo_reservations is 'on', whoever
--    booked a forming game can confirm it with no payment. It is marked demo,
--    never has paid shares, and is left out of payouts and revenue. LineUp turns
--    the setting off before real money starts.
-- 2. Invite links are stored as a SHA-256 digest with an expiry, and can be
--    revoked. The code itself is only ever returned to the person who made it.

SET check_function_bodies = false;

-- ---------- Settings LineUp changes, not players ----------

CREATE TABLE public.app_settings (
    key text PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.app_settings TO service_role;
COMMENT ON TABLE public.app_settings IS 'Operations · switches LineUp sets for the whole app, such as demo reservations on staging (server only)';
INSERT INTO public.app_settings (key, value) VALUES ('demo_reservations', 'on') ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.setting_on(k text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select coalesce((select s.value = 'on' from public.app_settings s where s.key = k), false) $$;
REVOKE ALL ON FUNCTION public.setting_on(k text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.setting_on(k text) TO authenticated;

-- ---------- Demo reservations ----------

ALTER TABLE public.bookings ADD COLUMN demo boolean DEFAULT false NOT NULL;
COMMENT ON COLUMN public.bookings.demo IS 'Confirmed without payment while demo reservations are on. Never revenue, never paid out.';
GRANT SELECT (demo) ON TABLE public.bookings TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_demo(b text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
begin
  perform public.assert_good_standing();
  if not public.setting_on('demo_reservations') then
    raise exception 'Booking without payment is switched off' using errcode = '42501';
  end if;
  select * into k from public.bookings where id = b for update;
  if not found or k.status <> 'forming' or k.cancelled_at is not null then
    raise exception 'That game isn''t waiting to be booked' using errcode = '22023';
  end if;
  if k.booked_by is distinct from u and not public.is_turf_staff(k.turf_id) then
    raise exception 'Only whoever booked it confirms it' using errcode = '42501';
  end if;
  if exists (select 1 from public.booking_players p where p.booking_id = b and p.paid_at is not null) then
    raise exception 'Someone has already paid for this game' using errcode = '22023';
  end if;
  update public.bookings set status = 'confirmed', demo = true, hold_until = null where id = b;
end $$;
REVOKE ALL ON FUNCTION public.confirm_demo(b text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_demo(b text) TO authenticated;

CREATE OR REPLACE FUNCTION public.demo_reservations_on() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$ select public.setting_on('demo_reservations') $$;
REVOKE ALL ON FUNCTION public.demo_reservations_on() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.demo_reservations_on() TO authenticated;

-- Cancelling a demo reservation frees the slot at once, with nothing to refund.
CREATE OR REPLACE FUNCTION public.cancel_booking(b text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  if public.slot_at(k.night, k.hour) < now() then
    raise exception 'The slot has started, so it can''t be cancelled' using errcode = '22023';
  end if;
  -- A game still filling, a demo reservation, or the turf calling it off: everyone gets everything back,
  -- and the slot is free again the moment this transaction commits.
  if k.status = 'forming' or k.demo or (public.is_turf_staff(k.turf_id) and k.booked_by is distinct from u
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
  update public.bookings set status = 'cancelled', cancelled_at = now(), hold_until = null where id = b;
  update public.solo_requests set status = 'waiting', booking_id = null where booking_id = b and status = 'matched';
  return mine;
end $$;

-- A demo reservation is never paid out.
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
  where k.turf_id = t and k.kind in ('squad', 'kickoff') and k.status = 'confirmed' and not k.demo and k.cancelled_at is null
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

-- ---------- Invite links: a digest, an expiry, and revocation ----------

ALTER TABLE public.booking_invites DROP CONSTRAINT booking_invites_pkey;
ALTER TABLE public.booking_invites DROP COLUMN code;
ALTER TABLE public.booking_invites
    ADD COLUMN id text DEFAULT (gen_random_uuid())::text NOT NULL,
    ADD COLUMN token_hash text NOT NULL,
    ADD COLUMN created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN created_at timestamp with time zone DEFAULT now() NOT NULL,
    ADD COLUMN expires_at timestamp with time zone NOT NULL,
    ADD COLUMN revoked_at timestamp with time zone,
    ADD CONSTRAINT booking_invites_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'));
ALTER TABLE public.booking_invites ADD CONSTRAINT booking_invites_pkey PRIMARY KEY (id);
CREATE UNIQUE INDEX booking_invites_token ON public.booking_invites USING btree (token_hash);
COMMENT ON TABLE public.booking_invites IS 'Booking · an invite link into a game (or one side of a Kickoff), kept only as a digest, with an expiry';

CREATE OR REPLACE FUNCTION public.invite_digest(code text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select encode(sha256(convert_to(lower(trim(coalesce(code, ''))), 'UTF8')), 'hex') $$;
REVOKE ALL ON FUNCTION public.invite_digest(code text) FROM PUBLIC, anon, authenticated;

-- A fresh link, valid until kick-off (at most a week). Only its digest is kept.
CREATE OR REPLACE FUNCTION public.new_invite(b text, s public.side) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  c text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  k public.bookings;
begin
  select * into k from public.bookings where id = b;
  insert into public.booking_invites (booking_id, side, token_hash, created_by, expires_at)
  values (b, s, public.invite_digest(c), auth.uid(), least(coalesce(k.starts_at, now() + interval '7 days'), now() + interval '7 days'));
  return c;
end $$;
REVOKE ALL ON FUNCTION public.new_invite(b text, s public.side) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.join_booking(code text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  i public.booking_invites;
  k public.bookings;
  s public.side;
  on_a integer;
  on_b integer;
  limit_side integer;
begin
  perform public.assert_good_standing();
  perform public.expire_holds();
  -- Links are stored only as a digest: a forged code matches nothing, and an expired or revoked one is refused.
  select * into i from public.booking_invites x
  where x.token_hash = public.invite_digest(join_booking.code) and x.revoked_at is null and x.expires_at > now();
  if not found then
    raise exception 'That invite link doesn''t work any more' using errcode = 'P0002';
  end if;
  select * into k from public.bookings where id = i.booking_id for update;
  if k.status <> 'forming' then
    raise exception 'That game isn''t taking players' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = u) then
    return k.id;
  end if;
  if exists (select 1 from public.blocks x join public.booking_players p on p.booking_id = k.id
    where (x.blocker_id = p.profile_id and x.blocked_id = u) or (x.blocker_id = u and x.blocked_id = p.profile_id)) then
    raise exception 'You can''t join this game' using errcode = '42501';
  end if;
  select count(*) filter (where side = 'A'), count(*) filter (where side = 'B') into on_a, on_b from public.booking_players where booking_id = k.id;
  if k.kind = 'kickoff' then
    s := i.side;
    -- Two spots a side are for solo players.
    limit_side := public.team_core(k.per_side);
    if (case s when 'A' then on_a else on_b end) - (select count(*) from public.booking_players p where p.booking_id = k.id and p.side = s and p.via = 'solo') >= limit_side then
      raise exception 'Your side has its % players. LineUp adds the last two', limit_side using errcode = '22023';
    end if;
  else
    s := case when on_a <= on_b then 'A' else 'B' end;
    if on_a + on_b >= 2 * k.per_side then
      raise exception 'That game is full' using errcode = '23505';
    end if;
  end if;
  insert into public.booking_players (booking_id, profile_id, added_by, side, via, team_id)
  values (k.id, u, u, s, case when k.kind = 'kickoff' then 'team' else 'friend' end, case s when 'A' then k.team_id else k.team_b end);
  -- Joining from a link makes you friends with whoever sent it.
  insert into public.friends (profile_id, friend_id, via)
  select u, k.booked_by, 'referral' where k.booked_by is not null and k.booked_by <> u
  on conflict (profile_id, friend_id) do update set status = 'accepted';
  insert into public.friends (profile_id, friend_id, via)
  select k.booked_by, u, 'referral' where k.booked_by is not null and k.booked_by <> u
  on conflict (profile_id, friend_id) do update set status = 'accepted';
  perform public.match_solos();
  return k.id;
end $$;
REVOKE ALL ON FUNCTION public.join_booking(code text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_booking(code text) TO authenticated;

-- Another link to share. Anyone in a forming game can ask; a Kickoff link joins your own side.
CREATE OR REPLACE FUNCTION public.share_invite(b text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k public.bookings;
  mine public.side;
begin
  perform public.assert_good_standing();
  select * into k from public.bookings where id = b;
  select p.side into mine from public.booking_players p where p.booking_id = b and p.profile_id = u;
  if not found or mine is null then
    raise exception 'Only players in this game can share it' using errcode = '42501';
  end if;
  if k.status <> 'forming' then
    raise exception 'That game isn''t taking players' using errcode = '22023';
  end if;
  return public.new_invite(b, case when k.kind = 'kickoff' then mine end);
end $$;
REVOKE ALL ON FUNCTION public.share_invite(b text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_invite(b text) TO authenticated;

-- The organiser stops every link out there; people already in stay in.
CREATE OR REPLACE FUNCTION public.revoke_invites(b text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  n integer;
begin
  if not exists (select 1 from public.bookings k where k.id = b and (k.booked_by = public.me() or public.is_turf_staff(k.turf_id))) then
    raise exception 'Only whoever booked it can stop its links' using errcode = '42501';
  end if;
  update public.booking_invites set revoked_at = now() where booking_id = b and revoked_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
REVOKE ALL ON FUNCTION public.revoke_invites(b text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_invites(b text) TO authenticated;
