-- Demo listings for local development and preview projects. Generated from
-- src/data/seed.ts by scripts/gen-seed-sql.mjs; edit that file, not this one.
-- Production starts empty: turfs are listed by their owners with register_turf().
--
-- To run a seed turf yourself, put your number on it and claim it in the app:
--   update public.turfs set contact_phone = '+8801XXXXXXXXX' where id = 'f-dhan';

insert into public.turfs (id, name, area, address, rooftop, formats, rate_60, rate_90, rate_120, rating, amenities, slot_hours, lat, lng) values
  ('f-dhan', 'Lakeview Rooftop Arena', 'Dhanmondi 27', 'Road 27, level 9 rooftop', true, array['5-a-side', '6-a-side']::public.pitch_format[], 3200, 4500, 5750, 4.6, array['Floodlights', 'Changing room', 'Water']::text[], '{18,19,20,21,22,23,0,1}', 23.7547, 90.3753),
  ('f-mirpur', 'Mirpur Floodlight Park', 'Mirpur 10', 'Near Mirpur 10 circle', false, array['6-a-side', '7-a-side']::public.pitch_format[], 2600, 3650, 4700, 4.3, array['Floodlights', 'Parking', 'Canteen']::text[], '{18,19,20,21,22,23,0,1}', 23.8069, 90.3687),
  ('f-banani', 'Banani Kickoff', 'Banani 11', 'Road 11, level 6', true, array['5-a-side']::public.pitch_format[], 4200, 5900, 7550, 4.8, array['Floodlights', 'Showers', 'Bibs']::text[], '{18,19,20,21,22,23,0,1}', 23.7937, 90.4066),
  ('f-uttara', 'Sector 7 Turf', 'Uttara', 'Sector 7, Road 18', false, array['7-a-side']::public.pitch_format[], 3000, 4200, 5400, 4.2, array['Floodlights', 'Parking']::text[], '{18,19,20,21,22,23,0,1}', 23.8728, 90.3984),
  ('f-bash', 'Block C Arena', 'Bashundhara R/A', 'Block C, near Apollo', false, array['5-a-side', '7-a-side']::public.pitch_format[], 3500, 4900, 6300, 4.5, array['Floodlights', 'Changing room', 'Café']::text[], '{18,19,20,21,22,23,0,1}', 23.8193, 90.4526),
  ('f-mpur', 'Town Hall Pitch', 'Mohammadpur', 'Behind Town Hall market', false, array['6-a-side']::public.pitch_format[], 2400, 3350, 4300, 4.0, array['Floodlights']::text[], '{18,19,20,21,22,23,0,1}', 23.759, 90.362),
  ('f-kala', 'Kalabagan Cage', 'Kalabagan', 'Lake Circus, level 7 rooftop', true, array['5-a-side']::public.pitch_format[], 2500, 3500, 4500, 4.4, array['Floodlights', 'Water']::text[], '{18,19,20,21,22,23,0,1}', 23.748, 90.383),
  ('f-shyamoli', 'Shyamoli Turf Club', 'Shyamoli', 'Ring Road, near Shishu Mela', false, array['6-a-side', '7-a-side']::public.pitch_format[], 2700, 3800, 4850, 4.1, array['Floodlights', 'Parking']::text[], '{18,19,20,21,22,23,0,1}', 23.771, 90.365),
  ('f-hatir', 'Hatirjheel Five', 'Hatirjheel', 'Beside the lake, Begunbari', false, array['5-a-side', '6-a-side']::public.pitch_format[], 2800, 3900, 5050, 4.3, array['Floodlights', 'Lake view', 'Café']::text[], '{18,19,20,21,22,23,0,1}', 23.759, 90.401),
  ('f-gulshan', 'Gulshan Sky Pitch', 'Gulshan 1', 'Gulshan Avenue, level 11', true, array['5-a-side']::public.pitch_format[], 4000, 5600, 7200, 4.7, array['Floodlights', 'Showers', 'Bibs']::text[], '{18,19,20,21,22,23,0,1}', 23.7806, 90.417)
on conflict (id) do nothing;

-- One vending machine per demo turf, already paired. Keys here are for development only.
insert into public.vending_machines (id, turf_id, name, spot, temp_c, firmware, last_seen_at)
select 'vm-' || substr(t.id, 3), t.id, 'Drinks machine', 'Pitch-side, by the home bench', 4, '1.0.0', now() from public.turfs t
on conflict (id) do nothing;
insert into public.machine_keys (machine_id, secret)
select id, encode(sha256(convert_to('lineup-dev:' || id, 'UTF8')), 'hex') from public.vending_machines
on conflict (machine_id) do nothing;
-- A machine fresh from the factory, waiting for a turf to pair it with code 246810.
insert into public.vending_machines (id) values ('vm-new-01') on conflict (id) do nothing;
insert into public.machine_keys (machine_id, secret, pairing_code)
values ('vm-new-01', encode(sha256(convert_to('lineup-dev:vm-new-01', 'UTF8')), 'hex'), '246810')
on conflict (machine_id) do nothing;

-- What each demo turf rents at the desk and sells from its vending machine, in taka.
insert into public.turf_items (id, turf_id, kind, name, detail, price, stock, art, tone, sizes, machine, slot, machine_id)
select t.id || '-' || c.k, t.id, c.kind, c.name, c.detail, c.price, c.stock, c.art, c.tone, c.sizes, c.machine, c.slot,
  case when c.kind = 'drink' then 'vm-' || substr(t.id, 3) end
from public.turfs t cross join (values
  ('r0', 'rental', 'Turf boots', 'Sizes 6 to 11, cleaned after every game', 150, 6, 'boot', 'carbon', '{6,7,8,9,10,11}'::text[], null, null),
  ('r1', 'rental', 'Kit set', 'Shirt and shorts, washed', 120, 8, 'shirt', 'ocean', '{S,M,L,XL}'::text[], null, null),
  ('r2', 'rental', 'Match ball', 'Size 5, pumped and ready', 100, 6, 'ball', 'teal', '{}'::text[], null, null),
  ('r3', 'rental', 'Keeper gloves', 'One pair, sizes 8 to 10', 80, 4, 'gloves', 'coral', '{8,9,10}'::text[], null, null),
  ('r4', 'rental', 'Bibs, set of 7', 'Two colours to pick sides', 60, 4, 'bib', 'ember', '{}'::text[], null, null),
  ('d0', 'drink', 'Red Bull', '250 ml can, ice cold', 310, 18, 'redbull', 'ocean', '{}'::text[], 'Machine 1', 'A1'),
  ('d1', 'drink', 'Monster Energy Ultra', '355 ml can, zero sugar', 410, 14, 'monster', 'carbon', '{}'::text[], 'Machine 1', 'A2')
) as c(k, kind, name, detail, price, stock, art, tone, sizes, machine, slot)
on conflict (id) do nothing;
