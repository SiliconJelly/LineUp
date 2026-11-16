-- LineUp: who can see and change what.
--
-- Every table has row level security. The app talks to the database with the
-- publishable key, so these policies are the only thing between a player and
-- someone else's data. Anything that moves money, books a slot or settles a
-- result goes through a function in the next migration, never a raw write.

/* ---------- Helpers (security definer so policies never recurse) ---------- */

create function public.is_turf_staff(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.turf_staff s where s.turf_id = t and s.profile_id = (select auth.uid()));
$$;

create function public.my_referee_id() returns text
language sql stable security definer set search_path = '' as $$
  select r.id from public.referees r where r.profile_id = (select auth.uid());
$$;

create function public.is_chat_member(c text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_members m where m.chat_id = c and m.profile_id = (select auth.uid()));
$$;

create function public.is_team_captain(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.teams x where x.id = t and x.captain_id = (select auth.uid()));
$$;

-- The people who can see a booking: whoever booked it, its players and team,
-- its referee and the turf's staff.
create function public.can_see_booking(b text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings k
    where k.id = b and (
      k.booked_by = (select auth.uid())
      or public.is_turf_staff(k.turf_id)
      or (k.referee_id is not null and k.referee_id = public.my_referee_id())
      or exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = (select auth.uid()))
      or (k.team_id is not null and exists (select 1 from public.team_members m where m.team_id = k.team_id and m.profile_id = (select auth.uid())))
    )
  );
$$;

-- Only the person running the console changes a game, and only until the result is handed in.
create function public.can_edit_game(g text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.games x where x.id = g and x.run_by = (select auth.uid()) and x.result = 'pending');
$$;

