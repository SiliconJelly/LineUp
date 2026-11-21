/*
 * Prices per slot, and walk-ins on the owner's schedule.
 *
 * Local turfs sell 1, 1½ and 2 hour slots, at prices agreed with LineUp when
 * the turf joins. Those prices are fixed: owners see them, only LineUp
 * (service role) changes them. Bookings and walk-ins are priced from them.
 *
 * Owners also add walk-ins and blocks on a timeline, start them on any
 * quarter hour, and drag them to move or resize, so turf_blocks gains a kind
 * and a price and staff can update their own rows.
 */

/* ---------- The rate card ---------- */

alter table public.turfs
  add column rate_60 integer check (rate_60 between 100 and 100000),
  add column rate_90 integer check (rate_90 between 100 and 150000),
  add column rate_120 integer check (rate_120 between 100 and 200000);

-- Until LineUp enters each turf's agreed card, price it from the hourly rate.
update public.turfs set
  rate_60 = coalesce(rate_60, price_per_hour),
  rate_90 = coalesce(rate_90, (round(price_per_hour * 1.5 / 50.0) * 50)::integer),
  rate_120 = coalesce(rate_120, price_per_hour * 2);

grant select (rate_60, rate_90, rate_120) on public.turfs to anon, authenticated;
-- Fixed and agreed: owners no longer change their own price.
revoke update (price_per_hour) on public.turfs from authenticated;

-- What a slot of that length costs at the turf.
create function public.slot_rate(t text, minutes integer) returns integer
language sql stable security definer set search_path = '' as $$
  select case minutes
    when 60 then coalesce(x.rate_60, x.price_per_hour)
    when 90 then coalesce(x.rate_90, (round(x.price_per_hour * 1.5 / 50.0) * 50)::integer)
    when 120 then coalesce(x.rate_120, x.price_per_hour * 2)
  end
  from public.turfs x where x.id = t;
$$;
grant execute on function public.slot_rate(text, integer) to anon, authenticated;

-- Games booked in shares pay the agreed price for their length, not the hour times the length.
do $$
declare
  src text;
  old text := 'round(x.price_per_hour * minutes / 60.0)::integer';
begin
  src := pg_get_functiondef('public.hold_slot(text, date, smallint, smallint, smallint, text, text)'::regprocedure);
  if position(old in src) = 0 then
    raise exception 'hold_slot no longer prices from price_per_hour; update this migration';
  end if;
  execute replace(src, old, 'public.slot_rate(t, minutes)');
end $$;

/* ---------- Walk-ins and blocks on the timeline ---------- */

alter table public.turf_blocks
  add column kind text not null default 'block' check (kind in ('block', 'walkin')),
  add column price integer check (price between 0 and 1000000);

grant insert (turf_id, starts_at, ends_at, title, kind) on public.turf_blocks to authenticated;
grant update (starts_at, ends_at, title, kind) on public.turf_blocks to authenticated;
create policy "Staff move their blocks" on public.turf_blocks for update to authenticated
  using (public.is_turf_staff(turf_id) and source = 'owner')
  with check (public.is_turf_staff(turf_id) and source = 'owner');

-- A walk-in is one of the turf's slot lengths at its agreed price, and
-- nothing the turf adds may run into a booking or another of its own blocks.
create function public.turf_block_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  m integer := round(extract(epoch from new.ends_at - new.starts_at) / 60);
  r tstzrange := tstzrange(new.starts_at, new.ends_at, '[)');
begin
  if new.kind = 'walkin' then
    if m not in (60, 90, 120) then
      raise exception 'A walk-in runs 1, 1½ or 2 hours' using errcode = '22023';
    end if;
    new.price := public.slot_rate(new.turf_id, m);
  else
    new.price := null;
  end if;
  if new.source = 'owner' then
    if exists (
      select 1 from public.bookings k
      where k.turf_id = new.turf_id and k.cancelled_at is null and k.status <> 'cancelled'
        and public.slot_range(k.night, k.hour, k.minutes) && r
    ) or exists (
      select 1 from public.turf_blocks b
      where b.turf_id = new.turf_id and b.id <> new.id and tstzrange(b.starts_at, b.ends_at, '[)') && r
    ) then
      raise exception 'That time runs into another booking' using errcode = '23505';
    end if;
  end if;
  return new;
end $$;

create trigger turf_blocks_rules before insert or update of starts_at, ends_at, kind on public.turf_blocks
  for each row execute function public.turf_block_rules();
