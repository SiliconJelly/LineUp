-- Demo listings for local development and preview projects. Generated from
-- src/data/seed.ts by scripts/gen-seed-sql.mjs; edit that file, not this one.
-- Production starts empty: turfs are listed by their owners with register_turf().
--
-- To run a seed turf yourself, put your number on it and claim it in the app:
--   update public.turfs set contact_phone = '+8801XXXXXXXXX' where id = 'f-dhan';

insert into public.turfs (id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng) values
  ('f-dhan', 'Lakeview Rooftop Arena', 'Dhanmondi 27', 'Road 27, level 9 rooftop', true, array['5-a-side', '6-a-side']::public.pitch_format[], 3200, 4.6, array['Floodlights', 'Changing room', 'Water']::text[], '{18,19,20,21,22,23,0,1}', 23.7547, 90.3753),
  ('f-mirpur', 'Mirpur Floodlight Park', 'Mirpur 10', 'Near Mirpur 10 circle', false, array['6-a-side', '7-a-side']::public.pitch_format[], 2600, 4.3, array['Floodlights', 'Parking', 'Canteen']::text[], '{18,19,20,21,22,23,0,1}', 23.8069, 90.3687),
  ('f-banani', 'Banani Kickoff', 'Banani 11', 'Road 11, level 6', true, array['5-a-side']::public.pitch_format[], 4200, 4.8, array['Floodlights', 'Showers', 'Bibs']::text[], '{18,19,20,21,22,23,0,1}', 23.7937, 90.4066),
  ('f-uttara', 'Sector 7 Turf', 'Uttara', 'Sector 7, Road 18', false, array['7-a-side']::public.pitch_format[], 3000, 4.2, array['Floodlights', 'Parking']::text[], '{18,19,20,21,22,23,0,1}', 23.8728, 90.3984),
  ('f-bash', 'Block C Arena', 'Bashundhara R/A', 'Block C, near Apollo', false, array['5-a-side', '7-a-side']::public.pitch_format[], 3500, 4.5, array['Floodlights', 'Changing room', 'Café']::text[], '{18,19,20,21,22,23,0,1}', 23.8193, 90.4526),
  ('f-mpur', 'Town Hall Pitch', 'Mohammadpur', 'Behind Town Hall market', false, array['6-a-side']::public.pitch_format[], 2400, 4.0, array['Floodlights']::text[], '{18,19,20,21,22,23,0,1}', 23.759, 90.362),
  ('f-kala', 'Kalabagan Cage', 'Kalabagan', 'Lake Circus, level 7 rooftop', true, array['5-a-side']::public.pitch_format[], 2500, 4.4, array['Floodlights', 'Water']::text[], '{18,19,20,21,22,23,0,1}', 23.748, 90.383),
  ('f-shyamoli', 'Shyamoli Turf Club', 'Shyamoli', 'Ring Road, near Shishu Mela', false, array['6-a-side', '7-a-side']::public.pitch_format[], 2700, 4.1, array['Floodlights', 'Parking']::text[], '{18,19,20,21,22,23,0,1}', 23.771, 90.365),
  ('f-hatir', 'Hatirjheel Five', 'Hatirjheel', 'Beside the lake, Begunbari', false, array['5-a-side', '6-a-side']::public.pitch_format[], 2800, 4.3, array['Floodlights', 'Lake view', 'Café']::text[], '{18,19,20,21,22,23,0,1}', 23.759, 90.401),
  ('f-gulshan', 'Gulshan Sky Pitch', 'Gulshan 1', 'Gulshan Avenue, level 11', true, array['5-a-side']::public.pitch_format[], 4000, 4.7, array['Floodlights', 'Showers', 'Bibs']::text[], '{18,19,20,21,22,23,0,1}', 23.7806, 90.417)
on conflict (id) do nothing;

