-- LineUp database · Operations
--
-- Keeping LineUp running: notifications and push, reports from players, the audit log, scheduled jobs, live updates and file storage.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: notify(uuid, text, text, text, jsonb)
CREATE OR REPLACE FUNCTION public.notify(p uuid, k text, title text, body text, data jsonb DEFAULT '{}'::jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p is null or exists (select 1 from public.notification_prefs x where x.profile_id = p and x.kind = k and not x.enabled) then
    return;
  end if;
  insert into public.notifications (profile_id, kind, title, body, data) values (p, k, title, body, data);
end $$;

REVOKE ALL ON FUNCTION public.notify(p uuid, k text, title text, body text, data jsonb) FROM PUBLIC, anon, authenticated;

-- FUNCTION: record_job(text, boolean, text)
CREATE OR REPLACE FUNCTION public.record_job(job text, success boolean, info text DEFAULT NULL::text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  insert into public.job_runs (name, finished_at, ok, detail) values (job, now(), success, left(info, 2000));
  delete from public.job_runs where started_at < now() - interval '14 days';
$$;

REVOKE ALL ON FUNCTION public.record_job(job text, success boolean, info text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: register_push_token(text, text)
CREATE OR REPLACE FUNCTION public.register_push_token(t text, platform text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
begin
  insert into public.push_tokens (token, profile_id, platform) values (t, u, platform)
  on conflict (token) do update set profile_id = u, platform = excluded.platform, updated_at = now();
end $$;

REVOKE ALL ON FUNCTION public.register_push_token(t text, platform text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: run_jobs()
CREATE OR REPLACE FUNCTION public.run_jobs() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  out jsonb := '{}';
  j text;
  n integer;
begin
  foreach j in array array['expire_holds', 'match_solos', 'confirm_overdue_results', 'expire_reschedule_credit'] loop
    begin
      execute format('select public.%I()', j) into n;
      perform public.record_job(j, true, coalesce(n, 0)::text);
      out := out || jsonb_build_object(j, n);
    exception when others then
      perform public.record_job(j, false, sqlerrm);
      out := out || jsonb_build_object(j, sqlerrm);
    end;
  end loop;
  return out;
end $$;

REVOKE ALL ON FUNCTION public.run_jobs() FROM PUBLIC, anon, authenticated;

-- TABLE: audit_log
CREATE TABLE IF NOT EXISTS public.audit_log (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor uuid,
    action text NOT NULL,
    subject_table text NOT NULL,
    subject_id text,
    before jsonb,
    after jsonb
);

REVOKE ALL ON TABLE public.audit_log FROM anon, authenticated;

-- SEQUENCE: audit_log_id_seq
ALTER TABLE public.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: job_runs
CREATE TABLE IF NOT EXISTS public.job_runs (
    id bigint NOT NULL,
    name text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    ok boolean,
    detail text
);

REVOKE ALL ON TABLE public.job_runs FROM anon, authenticated;

-- SEQUENCE: job_runs_id_seq
ALTER TABLE public.job_runs ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.job_runs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: notification_prefs
CREATE TABLE IF NOT EXISTS public.notification_prefs (
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    enabled boolean NOT NULL,
    CONSTRAINT notification_prefs_kind_check CHECK (((char_length(kind) >= 1) AND (char_length(kind) <= 40)))
);

REVOKE ALL ON TABLE public.notification_prefs FROM anon, authenticated;

-- TABLE: notifications
CREATE TABLE IF NOT EXISTS public.notifications (
    id bigint NOT NULL,
    profile_id uuid NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_at timestamp with time zone,
    sent_at timestamp with time zone,
    error text
);

REVOKE ALL ON TABLE public.notifications FROM anon, authenticated;

-- SEQUENCE: notifications_id_seq
ALTER TABLE public.notifications ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- TABLE: push_tokens
CREATE TABLE IF NOT EXISTS public.push_tokens (
    token text NOT NULL,
    profile_id uuid NOT NULL,
    platform text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_tokens_platform_check CHECK ((platform = ANY (ARRAY['ios'::text, 'android'::text, 'web'::text])))
);

REVOKE ALL ON TABLE public.push_tokens FROM anon, authenticated;

-- TABLE: reports
CREATE TABLE IF NOT EXISTS public.reports (
    id text DEFAULT (gen_random_uuid())::text NOT NULL,
    reporter_id uuid,
    kind text NOT NULL,
    ref_id text NOT NULL,
    reason text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reports_kind_check CHECK ((kind = ANY (ARRAY['profile'::text, 'message'::text, 'team'::text, 'game'::text]))),
    CONSTRAINT reports_reason_check CHECK (((char_length(reason) >= 1) AND (char_length(reason) <= 500))),
    CONSTRAINT reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'actioned'::text, 'dismissed'::text])))
);

REVOKE ALL ON TABLE public.reports FROM anon, authenticated;

-- SEQUENCE: vend_events_id_seq
ALTER TABLE public.vend_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.vend_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- CONSTRAINT: audit_log audit_log_pkey
ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

-- CONSTRAINT: job_runs job_runs_pkey
ALTER TABLE ONLY public.job_runs
    ADD CONSTRAINT job_runs_pkey PRIMARY KEY (id);

-- CONSTRAINT: notification_prefs notification_prefs_pkey
ALTER TABLE ONLY public.notification_prefs
    ADD CONSTRAINT notification_prefs_pkey PRIMARY KEY (profile_id, kind);

-- CONSTRAINT: notifications notifications_pkey
ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

-- CONSTRAINT: push_tokens push_tokens_pkey
ALTER TABLE ONLY public.push_tokens
    ADD CONSTRAINT push_tokens_pkey PRIMARY KEY (token);

-- CONSTRAINT: reports reports_pkey
ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_pkey PRIMARY KEY (id);

-- INDEX: audit_log_subject
CREATE INDEX audit_log_subject ON public.audit_log USING btree (subject_table, subject_id, at DESC);

-- INDEX: job_runs_name
CREATE INDEX job_runs_name ON public.job_runs USING btree (name, started_at DESC);

-- INDEX: notifications_mine
CREATE INDEX notifications_mine ON public.notifications USING btree (profile_id, created_at DESC);

-- INDEX: notifications_unsent
CREATE INDEX notifications_unsent ON public.notifications USING btree (created_at) WHERE (sent_at IS NULL);

-- INDEX: push_tokens_profile
CREATE INDEX push_tokens_profile ON public.push_tokens USING btree (profile_id);

-- FK CONSTRAINT: notification_prefs notification_prefs_profile_id_fkey
ALTER TABLE ONLY public.notification_prefs
    ADD CONSTRAINT notification_prefs_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: notifications notifications_profile_id_fkey
ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: push_tokens push_tokens_profile_id_fkey
ALTER TABLE ONLY public.push_tokens
    ADD CONSTRAINT push_tokens_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: reports reports_reporter_id_fkey
ALTER TABLE ONLY public.reports
    ADD CONSTRAINT reports_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- POLICY: audit_log Admins read the audit log
CREATE POLICY "Admins read the audit log" ON public.audit_log FOR SELECT TO authenticated USING (public.is_admin());

-- POLICY: job_runs Admins see job runs
CREATE POLICY "Admins see job runs" ON public.job_runs FOR SELECT TO authenticated USING (public.is_admin());

-- POLICY: notification_prefs You manage your own preferences
CREATE POLICY "You manage your own preferences" ON public.notification_prefs TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: notifications You mark them read
CREATE POLICY "You mark them read" ON public.notifications FOR UPDATE TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: notifications You read your own notifications
CREATE POLICY "You read your own notifications" ON public.notifications FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: push_tokens You remove your own devices
CREATE POLICY "You remove your own devices" ON public.push_tokens FOR DELETE TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: reports You report something
CREATE POLICY "You report something" ON public.reports FOR INSERT TO authenticated WITH CHECK ((reporter_id = ( SELECT auth.uid() AS uid)));

-- POLICY: push_tokens You see your own devices
CREATE POLICY "You see your own devices" ON public.push_tokens FOR SELECT TO authenticated USING ((profile_id = ( SELECT auth.uid() AS uid)));

-- POLICY: reports You see your reports
CREATE POLICY "You see your reports" ON public.reports FOR SELECT TO authenticated USING ((reporter_id = ( SELECT auth.uid() AS uid)));

-- ROW SECURITY: audit_log
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: job_runs
ALTER TABLE public.job_runs ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: notification_prefs
ALTER TABLE public.notification_prefs ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: push_tokens
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: reports
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION notify(p uuid, k text, title text, body text, data jsonb)
REVOKE ALL ON FUNCTION public.notify(p uuid, k text, title text, body text, data jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify(p uuid, k text, title text, body text, data jsonb) TO service_role;

-- ACL: FUNCTION record_job(job text, success boolean, info text)
REVOKE ALL ON FUNCTION public.record_job(job text, success boolean, info text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.record_job(job text, success boolean, info text) TO service_role;

-- ACL: FUNCTION register_push_token(t text, platform text)
REVOKE ALL ON FUNCTION public.register_push_token(t text, platform text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.register_push_token(t text, platform text) TO service_role;

-- ACL: FUNCTION run_jobs()
REVOKE ALL ON FUNCTION public.run_jobs() FROM PUBLIC;
GRANT ALL ON FUNCTION public.run_jobs() TO service_role;

-- ACL: TABLE audit_log
GRANT ALL ON TABLE public.audit_log TO service_role;

-- ACL: SEQUENCE audit_log_id_seq
GRANT ALL ON SEQUENCE public.audit_log_id_seq TO service_role;

-- ACL: TABLE job_runs
GRANT ALL ON TABLE public.job_runs TO service_role;

-- ACL: SEQUENCE job_runs_id_seq
GRANT ALL ON SEQUENCE public.job_runs_id_seq TO service_role;

-- ACL: TABLE notification_prefs
GRANT ALL ON TABLE public.notification_prefs TO service_role;

-- ACL: TABLE notifications
GRANT ALL ON TABLE public.notifications TO service_role;


-- ACL: SEQUENCE notifications_id_seq
GRANT ALL ON SEQUENCE public.notifications_id_seq TO service_role;

-- ACL: TABLE push_tokens
GRANT ALL ON TABLE public.push_tokens TO service_role;

-- ACL: TABLE reports
GRANT ALL ON TABLE public.reports TO service_role;








-- ACL: SEQUENCE vend_events_id_seq
GRANT ALL ON SEQUENCE public.vend_events_id_seq TO service_role;


-- ---------- Live updates ----------
-- Supabase Realtime sends these tables' changes to subscribers, filtered by row level security.
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['games', 'game_confirmations', 'bookings', 'booking_players', 'lobbies', 'lobby_players',
      'messages', 'friends', 'payments', 'team_requests', 'turf_items', 'shop_orders', 'owner_kyc', 'vending_machines',
      'credits', 'turf_blocks'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ---------- Scheduled jobs ----------
-- pg_cron runs them on Supabase; the server's /api/jobs/tick route calls run_jobs() where it isn't available.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('lineup-confirm-overdue-results', '*/15 * * * *', 'select public.confirm_overdue_results()');
    perform cron.schedule('lineup-expire-holds', '* * * * *', 'select public.expire_holds()');
    perform cron.schedule('lineup-match-solos', '*/2 * * * *', 'select public.match_solos()');
    perform cron.schedule('lineup-expire-credit', '17 * * * *', 'select public.expire_reschedule_credit()');
  end if;
end $$;

-- ---------- Files ----------
-- Owners' ID photos (private) and players' card photos (public), one folder per person.
-- Only Supabase has a storage schema; local tests skip this.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('kyc', 'kyc', false) on conflict (id) do nothing;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    drop policy if exists "Owners upload their own ID" on storage.objects;
    drop policy if exists "Owners replace their own ID" on storage.objects;
    drop policy if exists "Owners see their own ID" on storage.objects;
    drop policy if exists "Players upload their own card photo" on storage.objects;
    drop policy if exists "Players replace their own card photo" on storage.objects;
    drop policy if exists "Players remove their own card photo" on storage.objects;
    execute $p$create policy "Owners upload their own ID" on storage.objects for insert to authenticated
      with check (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Owners replace their own ID" on storage.objects for update to authenticated
      using (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Owners see their own ID" on storage.objects for select to authenticated
      using (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Players upload their own card photo" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Players replace their own card photo" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Players remove their own card photo" on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.notifications IS 'Operations · a message for a player, sent as a push';
COMMENT ON TABLE public.notification_prefs IS 'Operations · which kinds of notification a player switched off';
COMMENT ON TABLE public.push_tokens IS 'Operations · a phone to push to';
COMMENT ON TABLE public.reports IS 'Operations · a player reporting a profile, message, team or game';
COMMENT ON TABLE public.audit_log IS 'Operations · who changed money, standing or access, and when';
COMMENT ON TABLE public.job_runs IS 'Operations · each scheduled job run and whether it worked';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.audit_log TO authenticated;
GRANT SELECT ON TABLE public.job_runs TO authenticated;
GRANT DELETE, INSERT, SELECT, UPDATE ON TABLE public.notification_prefs TO authenticated;
GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT DELETE, SELECT ON TABLE public.push_tokens TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;
GRANT INSERT (kind, reason, ref_id, reporter_id) ON TABLE public.reports TO authenticated;
GRANT SELECT (created_at, id, kind, reason, ref_id, status) ON TABLE public.reports TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_push_token(t text, platform text) TO authenticated;
