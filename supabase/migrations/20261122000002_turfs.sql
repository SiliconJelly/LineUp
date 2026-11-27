-- LineUp database · Turfs
--
-- The pitches and the people who run them: listing and proving a turf, its fixed 1, 1½ and 2 hour rate card, owner ID checks, and time the turf blocks or sells at the desk.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: claim_turf(text)
CREATE OR REPLACE FUNCTION public.claim_turf(t text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  mine text;
  listed text;
begin
  select contact_phone into listed from public.turfs where id = t;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.turf_staff where turf_id = t and profile_id = u) then
    return 'approved';
  end if;
  select phone into mine from public.profiles where id = u;
  if listed is not null and mine = public.normal_phone(listed) then
    insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
    update public.profiles set role = 'owner' where id = u;
    return 'approved';
  end if;
  insert into public.turf_claims (turf_id, profile_id, phone) values (t, u, mine) on conflict (turf_id, profile_id) do nothing;
  return 'pending';
end $$;

REVOKE ALL ON FUNCTION public.claim_turf(t text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: is_turf_staff(text)
CREATE OR REPLACE FUNCTION public.is_turf_staff(t text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.turf_staff s where s.turf_id = t and s.profile_id = (select auth.uid()));
$$;

REVOKE ALL ON FUNCTION public.is_turf_staff(t text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: register_turf(text, text, text, integer, smallint[], double precision, double precision, public.pitch_format[], boolean)
CREATE OR REPLACE FUNCTION public.register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats public.pitch_format[] DEFAULT '{5-a-side}'::public.pitch_format[], rooftop boolean DEFAULT false) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  t text;
begin
  -- The owner's hourly price seeds the rate card; LineUp agrees and fixes the real card before the turf goes live.
  insert into public.turfs (name, area, address, rate_60, rate_90, rate_120, slot_hours, lat, lng, formats, rooftop, contact_phone, verified_at)
  values (name, area, address, price, (round(price * 1.4 / 50.0) * 50)::integer, (round(price * 1.8 / 50.0) * 50)::integer, coalesce(nullif(hours, '{}'), '{18,19,20,21,22,23}'), lat, lng, formats, rooftop,
    (select phone from public.profiles where id = u), null)
  returning id into t;
  insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
  update public.profiles set role = 'owner' where id = u;
  return t;
end $$;

REVOKE ALL ON FUNCTION public.register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats public.pitch_format[], rooftop boolean) FROM PUBLIC, anon, authenticated;