-- Who may start the referee console for a booking or a cup fixture.
create function public.can_run_game(b text, f text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when f is not null then exists (
      select 1 from public.fixtures x
      where x.id = f and ((x.referee_id is not null and x.referee_id = public.my_referee_id()) or public.is_turf_staff(x.turf_id))
    )
    when b is not null then exists (
      select 1 from public.bookings k
      where k.id = b and k.cancelled_at is null and (
        k.booked_by = (select auth.uid())
        or public.is_turf_staff(k.turf_id)
        or (k.referee_id is not null and k.referee_id = public.my_referee_id())
        or exists (select 1 from public.booking_players p where p.booking_id = k.id and p.profile_id = (select auth.uid()))
      )
    )
    else false
  end;
$$;

/* ---------- Integrity triggers ---------- */

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger games_touch before update on public.games for each row execute function public.touch_updated_at();

-- A profile takes its phone from the verified sign-in, and a referee the turf
-- added by that number is linked to it.
create function public.profile_from_auth() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p text;
begin
  select u.phone into p from auth.users u where u.id = new.id;
  new.phone := case when p is null or p = '' then null else '+' || ltrim(p, '+') end;
  return new;
end $$;
create trigger profiles_phone before insert on public.profiles for each row execute function public.profile_from_auth();

create function public.link_referee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.phone is not null then
    update public.referees set profile_id = new.id where phone = new.phone and profile_id is null;
  end if;
  return new;
end $$;
create trigger profiles_link_referee after insert on public.profiles for each row execute function public.link_referee();

-- A referee can only be put on a match at a turf they cover.
create function public.check_referee_covers() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.referee_id is not null and not exists (
    select 1 from public.referee_turfs rt where rt.referee_id = new.referee_id and rt.turf_id = new.turf_id
  ) then
    raise exception 'That referee doesn''t cover this turf' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger bookings_referee_covers before insert or update of referee_id on public.bookings
  for each row execute function public.check_referee_covers();
create trigger fixtures_referee_covers before insert or update of referee_id on public.fixtures
  for each row execute function public.check_referee_covers();

-- A game takes its turf and referee from its booking or fixture, never from the client.
create function public.game_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.fixture_id is not null then
    select f.turf_id, f.referee_id into new.turf_id, new.referee_id from public.fixtures f where f.id = new.fixture_id;
    update public.fixtures set status = 'live' where id = new.fixture_id and status = 'upcoming';
  elsif new.booking_id is not null then
    select k.turf_id, k.referee_id into new.turf_id, new.referee_id from public.bookings k where k.id = new.booking_id;
  end if;
  new.result := 'pending';
  new.score_a := 0;
  new.score_b := 0;
  new.submitted_at := null;
  new.confirmed_at := null;
  return new;
end $$;
create trigger games_defaults before insert on public.games for each row execute function public.game_defaults();

-- The score is whatever the timeline says.
create function public.game_rescore() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  g text := coalesce(new.game_id, old.game_id);
begin
  update public.games x set
    score_a = (select count(*) from public.game_events e where e.game_id = g and e.type = 'goal' and e.side = 'A'),
    score_b = (select count(*) from public.game_events e where e.game_id = g and e.type = 'goal' and e.side = 'B')
  where x.id = g;
  return null;
end $$;
create trigger game_events_rescore after insert or delete on public.game_events
  for each row execute function public.game_rescore();

-- A new team gets its captain as a member and a team chat.
create function public.team_created() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger teams_created after insert on public.teams for each row execute function public.team_created();

-- Team members are in the team chat.
create function public.team_member_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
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
create trigger team_members_chat after insert or delete on public.team_members
  for each row execute function public.team_member_chat();

/* ---------- Row level security ---------- */

alter table public.profiles enable row level security;
alter table public.connections enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.turfs enable row level security;
alter table public.turf_staff enable row level security;
alter table public.turf_claims enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_requests enable row level security;
alter table public.referees enable row level security;
alter table public.referee_turfs enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_players enable row level security;
alter table public.lobbies enable row level security;
alter table public.lobby_players enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_teams enable row level security;
alter table public.fixtures enable row level security;
alter table public.games enable row level security;
alter table public.game_events enable row level security;
alter table public.game_confirmations enable row level security;
alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
alter table public.messages enable row level security;
alter table public.plans enable row level security;
alter table public.memberships enable row level security;
alter table public.payments enable row level security;
alter table public.wallet_ledger enable row level security;

-- Profiles: public player cards. Phone numbers are left out by the column grants below.
create policy "Anyone sees player cards" on public.profiles for select to anon, authenticated using (true);
create policy "You create your profile" on public.profiles for insert to authenticated with check (id = (select auth.uid()));
create policy "You edit your profile" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "You see your connections" on public.connections for select to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
create policy "You ask to connect" on public.connections for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending');
create policy "You accept requests to you" on public.connections for update to authenticated
  using (addressee_id = (select auth.uid())) with check (addressee_id = (select auth.uid()));
create policy "Either side removes a connection" on public.connections for delete to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

create policy "You see who you blocked" on public.blocks for select to authenticated using (blocker_id = (select auth.uid()));
create policy "You block someone" on public.blocks for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy "You unblock someone" on public.blocks for delete to authenticated using (blocker_id = (select auth.uid()));
create policy "You see your reports" on public.reports for select to authenticated using (reporter_id = (select auth.uid()));
create policy "You report something" on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()));

-- Turfs: public listings. Staff edit prices and hours.
create policy "Anyone sees turfs" on public.turfs for select to anon, authenticated using (true);
create policy "Staff edit their turf" on public.turfs for update to authenticated
  using (public.is_turf_staff(id)) with check (public.is_turf_staff(id));

create policy "Staff see their turf's staff" on public.turf_staff for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_turf_staff(turf_id));
create policy "You see your claims" on public.turf_claims for select to authenticated
  using (profile_id = (select auth.uid()));

-- Teams: public. Captains run them.
create policy "Anyone sees teams" on public.teams for select to anon, authenticated using (true);
create policy "You start a team you captain" on public.teams for insert to authenticated
  with check (captain_id = (select auth.uid()));
create policy "Captains edit their team" on public.teams for update to authenticated
  using (captain_id = (select auth.uid())) with check (captain_id is not null);
create policy "Captains delete their team" on public.teams for delete to authenticated
  using (captain_id = (select auth.uid()));

create policy "Anyone sees squads" on public.team_members for select to anon, authenticated using (true);
create policy "Captains add players" on public.team_members for insert to authenticated
  with check (public.is_team_captain(team_id));
