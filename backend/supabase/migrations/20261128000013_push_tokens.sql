-- module: identity
-- LineUp, part 13: push notification tokens.
--
-- Each device registers its Expo push token so the backend can reach a player
-- when they're not in the app: seat request answered, slot confirmed, pay
-- window expiring, game in an hour, slot released.

create table public.push_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  token       text not null,
  platform    text not null check (platform in ('ios', 'android', 'web')),
  created_at  timestamptz not null default now(),
  unique(user_id, token)
);

create index push_tokens_user_id_idx on public.push_tokens(user_id);

-- RLS: you manage your own tokens; the server reads everyone's (to send push).
alter table public.push_tokens enable row level security;

create policy "Users manage own tokens"
  on public.push_tokens
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
