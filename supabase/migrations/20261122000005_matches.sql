-- LineUp database · Matches
--
-- The live match: whoever booked, a player in it or the turf runs the console, logs events, hands in the result, and both sides sign it off. Stats come from confirmed games only.
--
-- Each object below is marked with its kind and name. Grants for the API roles are at the end.

SET check_function_bodies = false;

-- FUNCTION: can_edit_game(text)
CREATE OR REPLACE FUNCTION public.can_edit_game(g text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.games x where x.id = g and x.run_by = (select auth.uid()) and x.result = 'pending');
$$;

REVOKE ALL ON FUNCTION public.can_edit_game(g text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: can_run_game(text)
-- Whoever booked the game, anyone playing in it, or the turf may run the match console.
CREATE OR REPLACE FUNCTION public.can_run_game(b text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.bookings k
    where k.id = b and k.cancelled_at is null and (
      k.booked_by = (select auth.uid())
      or public.is_turf_staff(k.turf_id)
      or exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = (select auth.uid()))
    )
  );
$$;

REVOKE ALL ON FUNCTION public.can_run_game(b text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: confirm_overdue_results()
CREATE OR REPLACE FUNCTION public.confirm_overdue_results() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g text;
  n integer := 0;
begin
  for g in select id from public.games where result = 'submitted' and submitted_at < now() - interval '24 hours' loop
    perform public.finalize_game(g);
    n := n + 1;
  end loop;
  return n;
end $$;

REVOKE ALL ON FUNCTION public.confirm_overdue_results() FROM PUBLIC, anon, authenticated;

-- FUNCTION: confirm_result(text, text, text)
CREATE OR REPLACE FUNCTION public.confirm_result(g text, verdict text DEFAULT 'confirm'::text, note text DEFAULT NULL::text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  x public.games;
  mine public.side;
  needed int;
  done int;
begin
  if verdict not in ('confirm', 'dispute') then
    raise exception 'Confirm or dispute' using errcode = '22023';
  end if;
  select * into x from public.games where id = g for update;
  if not found or x.result <> 'submitted' then
    raise exception 'There''s no result waiting for sign-off' using errcode = '22023';
  end if;

  select gp.side into mine from public.game_players gp where gp.game_id = g and gp.profile_id = u;
  if mine is null then
    raise exception 'Only the two captains sign off a result' using errcode = '42501';
  end if;

  begin
    insert into public.game_confirmations (game_id, side, profile_id, verdict, note) values (g, mine, u, verdict, note);
  exception when unique_violation then
    raise exception 'Your side already signed off' using errcode = '23505';
  end;

  if verdict = 'dispute' then
    update public.games set result = 'disputed' where id = g;
    return 'disputed';
  end if;

  -- A pickup side with nobody on it has no one to sign off.
  select count(distinct gp.side) into needed from public.game_players gp where gp.game_id = g;
  select count(*) into done from public.game_confirmations c where c.game_id = g and c.verdict = 'confirm';
  if done >= needed then
    perform public.finalize_game(g);
    return 'confirmed';
  end if;
  return 'submitted';
end $$;

REVOKE ALL ON FUNCTION public.confirm_result(g text, verdict text, note text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: finalize_game(text)
CREATE OR REPLACE FUNCTION public.finalize_game(g text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.games;
begin
  update public.games set result = 'confirmed', confirmed_at = now() where id = g returning * into x;
end $$;

REVOKE ALL ON FUNCTION public.finalize_game(g text) FROM PUBLIC, anon, authenticated;

-- FUNCTION: game_defaults()
CREATE OR REPLACE FUNCTION public.game_defaults() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  select k.turf_id into new.turf_id from public.bookings k where k.id = new.booking_id;
  new.result := 'pending';
  new.score_a := 0;
  new.score_b := 0;
  new.submitted_at := null;
  new.confirmed_at := null;
  return new;
end $$;

REVOKE ALL ON FUNCTION public.game_defaults() FROM PUBLIC, anon, authenticated;

-- FUNCTION: game_rescore()
CREATE OR REPLACE FUNCTION public.game_rescore() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  g text := coalesce(new.game_id, old.game_id);
begin
  update public.games x set
    score_a = (select count(*) from public.game_events e where e.game_id = g and e.type = 'goal' and e.side = 'A'),
    score_b = (select count(*) from public.game_events e where e.game_id = g and e.type = 'goal' and e.side = 'B')
  where x.id = g;
  return null;
end $$;

REVOKE ALL ON FUNCTION public.game_rescore() FROM PUBLIC, anon, authenticated;

-- FUNCTION: pick_best(text, uuid)
CREATE OR REPLACE FUNCTION public.pick_best(g text, p uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.games;
begin
  select * into x from public.games where id = g;
  if not found or x.run_by is distinct from public.me() or x.result not in ('pending', 'submitted') then
    raise exception 'Only whoever runs the game picks the best player, before the result is confirmed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.game_players gp where gp.game_id = g and gp.profile_id = p) then
    raise exception 'Pick someone who played' using errcode = '22023';
  end if;
  update public.games set best_id = p where id = g;
end $$;

REVOKE ALL ON FUNCTION public.pick_best(g text, p uuid) FROM PUBLIC, anon, authenticated;

-- FUNCTION: resolve_dispute(text, boolean)
CREATE OR REPLACE FUNCTION public.resolve_dispute(g text, keep boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  x public.games;
begin
  select * into x from public.games where id = g for update;
  if not found or x.result <> 'disputed' or not public.is_turf_staff(x.turf_id) then
    raise exception 'Only the turf settles a disputed result' using errcode = '42501';
  end if;
  if keep then
    perform public.finalize_game(g);
  else
    delete from public.game_confirmations where game_id = g;
    update public.games set result = 'pending', submitted_at = null where id = g;
  end if;
end $$;

REVOKE ALL ON FUNCTION public.resolve_dispute(g text, keep boolean) FROM PUBLIC, anon, authenticated;

-- FUNCTION: submit_result(text)
CREATE OR REPLACE FUNCTION public.submit_result(g text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  u uuid := public.me();
  x public.games;
begin
  select * into x from public.games where id = g for update;
  if not found or x.run_by is distinct from u then
    raise exception 'Only whoever runs the game hands in the result' using errcode = '42501';
  end if;
  if x.result <> 'pending' then
    return;
  end if;
  update public.games set
    status = 'finished',
    ended_at = coalesce(ended_at, now()),
    running_since = null,
    result = 'submitted',
    submitted_at = now()
  where id = g;
end $$;

REVOKE ALL ON FUNCTION public.submit_result(g text) FROM PUBLIC, anon, authenticated;

-- TABLE: game_confirmations
CREATE TABLE IF NOT EXISTS public.game_confirmations (
    game_id text NOT NULL,
    side public.side NOT NULL,
    profile_id uuid,
    verdict text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT game_confirmations_note_check CHECK ((char_length(note) <= 280)),
    CONSTRAINT game_confirmations_verdict_check CHECK ((verdict = ANY (ARRAY['confirm'::text, 'dispute'::text])))
);

REVOKE ALL ON TABLE public.game_confirmations FROM anon, authenticated;

-- TABLE: game_events
CREATE TABLE IF NOT EXISTS public.game_events (
    id text NOT NULL,
    game_id text NOT NULL,
    type public.game_event_type NOT NULL,
    side public.side,
    player_id uuid,
    assist_id uuid,
    victim_id uuid,
    in_id uuid,
    detail public.event_detail,
    period smallint NOT NULL,
    clock_ms integer NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT game_events_clock_ms_check CHECK ((clock_ms >= 0)),
    CONSTRAINT game_events_period_check CHECK (((period >= 1) AND (period <= 4)))
);

REVOKE ALL ON TABLE public.game_events FROM anon, authenticated;

-- TABLE: game_players
CREATE TABLE IF NOT EXISTS public.game_players (
    game_id text NOT NULL,
    profile_id uuid NOT NULL,
    side public.side NOT NULL
);

REVOKE ALL ON TABLE public.game_players FROM anon, authenticated;

-- TABLE: games
CREATE TABLE IF NOT EXISTS public.games (
    id text NOT NULL,
    booking_id text NOT NULL,
    turf_id text NOT NULL,
    run_by uuid,
    format public.pitch_format NOT NULL,
    mode jsonb NOT NULL,
    teams jsonb,
    status public.game_status DEFAULT 'live'::public.game_status NOT NULL,
    period smallint DEFAULT 1 NOT NULL,
    banked_ms integer DEFAULT 0 NOT NULL,
    running_since timestamp with time zone,
    best_id uuid,
    score_a smallint DEFAULT 0 NOT NULL,
    score_b smallint DEFAULT 0 NOT NULL,
    result public.game_result DEFAULT 'pending'::public.game_result NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    ended_at timestamp with time zone,
    submitted_at timestamp with time zone,
    confirmed_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT games_banked_ms_check CHECK ((banked_ms >= 0))
);

REVOKE ALL ON TABLE public.games FROM anon, authenticated;

-- VIEW: player_game_lines
CREATE OR REPLACE VIEW public.player_game_lines WITH (security_invoker='true') AS
 WITH confirmed AS (
         SELECT games.id,
            games.booking_id,
            games.turf_id,
            games.run_by,
            games.format,
            games.mode,
            games.teams,
            games.status,
            games.period,
            games.banked_ms,
            games.running_since,
            games.best_id,
            games.score_a,
            games.score_b,
            games.result,
            games.started_at,
            games.ended_at,
            games.submitted_at,
            games.confirmed_at,
            games.updated_at
           FROM public.games
          WHERE (games.result = 'confirmed'::public.game_result)
        ), roster AS (
         SELECT gp.game_id,
            gp.side,
            gp.profile_id
           FROM (public.game_players gp
             JOIN confirmed c_1 ON ((c_1.id = gp.game_id)))
        ), ev AS (
         SELECT e.game_id,
            e.player_id AS profile_id,
            count(*) FILTER (WHERE ((e.type = 'goal'::public.game_event_type) AND (e.detail IS DISTINCT FROM 'own_goal'::public.event_detail))) AS goals,
            count(*) FILTER (WHERE ((e.type = 'goal'::public.game_event_type) AND (e.detail = 'penalty'::public.event_detail))) AS penalties,
            count(*) FILTER (WHERE ((e.type = 'goal'::public.game_event_type) AND (e.detail = 'own_goal'::public.event_detail))) AS own_goals,
            count(*) FILTER (WHERE (e.type = 'save'::public.game_event_type)) AS saves,
            count(*) FILTER (WHERE (e.type = 'yellow'::public.game_event_type)) AS yellows,
            count(*) FILTER (WHERE (e.type = 'red'::public.game_event_type)) AS reds,
            count(*) FILTER (WHERE (e.type = 'foul'::public.game_event_type)) AS fouls
           FROM (public.game_events e
             JOIN confirmed c_1 ON ((c_1.id = e.game_id)))
          WHERE (e.player_id IS NOT NULL)
          GROUP BY e.game_id, e.player_id
        ), assists AS (
         SELECT e.game_id,
            e.assist_id AS profile_id,
            count(*) AS assists
           FROM (public.game_events e
             JOIN confirmed c_1 ON ((c_1.id = e.game_id)))
          WHERE ((e.type = 'goal'::public.game_event_type) AND (e.assist_id IS NOT NULL) AND (e.detail IS DISTINCT FROM 'own_goal'::public.event_detail))
          GROUP BY e.game_id, e.assist_id
        )
 SELECT r.game_id,
    r.profile_id,
    r.side,
    c.booking_id,
    c.turf_id,
    c.confirmed_at,
        CASE r.side
            WHEN 'A'::public.side THEN c.score_a
            ELSE c.score_b
        END AS scored,
        CASE r.side
            WHEN 'A'::public.side THEN c.score_b
            ELSE c.score_a
        END AS conceded,
    (COALESCE(ev.goals, (0)::bigint))::integer AS goals,
    (COALESCE(a.assists, (0)::bigint))::integer AS assists,
    (COALESCE(ev.penalties, (0)::bigint))::integer AS penalties,
    (COALESCE(ev.own_goals, (0)::bigint))::integer AS own_goals,
    (COALESCE(ev.saves, (0)::bigint))::integer AS saves,
    (COALESCE(ev.yellows, (0)::bigint))::integer AS yellows,
    (COALESCE(ev.reds, (0)::bigint))::integer AS reds,
    (COALESCE(ev.fouls, (0)::bigint))::integer AS fouls,
    (NOT (c.best_id IS DISTINCT FROM r.profile_id)) AS best
   FROM (((roster r
     JOIN confirmed c ON ((c.id = r.game_id)))
     LEFT JOIN ev ON (((ev.game_id = r.game_id) AND (ev.profile_id = r.profile_id))))
     LEFT JOIN assists a ON (((a.game_id = r.game_id) AND (a.profile_id = r.profile_id))));

REVOKE ALL ON TABLE public.player_game_lines FROM anon, authenticated;

-- VIEW: player_stats
CREATE OR REPLACE VIEW public.player_stats WITH (security_invoker='true') AS
 SELECT profile_id,
    (count(*))::integer AS matches,
    (sum(goals))::integer AS goals,
    (sum(assists))::integer AS assists,
    (sum(penalties))::integer AS penalties,
    (sum(own_goals))::integer AS own_goals,
    (sum(saves))::integer AS saves,
    (sum(yellows))::integer AS yellows,
    (sum(reds))::integer AS reds,
    (sum(fouls))::integer AS fouls,
    (count(*) FILTER (WHERE (scored > conceded)))::integer AS wins,
    (count(*) FILTER (WHERE (scored = conceded)))::integer AS draws,
    (count(*) FILTER (WHERE (scored < conceded)))::integer AS losses,
    (count(*) FILTER (WHERE (conceded = 0)))::integer AS clean_sheets,
    (count(*) FILTER (WHERE best))::integer AS motm
   FROM public.player_game_lines
  GROUP BY profile_id;

REVOKE ALL ON TABLE public.player_stats FROM anon, authenticated;

-- CONSTRAINT: game_confirmations game_confirmations_pkey
ALTER TABLE ONLY public.game_confirmations
    ADD CONSTRAINT game_confirmations_pkey PRIMARY KEY (game_id, side);

-- CONSTRAINT: game_events game_events_pkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_pkey PRIMARY KEY (id);

-- CONSTRAINT: game_players game_players_pkey
ALTER TABLE ONLY public.game_players
    ADD CONSTRAINT game_players_pkey PRIMARY KEY (game_id, profile_id);

-- CONSTRAINT: games games_pkey
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_pkey PRIMARY KEY (id);

-- INDEX: game_events_assist
CREATE INDEX game_events_assist ON public.game_events USING btree (assist_id) WHERE (assist_id IS NOT NULL);

-- INDEX: game_events_game
CREATE INDEX game_events_game ON public.game_events USING btree (game_id, period, clock_ms);

-- INDEX: game_events_player
CREATE INDEX game_events_player ON public.game_events USING btree (player_id) WHERE (player_id IS NOT NULL);

-- INDEX: game_players_profile
CREATE INDEX game_players_profile ON public.game_players USING btree (profile_id);

-- INDEX: games_booking
CREATE INDEX games_booking ON public.games USING btree (booking_id);

-- INDEX: games_result
CREATE INDEX games_result ON public.games USING btree (result, submitted_at);

-- INDEX: games_run_by
CREATE INDEX games_run_by ON public.games USING btree (run_by);

-- TRIGGER: game_events game_events_rescore
CREATE OR REPLACE TRIGGER game_events_rescore AFTER INSERT OR DELETE ON public.game_events FOR EACH ROW EXECUTE FUNCTION public.game_rescore();

-- TRIGGER: games games_defaults
CREATE OR REPLACE TRIGGER games_defaults BEFORE INSERT ON public.games FOR EACH ROW EXECUTE FUNCTION public.game_defaults();

-- TRIGGER: games games_touch
CREATE OR REPLACE TRIGGER games_touch BEFORE UPDATE ON public.games FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- FK CONSTRAINT: game_confirmations game_confirmations_game_id_fkey
ALTER TABLE ONLY public.game_confirmations
    ADD CONSTRAINT game_confirmations_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

-- FK CONSTRAINT: game_confirmations game_confirmations_profile_id_fkey
ALTER TABLE ONLY public.game_confirmations
    ADD CONSTRAINT game_confirmations_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: game_events game_events_assist_id_fkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_assist_id_fkey FOREIGN KEY (assist_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: game_events game_events_game_id_fkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

-- FK CONSTRAINT: game_events game_events_in_id_fkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_in_id_fkey FOREIGN KEY (in_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: game_events game_events_player_id_fkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: game_events game_events_victim_id_fkey
ALTER TABLE ONLY public.game_events
    ADD CONSTRAINT game_events_victim_id_fkey FOREIGN KEY (victim_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: game_players game_players_game_id_fkey
ALTER TABLE ONLY public.game_players
    ADD CONSTRAINT game_players_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;

-- FK CONSTRAINT: game_players game_players_profile_id_fkey
ALTER TABLE ONLY public.game_players
    ADD CONSTRAINT game_players_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

-- FK CONSTRAINT: games games_best_id_fkey
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_best_id_fkey FOREIGN KEY (best_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: games games_booking_id_fkey
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;

-- FK CONSTRAINT: games games_run_by_fkey
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_run_by_fkey FOREIGN KEY (run_by) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- FK CONSTRAINT: games games_turf_id_fkey
ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_turf_id_fkey FOREIGN KEY (turf_id) REFERENCES public.turfs(id) ON DELETE RESTRICT;

-- POLICY: games Anyone follows a game
CREATE POLICY "Anyone follows a game" ON public.games FOR SELECT TO authenticated, anon USING (true);

-- POLICY: game_players Anyone follows a game's players
CREATE POLICY "Anyone follows a game's players" ON public.game_players FOR SELECT TO authenticated, anon USING (true);

-- POLICY: game_events Anyone follows the timeline
CREATE POLICY "Anyone follows the timeline" ON public.game_events FOR SELECT TO authenticated, anon USING (true);

-- POLICY: game_confirmations Anyone sees sign-offs
CREATE POLICY "Anyone sees sign-offs" ON public.game_confirmations FOR SELECT TO authenticated, anon USING (true);

-- POLICY: game_players The runner sets the sides
CREATE POLICY "The runner sets the sides" ON public.game_players FOR INSERT TO authenticated WITH CHECK (public.can_edit_game(game_id));

-- POLICY: game_players The runner moves players between sides
CREATE POLICY "The runner moves players between sides" ON public.game_players FOR DELETE TO authenticated USING (public.can_edit_game(game_id));

-- POLICY: game_events The runner logs events
CREATE POLICY "The runner logs events" ON public.game_events FOR INSERT TO authenticated WITH CHECK (public.can_edit_game(game_id));

-- POLICY: game_events The runner undoes events
CREATE POLICY "The runner undoes events" ON public.game_events FOR DELETE TO authenticated USING (public.can_edit_game(game_id));

-- POLICY: games The runner updates the game until hand-in
CREATE POLICY "The runner updates the game until hand-in" ON public.games FOR UPDATE TO authenticated USING (((run_by = ( SELECT auth.uid() AS uid)) AND (result = 'pending'::public.game_result))) WITH CHECK (((run_by = ( SELECT auth.uid() AS uid)) AND (result = 'pending'::public.game_result)));

-- POLICY: games You start a game you may run
CREATE POLICY "You start a game you may run" ON public.games FOR INSERT TO authenticated WITH CHECK (((run_by = ( SELECT auth.uid() AS uid)) AND public.can_run_game(booking_id)));

-- ROW SECURITY: game_confirmations
ALTER TABLE public.game_confirmations ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: game_events
ALTER TABLE public.game_events ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: game_players
ALTER TABLE public.game_players ENABLE ROW LEVEL SECURITY;

-- ROW SECURITY: games
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;

-- ACL: FUNCTION can_edit_game(g text)
GRANT ALL ON FUNCTION public.can_edit_game(g text) TO service_role;

-- ACL: FUNCTION can_run_game(b text)
GRANT ALL ON FUNCTION public.can_run_game(b text) TO service_role;

-- ACL: FUNCTION confirm_overdue_results()
REVOKE ALL ON FUNCTION public.confirm_overdue_results() FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_overdue_results() TO service_role;

-- ACL: FUNCTION confirm_result(g text, verdict text, note text)
REVOKE ALL ON FUNCTION public.confirm_result(g text, verdict text, note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.confirm_result(g text, verdict text, note text) TO service_role;

-- ACL: FUNCTION finalize_game(g text)
REVOKE ALL ON FUNCTION public.finalize_game(g text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.finalize_game(g text) TO service_role;

-- ACL: FUNCTION game_defaults()
REVOKE ALL ON FUNCTION public.game_defaults() FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_defaults() TO service_role;

-- ACL: FUNCTION game_rescore()
REVOKE ALL ON FUNCTION public.game_rescore() FROM PUBLIC;
GRANT ALL ON FUNCTION public.game_rescore() TO service_role;

-- ACL: FUNCTION pick_best(g text, p uuid)
REVOKE ALL ON FUNCTION public.pick_best(g text, p uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pick_best(g text, p uuid) TO service_role;

-- ACL: FUNCTION resolve_dispute(g text, keep boolean)
REVOKE ALL ON FUNCTION public.resolve_dispute(g text, keep boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolve_dispute(g text, keep boolean) TO service_role;

-- ACL: FUNCTION submit_result(g text)
REVOKE ALL ON FUNCTION public.submit_result(g text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.submit_result(g text) TO service_role;

-- ACL: TABLE game_confirmations
GRANT ALL ON TABLE public.game_confirmations TO service_role;

-- ACL: TABLE game_events
GRANT ALL ON TABLE public.game_events TO service_role;

-- ACL: TABLE game_players
GRANT ALL ON TABLE public.game_players TO service_role;

-- ACL: TABLE games
GRANT ALL ON TABLE public.games TO service_role;














-- ACL: TABLE player_game_lines
GRANT ALL ON TABLE public.player_game_lines TO service_role;

-- ACL: TABLE player_stats
GRANT ALL ON TABLE public.player_stats TO service_role;


-- ---------- What each table is for ----------

COMMENT ON TABLE public.games IS 'Match · a game being played or played, with its score and result sign-off state';
COMMENT ON TABLE public.game_players IS 'Match · who played for which side';
COMMENT ON TABLE public.game_events IS 'Match · the timeline: goals, saves, cards, subs';
COMMENT ON TABLE public.game_confirmations IS 'Match · each side confirming or disputing the result';

-- ---------- Who may do what ----------
-- Players use the API as anon (signed out) or authenticated; row level security above decides which rows.

GRANT SELECT ON TABLE public.game_confirmations TO anon;
GRANT SELECT ON TABLE public.game_confirmations TO authenticated;
GRANT SELECT ON TABLE public.game_events TO anon;
GRANT DELETE, INSERT, SELECT ON TABLE public.game_events TO authenticated;
GRANT SELECT ON TABLE public.game_players TO anon;
GRANT SELECT ON TABLE public.game_players TO authenticated;
GRANT SELECT ON TABLE public.games TO anon;
GRANT SELECT ON TABLE public.games TO authenticated;
GRANT SELECT ON TABLE public.player_game_lines TO anon;
GRANT SELECT ON TABLE public.player_game_lines TO authenticated;
GRANT SELECT ON TABLE public.player_stats TO anon;
GRANT SELECT ON TABLE public.player_stats TO authenticated;
GRANT INSERT (banked_ms, booking_id, format, id, mode, period, run_by, running_since, started_at, status, teams) ON TABLE public.games TO authenticated;
GRANT UPDATE (banked_ms, best_id, ended_at, mode, period, running_since, status, teams) ON TABLE public.games TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_game(g text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_run_game(b text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_result(g text, verdict text, note text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pick_best(g text, p uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_dispute(g text, keep boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_result(g text) TO authenticated;
GRANT INSERT, DELETE ON TABLE public.game_players TO authenticated;
