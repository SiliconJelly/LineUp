-- module: wallet
-- LineUp, part 19: points v2 — more ways to earn, and earned points expire.
-- Plan: docs/CHECKPOINT-REWRITE.md, phase 4.
--
-- Earn (wallet kind 'reward'), once a shared game's check-in has closed
-- (award_turnout_points, after detect_no_shows in the tick job):
--   playing        every player who turned up
--   kick-off seat  joining someone else's KICK-OFF lane game and turning up
--   streak         the first game of a week, from the 2nd week in a row on
--   referral       to whoever invited you, when you turn up for your first game
-- and MVP: the best player the referee picked, when the result is confirmed.
-- Amounts are in points_for(); they're defaults until the client sets them.
--
-- Spend: shares, tournament entry, rentals/kits and drinks already take points.
--
-- Expiry: earned points (rewards, bonuses, substitute splits) last 12 months.
-- Bought points and refunds never expire. Spending uses earned points first.

/* ---------- Schema ---------- */

alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check
  check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund', 'shop', 'share', 'sub_split', 'bonus', 'reward', 'expired'));

alter table public.bookings add column points_at timestamptz;
-- Games judged before this migration were never meant to pay these out.
update public.bookings set points_at = no_shows_at where no_shows_at is not null;

alter table public.profiles add column referred_by uuid references public.profiles (id) on delete set null;
create index profiles_referred_by on public.profiles (referred_by) where referred_by is not null;

-- shortcut: amounts are guesses (client open question 6); change them here.
create function public.points_for(rule text) returns integer language sql immutable as $$
  select case rule
    when 'play' then 10
    when 'kickoff' then 20
    when 'streak' then 10   -- per week in a row, up to 5 weeks
    when 'referral' then 100
    when 'mvp' then 25
  end
$$;

/* ---------- Referrals ---------- */

-- Who invited you, by their handle. Once, and before your first game.
create function public.set_referrer(h text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  r uuid;
begin
  if u is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select id into r from public.profiles where handle = lower(trim(leading '@' from trim(coalesce(h, ''))));
  if r is null then
    raise exception 'Nobody on LineUp has that handle' using errcode = 'P0002';
  end if;
  if r = u then
    raise exception 'You can''t invite yourself' using errcode = '22023';
  end if;
  if (select referred_by from public.profiles where id = u) is not null then
    raise exception 'You''ve already said who invited you' using errcode = '22023';
  end if;
  if exists (select 1 from public.booking_shares where profile_id = u and no_show = false) then
    raise exception 'Say who invited you before your first game' using errcode = '22023';
  end if;
  update public.profiles set referred_by = r where id = u;
end $$;

/* ---------- Earning when check-in closes ---------- */

-- For each game detect_no_shows has judged and nobody's been paid for yet.
-- Returns games paid out.
create function public.award_turnout_points() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  k public.bookings;
  turf text;
  n integer := 0;
begin
  for k in
    select * from public.bookings
    where no_shows_at is not null and points_at is null
    order by night, hour
    for update
  loop
    select t.name into turf from public.turfs t where t.id = k.turf_id;

    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select s.profile_id, public.points_for('play'), 'reward', 'Played at ' || turf, 'LineUp'
    from public.booking_shares s where s.booking_id = k.id and s.no_show = false;

    if k.lane = 'kickoff' then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method)
      select s.profile_id, public.points_for('kickoff'), 'reward', 'Filled a kick-off seat at ' || turf, 'LineUp'
      from public.booking_shares s
      where s.booking_id = k.id and s.no_show = false and s.profile_id is distinct from k.booked_by;
    end if;

    -- Weeks in a row with a game, counting back from this one's week; paid on
    -- the week's first game. Week n of a run sits n-1 weeks before this one.
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select st.profile_id, public.points_for('streak') * least(st.weeks, 5), 'reward', st.weeks || ' weeks in a row: streak points', 'LineUp'
    from (
      select s.profile_id, (
        select count(*)::int from (
          select w.wk, row_number() over (order by w.wk desc) as rn
          from (
            select distinct date_trunc('week', b2.night::timestamp) as wk
            from public.booking_shares s2 join public.bookings b2 on b2.id = s2.booking_id
            where s2.profile_id = s.profile_id and s2.no_show = false and b2.night <= k.night
          ) w
        ) r where r.wk = date_trunc('week', k.night::timestamp) - (r.rn - 1) * interval '1 week'
      ) as weeks
      from public.booking_shares s
      where s.booking_id = k.id and s.no_show = false
        and not exists (
          select 1 from public.booking_shares s3 join public.bookings b3 on b3.id = s3.booking_id
          where s3.profile_id = s.profile_id and s3.no_show = false and b3.points_at is not null
            and date_trunc('week', b3.night::timestamp) = date_trunc('week', k.night::timestamp))
    ) st
    where st.weeks >= 2;

    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select p.referred_by, public.points_for('referral'), 'reward', p.name || ' played their first game', 'LineUp'
    from public.booking_shares s join public.profiles p on p.id = s.profile_id
    where s.booking_id = k.id and s.no_show = false and p.referred_by is not null
      and not exists (
        select 1 from public.booking_shares s2 join public.bookings b2 on b2.id = s2.booking_id
        where s2.profile_id = s.profile_id and s2.no_show = false and b2.points_at is not null);

    update public.bookings set points_at = now() where id = k.id;
    n := n + 1;
  end loop;
  return n;
