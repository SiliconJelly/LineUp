-- LineUp, part 5: consent, owner verification, referee invites, and rentals
-- and drinks at the turf paid for with points.
--
-- Owners now prove who they are before players can book their turf: a new
-- listing stays hidden until LineUp reviews the owner's ID and payout account.
-- Referees no longer sign up: a turf adds their number and signing in with it
-- is enough. At the turf, players rent gear from the desk and buy drinks from
-- the turf's Bangla QR vending machine, all with points (1 point is ৳1).

/* ---------- Consent ---------- */

-- When this person agreed to the terms and privacy policy, at sign-up.
alter table public.profiles add column terms_accepted_at timestamptz;
grant insert (terms_accepted_at) on public.profiles to authenticated;
grant update (terms_accepted_at) on public.profiles to authenticated;

/* ---------- Distances ---------- */

create function public.metres_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql immutable set search_path = '' as $$
  -- Haversine.
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$$;

/* ---------- Turf verification ---------- */

-- Turfs LineUp lists itself (and the demo seed) are verified as they're added.
-- A turf an owner lists with register_turf() waits for review.
alter table public.turfs add column verified_at timestamptz default now();
grant select (verified_at) on public.turfs to anon, authenticated;

drop policy "Anyone sees turfs" on public.turfs;
create policy "Anyone sees verified turfs" on public.turfs for select to anon using (verified_at is not null);
create policy "Signed-in people see verified turfs, staff see their own" on public.turfs for select to authenticated
  using (verified_at is not null or public.is_turf_staff(id));

-- Nothing is booked or hosted at a turf before it's verified.
create function public.turf_must_be_verified() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.turfs where id = new.turf_id and verified_at is not null) then
    raise exception 'This turf isn''t taking bookings yet' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger bookings_turf_verified before insert on public.bookings for each row execute function public.turf_must_be_verified();
create trigger lobbies_turf_verified before insert on public.lobbies for each row execute function public.turf_must_be_verified();

-- The map and lists only show turfs players can book.
create or replace function public.turf_nights(n date default null)
returns table (turf_id text, hour smallint, taken boolean, team_id text, lobby_id text)
language sql stable security definer set search_path = '' as $$
  select x.id, h.hour, b.id is not null, b.team_id, l.id
  from public.turfs x
  cross join lateral unnest(x.slot_hours) as h(hour)
  left join public.bookings b on b.turf_id = x.id and b.night = coalesce(n, public.night_of()) and b.hour = h.hour and b.cancelled_at is null
  left join public.lobbies l on l.turf_id = x.id and l.night = coalesce(n, public.night_of()) and l.hour = h.hour and l.status = 'open'
  where x.verified_at is not null;
$$;

