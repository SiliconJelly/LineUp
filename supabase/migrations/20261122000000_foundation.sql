-- LineUp database · Foundation
--
-- Shared building blocks every use case relies on: enums, time helpers (a night runs 6 pm to 6 am Dhaka time), the audit trail, admin and standing checks.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
-- Nothing uses pg_net; an earlier setup left it in public.
DROP EXTENSION IF EXISTS pg_net;

-- TYPE: event_detail
CREATE TYPE public.event_detail AS ENUM (
    'penalty',
    'own_goal',
    'free_kick',
    'penalty_kick',
    'advantage',
    'second_yellow'
);

-- TYPE: game_event_type
CREATE TYPE public.game_event_type AS ENUM (
    'goal',
    'save',
    'yellow',
    'red',
    'foul',
    'sub',
    'kickoff',
    'halftime',
    'fulltime'
);

-- TYPE: game_result
CREATE TYPE public.game_result AS ENUM (
    'pending',
    'submitted',
    'confirmed',
    'disputed'
);

-- TYPE: game_status
CREATE TYPE public.game_status AS ENUM (
    'live',
    'break',
    'finished'
);

-- TYPE: pay_method
CREATE TYPE public.pay_method AS ENUM (
    'bKash',
    'Nagad',
    'Rocket',
    'Card',
    'Bank',
    'Bangla QR',
    'Cash'
);

-- TYPE: payment_purpose
CREATE TYPE public.payment_purpose AS ENUM (
    'booking',
    'desk',
    'vend',
    'share'
);

-- TYPE: payment_status
CREATE TYPE public.payment_status AS ENUM (
    'pending',
    'paid',
    'failed',
    'refunded'
);

-- TYPE: pitch_format
CREATE TYPE public.pitch_format AS ENUM (
    '5-a-side',
    '6-a-side',
    '7-a-side'
);

-- TYPE: position
CREATE TYPE public."position" AS ENUM (
    'GK',
    'DEF',
    'MID',
    'FWD'
);

-- TYPE: side
CREATE TYPE public.side AS ENUM (
    'A',
    'B'
);

-- TYPE: user_role
CREATE TYPE public.user_role AS ENUM (
    'player',
    'owner'
);

-- FUNCTION: assert_admin()
CREATE OR REPLACE FUNCTION public.assert_admin() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.is_admin() then
    raise exception 'Only LineUp staff can do that' using errcode = '42501';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.assert_admin() FROM PUBLIC, anon, authenticated;

-- FUNCTION: assert_good_standing()
CREATE OR REPLACE FUNCTION public.assert_good_standing() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if exists (select 1 from public.profiles p where p.id = auth.uid() and p.banned_until > now()) then
    raise exception 'This account can''t do that right now. Try again later' using errcode = '42501';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.assert_good_standing() FROM PUBLIC, anon, authenticated;

-- FUNCTION: assert_verified()
CREATE OR REPLACE FUNCTION public.assert_verified() RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  perform public.assert_good_standing();
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.verified_at is not null) then
    raise exception 'Connect Facebook and verify your number to invite friends' using errcode = '42501';
  end if;
end $$;

REVOKE ALL ON FUNCTION public.assert_verified() FROM PUBLIC, anon, authenticated;

-- FUNCTION: audit_row()
CREATE OR REPLACE FUNCTION public.audit_row() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  o jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  n jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
begin
  if tg_op = 'UPDATE' and o = n then
    return null;
  end if;
  insert into public.audit_log (actor, action, subject_table, subject_id, before, after)
  values (auth.uid(), lower(tg_op), tg_table_name, coalesce(n ->> tg_argv[0], o ->> tg_argv[0]), o, n);
  return null;
end $$;

REVOKE ALL ON FUNCTION public.audit_row() FROM PUBLIC, anon, authenticated;

-- FUNCTION: formation(smallint)
CREATE OR REPLACE FUNCTION public.formation(per_side smallint) RETURNS public."position"[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select (case per_side
    when 5 then array['GK', 'DEF', 'DEF', 'MID', 'FWD']
    when 6 then array['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD']
    else array['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'] end)::public.position[];
$$;

REVOKE ALL ON FUNCTION public.formation(per_side smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: is_admin()
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.admins a where a.profile_id = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;

-- FUNCTION: kit_palette()
CREATE OR REPLACE FUNCTION public.kit_palette() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select array['#C6F432', '#8B6CFF', '#F5F7F2', '#FF4D5E', '#3DDC8A', '#4F8BFF', '#FF5FB0', '#2A2F2A', '#2CCFD1'];
$$;

REVOKE ALL ON FUNCTION public.kit_palette() FROM PUBLIC, anon, authenticated;

-- FUNCTION: me()
CREATE OR REPLACE FUNCTION public.me() RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  u uuid := auth.uid();
begin
  if u is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  return u;
end $$;

REVOKE ALL ON FUNCTION public.me() FROM PUBLIC, anon, authenticated;

-- FUNCTION: metres_between(double precision, double precision, double precision, double precision)
CREATE OR REPLACE FUNCTION public.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) RETURNS double precision
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  -- Haversine.
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

REVOKE ALL ON FUNCTION public.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) FROM PUBLIC, anon, authenticated;

