-- LineUp: stats from confirmed results, live updates, and the overdue sign-off job.
--
-- Stats are views over the referee's timeline, never stored, so a disputed
-- result that gets fixed changes everyone's numbers with it. They only count
-- games both captains confirmed.

/* ---------- Stats ---------- */

-- One row per player per confirmed game.
create view public.player_game_lines with (security_invoker = true) as
with confirmed as (
  select * from public.games where result = 'confirmed'
),
roster as (
  select c.id as game_id, 'A'::public.side as side, unnest(c.side_a) as profile_id from confirmed c
  union all
  select c.id, 'B'::public.side, unnest(c.side_b) from confirmed c
),
ev as (
  select e.game_id, e.player_id as profile_id,
    count(*) filter (where e.type = 'goal' and e.detail is distinct from 'own_goal') as goals,
    count(*) filter (where e.type = 'goal' and e.detail = 'penalty') as penalties,
    count(*) filter (where e.type = 'goal' and e.detail = 'own_goal') as own_goals,
    count(*) filter (where e.type = 'save') as saves,
    count(*) filter (where e.type = 'yellow') as yellows,
    count(*) filter (where e.type = 'red') as reds,
    count(*) filter (where e.type = 'foul') as fouls
  from public.game_events e join confirmed c on c.id = e.game_id
  where e.player_id is not null
  group by 1, 2
),
assists as (
  select e.game_id, e.assist_id as profile_id, count(*) as assists
  from public.game_events e join confirmed c on c.id = e.game_id
  where e.type = 'goal' and e.assist_id is not null and e.detail is distinct from 'own_goal'
  group by 1, 2
)
select
  r.game_id,
  r.profile_id,
  r.side,
  c.fixture_id,
  c.turf_id,
  c.confirmed_at,
  case r.side when 'A' then c.score_a else c.score_b end as scored,
  case r.side when 'A' then c.score_b else c.score_a end as conceded,
  coalesce(ev.goals, 0)::int as goals,
  coalesce(a.assists, 0)::int as assists,
  coalesce(ev.penalties, 0)::int as penalties,
  coalesce(ev.own_goals, 0)::int as own_goals,
  coalesce(ev.saves, 0)::int as saves,
  coalesce(ev.yellows, 0)::int as yellows,
  coalesce(ev.reds, 0)::int as reds,
  coalesce(ev.fouls, 0)::int as fouls,
  c.best_id is not distinct from r.profile_id as best
from roster r
join confirmed c on c.id = r.game_id
left join ev on ev.game_id = r.game_id and ev.profile_id = r.profile_id
left join assists a on a.game_id = r.game_id and a.profile_id = r.profile_id;

-- Career numbers for a player card.
create view public.player_stats with (security_invoker = true) as
select
  profile_id,
  count(*)::int as matches,
  sum(goals)::int as goals,
  sum(assists)::int as assists,
  sum(penalties)::int as penalties,
  sum(own_goals)::int as own_goals,
  sum(saves)::int as saves,
  sum(yellows)::int as yellows,
  sum(reds)::int as reds,
  sum(fouls)::int as fouls,
  count(*) filter (where scored > conceded)::int as wins,
  count(*) filter (where scored = conceded)::int as draws,
  count(*) filter (where scored < conceded)::int as losses,
  count(*) filter (where conceded = 0)::int as clean_sheets,
  count(*) filter (where best)::int as motm
from public.player_game_lines
group by profile_id;

-- A cup's group table from its finished fixtures. Three points a win.
create view public.tournament_standings with (security_invoker = true) as
with results as (
  select f.tournament_id, f.home_id as team_id, f.home_score as gf, f.away_score as ga
  from public.fixtures f where f.status = 'finished' and f.tournament_id is not null
  union all
  select f.tournament_id, f.away_id, f.away_score, f.home_score
  from public.fixtures f where f.status = 'finished' and f.tournament_id is not null
)
select
  tt.tournament_id,
  tt.team_id,
  count(r.team_id)::int as p,
  count(*) filter (where r.gf > r.ga)::int as w,
  count(*) filter (where r.gf = r.ga)::int as d,
  count(*) filter (where r.gf < r.ga)::int as l,
  coalesce(sum(r.gf), 0)::int as gf,
  coalesce(sum(r.ga), 0)::int as ga,
  (3 * count(*) filter (where r.gf > r.ga) + count(*) filter (where r.gf = r.ga))::int as pts
from public.tournament_teams tt
left join results r on r.tournament_id = tt.tournament_id and r.team_id = tt.team_id
group by tt.tournament_id, tt.team_id;

-- Who's scoring in each cup, from the referees' timelines.
create view public.golden_boot with (security_invoker = true) as
select f.tournament_id, l.profile_id, sum(l.goals)::int as goals, sum(l.assists)::int as assists
from public.player_game_lines l
join public.fixtures f on f.id = l.fixture_id
where f.tournament_id is not null
group by f.tournament_id, l.profile_id
having sum(l.goals) > 0;

-- A team's record across every confirmed fixture.
create view public.team_records with (security_invoker = true) as
with results as (
  select f.home_id as team_id, f.home_score as gf, f.away_score as ga from public.fixtures f where f.status = 'finished'
  union all
  select f.away_id, f.away_score, f.home_score from public.fixtures f where f.status = 'finished'
)
select team_id,
  count(*) filter (where gf > ga)::int as w,
  count(*) filter (where gf = ga)::int as d,
  count(*) filter (where gf < ga)::int as l
from results group by team_id;

-- What each player has in their LineUp balance.
create view public.wallet_balances with (security_invoker = true) as
select profile_id, sum(amount)::int as balance from public.wallet_ledger group by profile_id;

grant select on public.player_game_lines, public.player_stats, public.tournament_standings, public.golden_boot, public.team_records to anon, authenticated;
grant select on public.wallet_balances to authenticated;
grant select on all tables in schema public to service_role;

/* ---------- Live updates ---------- */
-- Supabase Realtime sends these tables' changes to subscribers, filtered by the policies above.
-- A logged or undone event rescores its game, so following `games` is enough for the scoreboard.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.games, public.game_confirmations, public.bookings, public.booking_players,
      public.lobbies, public.lobby_players, public.fixtures, public.messages,
      public.connections, public.payments, public.team_requests;
  end if;
end $$;

/* ---------- Scheduled jobs ---------- */

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('lineup-confirm-overdue-results', '*/15 * * * *', 'select public.confirm_overdue_results()');
  end if;
end $$;
