-- LineUp: tables.
--
-- Ids are text so the app's own ids (and its demo seed) map one to one;
-- new rows get a uuid. People are auth users, so their ids are uuids.
-- Times are timestamptz. A "night" is the turf's evening as a date: a slot
-- at 1am on Saturday belongs to Friday night, the way turfs book them.

create type public.user_role as enum ('player', 'owner', 'referee');
create type public.position as enum ('GK', 'DEF', 'MID', 'FWD');
create type public.pitch_format as enum ('5-a-side', '6-a-side', '7-a-side');
create type public.pay_method as enum ('bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Bangla QR', 'LineUp wallet', 'Cash');
create type public.game_status as enum ('live', 'break', 'finished');
create type public.game_result as enum ('pending', 'submitted', 'confirmed', 'disputed');
create type public.game_event_type as enum ('goal', 'save', 'yellow', 'red', 'foul', 'sub', 'kickoff', 'halftime', 'fulltime');
create type public.event_detail as enum ('penalty', 'own_goal', 'free_kick', 'penalty_kick', 'advantage', 'second_yellow');
create type public.side as enum ('A', 'B');
create type public.payment_purpose as enum ('booking', 'membership', 'entry', 'desk', 'topup');
create type public.payment_status as enum ('pending', 'paid', 'failed', 'refunded');