end $$;

/* ---------- MVP: paid when the result is confirmed ---------- */

create or replace function public.finalize_game(g text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.games;
begin
  select * into x from public.games where id = g for update;
  if not found or x.result = 'confirmed' then
    return;
  end if;
  update public.games set result = 'confirmed', confirmed_at = now() where id = g returning * into x;
  if x.fixture_id is not null then
    update public.fixtures set status = 'finished', home_score = x.score_a, away_score = x.score_b where id = x.fixture_id;
  end if;
  if x.best_id is not null then
    insert into public.wallet_ledger (profile_id, amount, kind, title, method)
    select x.best_id, public.points_for('mvp'), 'reward', 'Best player at ' || coalesce(t.name, 'your game'), 'LineUp'
    from (select 1) one left join public.turfs t on t.id = x.turf_id;
  end if;
end $$;

/* ---------- Expiry ---------- */

-- Earned points from before `cutoff` that are still unspent. Every spend (and
-- every earlier expiry) is counted against earned points first, oldest first,
-- and it never takes more than the balance. The app's wallet repeats this.
create function public.points_expiring(p uuid, cutoff timestamptz) returns integer
language sql stable set search_path = '' as $$
  select greatest(0, least(
    coalesce(sum(amount), 0),
    coalesce(sum(amount) filter (where kind in ('reward', 'bonus', 'sub_split') and created_at < cutoff), 0)
      + coalesce(sum(amount) filter (where amount < 0), 0)
  ))::int
  from public.wallet_ledger where profile_id = p
$$;

-- Daily (the payouts job). Returns how many wallets lost points.
create function public.expire_points() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  cutoff timestamptz := now() - interval '12 months';
  u uuid;
  amt integer;
  n integer := 0;
begin
  for u in
    select distinct profile_id from public.wallet_ledger
    where kind in ('reward', 'bonus', 'sub_split') and created_at < cutoff
  loop
    -- The same lock as pay_with_wallet, so a spend and an expiry can't overdraw.
    perform pg_advisory_xact_lock(hashtextextended(u::text, 42));
    amt := public.points_expiring(u, cutoff);
    if amt > 0 then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method)
      values (u, -amt, 'expired', 'Points earned over 12 months ago', 'LineUp');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

/* ---------- Grants ---------- */

revoke execute on function public.award_turnout_points(), public.expire_points(), public.points_expiring(uuid, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.set_referrer(text) from public, anon;
grant execute on function public.set_referrer(text) to authenticated;
grant execute on all functions in schema public to service_role;
