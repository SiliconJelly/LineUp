import { readFileSync, writeFileSync } from 'node:fs';
const [src, out] = process.argv.slice(2);
const ts = readFileSync(src, 'utf8');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const arr = (list, type) => `array[${list.map(q).join(', ')}]::${type}[]`;
const turfRe = /\{ id: '(f-[^']+)', name: '([^']+)', area: '([^']+)', address: '([^']+)', rooftop: (true|false), formats: \[([^\]]*)\], pricePerHour: (\d+), rating: ([\d.]+), amenities: \[([^\]]*)\], slots: [^}]*coords: \{ lat: ([\d.]+), lng: ([\d.]+) \} \}/g;
const list = (s) => [...s.matchAll(/'([^']+)'/g)].map((m) => m[1]);
const turfs = [...ts.matchAll(turfRe)].map((m) => ({ id: m[1], name: m[2], area: m[3], address: m[4], rooftop: m[5], formats: list(m[6]), price: m[7], rating: m[8], amenities: list(m[9]), lat: m[10], lng: m[11] }));
const refRe = /\{ id: '(ref-[^']+)', name: '([^']+)', phone: '([^']+)', turfIds: \[([^\]]*)\], fee: (\d+), rating: ([\d.]+), (?:linked: (?:true|false), )?ratings: (\d+) \}/g;
const refs = [...ts.matchAll(refRe)].map((m) => ({ id: m[1], name: m[2], phone: '+' + m[3].replace(/\D/g, ''), turfIds: list(m[4]), fee: m[5], rating: m[6], ratings: m[7] }));
if (turfs.length < 10 || refs.length < 7) throw new Error(`parsed ${turfs.length} turfs, ${refs.length} referees`);
let sql = `-- Demo listings for local development and preview projects. Generated from
-- src/data/seed.ts by scripts/gen-seed-sql.mjs; edit that file, not this one.
-- Production starts empty: turfs are listed by their owners with register_turf().
--
-- To run a seed turf yourself, put your number on it and claim it in the app:
--   update public.turfs set contact_phone = '+8801XXXXXXXXX' where id = 'f-dhan';

insert into public.turfs (id, name, area, address, rooftop, formats, price_per_hour, rating, amenities, slot_hours, lat, lng) values\n`;
sql += turfs.map((t) => `  (${q(t.id)}, ${q(t.name)}, ${q(t.area)}, ${q(t.address)}, ${t.rooftop}, ${arr(t.formats, 'public.pitch_format')}, ${t.price}, ${t.rating}, ${arr(t.amenities, 'text')}, '{18,19,20,21,22,23,0,1}', ${t.lat}, ${t.lng})`).join(',\n') + '\non conflict (id) do nothing;\n\n';
sql += `insert into public.plans (id, turf_id, name, kind, price, games, blurb) values\n`;
sql += turfs.flatMap((t) => [
  `  (${q(t.id + '-monthly')}, ${q(t.id)}, 'Monthly member', 'monthly', 1500, null, '10% off every booking and first pick of weekend slots')`,
  `  (${q(t.id + '-pass10')}, ${q(t.id)}, '10-game pass', 'pass', 2200, 10, 'Ten drop-in games, use them any night')`,
]).join(',\n') + '\non conflict (id) do nothing;\n\n';
sql += `-- Referees link to an account when someone signs in with the number.\ninsert into public.referees (id, name, phone, fee, rating, ratings) values\n`;
sql += refs.map((r) => `  (${q(r.id)}, ${q(r.name)}, ${q(r.phone)}, ${r.fee}, ${r.rating}, ${r.ratings})`).join(',\n') + '\non conflict (id) do nothing;\n\n';
sql += `insert into public.referee_turfs (referee_id, turf_id) values\n`;
sql += refs.flatMap((r) => r.turfIds.map((t) => `  (${q(r.id)}, ${q(t)})`)).join(',\n') + '\non conflict do nothing;\n\n';
// One drinks machine per demo turf, ids matching src/data/seed.ts (machineIdFor).
// Dev keys are derived from the id so the firmware, the simulator and the tests
// agree without sharing secrets. Real machines get random keys at the factory.
sql += `-- One vending machine per demo turf, already paired. Keys here are for development only.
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

`;
// Rentals and drinks: the same catalogue at every demo turf, with the ids the app's demo uses.
sql += `-- What each demo turf rents at the desk and sells from its vending machine, in points.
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
`;
writeFileSync(out, sql);
console.log(`${turfs.length} turfs, ${refs.length} referees`);