/* ---------- People ---------- */

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'player',
  name text not null check (char_length(name) between 1 and 60),
  -- Copied from the verified sign-in number. Never shown to other players.
  phone text,
  handle text unique check (handle ~ '^[a-z0-9_.]{3,24}$'),
  area text check (char_length(area) <= 60),
  position public.position,
  foot text check (foot in ('Left', 'Right', 'Both')),
  bio text not null default '' check (char_length(bio) <= 280),
  availability text[] not null default '{}',
  looking_for text not null default 'casual' check (looking_for in ('team', 'players', 'casual')),
  kit text check (kit ~ '^#[0-9A-Fa-f]{6}$'),
  number smallint check (number between 0 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.connections (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

-- You never see messages, invites or requests from someone you blocked.
create table public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

-- Reports of a player, message, team or game. Reviewed by LineUp within 24 hours.
create table public.reports (
  id text primary key default gen_random_uuid()::text,
  reporter_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('profile', 'message', 'team', 'game')),
  ref_id text not null,
  reason text not null check (char_length(reason) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now()
);

/* ---------- Turfs ---------- */

create table public.turfs (
  id text primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 2 and 80),
  area text not null,
  address text not null,
  rooftop boolean not null default false,
  formats public.pitch_format[] not null default '{5-a-side}',
  price_per_hour integer not null check (price_per_hour between 100 and 100000),
  rating numeric(2, 1) not null default 0 check (rating between 0 and 5),
  amenities text[] not null default '{}',
  -- Start hours the turf sells every night, 24h. 0 to 5 run past midnight.
  slot_hours smallint[] not null default '{}',
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  -- The owner's number on the turf's listing. Signing in with it proves ownership.
  contact_phone text,
  created_at timestamptz not null default now()
);

create table public.turf_staff (
  turf_id text not null references public.turfs (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  primary key (turf_id, profile_id)
);
create index turf_staff_profile on public.turf_staff (profile_id);

-- Someone asked to run a turf from a number that isn't on its listing. Reviewed by LineUp.
create table public.turf_claims (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  phone text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (turf_id, profile_id)
);

/* ---------- Teams ---------- */

create table public.teams (
  id text primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 2 and 40),
  short text not null check (short ~ '^[A-Z0-9]{2,4}$'),
  area text,
  captain_id uuid references public.profiles (id) on delete set null,
  kit text not null default '#1F6F43' check (kit ~ '^#[0-9A-Fa-f]{6}$'),
  level text not null default 'Casual' check (level in ('Casual', 'Competitive', 'League')),
  open_spots smallint not null default 0 check (open_spots between 0 and 20),
  wants public.position[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id text not null references public.teams (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, profile_id)
);
create index team_members_profile on public.team_members (profile_id);

create table public.team_requests (
  team_id text not null references public.teams (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_id, profile_id)
);

/* ---------- Referees ---------- */

create table public.referees (
  id text primary key default gen_random_uuid()::text,
  -- Linked when the referee signs in with the number the turf added.
  profile_id uuid unique references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null unique check (phone ~ '^\+8801[3-9][0-9]{8}$'),
  fee integer not null default 400 check (fee between 0 and 10000),
  rating numeric(2, 1) not null default 0 check (rating between 0 and 5),
  ratings integer not null default 0 check (ratings >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.referee_turfs (
  referee_id text not null references public.referees (id) on delete cascade,
  turf_id text not null references public.turfs (id) on delete cascade,
  primary key (referee_id, turf_id)
);
create index referee_turfs_turf on public.referee_turfs (turf_id);

/* ---------- Bookings ---------- */

create table public.bookings (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete restrict,
  night date not null,
  hour smallint not null check (hour between 0 and 23),
  -- What the turf charged when it was booked, in taka. Set by the server.
  price integer not null check (price >= 0),
  team_id text references public.teams (id) on delete set null,
  booked_by uuid references public.profiles (id) on delete set null,
  -- The name on the turf's schedule: the team, or whoever booked at the desk.
  label text not null check (char_length(label) between 1 and 60),
  referee_id text references public.referees (id) on delete set null,
  paid boolean not null default false,
  paid_method public.pay_method,
  paid_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
-- One booking per slot, and a referee can't be at two pitches at once.
create unique index bookings_one_per_slot on public.bookings (turf_id, night, hour) where cancelled_at is null;
create unique index bookings_referee_free on public.bookings (referee_id, night, hour) where referee_id is not null and cancelled_at is null;
create index bookings_turf_night on public.bookings (turf_id, night);
create index bookings_booked_by on public.bookings (booked_by);
create index bookings_team on public.bookings (team_id);

create table public.booking_players (
  booking_id text not null references public.bookings (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  checked_in_at timestamptz,
  added_by uuid references public.profiles (id) on delete set null,
  primary key (booking_id, profile_id)
);
create index booking_players_profile on public.booking_players (profile_id);

/* ---------- Open games ---------- */

create table public.lobbies (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  night date not null,
  hour smallint not null check (hour between 0 and 23),
  host_id uuid not null references public.profiles (id) on delete cascade,
  format public.pitch_format not null,
  size smallint not null check (size between 6 and 22),
  needed smallint not null check (needed between 1 and 21),
  level text not null default 'Casual' check (level in ('Casual', 'Competitive')),
  split_per_head integer not null check (split_per_head >= 0),
  note text not null default '' check (char_length(note) <= 200),
  wants public.position[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'booked', 'cancelled')),
  booking_id text references public.bookings (id) on delete set null,
  hold_until timestamptz,
  created_at timestamptz not null default now()
);
create index lobbies_open on public.lobbies (night, status);

create table public.lobby_players (
  lobby_id text not null references public.lobbies (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Invited by the host and hasn't joined yet.
  invited boolean not null default false,
  joined_at timestamptz,
  primary key (lobby_id, profile_id)
);
create index lobby_players_profile on public.lobby_players (profile_id);

/* ---------- Cups ---------- */

create table public.tournaments (
  id text primary key default gen_random_uuid()::text,
  name text not null check (char_length(name) between 3 and 80),
  turf_id text not null references public.turfs (id) on delete restrict,
  format public.pitch_format not null,
  status text not null default 'registering' check (status in ('registering', 'live', 'finished')),
  starts_on date not null,
  ends_on date not null,
  closes_on date,
  entry_fee integer not null default 0 check (entry_fee >= 0),
  -- [{ "place": "Winners", "amount": 40000 }, ...]
  prizes jsonb not null default '[]',
  organiser text not null,
  max_teams smallint not null check (max_teams between 2 and 64),
  rules text[] not null default '{}',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table public.tournament_teams (
  tournament_id text not null references public.tournaments (id) on delete cascade,
  team_id text not null references public.teams (id) on delete cascade,
  paid boolean not null default false,
  registered_at timestamptz not null default now(),
  primary key (tournament_id, team_id)
);

create table public.fixtures (
  id text primary key default gen_random_uuid()::text,
  tournament_id text references public.tournaments (id) on delete cascade,
  turf_id text not null references public.turfs (id) on delete restrict,
  home_id text not null references public.teams (id) on delete restrict,
  away_id text not null references public.teams (id) on delete restrict,
  kickoff timestamptz not null,
  round text,
  duration_min smallint not null default 50 check (duration_min between 10 and 120),
  referee_id text references public.referees (id) on delete set null,
  status text not null default 'upcoming' check (status in ('upcoming', 'live', 'finished')),
  home_score smallint not null default 0,
  away_score smallint not null default 0,
  created_at timestamptz not null default now(),
  check (home_id <> away_id)
);
create index fixtures_tournament on public.fixtures (tournament_id);
create index fixtures_referee on public.fixtures (referee_id);

/* ---------- Refereed games ---------- */

create table public.games (
  -- Made on the referee's phone so a retried upload is the same game.
  id text primary key,
  booking_id text references public.bookings (id) on delete set null,
  fixture_id text unique references public.fixtures (id) on delete set null,
  turf_id text not null references public.turfs (id) on delete restrict,
  -- Whoever runs the console: the turf's referee, or a player in a pickup game.
  -- Cleared if they delete their account; the game and its stats stay.
  run_by uuid references public.profiles (id) on delete set null,
  referee_id text references public.referees (id) on delete set null,
  format public.pitch_format not null,
  -- { "kind": "timed", "halves": 2, "halfMin": 25 } or { "kind": "race", "target": 5, "capMin": 40 }
  mode jsonb not null,
  side_a uuid[] not null default '{}',
  side_b uuid[] not null default '{}',
  -- Team names and kits for a cup fixture: { "A": { "name", "short", "kit" }, "B": ... }
  teams jsonb,
  status public.game_status not null default 'live',
  period smallint not null default 1,
  banked_ms integer not null default 0 check (banked_ms >= 0),
  running_since timestamptz,
  best_id uuid references public.profiles (id) on delete set null,
  -- Kept in step with game_events by a trigger.
  score_a smallint not null default 0,
  score_b smallint not null default 0,
  result public.game_result not null default 'pending',
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  submitted_at timestamptz,
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  check (booking_id is not null or fixture_id is not null)
);
create index games_booking on public.games (booking_id);
create index games_run_by on public.games (run_by);
create index games_result on public.games (result, submitted_at);
create index games_side_a on public.games using gin (side_a);
create index games_side_b on public.games using gin (side_b);

create table public.game_events (
  id text primary key,
  game_id text not null references public.games (id) on delete cascade,
  type public.game_event_type not null,
  -- For a goal, the side that scores. An own goal is credited to the other side.
  side public.side,
  player_id uuid references public.profiles (id) on delete set null,
  assist_id uuid references public.profiles (id) on delete set null,
  victim_id uuid references public.profiles (id) on delete set null,
  in_id uuid references public.profiles (id) on delete set null,
  detail public.event_detail,
  period smallint not null check (period between 1 and 4),
  clock_ms integer not null check (clock_ms >= 0),
  created_at timestamptz not null default now()
);
create index game_events_game on public.game_events (game_id, period, clock_ms);
create index game_events_player on public.game_events (player_id) where player_id is not null;
create index game_events_assist on public.game_events (assist_id) where assist_id is not null;

-- Each side's sign-off on the referee's result.
create table public.game_confirmations (
  game_id text not null references public.games (id) on delete cascade,
  side public.side not null,
  profile_id uuid references public.profiles (id) on delete set null,
  verdict text not null check (verdict in ('confirm', 'dispute')),
  note text check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  primary key (game_id, side)
);

/* ---------- Chat ---------- */

create table public.chats (
  id text primary key default gen_random_uuid()::text,
  kind text not null check (kind in ('dm', 'team')),
  team_id text unique references public.teams (id) on delete cascade,
  -- For a DM, the two people sorted, so there's only ever one chat between them.
  dm_key text unique,
  created_at timestamptz not null default now(),
  check ((kind = 'team') = (team_id is not null)),
  check ((kind = 'dm') = (dm_key is not null))
);

create table public.chat_members (
  chat_id text not null references public.chats (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (chat_id, profile_id)
);
create index chat_members_profile on public.chat_members (profile_id);

create table public.messages (
  id text primary key default gen_random_uuid()::text,
  chat_id text not null references public.chats (id) on delete cascade,
  from_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_chat on public.messages (chat_id, created_at desc);

/* ---------- Memberships and money ---------- */

create table public.plans (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  kind text not null check (kind in ('monthly', 'pass')),
  price integer not null check (price between 0 and 1000000),
  games smallint check (games > 0),
  blurb text not null default '' check (char_length(blurb) <= 200),
  active boolean not null default true,
  check ((kind = 'pass') = (games is not null))
);

create table public.memberships (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  plan_id text not null references public.plans (id) on delete restrict,
  profile_id uuid references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 2 and 60),
  phone text not null,
  joined_at timestamptz not null default now(),
  paid_until timestamptz not null default now(),
  games_left smallint,
  games_this_month smallint not null default 0
);
create index memberships_turf on public.memberships (turf_id);
create index memberships_profile on public.memberships (profile_id);

create table public.payments (
  id text primary key default gen_random_uuid()::text,
  turf_id text references public.turfs (id) on delete set null,
  profile_id uuid references public.profiles (id) on delete set null,
  purpose public.payment_purpose not null,
  -- The booking, membership or tournament entry it pays for. For an entry: "<tournament>:<team>".
  ref_id text,
  amount integer not null check (amount between 1 and 1000000),
  method public.pay_method not null,
  provider text not null check (provider in ('eps', 'wallet', 'cash')),
  status public.payment_status not null default 'pending',
  -- Our id for the gateway, and the gateway's id once it settles.
  merchant_txn_id text unique,
  provider_txn_id text,
  payer text not null,
  description text not null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index payments_turf on public.payments (turf_id, created_at desc);
create index payments_profile on public.payments (profile_id, created_at desc);

-- Money in a player's LineUp balance. Append only; the balance is the sum.
create table public.wallet_ledger (
  id text primary key default gen_random_uuid()::text,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount <> 0),
  kind text not null check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund')),
  title text not null,
  method text not null,
  payment_id text references public.payments (id) on delete set null,
  created_at timestamptz not null default now()
);
create index wallet_ledger_profile on public.wallet_ledger (profile_id, created_at desc);