-- FUNCTION: review_kyc(text, boolean, text)
CREATE OR REPLACE FUNCTION public.review_kyc(k text, approve boolean, note text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.owner_kyc;
begin
  update public.owner_kyc set status = case when approve then 'verified' else 'rejected' end, note = review_kyc.note, reviewed_at = now()
  where id = k returning * into x;
  if not found then
    raise exception 'Unknown verification' using errcode = 'P0002';
  end if;
  if approve then
    update public.turfs set verified_at = coalesce(verified_at, now()) where id = x.turf_id;
    insert into public.turf_staff (turf_id, profile_id, role) values (x.turf_id, x.profile_id, 'owner') on conflict do nothing;
    update public.turf_claims set status = 'approved' where turf_id = x.turf_id and profile_id = x.profile_id;
    update public.profiles set role = 'owner' where id = x.profile_id;
  end if;
end $$;

REVOKE ALL ON FUNCTION public.review_kyc(k text, approve boolean, note text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: submit_kyc(text, text, text, jsonb, text, text, text)
CREATE OR REPLACE FUNCTION public.submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  u uuid := public.me();
  k text;
  key text;
  path text;
begin
  if not (public.is_turf_staff(t) or exists (select 1 from public.turf_claims c where c.turf_id = t and c.profile_id = u and c.status = 'pending')) then
    raise exception 'List or claim the turf first' using errcode = '42501';
  end if;
  if regexp_replace(nid, '\D', '', 'g') !~ '^([0-9]{10}|[0-9]{13}|[0-9]{17})$' then
    raise exception 'Your NID number is 10, 13 or 17 digits' using errcode = '22023';
  end if;
  if not (docs ? 'nid_front' and docs ? 'nid_back' and docs ? 'selfie') then
    raise exception 'Add both sides of your ID and a selfie holding it' using errcode = '22023';
  end if;
  -- Photos must be ones you uploaded, in your own folder.
  for key, path in select * from jsonb_each_text(docs) loop
    if key not in ('nid_front', 'nid_back', 'selfie', 'licence') or path not like u::text || '/%' then
      raise exception 'Unexpected document %', key using errcode = '22023';
    end if;
  end loop;
  insert into public.owner_kyc (turf_id, profile_id, legal_name, nid_number, docs, payout_method, payout_account, payout_name)
  values (t, u, trim(submit_kyc.legal_name), regexp_replace(nid, '\D', '', 'g'), docs, submit_kyc.payout_method, trim(submit_kyc.payout_account), trim(submit_kyc.payout_name))
  on conflict (turf_id, profile_id) do update set
    legal_name = excluded.legal_name, nid_number = excluded.nid_number, docs = excluded.docs,
    payout_method = excluded.payout_method, payout_account = excluded.payout_account, payout_name = excluded.payout_name,
    status = 'submitted', note = null, submitted_at = now(), reviewed_at = null
  returning id into k;
  return k;
end $_$;

REVOKE ALL ON FUNCTION public.submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_availability(text, date)
CREATE OR REPLACE FUNCTION public.turf_availability(t text, n date) RETURNS TABLE(hour smallint, state text, minutes_free smallint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.turfs;
  h smallint;
  r tstzrange;
  st text;
begin
  select * into x from public.turfs where id = t;
  if not found then
    return;
  end if;
  foreach h in array x.slot_hours loop
    r := tstzrange(public.slot_at(n, h), public.slot_until(n, h, 60::smallint));
    st := 'free';
    if lower(r) < now() then
      st := 'past';
    elsif exists (select 1 from public.turf_blocks k where k.turf_id = t and tstzrange(k.starts_at, k.ends_at) && r) then
      st := 'blocked';
    elsif exists (
      select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null and k.status = 'confirmed'
        and tstzrange(k.starts_at, k.ends_at) && r
    ) then
      st := 'booked';
    elsif exists (
      select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null and k.status = 'forming'
        and tstzrange(k.starts_at, k.ends_at) && r
    ) or exists (select 1 from public.lobbies l where l.turf_id = t and l.night = n and l.hour = h and l.status = 'open') then
      st := 'held';
    end if;
    hour := h;
    state := st;
    -- A 1½ or 2 hour game also needs the next hour open and free.
    minutes_free := case when st <> 'free' then 0 else 60 end;
    if st = 'free' and (h + 1) % 24 = any (x.slot_hours) then
      minutes_free := coalesce((
        select max(m) from unnest(array[90, 120]::smallint[]) m
        where not exists (
            select 1 from public.bookings k where k.turf_id = t and k.cancelled_at is null
              and tstzrange(k.starts_at, k.ends_at) && tstzrange(public.slot_at(n, h), public.slot_until(n, h, m)))
          and not exists (
            select 1 from public.turf_blocks k where k.turf_id = t
              and tstzrange(k.starts_at, k.ends_at) && tstzrange(public.slot_at(n, h), public.slot_until(n, h, m)))
      ), 60);
    end if;
    return next;
  end loop;
end $$;

REVOKE ALL ON FUNCTION public.turf_availability(t text, n date) FROM PUBLIC, anon, authenticated;

-- FUNCTION: slot_rate(text, integer)
-- What a 1, 1½ or 2 hour slot costs at the turf: its rate card, agreed with LineUp.
CREATE OR REPLACE FUNCTION public.slot_rate(t text, minutes integer) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case minutes when 60 then x.rate_60 when 90 then x.rate_90 when 120 then x.rate_120 end
  from public.turfs x where x.id = t;
$$;

REVOKE ALL ON FUNCTION public.slot_rate(t text, minutes integer) FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_block_rules()
-- A walk-in is one of the turf's slot lengths at its agreed price, and
-- nothing the turf adds may run into a booking or another of its own blocks.
CREATE OR REPLACE FUNCTION public.turf_block_rules() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  m integer := round(extract(epoch from new.ends_at - new.starts_at) / 60);
  r tstzrange := tstzrange(new.starts_at, new.ends_at, '[)');
begin
  if new.kind = 'walkin' then
    if m not in (60, 90, 120) then
      raise exception 'A walk-in runs 1, 1½ or 2 hours' using errcode = '22023';
    end if;
    new.price := public.slot_rate(new.turf_id, m);
  else
    new.price := null;
  end if;
  if new.source = 'owner' then
    if exists (
      select 1 from public.bookings k
      where k.turf_id = new.turf_id and k.cancelled_at is null and k.status <> 'cancelled'
        and tstzrange(k.starts_at, k.ends_at) && r
    ) or exists (
      select 1 from public.turf_blocks b
      where b.turf_id = new.turf_id and b.id <> new.id and tstzrange(b.starts_at, b.ends_at, '[)') && r
    ) then
      raise exception 'That time runs into another booking' using errcode = '23505';
    end if;
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.turf_block_rules() FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_must_be_verified()
CREATE OR REPLACE FUNCTION public.turf_must_be_verified() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from public.turfs where id = new.turf_id and verified_at is not null) then
    raise exception 'This turf isn''t taking bookings yet' using errcode = '22023';
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.turf_must_be_verified() FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_night(text, date)
CREATE OR REPLACE FUNCTION public.turf_night(t text, n date DEFAULT NULL::date) RETURNS TABLE(hour smallint, taken boolean, team_id text, lobby_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select h.hour,
    b.id is not null,
    b.team_id,
    l.id
  from public.turfs x
  cross join lateral unnest(x.slot_hours) as h(hour)
  left join public.bookings b on b.turf_id = x.id and b.night = coalesce(n, public.night_of()) and b.hour = h.hour and b.cancelled_at is null
  left join public.lobbies l on l.turf_id = x.id and l.night = coalesce(n, public.night_of()) and l.hour = h.hour and l.status = 'open'
  where x.id = t
  order by case when h.hour < 6 then h.hour + 24 else h.hour end;
$$;

REVOKE ALL ON FUNCTION public.turf_night(t text, n date) FROM PUBLIC, anon, authenticated;

-- FUNCTION: turf_nights(date)
CREATE OR REPLACE FUNCTION public.turf_nights(n date DEFAULT NULL::date) RETURNS TABLE(turf_id text, hour smallint, taken boolean, team_id text, lobby_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select x.id, h.hour, b.id is not null, b.team_id, l.id
  from public.turfs x
  cross join lateral unnest(x.slot_hours) as h(hour)
  left join public.bookings b on b.turf_id = x.id and b.night = coalesce(n, public.night_of()) and b.hour = h.hour and b.cancelled_at is null
  left join public.lobbies l on l.turf_id = x.id and l.night = coalesce(n, public.night_of()) and l.hour = h.hour and l.status = 'open'
  where x.verified_at is not null;
$$;

REVOKE ALL ON FUNCTION public.turf_nights(n date) FROM PUBLIC, anon, authenticated;

-- TABLE: owner_kyc
CREATE TABLE IF NOT EXISTS public.owner_kyc (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    profile_id uuid NOT NULL,
    legal_name text NOT NULL,
    nid_number text NOT NULL,
    docs jsonb DEFAULT '{}'::jsonb NOT NULL,
    payout_method text NOT NULL,
    payout_account text NOT NULL,
    payout_name text NOT NULL,
    status text DEFAULT 'submitted'::text NOT NULL,
    note text,
    submitted_at timestamp with time zone DEFAULT now() NOT NULL,
    reviewed_at timestamp with time zone,
    CONSTRAINT owner_kyc_docs_check CHECK ((jsonb_typeof(docs) = 'object'::text)),
    CONSTRAINT owner_kyc_legal_name_check CHECK (((char_length(legal_name) >= 2) AND (char_length(legal_name) <= 80))),
    CONSTRAINT owner_kyc_nid_number_check CHECK ((nid_number ~ '^([0-9]{10}|[0-9]{13}|[0-9]{17})$'::text)),
    CONSTRAINT owner_kyc_note_check CHECK ((char_length(note) <= 280)),
    CONSTRAINT owner_kyc_payout_account_check CHECK (((char_length(payout_account) >= 6) AND (char_length(payout_account) <= 40))),
    CONSTRAINT owner_kyc_payout_method_check CHECK ((payout_method = ANY (ARRAY['bKash'::text, 'Nagad'::text, 'Rocket'::text, 'Bank'::text]))),
    CONSTRAINT owner_kyc_payout_name_check CHECK (((char_length(payout_name) >= 2) AND (char_length(payout_name) <= 80))),
    CONSTRAINT owner_kyc_status_check CHECK ((status = ANY (ARRAY['submitted'::text, 'verified'::text, 'rejected'::text])))
);

REVOKE ALL ON TABLE public.owner_kyc FROM anon, authenticated;

-- TABLE: turf_blocks
CREATE TABLE IF NOT EXISTS public.turf_blocks (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    title text DEFAULT 'Blocked'::text NOT NULL,
    source text DEFAULT 'owner'::text NOT NULL,
    external_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'block'::text NOT NULL,
    price integer,
    CONSTRAINT turf_blocks_kind_check CHECK ((kind = ANY (ARRAY['block'::text, 'walkin'::text]))),
    CONSTRAINT turf_blocks_price_check CHECK (((price >= 0) AND (price <= 1000000))),
    CONSTRAINT turf_blocks_check CHECK ((ends_at > starts_at)),
    CONSTRAINT turf_blocks_source_check CHECK ((source = ANY (ARRAY['owner'::text, 'calendar'::text]))),
    CONSTRAINT turf_blocks_title_check CHECK (((char_length(title) >= 1) AND (char_length(title) <= 120)))
);

REVOKE ALL ON TABLE public.turf_blocks FROM anon, authenticated;

-- TABLE: turf_calendars
CREATE TABLE IF NOT EXISTS public.turf_calendars (
    turf_id text NOT NULL,
    calendar_id text NOT NULL,
    share_with text NOT NULL,
    synced_at timestamp with time zone,
    CONSTRAINT turf_calendars_share_with_check CHECK ((share_with ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'::text))
);

REVOKE ALL ON TABLE public.turf_calendars FROM anon, authenticated;

-- TABLE: turf_claims
CREATE TABLE IF NOT EXISTS public.turf_claims (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    turf_id text NOT NULL,
    profile_id uuid NOT NULL,
    phone text,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT turf_claims_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))
);

REVOKE ALL ON TABLE public.turf_claims FROM anon, authenticated;

-- TABLE: turf_staff
CREATE TABLE IF NOT EXISTS public.turf_staff (
    turf_id text NOT NULL,
    profile_id uuid NOT NULL,
    role text DEFAULT 'owner'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT turf_staff_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text])))
);