-- FUNCTION: night_of(timestamp with time zone)
CREATE OR REPLACE FUNCTION public.night_of(at timestamp with time zone DEFAULT now()) RETURNS date
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select ((at at time zone 'Asia/Dhaka') - interval '6 hours')::date;
$$;

REVOKE ALL ON FUNCTION public.night_of(at timestamp with time zone) FROM PUBLIC, anon, authenticated;

-- FUNCTION: normal_phone(text)
CREATE OR REPLACE FUNCTION public.normal_phone(p text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  -- 01712345678, 8801712345678 and +880 1712-345678 all become +8801712345678.
  select '+880' || right(regexp_replace(p, '\D', '', 'g'), 10);
$$;

REVOKE ALL ON FUNCTION public.normal_phone(p text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: slot_at(date, smallint)
CREATE OR REPLACE FUNCTION public.slot_at(n date, h smallint) RETURNS timestamp with time zone
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select ((n + case when h < 6 then 1 else 0 end)::timestamp + make_interval(hours => h::integer)) at time zone 'Asia/Dhaka';
$$;

REVOKE ALL ON FUNCTION public.slot_at(n date, h smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: slot_until(date, smallint, smallint)
CREATE OR REPLACE FUNCTION public.slot_until(n date, h smallint, m smallint) RETURNS timestamp with time zone
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$
  select public.slot_at(n, h) + make_interval(mins => m::integer);
$$;

REVOKE ALL ON FUNCTION public.slot_until(n date, h smallint, m smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: team_core(smallint)
CREATE OR REPLACE FUNCTION public.team_core(per_side smallint) RETURNS smallint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select (per_side - 2)::smallint $$;

REVOKE ALL ON FUNCTION public.team_core(per_side smallint) FROM PUBLIC, anon, authenticated;

-- FUNCTION: touch_updated_at()
CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  new.updated_at := now();
  return new;
end $$;

REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC, anon, authenticated;

-- ACL: SCHEMA public
GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO service_role;

-- ACL: FUNCTION assert_admin()
REVOKE ALL ON FUNCTION public.assert_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_admin() TO service_role;

-- ACL: FUNCTION assert_good_standing()
REVOKE ALL ON FUNCTION public.assert_good_standing() FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_good_standing() TO service_role;

-- ACL: FUNCTION assert_verified()
REVOKE ALL ON FUNCTION public.assert_verified() FROM PUBLIC;
GRANT ALL ON FUNCTION public.assert_verified() TO service_role;

-- ACL: FUNCTION audit_row()
REVOKE ALL ON FUNCTION public.audit_row() FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_row() TO service_role;

-- ACL: FUNCTION formation(per_side smallint)
GRANT ALL ON FUNCTION public.formation(per_side smallint) TO service_role;

-- ACL: FUNCTION is_admin()
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;

-- ACL: FUNCTION kit_palette()
GRANT ALL ON FUNCTION public.kit_palette() TO service_role;

-- ACL: FUNCTION me()
REVOKE ALL ON FUNCTION public.me() FROM PUBLIC;
GRANT ALL ON FUNCTION public.me() TO service_role;

-- ACL: FUNCTION metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
REVOKE ALL ON FUNCTION public.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) FROM PUBLIC;
GRANT ALL ON FUNCTION public.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision) TO service_role;

-- ACL: FUNCTION night_of(at timestamp with time zone)
REVOKE ALL ON FUNCTION public.night_of(at timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.night_of(at timestamp with time zone) TO service_role;

-- ACL: FUNCTION normal_phone(p text)
REVOKE ALL ON FUNCTION public.normal_phone(p text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.normal_phone(p text) TO service_role;

-- ACL: FUNCTION slot_at(n date, h smallint)
REVOKE ALL ON FUNCTION public.slot_at(n date, h smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.slot_at(n date, h smallint) TO service_role;

-- ACL: FUNCTION slot_until(n date, h smallint, m smallint)
REVOKE ALL ON FUNCTION public.slot_until(n date, h smallint, m smallint) FROM PUBLIC;
GRANT ALL ON FUNCTION public.slot_until(n date, h smallint, m smallint) TO service_role;

-- ACL: FUNCTION team_core(per_side smallint)
GRANT ALL ON FUNCTION public.team_core(per_side smallint) TO service_role;

-- ACL: FUNCTION touch_updated_at()
REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.touch_updated_at() TO service_role;

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.me() TO authenticated;
GRANT EXECUTE ON FUNCTION public.night_of(at timestamp with time zone) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normal_phone(p text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.slot_at(n date, h smallint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.slot_until(n date, h smallint, m smallint) TO authenticated;
