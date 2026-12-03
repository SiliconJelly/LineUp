-- Turf photo: an optional public image URL set by the owner.

alter table public.turfs add column photo_url text;

-- Allow the turf photo kind in the avatars bucket (same public bucket as player cards).
-- Storage policies already limit each user to their own folder (uid/*).

-- Update register_turf to accept an optional photo_url.
create or replace function public.register_turf(
  name text, area text, address text, price integer, hours smallint[], lat double precision, lng double precision,
  formats public.pitch_format[] default '{5-a-side}', rooftop boolean default false,
  photo_url text default null
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.me();
  t text;
begin
  insert into public.turfs (name, area, address, price_per_hour, slot_hours, lat, lng, formats, rooftop, contact_phone, verified_at, photo_url)
  values (name, area, address, price, coalesce(nullif(hours, '{}'), '{18,19,20,21,22,23}'), lat, lng, formats, rooftop,
    (select phone from public.profiles where id = u), null, photo_url)
  returning id into t;
  insert into public.turf_staff (turf_id, profile_id, role) values (t, u, 'owner');
  update public.profiles set role = 'owner' where id = u;
  return t;
end $$;