REVOKE ALL ON TABLE public.turf_staff FROM anon, authenticated;

-- TABLE: turfs
CREATE TABLE IF NOT EXISTS public.turfs (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    name text NOT NULL,
    area text NOT NULL,
    address text NOT NULL,
    rooftop boolean DEFAULT false NOT NULL,
    formats public.pitch_format[] DEFAULT '{5-a-side}'::public.pitch_format[] NOT NULL,
    rate_60 integer NOT NULL,
    rate_90 integer NOT NULL,
    rate_120 integer NOT NULL,
    rating numeric(2,1) DEFAULT 0 NOT NULL,
    amenities text[] DEFAULT '{}'::text[] NOT NULL,
    slot_hours smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    contact_phone text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    verified_at timestamp with time zone DEFAULT now(),
    cancel_hours smallint DEFAULT 48 NOT NULL,
    cancel_fee integer DEFAULT 50 NOT NULL,
    CONSTRAINT turfs_cancel_fee_check CHECK (((cancel_fee >= 0) AND (cancel_fee <= 1000))),
    CONSTRAINT turfs_cancel_hours_check CHECK (((cancel_hours >= 0) AND (cancel_hours <= 168))),
    CONSTRAINT turfs_lat_check CHECK (((lat >= ('-90'::integer)::double precision) AND (lat <= (90)::double precision))),
    CONSTRAINT turfs_lng_check CHECK (((lng >= ('-180'::integer)::double precision) AND (lng <= (180)::double precision))),
    CONSTRAINT turfs_name_check CHECK (((char_length(name) >= 2) AND (char_length(name) <= 80))),
    CONSTRAINT turfs_rate_60_check CHECK (((rate_60 >= 100) AND (rate_60 <= 100000))),
    CONSTRAINT turfs_rate_90_check CHECK (((rate_90 >= 100) AND (rate_90 <= 150000))),
    CONSTRAINT turfs_rate_120_check CHECK (((rate_120 >= 100) AND (rate_120 <= 200000))),
    CONSTRAINT turfs_rating_check CHECK (((rating >= (0)::numeric) AND (rating <= (5)::numeric)))
);

