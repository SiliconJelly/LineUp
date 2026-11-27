-- LineUp database · Teams and chat
--
-- Teams with a captain, joining a team, and messaging (one chat per team plus direct messages).
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: accept_team_request(text, uuid)
CREATE OR REPLACE FUNCTION public.accept_team_request(t text, p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.is_team_captain(t) then
    raise exception 'Only the captain adds players' using errcode = '42501';
  end if;
  delete from public.team_requests where team_id = t and profile_id = p;
  if not found then
    raise exception 'They didn''t ask to join' using errcode = 'P0002';
  end if;
  insert into public.team_members (team_id, profile_id) values (t, p) on conflict do nothing;
  update public.teams set open_spots = greatest(open_spots - 1, 0) where id = t;
end $$;

REVOKE ALL ON FUNCTION public.accept_team_request(t text, p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: is_chat_member(text)
CREATE OR REPLACE FUNCTION public.is_chat_member(c text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.chat_members m where m.chat_id = c and m.profile_id = (select auth.uid()));
$$;

REVOKE ALL ON FUNCTION public.is_chat_member(c text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: is_team_captain(text)
CREATE OR REPLACE FUNCTION public.is_team_captain(t text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.teams x where x.id = t and x.captain_id = (select auth.uid()));
$$;

REVOKE ALL ON FUNCTION public.is_team_captain(t text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: open_dm(uuid)
CREATE OR REPLACE FUNCTION public.open_dm(other uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  k text;
  c text;
begin
  if other = u then
    raise exception 'That''s you' using errcode = '22023';
  end if;
  if exists (select 1 from public.blocks b where (b.blocker_id = other and b.blocked_id = u) or (b.blocker_id = u and b.blocked_id = other)) then
    raise exception 'You can''t message this player' using errcode = '42501';
  end if;
  k := least(u::text, other::text) || ':' || greatest(u::text, other::text);
  insert into public.chats (kind, dm_key) values ('dm', k) on conflict (dm_key) do nothing;
  select id into c from public.chats where dm_key = k;
  insert into public.chat_members (chat_id, profile_id) values (c, u), (c, other) on conflict do nothing;
  return c;
end $$;

REVOKE ALL ON FUNCTION public.open_dm(other uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: team_created()
CREATE OR REPLACE FUNCTION public.team_created() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  c text;
begin
  if new.captain_id is not null then
    insert into public.team_members (team_id, profile_id) values (new.id, new.captain_id) on conflict do nothing;
  end if;
  insert into public.chats (kind, team_id) values ('team', new.id) returning id into c;
  if new.captain_id is not null then
    insert into public.chat_members (chat_id, profile_id) values (c, new.captain_id) on conflict do nothing;
  end if;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.team_created() FROM PUBLIC, anon, authenticated;

-- FUNCTION: team_member_chat()
CREATE OR REPLACE FUNCTION public.team_member_chat() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  c text;
begin
  select id into c from public.chats where team_id = coalesce(new.team_id, old.team_id);
  if c is null then return null; end if;
  if tg_op = 'INSERT' then
    insert into public.chat_members (chat_id, profile_id) values (c, new.profile_id) on conflict do nothing;
  else
    delete from public.chat_members where chat_id = c and profile_id = old.profile_id;
  end if;
  return null;
end $$;

REVOKE ALL ON FUNCTION public.team_member_chat() FROM PUBLIC, anon, authenticated;

-- TABLE: chat_members
CREATE TABLE IF NOT EXISTS public.chat_members (
    chat_id text NOT NULL,
    profile_id uuid NOT NULL,
    last_read_at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.chat_members FROM anon, authenticated;

-- TABLE: chats
CREATE TABLE IF NOT EXISTS public.chats (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    kind text NOT NULL,
    team_id text,
    dm_key text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chats_check CHECK (((kind = 'team'::text) = (team_id IS NOT NULL))),
    CONSTRAINT chats_check1 CHECK (((kind = 'dm'::text) = (dm_key IS NOT NULL))),
    CONSTRAINT chats_kind_check CHECK ((kind = ANY (ARRAY['dm'::text, 'team'::text])))
);

REVOKE ALL ON TABLE public.chats FROM anon, authenticated;

-- TABLE: messages
CREATE TABLE IF NOT EXISTS public.messages (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    chat_id text NOT NULL,
    from_id uuid,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_body_check CHECK (((char_length(body) >= 1) AND (char_length(body) <= 2000)))
);

REVOKE ALL ON TABLE public.messages FROM anon, authenticated;

-- TABLE: team_members
CREATE TABLE IF NOT EXISTS public.team_members (
    team_id text NOT NULL,
    profile_id uuid NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.team_members FROM anon, authenticated;

-- TABLE: team_requests
CREATE TABLE IF NOT EXISTS public.team_requests (
    team_id text NOT NULL,
    profile_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

REVOKE ALL ON TABLE public.team_requests FROM anon, authenticated;

-- TABLE: teams
CREATE TABLE IF NOT EXISTS public.teams (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    name text NOT NULL,
    short text NOT NULL,
    area text,
    captain_id uuid,
    kit text DEFAULT '#1F6F43'::text NOT NULL,
    level text DEFAULT 'Casual'::text NOT NULL,
    open_spots smallint DEFAULT 0 NOT NULL,
    wants public."position"[] DEFAULT '{}'::public."position"[] NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teams_kit_check CHECK ((kit ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT teams_level_check CHECK ((level = ANY (ARRAY['Casual'::text, 'Competitive'::text, 'League'::text]))),
    CONSTRAINT teams_name_check CHECK (((char_length(name) >= 2) AND (char_length(name) <= 40))),
    CONSTRAINT teams_open_spots_check CHECK (((open_spots >= 0) AND (open_spots <= 20))),
    CONSTRAINT teams_short_check CHECK ((short ~ '^[A-Z0-9]{2,4}$'::text))
);

REVOKE ALL ON TABLE public.teams FROM anon, authenticated;

-- CONSTRAINT: chat_members chat_members_pkey
ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_pkey PRIMARY KEY (chat_id, profile_id);

-- CONSTRAINT: chats chats_dm_key_key
ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_dm_key_key UNIQUE (dm_key);

-- CONSTRAINT: chats chats_pkey
ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_pkey PRIMARY KEY (id);

-- CONSTRAINT: chats chats_team_id_key
ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_team_id_key UNIQUE (team_id);

-- CONSTRAINT: messages messages_pkey
ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

-- CONSTRAINT: team_members team_members_pkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_pkey PRIMARY KEY (team_id, profile_id);

-- CONSTRAINT: team_requests team_requests_pkey
ALTER TABLE ONLY public.team_requests
    ADD CONSTRAINT team_requests_pkey PRIMARY KEY (team_id, profile_id);

-- CONSTRAINT: teams teams_pkey
ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_pkey PRIMARY KEY (id);

-- INDEX: chat_members_profile
CREATE INDEX chat_members_profile ON public.chat_members USING btree (profile_id);

-- INDEX: messages_chat
CREATE INDEX messages_chat ON public.messages USING btree (chat_id, created_at DESC);

-- INDEX: team_members_profile
CREATE INDEX team_members_profile ON public.team_members USING btree (profile_id);

-- TRIGGER: team_members team_members_chat
CREATE OR REPLACE TRIGGER team_members_chat AFTER INSERT OR DELETE ON public.team_members FOR EACH ROW EXECUTE FUNCTION public.team_member_chat();

-- TRIGGER: teams teams_created
CREATE OR REPLACE TRIGGER teams_created AFTER INSERT ON public.teams FOR EACH ROW EXECUTE FUNCTION public.team_created();

-- FK CONSTRAINT: chat_members chat_members_chat_id_fkey
ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.chats(id) ON DELETE CASCADE;

-- FK CONSTRAINT: chat_members chat_members_profile_id_fkey
ALTER TABLE ONLY public.chat_members
    ADD CONSTRAINT chat_members_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: chats chats_team_id_fkey
ALTER TABLE ONLY public.chats
    ADD CONSTRAINT chats_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT: messages messages_chat_id_fkey
ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_chat_id_fkey FOREIGN KEY (chat_id) REFERENCES public.chats(id) ON DELETE CASCADE;

-- FK CONSTRAINT: messages messages_from_id_fkey
ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_from_id_fkey FOREIGN KEY (from_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: team_members team_members_profile_id_fkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: team_members team_members_team_id_fkey
ALTER TABLE ONLY public.team_members
    ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT: team_requests team_requests_profile_id_fkey
ALTER TABLE ONLY public.team_requests
    ADD CONSTRAINT team_requests_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: team_requests team_requests_team_id_fkey
ALTER TABLE ONLY public.team_requests
    ADD CONSTRAINT team_requests_team_id_fkey FOREIGN KEY (team_id) REFERENCES public.teams(id) ON DELETE CASCADE;

-- FK CONSTRAINT: teams teams_captain_id_fkey
ALTER TABLE ONLY public.teams
    ADD CONSTRAINT teams_captain_id_fkey FOREIGN KEY (captain_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- POLICY: team_members Anyone sees squads
CREATE POLICY "Anyone sees squads" ON public.team_members FOR SELECT TO authenticated, anon USING (true);

-- POLICY: teams Anyone sees teams
CREATE POLICY "Anyone sees teams" ON public.teams FOR SELECT TO authenticated, anon USING (true);

-- POLICY: team_members Captains add players
CREATE POLICY "Captains add players" ON public.team_members FOR INSERT TO authenticated WITH CHECK (public.is_team_captain(team_id));

-- POLICY: teams Captains delete their team
CREATE POLICY "Captains delete their team" ON public.teams FOR DELETE TO authenticated USING ((captain_id = ( SELECT auth.uid() AS uid)));

-- POLICY: teams Captains edit their team
CREATE POLICY "Captains edit their team" ON public.teams FOR UPDATE TO authenticated USING ((captain_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((captain_id IS NOT NULL));

-- POLICY: messages Members read messages, minus people they blocked
CREATE POLICY "Members read messages, minus people they blocked" ON public.messages FOR SELECT TO authenticated USING ((public.is_chat_member(chat_id) AND (NOT (EXISTS ( SELECT 1
   FROM public.blocks b
  WHERE ((b.blocker_id = ( SELECT auth.uid() AS uid)) AND (b.blocked_id = messages.from_id)))))));

-- POLICY: chats Members see their chats
CREATE POLICY "Members see their chats" ON public.chats FOR SELECT TO authenticated USING (public.is_chat_member(id));

-- POLICY: chat_members Members see who's in a chat
CREATE POLICY "Members see who's in a chat" ON public.chat_members FOR SELECT TO authenticated USING (public.is_chat_member(chat_id));

-- POLICY: messages Members send as themselves
CREATE POLICY "Members send as themselves" ON public.messages FOR INSERT TO authenticated WITH CHECK (((from_id = ( SELECT auth.uid() AS uid)) AND public.is_chat_member(chat_id)));

-- POLICY: team_requests You and the captain see a request
CREATE POLICY "You and the captain see a request" ON public.team_requests FOR SELECT TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_team_captain(team_id)));

-- POLICY: team_requests You ask to join
CREATE POLICY "You ask to join" ON public.team_requests FOR INSERT TO authenticated WITH CHECK ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: team_members You leave, or the captain removes you
CREATE POLICY "You leave, or the captain removes you" ON public.team_members FOR DELETE TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_team_captain(team_id)));

-- POLICY: chat_members You mark your chats read
CREATE POLICY "You mark your chats read" ON public.chat_members FOR UPDATE TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: team_requests You or the captain clear a request
CREATE POLICY "You or the captain clear a request" ON public.team_requests FOR DELETE TO authenticated USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_team_captain(team_id)));

-- POLICY: teams You start a team you captain
CREATE POLICY "You start a team you captain" ON public.teams FOR INSERT TO authenticated WITH CHECK ((captain_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: chat_members
ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: chats
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: messages
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: team_members
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: team_requests
ALTER TABLE public.team_requests ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: teams
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION accept_team_request(t text, p uuid)
REVOKE ALL ON FUNCTION public.accept_team_request(t text, p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.accept_team_request(t text, p uuid) TO service_role;

-- ACL: FUNCTION is_chat_member(c text)
REVOKE ALL ON FUNCTION public.is_chat_member(c text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_chat_member(c text) TO service_role;

-- ACL: FUNCTION is_team_captain(t text)
REVOKE ALL ON FUNCTION public.is_team_captain(t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_team_captain(t text) TO service_role;

-- ACL: FUNCTION open_dm(other uuid)
REVOKE ALL ON FUNCTION public.open_dm(other uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.open_dm(other uuid) TO service_role;

-- ACL: FUNCTION team_created()
REVOKE ALL ON FUNCTION public.team_created() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_created() TO service_role;

-- ACL: FUNCTION team_member_chat()
REVOKE ALL ON FUNCTION public.team_member_chat() FROM PUBLIC;
GRANT ALL ON FUNCTION public.team_member_chat() TO service_role;

-- ACL: TABLE chat_members
GRANT ALL ON TABLE public.chat_members TO service_role;


-- ACL: TABLE chats
GRANT ALL ON TABLE public.chats TO service_role;

-- ACL: TABLE messages
GRANT ALL ON TABLE public.messages TO service_role;





-- ACL: TABLE team_members
GRANT ALL ON TABLE public.team_members TO service_role;

-- ACL: TABLE team_requests
GRANT ALL ON TABLE public.team_requests TO service_role;

-- ACL: TABLE teams
GRANT ALL ON TABLE public.teams TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.teams IS 'Teams · a team with a captain and its kit colour';
COMMENT ON TABLE public.team_members IS 'Teams · who plays for a team';
COMMENT ON TABLE public.team_requests IS 'Teams · a player asking to join a team';
COMMENT ON TABLE public.chats IS 'Chat · a conversation: a team''s chat or a direct message';
COMMENT ON TABLE public.chat_members IS 'Chat · who is in a conversation and what they''ve read';
COMMENT ON TABLE public.messages IS 'Chat · one message';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.chat_members TO authenticated;
GRANT SELECT ON TABLE public.chats TO authenticated;
GRANT SELECT ON TABLE public.messages TO authenticated;
GRANT SELECT ON TABLE public.team_members TO anon;
GRANT DELETE, INSERT, SELECT ON TABLE public.team_members TO authenticated;
GRANT DELETE, INSERT, SELECT ON TABLE public.team_requests TO authenticated;
GRANT SELECT ON TABLE public.teams TO anon;
GRANT DELETE, SELECT ON TABLE public.teams TO authenticated;
GRANT UPDATE (last_read_at) ON TABLE public.chat_members TO authenticated;
GRANT INSERT (body, chat_id, from_id, id) ON TABLE public.messages TO authenticated;
GRANT INSERT (area, captain_id, id, kit, level, name, open_spots, short, wants) ON TABLE public.teams TO authenticated;
GRANT UPDATE (area, captain_id, kit, level, name, open_spots, short, wants) ON TABLE public.teams TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_team_request(t text, p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_chat_member(c text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_team_captain(t text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.open_dm(other uuid) TO authenticated;
