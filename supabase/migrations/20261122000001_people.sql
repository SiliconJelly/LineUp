-- LineUp database · People
--
-- Who is using LineUp: a profile per account, friends, blocks, LineUp staff, and the one-person-one-account check.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: ask_friend(uuid)
-- Asking someone to be friends leaves a pending request; if they had already asked you, you're friends.
CREATE OR REPLACE FUNCTION public.ask_friend(p uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  perform public.assert_good_standing();
  if p = u or exists (select 1 from public.blocks b where (b.blocker_id = p and b.blocked_id = u) or (b.blocker_id = u and b.blocked_id = p)) then
    raise exception 'You can''t add them' using errcode = '42501';
  end if;
  if exists (select 1 from public.friends f where f.profile_id = p and f.friend_id = u and f.status = 'pending') then
    return public.accept_friend(p);
  end if;
  insert into public.friends (profile_id, friend_id, via, status) values (u, p, 'request', 'pending') on conflict do nothing;
  return (select f.status from public.friends f where f.profile_id = u and f.friend_id = p);
end $$;

REVOKE ALL ON FUNCTION public.ask_friend(p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: accept_friend(uuid)
CREATE OR REPLACE FUNCTION public.accept_friend(p uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  update public.friends set status = 'accepted' where profile_id = p and friend_id = u and status = 'pending';
  if not found then
    raise exception 'There''s no request from them' using errcode = 'P0002';
  end if;
  insert into public.friends (profile_id, friend_id, via, status) values (u, p, 'request', 'accepted')
  on conflict (profile_id, friend_id) do update set status = 'accepted';
  return 'accepted';
end $$;

REVOKE ALL ON FUNCTION public.accept_friend(p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: add_facebook_friends(text[])
CREATE OR REPLACE FUNCTION public.add_facebook_friends(ids text[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  n integer;
begin
  if (select facebook_id from public.profiles where id = u) is null then
    raise exception 'Connect Facebook first' using errcode = '22023';
  end if;
  with found as (
    select p.id from public.profiles p where p.facebook_id = any (ids[1:5000]) and p.id <> u
  ), added as (
    insert into public.friends (profile_id, friend_id, via) select u, id, 'facebook' from found
    on conflict do nothing returning friend_id
  )
  select count(*) into n from added;
  insert into public.friends (profile_id, friend_id, via)
  select p.id, u, 'facebook' from public.profiles p where p.facebook_id = any (ids[1:5000]) and p.id <> u
  on conflict do nothing;
  return n;
end $$;

REVOKE ALL ON FUNCTION public.add_facebook_friends(ids text[]) FROM PUBLIC, anon, authenticated;

-- FUNCTION: am_i_verified()
CREATE OR REPLACE FUNCTION public.am_i_verified() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce((select p.verified_at is not null from public.profiles p where p.id = auth.uid()), false);
$$;



SET default_tablespace = '';

SET default_table_access_method = heap;

REVOKE ALL ON FUNCTION public.am_i_verified() FROM PUBLIC, anon, authenticated;

-- FUNCTION: audit_standing()
CREATE OR REPLACE FUNCTION public.audit_standing() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.banned_until is distinct from old.banned_until or new.verified_at is distinct from old.verified_at then
    insert into public.audit_log (actor, action, subject_table, subject_id, before, after)
    values (auth.uid(), 'standing', 'profiles', new.id::text,
      jsonb_build_object('banned_until', old.banned_until, 'verified_at', old.verified_at),
      jsonb_build_object('banned_until', new.banned_until, 'verified_at', new.verified_at));
  end if;
  return null;
end $$;

REVOKE ALL ON FUNCTION public.audit_standing() FROM PUBLIC, anon, authenticated;

-- FUNCTION: block_user(uuid)
CREATE OR REPLACE FUNCTION public.block_user(p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  insert into public.blocks (blocker_id, blocked_id) values (u, p) on conflict do nothing;
  delete from public.friends where (profile_id = u and friend_id = p) or (profile_id = p and friend_id = u);
end $$;

REVOKE ALL ON FUNCTION public.block_user(p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: claim_identity(uuid)
CREATE OR REPLACE FUNCTION public.claim_identity(who uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  r record;
  repeat boolean := false;
begin
  for r in select * from public.identity_of(who) loop
    if exists (select 1 from public.identity_claims c where c.kind = r.kind and c.value_hash = r.value_hash and c.profile_id is distinct from who) then
      repeat := true;
    else
      insert into public.identity_claims (kind, value_hash, profile_id) values (r.kind, r.value_hash, who) on conflict do nothing;
    end if;
  end loop;
  if repeat then
    update public.profiles set banned_until = greatest(coalesce(banned_until, now()), now() + interval '3 days') where id = who;
    insert into public.credits (profile_id, amount, kind, title)
    select who, -c.amount, 'revoked', 'Sign-up bonus withdrawn'
    from public.credits c
    where c.profile_id = who and c.kind = 'welcome'
      and not exists (select 1 from public.credits d where d.profile_id = who and d.kind = 'revoked');
  end if;
  return repeat;
end $$;

REVOKE ALL ON FUNCTION public.claim_identity(who uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: claim_username(text, text)
CREATE OR REPLACE FUNCTION public.claim_username(username text, referral text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  h text := lower(trim(username));
  why text := public.username_ok(h);
  referrer uuid;
  joined integer;
begin
  if why is not null then
    raise exception '%', why using errcode = '22023';
  end if;
  if not public.username_free(h) then
    raise exception '@% is taken', h using errcode = '23505';
  end if;
  insert into public.profiles (id, name, handle) values (u, h, h)
  on conflict (id) do update set handle = excluded.handle, name = excluded.name;

  insert into public.credits (profile_id, amount, kind, title) values (u, 50, 'welcome', 'Sign-up bonus: ৳50 off your first booking')
  on conflict do nothing;
  -- A Facebook (or email) another account already used makes this a repeat.
  if public.claim_identity(u) then
    return h;
  end if;

  select p.id into referrer from public.profiles p where lower(p.handle) = lower(trim(coalesce(referral, ''))) and p.id <> u;
  if referrer is not null and (select referred_by from public.profiles where id = u) is null then
    update public.profiles set referred_by = referrer where id = u;
    insert into public.friends (profile_id, friend_id, via) values (u, referrer, 'referral'), (referrer, u, 'referral') on conflict do nothing;
    select count(*) into joined from public.profiles p where p.referred_by = referrer and p.banned_until is null;
    if joined >= 10 then
      insert into public.credits (profile_id, amount, kind, title) values (referrer, 50, 'referral', '10 friends joined: ৳50 more off')
      on conflict do nothing;
    end if;
  end if;
  return h;
end $$;

REVOKE ALL ON FUNCTION public.claim_username(username text, referral text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: contact_verified(uuid)
CREATE OR REPLACE FUNCTION public.contact_verified(who uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from auth.users x
    where x.id = who and coalesce(x.phone, '') <> '' and coalesce(x.email, '') <> ''
  );
$$;

REVOKE ALL ON FUNCTION public.contact_verified(who uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: delete_my_account()
CREATE OR REPLACE FUNCTION public.delete_my_account() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  delete from auth.users where id = u;
end $$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon, authenticated;

-- FUNCTION: identity_of(uuid)
CREATE OR REPLACE FUNCTION public.identity_of(who uuid) RETURNS TABLE(kind text, value_hash text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select 'phone', encode(sha256(convert_to(regexp_replace(x.phone, '\D', '', 'g'), 'UTF8')), 'hex')
  from auth.users x where x.id = who and coalesce(x.phone, '') <> ''
  union all
  select 'email', encode(sha256(convert_to(lower(trim(x.email)), 'UTF8')), 'hex')
  from auth.users x where x.id = who and coalesce(x.email, '') <> ''
  union all
  select 'facebook', encode(sha256(convert_to(i.provider_id, 'UTF8')), 'hex')
  from auth.identities i where i.user_id = who and i.provider = 'facebook';
$$;

REVOKE ALL ON FUNCTION public.identity_of(who uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: link_facebook()
CREATE OR REPLACE FUNCTION public.link_facebook() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  f text;
begin
  select i.provider_id into f from auth.identities i where i.user_id = u and i.provider = 'facebook' order by i.created_at desc limit 1;
  if f is null then
    raise exception 'Sign in with Facebook first' using errcode = '22023';
  end if;
  update public.profiles set facebook_id = f where id = u;
  return f;
end $$;

REVOKE ALL ON FUNCTION public.link_facebook() FROM PUBLIC, anon, authenticated;

-- FUNCTION: my_friends()
CREATE OR REPLACE FUNCTION public.my_friends() RETURNS TABLE(profile_id uuid, handle text, pos public."position", via text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id, p.handle, p.position, f.via from public.friends f join public.profiles p on p.id = f.friend_id
  where f.profile_id = auth.uid() and f.status = 'accepted' and p.handle is not null order by p.handle;
$$;

REVOKE ALL ON FUNCTION public.my_friends() FROM PUBLIC, anon, authenticated;

-- FUNCTION: my_referrals()
CREATE OR REPLACE FUNCTION public.my_referrals() RETURNS TABLE(joined integer, goal integer, rewarded boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select count(*)::integer from public.profiles p where p.referred_by = auth.uid()), 10,
    exists (select 1 from public.credits c where c.profile_id = auth.uid() and c.kind = 'referral');
$$;

REVOKE ALL ON FUNCTION public.my_referrals() FROM PUBLIC, anon, authenticated;

-- FUNCTION: profile_from_auth()
CREATE OR REPLACE FUNCTION public.profile_from_auth() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  p text;
begin
  select u.phone into p from auth.users u where u.id = new.id;
  new.phone := case when p is null or p = '' then null else '+' || ltrim(p, '+') end;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.profile_from_auth() FROM PUBLIC, anon, authenticated;

-- FUNCTION: profile_needs_contact()
CREATE OR REPLACE FUNCTION public.profile_needs_contact() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if auth.uid() = new.id and not public.contact_verified(new.id) then
    raise exception 'Verify your phone number and email to finish signing up' using errcode = '42501';
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.profile_needs_contact() FROM PUBLIC, anon, authenticated;

-- FUNCTION: signup_needs()
CREATE OR REPLACE FUNCTION public.signup_needs() RETURNS TABLE(phone boolean, email boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(x.phone, '') = '', coalesce(x.email, '') = '' from auth.users x where x.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.signup_needs() FROM PUBLIC, anon, authenticated;

-- FUNCTION: sync_phone()
CREATE OR REPLACE FUNCTION public.sync_phone() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  p text;
begin
  select case when x.phone is null or x.phone = '' then null else '+' || ltrim(x.phone, '+') end
  into p from auth.users x where x.id = u;
  if p is null then
    raise exception 'Verify your phone number first' using errcode = '22023';
  end if;
  update public.profiles set phone = p where id = u;
  return p;
end $$;

REVOKE ALL ON FUNCTION public.sync_phone() FROM PUBLIC, anon, authenticated;

-- FUNCTION: username_free(text)
CREATE OR REPLACE FUNCTION public.username_free(username text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.username_ok(lower(username)) is null
    and not exists (select 1 from public.profiles p where lower(p.handle) = lower(username) and p.id is distinct from auth.uid());
$$;

REVOKE ALL ON FUNCTION public.username_free(username text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: username_ok(text)
CREATE OR REPLACE FUNCTION public.username_ok(username text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $_$
  select case
    when username !~ '^[a-z0-9_.]{3,20}$' then 'Use 3 to 20 lowercase letters, numbers, dots or underscores'
    when username ~ '^[._]|[._]$' then 'Start and end with a letter or number'
    when username in ('lineup', 'admin', 'support', 'help', 'owner', 'turf', 'kickoff', 'official', 'staff', 'team', 'null', 'undefined') then 'That one is reserved'
    else null end;
$_$;

REVOKE ALL ON FUNCTION public.username_ok(username text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: verify_identity()
CREATE OR REPLACE FUNCTION public.verify_identity() RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  if not exists (select 1 from auth.identities i where i.user_id = u and i.provider = 'facebook') then
    raise exception 'Connect Facebook first' using errcode = '22023';
  end if;
  if coalesce((select x.phone from auth.users x where x.id = u), '') = '' then
    raise exception 'Verify your phone number first' using errcode = '22023';
  end if;
  update public.profiles set facebook_id = coalesce(facebook_id, (select i.provider_id from auth.identities i where i.user_id = u and i.provider = 'facebook' limit 1)) where id = u;
  perform public.claim_identity(u);
  update public.profiles set verified_at = coalesce(verified_at, now()) where id = u;
  return 'verified';
end $$;

REVOKE ALL ON FUNCTION public.verify_identity() FROM PUBLIC, anon, authenticated;

-- TABLE: admins
CREATE TABLE IF NOT EXISTS public.admins (
    profile_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.admins FROM anon, authenticated;

-- TABLE: blocks
CREATE TABLE IF NOT EXISTS public.blocks (
    blocker_id uuid NOT NULL,
    blocked_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT blocks_check CHECK ((blocker_id <> blocked_id))
);

REVOKE ALL ON TABLE public.blocks FROM anon, authenticated;

-- TABLE: friends
CREATE TABLE IF NOT EXISTS public.friends (
    profile_id uuid NOT NULL,
    friend_id uuid NOT NULL,
    via text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'accepted'::text NOT NULL,
    CONSTRAINT friends_check CHECK ((profile_id <> friend_id)),
    CONSTRAINT friends_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text]))),
    CONSTRAINT friends_via_check CHECK ((via = ANY (ARRAY['facebook'::text, 'referral'::text, 'request'::text])))
);

REVOKE ALL ON TABLE public.friends FROM anon, authenticated;

-- TABLE: identity_claims
CREATE TABLE IF NOT EXISTS public.identity_claims (
    kind text NOT NULL,
    value_hash text NOT NULL,
    profile_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT identity_claims_kind_check CHECK ((kind = ANY (ARRAY['phone'::text, 'email'::text, 'facebook'::text])))
);

REVOKE ALL ON TABLE public.identity_claims FROM anon, authenticated;

-- TABLE: profiles
CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid NOT NULL,
    role public.user_role DEFAULT 'player'::public.user_role NOT NULL,
    name text NOT NULL,
    phone text,
    handle text,
    area text,
    "position" public."position",
    foot text,
    bio text DEFAULT ''::text NOT NULL,
    availability text[] DEFAULT '{}'::text[] NOT NULL,
    looking_for text DEFAULT 'casual'::text NOT NULL,
    kit text,
    number smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    terms_accepted_at timestamp with time zone,
    photo_url text,
    referred_by uuid,
    facebook_id text,
    verified_at timestamp with time zone,
    banned_until timestamp with time zone,
    CONSTRAINT profiles_area_check CHECK ((char_length(area) <= 60)),
    CONSTRAINT profiles_bio_check CHECK ((char_length(bio) <= 280)),
    CONSTRAINT profiles_foot_check CHECK ((foot = ANY (ARRAY['Left'::text, 'Right'::text, 'Both'::text]))),
    CONSTRAINT profiles_handle_check CHECK ((handle ~ '^[a-z0-9_.]{3,24}$'::text)),
    CONSTRAINT profiles_kit_check CHECK ((kit ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT profiles_looking_for_check CHECK ((looking_for = ANY (ARRAY['team'::text, 'players'::text, 'casual'::text]))),
    CONSTRAINT profiles_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60))),
    CONSTRAINT profiles_number_check CHECK (((number >= 0) AND (number <= 99))),
    CONSTRAINT profiles_photo_url_check CHECK (((photo_url IS NULL) OR ((photo_url ~ '^https://'::text) AND (char_length(photo_url) <= 500))))
);

REVOKE ALL ON TABLE public.profiles FROM anon, authenticated;

-- CONSTRAINT: admins admins_pkey
ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_pkey PRIMARY KEY (profile_id);

-- CONSTRAINT: blocks blocks_pkey
ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_pkey PRIMARY KEY (blocker_id, blocked_id);

-- CONSTRAINT: friends friends_pkey
ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_pkey PRIMARY KEY (profile_id, friend_id);

-- CONSTRAINT: identity_claims identity_claims_pkey
ALTER TABLE ONLY public.identity_claims
    ADD CONSTRAINT identity_claims_pkey PRIMARY KEY (kind, value_hash);

-- CONSTRAINT: profiles profiles_facebook_id_key
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_facebook_id_key UNIQUE (facebook_id);

-- CONSTRAINT: profiles profiles_handle_key
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_handle_key UNIQUE (handle);

-- CONSTRAINT: profiles profiles_pkey
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

-- INDEX: profiles_handle_ci
CREATE UNIQUE INDEX profiles_handle_ci ON public.profiles USING btree (lower(handle));

-- TRIGGER: admins audit_admins
CREATE OR REPLACE TRIGGER audit_admins AFTER INSERT OR DELETE OR UPDATE ON public.admins FOR EACH ROW EXECUTE FUNCTION public.audit_row('profile_id');

-- TRIGGER: profiles audit_profile_standing
CREATE OR REPLACE TRIGGER audit_profile_standing AFTER UPDATE OF banned_until, verified_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.audit_standing();

-- TRIGGER: profiles profiles_need_contact
CREATE OR REPLACE TRIGGER profiles_need_contact BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profile_needs_contact();

-- TRIGGER: profiles profiles_phone
CREATE OR REPLACE TRIGGER profiles_phone BEFORE INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profile_from_auth();

-- TRIGGER: profiles profiles_touch
CREATE OR REPLACE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- FK CONSTRAINT: admins admins_profile_id_fkey
ALTER TABLE ONLY public.admins
    ADD CONSTRAINT admins_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: blocks blocks_blocked_id_fkey
ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocked_id_fkey FOREIGN KEY (blocked_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: blocks blocks_blocker_id_fkey
ALTER TABLE ONLY public.blocks
    ADD CONSTRAINT blocks_blocker_id_fkey FOREIGN KEY (blocker_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: friends friends_friend_id_fkey
ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_friend_id_fkey FOREIGN KEY (friend_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: friends friends_profile_id_fkey
ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: identity_claims identity_claims_profile_id_fkey
ALTER TABLE ONLY public.identity_claims
    ADD CONSTRAINT identity_claims_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: profiles profiles_id_fkey
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

-- FK CONSTRAINT: profiles profiles_referred_by_fkey
ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_referred_by_fkey FOREIGN KEY (referred_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- POLICY: profiles Anyone sees player cards
CREATE POLICY "Anyone sees player cards" ON public.profiles FOR SELECT TO authenticated, anon USING (true);

-- POLICY: blocks You block someone
CREATE POLICY "You block someone" ON public.blocks FOR INSERT TO authenticated WITH CHECK ((blocker_id = ( SELECT auth.uid() AS uid)));

-- POLICY: profiles You create your profile
CREATE POLICY "You create your profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

-- POLICY: profiles You edit your profile
CREATE POLICY "You edit your profile" ON public.profiles FOR UPDATE TO authenticated USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

-- POLICY: blocks You see who you blocked
CREATE POLICY "You see who you blocked" ON public.blocks FOR SELECT TO authenticated USING ((blocker_id = ( SELECT auth.uid() AS uid)));

-- POLICY: friends You see your friends
CREATE POLICY "You see your friends and requests to you" ON public.friends FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR (friend_id = ( SELECT auth.uid() AS uid))));

-- POLICY: blocks You unblock someone
CREATE POLICY "You unblock someone" ON public.blocks FOR DELETE TO authenticated USING ((blocker_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: admins
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: blocks
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: friends
ALTER TABLE public.friends ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: identity_claims
ALTER TABLE public.identity_claims ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION add_facebook_friends(ids text[])
REVOKE ALL ON FUNCTION public.add_facebook_friends(ids text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.add_facebook_friends(ids text[]) TO service_role;

-- ACL: FUNCTION am_i_verified()
REVOKE ALL ON FUNCTION public.am_i_verified() FROM PUBLIC;
GRANT ALL ON FUNCTION public.am_i_verified() TO service_role;

-- ACL: FUNCTION audit_standing()
REVOKE ALL ON FUNCTION public.audit_standing() FROM PUBLIC;
GRANT ALL ON FUNCTION public.audit_standing() TO service_role;

-- ACL: FUNCTION block_user(p uuid)
REVOKE ALL ON FUNCTION public.block_user(p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.block_user(p uuid) TO service_role;

-- ACL: FUNCTION claim_identity(who uuid)
REVOKE ALL ON FUNCTION public.claim_identity(who uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_identity(who uuid) TO service_role;

-- ACL: FUNCTION claim_username(username text, referral text)
REVOKE ALL ON FUNCTION public.claim_username(username text, referral text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.claim_username(username text, referral text) TO service_role;

-- ACL: FUNCTION contact_verified(who uuid)
REVOKE ALL ON FUNCTION public.contact_verified(who uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.contact_verified(who uuid) TO service_role;

-- ACL: FUNCTION delete_my_account()
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT ALL ON FUNCTION public.delete_my_account() TO service_role;

-- ACL: FUNCTION identity_of(who uuid)
REVOKE ALL ON FUNCTION public.identity_of(who uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.identity_of(who uuid) TO service_role;

-- ACL: FUNCTION link_facebook()
REVOKE ALL ON FUNCTION public.link_facebook() FROM PUBLIC;
GRANT ALL ON FUNCTION public.link_facebook() TO service_role;

-- ACL: FUNCTION my_friends()
REVOKE ALL ON FUNCTION public.my_friends() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_friends() TO service_role;

-- ACL: FUNCTION my_referrals()
REVOKE ALL ON FUNCTION public.my_referrals() FROM PUBLIC;
GRANT ALL ON FUNCTION public.my_referrals() TO service_role;

-- ACL: FUNCTION profile_from_auth()
REVOKE ALL ON FUNCTION public.profile_from_auth() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_from_auth() TO service_role;

-- ACL: FUNCTION profile_needs_contact()
REVOKE ALL ON FUNCTION public.profile_needs_contact() FROM PUBLIC;
GRANT ALL ON FUNCTION public.profile_needs_contact() TO service_role;

-- ACL: FUNCTION signup_needs()
REVOKE ALL ON FUNCTION public.signup_needs() FROM PUBLIC;
GRANT ALL ON FUNCTION public.signup_needs() TO service_role;

-- ACL: FUNCTION sync_phone()
REVOKE ALL ON FUNCTION public.sync_phone() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_phone() TO service_role;

-- ACL: FUNCTION username_free(username text)
REVOKE ALL ON FUNCTION public.username_free(username text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.username_free(username text) TO service_role;

-- ACL: FUNCTION username_ok(username text)
GRANT ALL ON FUNCTION public.username_ok(username text) TO service_role;

-- ACL: FUNCTION verify_identity()
REVOKE ALL ON FUNCTION public.verify_identity() FROM PUBLIC;
GRANT ALL ON FUNCTION public.verify_identity() TO service_role;

-- ACL: TABLE admins
GRANT ALL ON TABLE public.admins TO service_role;

-- ACL: TABLE blocks
GRANT ALL ON TABLE public.blocks TO service_role;

-- ACL: TABLE friends
GRANT ALL ON TABLE public.friends TO service_role;

-- ACL: TABLE identity_claims
GRANT ALL ON TABLE public.identity_claims TO service_role;

-- ACL: TABLE profiles
GRANT ALL ON TABLE public.profiles TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.profiles IS 'People · one LineUp account: the public player card, plus private contact and standing columns only the server reads';
COMMENT ON TABLE public.identity_claims IS 'People · hashed phone, email and Facebook ids already used, so one person can''t farm sign-up credit (server only)';
COMMENT ON TABLE public.admins IS 'People · LineUp staff who handle refunds, payouts and disputes';
COMMENT ON TABLE public.friends IS 'People · who plays with whom: a pending request, or an accepted friendship stored both ways';
COMMENT ON TABLE public.blocks IS 'People · someone a player never wants to hear from or play with';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT DELETE, INSERT, SELECT ON TABLE public.blocks TO authenticated;
GRANT SELECT ON TABLE public.friends TO authenticated;
GRANT SELECT (area, availability, bio, created_at, foot, handle, id, kit, looking_for, name, number, photo_url, position, role) ON TABLE public.profiles TO anon;
GRANT INSERT (area, availability, bio, foot, handle, id, kit, looking_for, name, number, position, role, terms_accepted_at) ON TABLE public.profiles TO authenticated;
GRANT SELECT (area, availability, bio, created_at, foot, handle, id, kit, looking_for, name, number, photo_url, position, role) ON TABLE public.profiles TO authenticated;
GRANT UPDATE (area, availability, bio, foot, handle, kit, looking_for, name, number, photo_url, position, role, terms_accepted_at) ON TABLE public.profiles TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_facebook_friends(ids text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.am_i_verified() TO authenticated;
GRANT EXECUTE ON FUNCTION public.block_user(p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_username(username text, referral text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.link_facebook() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_friends() TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_referrals() TO authenticated;
GRANT EXECUTE ON FUNCTION public.signup_needs() TO authenticated;
GRANT EXECUTE ON FUNCTION public.sync_phone() TO authenticated;
GRANT EXECUTE ON FUNCTION public.username_free(username text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_identity() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ask_friend(p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_friend(p uuid) TO authenticated;