-- Lists a new turf. It's yours straight away, and goes live once LineUp verifies you.
create or replace function public.register_turf(
  name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision,
  formats public.pitch_format[] default '{5-a-side}', rooftop boolean default false
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  t text;
begin
  insert into public.turfs (name, area, address, price_per_hour, slot_hours, lat, lng, formats, rooftop, contact_phone, verified_at)
  values (name, area, address, price, coalesce(nullif(hours, '{}'), '{18,19,20,21,22,23}'), lat, lng, formats, rooftop,
    (select phone from public.profiles where id = u), null)
  returning id into t;
  insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
  update public.profiles set role = 'owner' where id = u;
  return t;
end $$;

-- What an owner sends to prove the turf is theirs, and where to pay them.
-- The full ID number is never readable through the API, not even by the owner.
create table public.owner_kyc (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  legal_name text not null check (char_length(legal_name) between 2 and 80),
  nid_number text not null check (nid_number ~ '^([0-9]{10}|[0-9]{13}|[0-9]{17})$'),
  -- Paths in the private "kyc" storage bucket: nid_front, nid_back, selfie, licence.
  docs jsonb not null default '{}' check (jsonb_typeof(docs) = 'object'),
  payout_method text not null check (payout_method in ('bKash', 'Nagad', 'Rocket', 'Bank')),
  payout_account text not null check (char_length(payout_account) between 6 and 40),
  payout_name text not null check (char_length(payout_name) between 2 and 80),
  status text not null default 'submitted' check (status in ('submitted', 'verified', 'rejected')),
  note text check (char_length(note) <= 280),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (turf_id, profile_id)
);
alter table public.owner_kyc enable row level security;
create policy "You see your own verification" on public.owner_kyc for select to authenticated using (profile_id = (select auth.uid()));
grant select (id, turf_id, profile_id, legal_name, docs, payout_method, payout_account, payout_name, status, note, submitted_at, reviewed_at)
  on public.owner_kyc to authenticated;
grant all on public.owner_kyc to service_role;

-- Hands in verification for a turf you list or claimed. Sending again replaces it.
create function public.submit_kyc(
  t text, legal_name text, nid text, docs jsonb, payout_method text, payout_account text, payout_name text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  k text;
  key text;
  path text;
begin
  if not (public.is_turf_staff(t) or exists (select 1 from public.turf_claims c where c.turf_id = t and c.profile_id = u and c.status = 'pending')) then
    raise exception 'List or claim the turf first' using errcode = '42501';
  end if;
  if regexp_replace(nid, '\D', '', 'g') !~ '^([0-9]{10}|[0-9]{13}|[0-9]{17})$' then
    raise exception 'Your NID number is 10, 13 or 17 digits' using errcode = '22023';
  end if;
  if not (docs ? 'nid_front' and docs ? 'nid_back' and docs ? 'selfie') then
    raise exception 'Add both sides of your ID and a selfie holding it' using errcode = '22023';
  end if;
  -- Photos must be ones you uploaded, in your own folder.
  for key, path in select * from jsonb_each_text(docs) loop
    if key not in ('nid_front', 'nid_back', 'selfie', 'licence') or path not like u::text || '/%' then
      raise exception 'Unexpected document %', key using errcode = '22023';
    end if;
  end loop;
  insert into public.owner_kyc (turf_id, profile_id, legal_name, nid_number, docs, payout_method, payout_account, payout_name)
  values (t, u, trim(submit_kyc.legal_name), regexp_replace(nid, '\D', '', 'g'), docs, submit_kyc.payout_method, trim(submit_kyc.payout_account), trim(submit_kyc.payout_name))
  on conflict (turf_id, profile_id) do update set
    legal_name = excluded.legal_name, nid_number = excluded.nid_number, docs = excluded.docs,
    payout_method = excluded.payout_method, payout_account = excluded.payout_account, payout_name = excluded.payout_name,
    status = 'submitted', note = null, submitted_at = now(), reviewed_at = null
  returning id into k;
  return k;
end $$;

-- LineUp's verification team approves or rejects. Server only.
create function public.review_kyc(k text, approve boolean, note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  x public.owner_kyc;
begin
  update public.owner_kyc set status = case when approve then 'verified' else 'rejected' end, note = review_kyc.note, reviewed_at = now()
  where id = k returning * into x;
  if not found then
    raise exception 'Unknown verification' using errcode = 'P0002';
  end if;
  if approve then
    update public.turfs set verified_at = coalesce(verified_at, now()) where id = x.turf_id;
    insert into public.turf_staff (turf_id, profile_id, role) values (x.turf_id, x.profile_id, 'owner') on conflict do nothing;
    update public.turf_claims set status = 'approved' where turf_id = x.turf_id and profile_id = x.profile_id;
    update public.profiles set role = 'owner' where id = x.profile_id;
  end if;
end $$;

-- ID photos live in a private bucket, one folder per person. Only Supabase
-- has a storage schema; local tests skip this.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('kyc', 'kyc', false) on conflict (id) do nothing;
    execute $p$create policy "Owners upload their own ID" on storage.objects for insert to authenticated
      with check (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Owners replace their own ID" on storage.objects for update to authenticated
      using (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    execute $p$create policy "Owners see their own ID" on storage.objects for select to authenticated
      using (bucket_id = 'kyc' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
  end if;
end $$;

/* ---------- Referees: added by the turf, signed in by number ---------- */

-- Before you've set up a profile: did a turf add your number as a referee?
create function public.my_referee_invite()
returns table (id text, name text, turfs text[])
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, coalesce(array_agg(t.name order by t.name) filter (where t.name is not null), '{}')
  from public.referees r
  left join public.referee_turfs rt on rt.referee_id = r.id
  left join public.turfs t on t.id = rt.turf_id
  where r.phone = (select '+' || ltrim(u.phone, '+') from auth.users u where u.id = auth.uid())
  group by r.id, r.name;
$$;

-- A turf stops using a referee. Their other turfs keep them, and matches
-- they haven't started here lose their referee.
create function public.remove_referee(r text, t text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_turf_staff(t) then
    raise exception 'Only the turf''s staff remove referees' using errcode = '42501';
  end if;
  update public.bookings b set referee_id = null
  where b.turf_id = t and b.referee_id = r and b.night >= public.night_of()
    and not exists (select 1 from public.games g where g.booking_id = b.id);
  update public.fixtures f set referee_id = null
  where f.turf_id = t and f.referee_id = r and not exists (select 1 from public.games g where g.fixture_id = f.id);
  delete from public.referee_turfs where referee_id = r and turf_id = t;
end $$;

/* ---------- At the turf: rentals and drinks, paid with points ---------- */

alter table public.wallet_ledger drop constraint wallet_ledger_kind_check;
alter table public.wallet_ledger add constraint wallet_ledger_kind_check
  check (kind in ('topup', 'booking', 'membership', 'entry', 'qr', 'prize', 'split', 'refund', 'shop'));

-- What a turf rents out at the desk, or sells from its vending machine.
create table public.turf_items (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete cascade,
  kind text not null check (kind in ('rental', 'drink')),
  name text not null check (char_length(name) between 2 and 40),
  detail text not null default '' check (char_length(detail) <= 80),
  -- In points; 1 point is ৳1.
  price integer not null check (price between 1 and 10000),
  stock integer not null default 0 check (stock between 0 and 10000),
  art text not null default 'ball' check (art in ('boot', 'shirt', 'ball', 'gloves', 'bib', 'can', 'bottle', 'cone')),
  tone text not null default 'violet' check (tone in ('violet', 'ocean', 'teal', 'coral', 'berry', 'turf', 'ember', 'sun')),
  sizes text[] not null default '{}',
  -- Drinks: which vending machine and slot.
  machine text check (char_length(machine) <= 30),
  slot text check (char_length(slot) <= 6),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index turf_items_turf on public.turf_items (turf_id);
alter table public.turf_items enable row level security;
create policy "Anyone sees what a turf sells" on public.turf_items for select to anon, authenticated using (active);
create policy "Staff see their turf's whole shelf" on public.turf_items for select to authenticated using (public.is_turf_staff(turf_id));
create policy "Staff add to their turf's shelf" on public.turf_items for insert to authenticated with check (public.is_turf_staff(turf_id));
create policy "Staff change their turf's shelf" on public.turf_items for update to authenticated
  using (public.is_turf_staff(turf_id)) with check (public.is_turf_staff(turf_id));
grant select on public.turf_items to anon, authenticated;
grant insert (turf_id, kind, name, detail, price, stock, art, tone, sizes, machine, slot) on public.turf_items to authenticated;
grant update (name, detail, price, stock, sizes, machine, slot, active) on public.turf_items to authenticated;
grant all on public.turf_items to service_role;

-- Rentals and drinks bought with points.
create table public.shop_orders (
  id text primary key default gen_random_uuid()::text,
  turf_id text not null references public.turfs (id) on delete restrict,
  profile_id uuid references public.profiles (id) on delete set null,
  -- [{ "item_id": "...", "qty": 1, "size": "M" }]
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  total integer not null check (total > 0),
  status text not null default 'paid' check (status in ('paid', 'collected', 'returned', 'dispensed', 'refunded')),
  -- Four digits the desk or the machine checks.
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_orders_turf on public.shop_orders (turf_id, created_at desc);
create index shop_orders_profile on public.shop_orders (profile_id, created_at desc);
alter table public.shop_orders enable row level security;
create policy "Buyers and the turf see an order" on public.shop_orders for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_turf_staff(turf_id));
grant select on public.shop_orders to authenticated;
grant all on public.shop_orders to service_role;
create trigger shop_orders_touch before update on public.shop_orders for each row execute function public.touch_updated_at();

-- Pays for rentals and drinks with points. Only at the turf: checked in to a
-- game there tonight, or within 250 m of it, so nothing is bought from home.
create function public.buy_at_turf(t text, lines jsonb, lat double precision default null, lng double precision default null)
returns table (order_id text, code text, total integer)
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.turfs;
  line jsonb;
  it public.turf_items;
  q integer;
  sum_points integer := 0;
  balance integer;
  o text;
  c text := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::int & 2147483647) % 10000)::text, 4, '0');
  names text[] := '{}';
begin
  select * into x from public.turfs where id = t and verified_at is not null;
  if not found then
    raise exception 'That turf isn''t on LineUp' using errcode = 'P0002';
  end if;
  if not exists (
    select 1 from public.booking_players p join public.bookings b on b.id = p.booking_id
    where p.profile_id = u and b.turf_id = t and b.night = public.night_of() and p.checked_in_at is not null
  ) and (lat is null or lng is null or public.metres_between(lat, lng, x.lat, x.lng) > 250) then
    raise exception 'Buy when you''re at the turf: check in to your game, or turn on location' using errcode = '22023';
  end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) not between 1 and 20 then
    raise exception 'Add between 1 and 20 things' using errcode = '22023';
  end if;
  -- One spend at a time per person, so two taps can't overdraw.
  perform pg_advisory_xact_lock(hashtextextended(u::text, 42));
  for line in select * from jsonb_array_elements(lines) loop
    q := (line ->> 'qty')::int;
    if q is null or q not between 1 and 10 then
      raise exception 'Pick between 1 and 10 of each' using errcode = '22023';
    end if;
    select * into it from public.turf_items i where i.id = line ->> 'item_id' and i.turf_id = t and i.active for update;
    if not found then
      raise exception 'That isn''t sold here' using errcode = 'P0002';
    end if;
    if it.stock < q then
      raise exception 'Only % % left', it.stock, lower(it.name) using errcode = '22023';
    end if;
    if cardinality(it.sizes) > 0 and not coalesce((line ->> 'size') = any (it.sizes), false) then
      raise exception 'Pick a size for %', lower(it.name) using errcode = '22023';
    end if;
    update public.turf_items set stock = stock - q where id = it.id;
    sum_points := sum_points + it.price * q;
    names := names || (case when q > 1 then q || ' × ' else '' end || it.name);
  end loop;
  select coalesce(sum(amount), 0) into balance from public.wallet_ledger where profile_id = u;
  if balance < sum_points then
    raise exception 'You need % more points', sum_points - balance using errcode = '22023';
  end if;
  insert into public.shop_orders (turf_id, profile_id, lines, total, code) values (t, u, lines, sum_points, c) returning id into o;
  insert into public.wallet_ledger (profile_id, amount, kind, title, method)
  values (u, -sum_points, 'shop', x.name || ': ' || array_to_string(names, ', '), 'Wallet');
  return query select o, c, sum_points;
end $$;

-- The machine dropped the drinks (the buyer taps Dispense), the desk handed
-- rentals over or got them back, or the turf refunds an order it couldn't fill.
create function public.mark_order(o text, next text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  x public.shop_orders;
  staff boolean;
  drinks_only boolean;
  line jsonb;
begin
  select * into x from public.shop_orders where id = o for update;
  if not found then
    raise exception 'Unknown order' using errcode = 'P0002';
  end if;
  staff := public.is_turf_staff(x.turf_id);
  select bool_and(i.kind = 'drink') into drinks_only
  from jsonb_array_elements(x.lines) l join public.turf_items i on i.id = l ->> 'item_id';
  if next = 'dispensed' and x.status = 'paid' and drinks_only and (staff or x.profile_id = u) then
    null;
  elsif next = 'collected' and x.status = 'paid' and staff then
    null;
  elsif next = 'returned' and x.status = 'collected' and staff then
    -- Rentals go back on the shelf.
    for line in select * from jsonb_array_elements(x.lines) loop
      update public.turf_items set stock = stock + (line ->> 'qty')::int where id = line ->> 'item_id' and kind = 'rental';
    end loop;
  elsif next = 'refunded' and x.status = 'paid' and staff then
    for line in select * from jsonb_array_elements(x.lines) loop
      update public.turf_items set stock = stock + (line ->> 'qty')::int where id = line ->> 'item_id';
    end loop;
    if x.profile_id is not null then
      insert into public.wallet_ledger (profile_id, amount, kind, title, method) values (x.profile_id, x.total, 'refund', 'Refund from the turf', 'Wallet');
    end if;
  else
    raise exception 'That order can''t be marked %', next using errcode = '42501';
  end if;
  update public.shop_orders set status = next where id = o;
end $$;

/* ---------- Realtime and privileges ---------- */

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.turf_items, public.shop_orders, public.owner_kyc;
  end if;
end $$;

revoke execute on function
  public.metres_between(double precision, double precision, double precision, double precision),
  public.turf_must_be_verified(), public.submit_kyc(text, text, text, jsonb, text, text, text), public.review_kyc(text, boolean, text),
  public.my_referee_invite(), public.remove_referee(text, text),
  public.buy_at_turf(text, jsonb, double precision, double precision), public.mark_order(text, text)
from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

grant execute on function
  public.submit_kyc(text, text, text, jsonb, text, text, text),
  public.my_referee_invite(), public.remove_referee(text, text),
  public.buy_at_turf(text, jsonb, double precision, double precision), public.mark_order(text, text)
to authenticated;
-- Not granted: review_kyc is for LineUp's verification team, through the server.