REVOKE ALL ON TABLE public.turfs FROM anon, authenticated;

-- CONSTRAINT: owner_kyc owner_kyc_pkey
ALTER TABLE ONLY public.owner_kyc
    ADD CONSTRAINT owner_kyc_pkey PRIMARY KEY (id);

-- CONSTRAINT: owner_kyc owner_kyc_turf_id_profile_id_key
ALTER TABLE ONLY public.owner_kyc
    ADD CONSTRAINT owner_kyc_turf_id_profile_id_key UNIQUE (turf_id, profile_id);

-- CONSTRAINT: turf_blocks turf_blocks_pkey
ALTER TABLE ONLY public.turf_blocks
    ADD CONSTRAINT turf_blocks_pkey PRIMARY KEY (id);

-- CONSTRAINT: turf_blocks turf_blocks_turf_id_external_id_key
ALTER TABLE ONLY public.turf_blocks
    ADD CONSTRAINT turf_blocks_turf_id_external_id_key UNIQUE (turf_id, external_id);

-- CONSTRAINT: turf_calendars turf_calendars_pkey
ALTER TABLE ONLY public.turf_calendars
    ADD CONSTRAINT turf_calendars_pkey PRIMARY KEY (turf_id);

-- CONSTRAINT: turf_claims turf_claims_pkey
ALTER TABLE ONLY public.turf_claims
    ADD CONSTRAINT turf_claims_pkey PRIMARY KEY (id);