create policy "You leave, or the captain removes you" on public.team_members for delete to authenticated
  using (profile_id = (select auth.uid()) or public.is_team_captain(team_id));

create policy "You and the captain see a request" on public.team_requests for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_team_captain(team_id));
create policy "You ask to join" on public.team_requests for insert to authenticated
  with check (profile_id = (select auth.uid()));
create policy "You or the captain clear a request" on public.team_requests for delete to authenticated
  using (profile_id = (select auth.uid()) or public.is_team_captain(team_id));

-- Referees: names, fees and ratings are public to signed-in people. Phones only through turf_referees().
create policy "Signed-in people see referees" on public.referees for select to authenticated using (true);
create policy "Signed-in people see who covers which turf" on public.referee_turfs for select to authenticated using (true);

-- Bookings: private to the people involved. Everyone else sees free and taken slots through turf_night().
create policy "People in a booking see it" on public.bookings for select to authenticated using (public.can_see_booking(id));
create policy "People in a booking see who's coming" on public.booking_players for select to authenticated
  using (public.can_see_booking(booking_id));

-- Open games: everyone signed in can find them. Joining goes through join_lobby().
create policy "Signed-in people see open games" on public.lobbies for select to authenticated using (true);
create policy "Signed-in people see who joined" on public.lobby_players for select to authenticated using (true);

-- Cups: public. The turf's staff organise them.
create policy "Anyone sees cups" on public.tournaments for select to anon, authenticated using (true);
create policy "Staff create cups at their turf" on public.tournaments for insert to authenticated
  with check (public.is_turf_staff(turf_id));
create policy "Staff edit their cups" on public.tournaments for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));

create policy "Anyone sees cup entries" on public.tournament_teams for select to anon, authenticated using (true);

create policy "Anyone sees fixtures" on public.fixtures for select to anon, authenticated using (true);
create policy "Staff make fixtures" on public.fixtures for insert to authenticated with check (public.is_turf_staff(turf_id));
create policy "Staff edit fixtures" on public.fixtures for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));

-- Games are public scoreboards anyone can follow. Only the console runner writes, until hand-in.
create policy "Anyone follows a game" on public.games for select to anon, authenticated using (true);
create policy "You start a game you may run" on public.games for insert to authenticated
  with check (run_by = (select auth.uid()) and public.can_run_game(booking_id, fixture_id));
create policy "The runner updates the game until hand-in" on public.games for update to authenticated
  using (run_by = (select auth.uid()) and result = 'pending')
  with check (run_by = (select auth.uid()) and result = 'pending');

create policy "Anyone follows the timeline" on public.game_events for select to anon, authenticated using (true);
create policy "The runner logs events" on public.game_events for insert to authenticated with check (public.can_edit_game(game_id));
create policy "The runner undoes events" on public.game_events for delete to authenticated using (public.can_edit_game(game_id));

create policy "Anyone sees sign-offs" on public.game_confirmations for select to anon, authenticated using (true);

-- Chat: members only.
create policy "Members see their chats" on public.chats for select to authenticated using (public.is_chat_member(id));
create policy "Members see who's in a chat" on public.chat_members for select to authenticated using (public.is_chat_member(chat_id));
create policy "You mark your chats read" on public.chat_members for update to authenticated
  using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
create policy "Members read messages, minus people they blocked" on public.messages for select to authenticated
  using (
    public.is_chat_member(chat_id)
    and not exists (select 1 from public.blocks b where b.blocker_id = (select auth.uid()) and b.blocked_id = messages.from_id)
  );
create policy "Members send as themselves" on public.messages for insert to authenticated
  with check (from_id = (select auth.uid()) and public.is_chat_member(chat_id));

-- Plans are public on the turf's sign-up page. Staff set them.
create policy "Anyone sees plans" on public.plans for select to anon, authenticated using (true);
create policy "Staff add plans" on public.plans for insert to authenticated with check (public.is_turf_staff(turf_id));
create policy "Staff edit plans" on public.plans for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));