insert into public.plans (id, turf_id, name, kind, price, games, blurb) values
  ('f-dhan-monthly', 'f-dhan', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-dhan-pass10', 'f-dhan', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-mirpur-monthly', 'f-mirpur', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-mirpur-pass10', 'f-mirpur', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-banani-monthly', 'f-banani', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-banani-pass10', 'f-banani', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-uttara-monthly', 'f-uttara', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-uttara-pass10', 'f-uttara', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-bash-monthly', 'f-bash', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-bash-pass10', 'f-bash', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-mpur-monthly', 'f-mpur', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-mpur-pass10', 'f-mpur', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-kala-monthly', 'f-kala', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-kala-pass10', 'f-kala', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-shyamoli-monthly', 'f-shyamoli', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-shyamoli-pass10', 'f-shyamoli', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-hatir-monthly', 'f-hatir', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-hatir-pass10', 'f-hatir', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night'),
  ('f-gulshan-monthly', 'f-gulshan', 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots'),
  ('f-gulshan-pass10', 'f-gulshan', '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night')
on conflict (id) do nothing;

-- Referees link to an account when someone signs in with the number.
insert into public.referees (id, name, phone, fee, rating, ratings) values
  ('ref-kamrul', 'Kamrul Islam', '+8801711204455', 400, 4.7, 86),
  ('ref-shapla', 'Shapla Akter', '+8801819330021', 450, 4.8, 64),
  ('ref-biplob', 'Biplob Das', '+8801552908812', 350, 4.5, 112),
  ('ref-rumi', 'Rumi Chowdhury', '+8801913552210', 400, 4.6, 41),
  ('ref-jahid', 'Jahid Hasan', '+8801715663301', 500, 4.9, 58),
  ('ref-tania', 'Tania Sultana', '+8801611420987', 350, 4.4, 37),
  ('ref-sohel', 'Sohel Rana', '+8801817774412', 400, 4.5, 29)
on conflict (id) do nothing;

insert into public.referee_turfs (referee_id, turf_id) values
  ('ref-kamrul', 'f-dhan'),
  ('ref-kamrul', 'f-kala'),
  ('ref-kamrul', 'f-hatir'),
  ('ref-kamrul', 'f-mpur'),
  ('ref-shapla', 'f-banani'),
  ('ref-shapla', 'f-gulshan'),
  ('ref-shapla', 'f-dhan'),
  ('ref-shapla', 'f-kala'),
  ('ref-biplob', 'f-mirpur'),
  ('ref-biplob', 'f-mpur'),
  ('ref-biplob', 'f-shyamoli'),
  ('ref-biplob', 'f-uttara'),
  ('ref-biplob', 'f-bash'),
  ('ref-rumi', 'f-kala'),
  ('ref-rumi', 'f-hatir'),
  ('ref-rumi', 'f-mpur'),
  ('ref-jahid', 'f-gulshan'),
  ('ref-jahid', 'f-banani'),
  ('ref-jahid', 'f-bash'),
  ('ref-tania', 'f-mirpur'),
  ('ref-tania', 'f-shyamoli'),
  ('ref-tania', 'f-uttara'),
  ('ref-sohel', 'f-dhan'),
  ('ref-sohel', 'f-kala'),
  ('ref-sohel', 'f-hatir')
on conflict do nothing;

-- One vending machine per demo turf, already paired. Keys here are for development only.
insert into public.vending_machines (id, turf_id, name, firmware, last_seen_at)
select 'vm-' || substr(t.id, 3), t.id, 'Drinks machine', '1.0.0', now() from public.turfs t
on conflict (id) do nothing;
insert into public.machine_keys (machine_id, secret)
select id, encode(sha256(convert_to('lineup-dev:' || id, 'UTF8')), 'hex') from public.vending_machines
on conflict (machine_id) do nothing;
-- A machine fresh from the factory, waiting for a turf to pair it with code 246810.
insert into public.vending_machines (id) values ('vm-new-01') on conflict (id) do nothing;
insert into public.machine_keys (machine_id, secret, pairing_code)
values ('vm-new-01', encode(sha256(convert_to('lineup-dev:vm-new-01', 'UTF8')), 'hex'), '246810')
on conflict (machine_id) do nothing;

-- What each demo turf rents at the desk and sells from its vending machine, in points.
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
  ('d1', 'drink', 'Electrolyte', '500 ml, lemon', 70, 12, 'bottle', 'sun', '{}'::text[], 'Machine 1', 'A2'),
  ('d2', 'drink', 'Mineral water', '500 ml bottle', 30, 24, 'bottle', 'ocean', '{}'::text[], 'Machine 1', 'B1'),
  ('d3', 'drink', 'Cola', '250 ml can', 60, 12, 'can', 'coral', '{}'::text[], 'Machine 1', 'B2')
) as c(k, kind, name, detail, price, stock, art, tone, sizes, machine, slot)
on conflict (id) do nothing;