-- CONSTRAINT: turf_claims turf_claims_turf_id_profile_id_key
ALTER TABLE ONLY public.turf_claims
    ADD CONSTRAINT turf_claims_turf_id_profile_id_key UNIQUE (turf_id, profile_id);

-- CONSTRAINT: turf_staff turf_staff_pkey
ALTER TABLE ONLY public.turf_staff
    ADD CONSTRAINT turf_staff_pkey PRIMARY KEY (turf_id, profile_id);

-- CONSTRAINT: turfs turfs_pkey
ALTER TABLE ONLY public.turfs
    ADD CONSTRAINT turfs_pkey PRIMARY KEY (id);

-- INDEX: turf_blocks_turf
CREATE INDEX turf_blocks_turf ON public.turf_blocks USING btree (turf_id, starts_at);

-- INDEX: turf_staff_profile
CREATE INDEX turf_staff_profile ON public.turf_staff USING btree (profile_id);

-- TRIGGER: turf_blocks turf_blocks_rules
CREATE OR REPLACE TRIGGER turf_blocks_rules BEFORE INSERT OR UPDATE OF starts_at, ends_at, kind ON public.turf_blocks FOR EACH ROW EXECUTE FUNCTION public.turf_block_rules();

-- TRIGGER: owner_kyc audit_owner_kyc
CREATE OR REPLACE TRIGGER audit_owner_kyc AFTER INSERT OR DELETE OR UPDATE ON public.owner_kyc FOR EACH ROW EXECUTE FUNCTION public.audit_row('id');

-- TRIGGER: turf_staff audit_turf_staff
CREATE OR REPLACE TRIGGER audit_turf_staff AFTER INSERT OR DELETE OR UPDATE ON public.turf_staff FOR EACH ROW EXECUTE FUNCTION public.audit_row('turf_id');

-- FK CONSTRAINT: owner_kyc owner_kyc_profile_id_fkey
ALTER TABLE ONLY public.owner_kyc
    ADD CONSTRAINT owner_kyc_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: owner_kyc owner_kyc_turf_id_fkey
ALTER TABLE ONLY public.owner_kyc
    ADD CONSTRAINT owner_kyc_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_blocks turf_blocks_turf_id_fkey
ALTER TABLE ONLY public.turf_blocks
    ADD CONSTRAINT turf_blocks_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_calendars turf_calendars_turf_id_fkey