create policy "Staff and the member see a membership" on public.memberships for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_turf_staff(turf_id));
create policy "Staff sign up members at the desk" on public.memberships for insert to authenticated
  with check (public.is_turf_staff(turf_id));
create policy "Staff update members" on public.memberships for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));

create policy "Staff and the payer see a payment" on public.payments for select to authenticated
  using (profile_id = (select auth.uid()) or (turf_id is not null and public.is_turf_staff(turf_id)));

create policy "You see your balance" on public.wallet_ledger for select to authenticated
  using (profile_id = (select auth.uid()));

/* ---------- Table privileges ---------- */
-- Nothing is granted by default; each role gets exactly the columns it needs.

revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;

grant select (id, role, name, handle, area, position, foot, bio, availability, looking_for, kit, number, created_at) on public.profiles to anon, authenticated;
grant insert (id, role, name, handle, area, position, foot, bio, availability, looking_for, kit, number) on public.profiles to authenticated;
grant update (role, name, handle, area, position, foot, bio, availability, looking_for, kit, number) on public.profiles to authenticated;

grant select, insert, delete on public.connections to authenticated;
grant select, insert, delete on public.blocks to authenticated;
grant select (id, kind, ref_id, reason, status, created_at) on public.reports to authenticated;
grant insert (kind, ref_id, reason, reporter_id) on public.reports to authenticated;
grant update (status) on public.connections to authenticated;

grant select (id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng, created_at) on public.turfs to anon, authenticated;
grant update (price_per_hour, slot_hours, amenities, formats, address, rooftop) on public.turfs to authenticated;
grant select on public.turf_staff, public.turf_claims to authenticated;

grant select on public.teams, public.team_members to anon, authenticated;
grant insert (id, name, short, area, captain_id, kit, level, open_spots, wants) on public.teams to authenticated;
grant update (name, short, area, captain_id, kit, level, open_spots, wants) on public.teams to authenticated;
grant delete on public.teams to authenticated;
grant insert, delete on public.team_members to authenticated;
grant select, insert, delete on public.team_requests to authenticated;

grant select (id, profile_id, name, fee, rating, ratings, created_at) on public.referees to authenticated;
grant select on public.referee_turfs to authenticated;

grant select on public.bookings, public.booking_players to authenticated;
grant select on public.lobbies, public.lobby_players to authenticated;

grant select on public.tournaments, public.tournament_teams, public.fixtures to anon, authenticated;
grant insert (id, name, turf_id, format, status, starts_on, ends_on, closes_on, entry_fee, prizes, organiser, max_teams, rules, created_by) on public.tournaments to authenticated;
grant update (name, status, starts_on, ends_on, closes_on, entry_fee, prizes, organiser, max_teams, rules) on public.tournaments to authenticated;
grant insert (id, tournament_id, turf_id, home_id, away_id, kickoff, round, duration_min, referee_id) on public.fixtures to authenticated;
grant update (kickoff, round, duration_min, referee_id) on public.fixtures to authenticated;

grant select on public.games, public.game_events, public.game_confirmations to anon, authenticated;
grant insert (id, booking_id, fixture_id, run_by, format, mode, side_a, side_b, teams, status, period, banked_ms, running_since, started_at) on public.games to authenticated;
grant update (mode, side_a, side_b, teams, status, period, banked_ms, running_since, best_id, ended_at) on public.games to authenticated;
grant insert, delete on public.game_events to authenticated;

grant select on public.chats, public.chat_members, public.messages to authenticated;
grant update (last_read_at) on public.chat_members to authenticated;
grant insert (id, chat_id, from_id, body) on public.messages to authenticated;

grant select on public.plans to anon, authenticated;
grant insert (id, turf_id, name, kind, price, games, blurb, active) on public.plans to authenticated;
grant update (name, price, games, blurb, active) on public.plans to authenticated;
grant select on public.memberships to authenticated;
grant insert (id, turf_id, plan_id, profile_id, name, phone) on public.memberships to authenticated;
grant update (games_this_month) on public.memberships to authenticated;
grant select on public.payments, public.wallet_ledger to authenticated;