ALTER TABLE ONLY public.turf_calendars
    ADD CONSTRAINT turf_calendars_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_claims turf_claims_profile_id_fkey
ALTER TABLE ONLY public.turf_claims
    ADD CONSTRAINT turf_claims_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_claims turf_claims_turf_id_fkey
ALTER TABLE ONLY public.turf_claims
    ADD CONSTRAINT turf_claims_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_staff turf_staff_profile_id_fkey
ALTER TABLE ONLY public.turf_staff
    ADD CONSTRAINT turf_staff_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: turf_staff turf_staff_turf_id_fkey
ALTER TABLE ONLY public.turf_staff
    ADD CONSTRAINT turf_staff_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE CASCADE;

-- POLICY: turfs Anyone sees verified turfs
CREATE POLICY "Anyone sees verified turfs" ON public.turfs FOR SELECT TO anon USING ((verified_at IS NOT NULL));

-- POLICY: turfs Signed-in people see verified turfs, staff see their own
CREATE POLICY "Signed-in people see verified turfs, staff see their own" ON public.turfs FOR SELECT TO authenticated USING (((verified_at IS NOT NULL) OR public.is_turf_staff(id)));

-- POLICY: turf_blocks Staff add blocks
CREATE POLICY "Staff add blocks" ON public.turf_blocks FOR INSERT TO authenticated WITH CHECK ((public.is_turf_staff(turf_id) AND (source = 'owner'::text)));

-- POLICY: turfs Staff edit their turf
CREATE POLICY "Staff edit their turf" ON public.turfs FOR UPDATE TO authenticated USING (public.is_turf_staff(id)) WITH CHECK (public.is_turf_staff(id));

-- POLICY: turf_blocks Staff move their blocks
CREATE POLICY "Staff move their blocks" ON public.turf_blocks FOR UPDATE TO authenticated USING ((public.is_turf_staff(turf_id) AND (source = 'owner'::text))) WITH CHECK ((public.is_turf_staff(turf_id) AND (source = 'owner'::text)));

-- POLICY: turf_blocks Staff remove their blocks
CREATE POLICY "Staff remove their blocks" ON public.turf_blocks FOR DELETE TO authenticated USING ((public.is_turf_staff(turf_id) AND (source = 'owner'::text)));

-- POLICY: turf_blocks Staff see their blocks
CREATE POLICY "Staff see their blocks" ON public.turf_blocks FOR SELECT TO authenticated USING (public.is_turf_staff(turf_id));

-- POLICY: turf_calendars Staff see their calendar
CREATE POLICY "Staff see their calendar" ON public.turf_calendars FOR SELECT TO authenticated USING (public.is_turf_staff(turf_id));

-- POLICY: turf_staff Staff see their turf's staff
CREATE POLICY "Staff see their turf's staff" ON public.turf_staff FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_turf_staff(turf_id)));

-- POLICY: turf_claims You see your claims
CREATE POLICY "You see your claims" ON public.turf_claims FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: owner_kyc You see your own verification
CREATE POLICY "You see your own verification" ON public.owner_kyc FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: owner_kyc
ALTER TABLE public.owner_kyc ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turf_blocks
ALTER TABLE public.turf_blocks ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turf_calendars
ALTER TABLE public.turf_calendars ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turf_claims
ALTER TABLE public.turf_claims ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turf_staff
ALTER TABLE public.turf_staff ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: turfs
ALTER TABLE public.turfs ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION claim_turf(t text)
REVOKE ALL ON FUNCTION public.claim_turf(t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_turf(t text) TO service_role;

-- ACL: FUNCTION is_turf_staff(t text)
REVOKE ALL ON FUNCTION public.is_turf_staff(t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_turf_staff(t text) TO service_role;

-- ACL: FUNCTION register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats public.pitch_format[], rooftop boolean)
REVOKE ALL ON FUNCTION public.register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats public.pitch_format[], rooftop boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats public.pitch_format[], rooftop boolean) TO service_role;

-- ACL: FUNCTION review_kyc(k text, approve boolean, note text)
REVOKE ALL ON FUNCTION public.review_kyc(k text, approve boolean, note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.review_kyc(k text, approve boolean, note text) TO service_role;

-- ACL: FUNCTION submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text)
REVOKE ALL ON FUNCTION public.submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text) TO service_role;

-- ACL: FUNCTION turf_availability(t text, n date)
REVOKE ALL ON FUNCTION public.turf_availability(t text, n date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.turf_availability(t text, n date) TO service_role;

-- ACL: FUNCTION turf_must_be_verified()
REVOKE ALL ON FUNCTION public.turf_must_be_verified() FROM PUBLIC;
GRANT ALL ON FUNCTION public.turf_must_be_verified() TO service_role;

-- ACL: FUNCTION turf_night(t text, n date)
REVOKE ALL ON FUNCTION public.turf_night(t text, n date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.turf_night(t text, n date) TO service_role;

-- ACL: FUNCTION turf_nights(n date)
REVOKE ALL ON FUNCTION public.turf_nights(n date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.turf_nights(n date) TO service_role;

-- ACL: TABLE owner_kyc
GRANT ALL ON TABLE public.owner_kyc TO service_role;













-- ACL: FUNCTION slot_rate(t text, minutes integer)
GRANT ALL ON FUNCTION public.slot_rate(t text, minutes integer) TO service_role;

-- ACL: FUNCTION turf_block_rules()
GRANT ALL ON FUNCTION public.turf_block_rules() TO service_role;

-- ACL: TABLE turf_blocks
GRANT ALL ON TABLE public.turf_blocks TO service_role;





-- ACL: TABLE turf_calendars
GRANT ALL ON TABLE public.turf_calendars TO service_role;

-- ACL: TABLE turf_claims
GRANT ALL ON TABLE public.turf_claims TO service_role;

-- ACL: TABLE turf_staff
GRANT ALL ON TABLE public.turf_staff TO service_role;

-- ACL: TABLE turfs
GRANT ALL ON TABLE public.turfs TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.turfs IS 'Turfs · a pitch on LineUp, with its opening hours and the rate card agreed with LineUp';
COMMENT ON TABLE public.turf_staff IS 'Turfs · who runs a turf (owner or manager)';
COMMENT ON TABLE public.turf_claims IS 'Turfs · someone asking to manage a listed turf, waiting for review';
COMMENT ON TABLE public.owner_kyc IS 'Turfs · an owner''s ID check and where their payouts go';
COMMENT ON TABLE public.turf_blocks IS 'Turfs · time off sale: an owner''s block, a Google Calendar event, or a priced walk-in';
COMMENT ON TABLE public.turf_calendars IS 'Turfs · the Google Calendar a turf syncs with';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT DELETE, SELECT ON TABLE public.turf_blocks TO authenticated;
GRANT SELECT ON TABLE public.turf_calendars TO authenticated;
GRANT SELECT ON TABLE public.turf_claims TO authenticated;
GRANT SELECT ON TABLE public.turf_staff TO authenticated;
GRANT SELECT (docs, id, legal_name, note, payout_account, payout_method, payout_name, profile_id, reviewed_at, status, submitted_at, turf_id) ON TABLE public.owner_kyc TO authenticated;
GRANT INSERT (ends_at, kind, starts_at, title, turf_id) ON TABLE public.turf_blocks TO authenticated;
GRANT UPDATE (ends_at, kind, starts_at, title) ON TABLE public.turf_blocks TO authenticated;
GRANT SELECT (address, amenities, area, cancel_fee, cancel_hours, created_at, formats, id, lat, lng, name, rate_120, rate_60, rate_90, rating, rooftop, slot_hours, verified_at) ON TABLE public.turfs TO anon;
GRANT SELECT (address, amenities, area, cancel_fee, cancel_hours, created_at, formats, id, lat, lng, name, rate_120, rate_60, rate_90, rating, rooftop, slot_hours, verified_at) ON TABLE public.turfs TO authenticated;
GRANT UPDATE (address, amenities, formats, rooftop, slot_hours) ON TABLE public.turfs TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_turf(t text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_turf_staff(t text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_turf(name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision, formats pitch_format[], rooftop boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.slot_rate(t text, minutes integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_kyc(t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.turf_availability(t text, n date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turf_night(t text, n date) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.turf_nights(n date) TO anon, authenticated;
