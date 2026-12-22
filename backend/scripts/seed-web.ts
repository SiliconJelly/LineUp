/**
 * Seed script for web testing: inserts 10 verified turfs with varied slots and
 * a handful of bookings for tonight, so the public API has real data to show.
 *
 * Usage: node --import tsx backend/scripts/seed-web.ts
 * Requires SUPABASE_URL + SUPABASE_SECRET_KEY (or the EXPO_PUBLIC_ variants) in backend/.env.
 *
 * This runs as the service role (bypasses RLS) and is idempotent — it upserts
 * turfs by id and skips bookings whose turf+night+hour already exist.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
config({ path: resolve(import.meta.dirname, '../.env') });

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const key = process.env.SUPABASE_SECRET_KEY || '';
if (!url || !key) {
  console.error('Set SUPABASE_URL + SUPABASE_SECRET_KEY in backend/.env');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });

function nightKey(offset = 0): string {
  const d = new Date(Date.now() + offset * 86400_000);
  const h = d.getHours();
  if (h < 6) d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

type PF = '5-a-side' | '6-a-side' | '7-a-side';

const turfs = [
  { id: 'web-dhan', name: 'Lakeview Rooftop Arena', area: 'Dhanmondi 27', address: 'Road 27, level 9 rooftop', rooftop: true, formats: ['5-a-side', '6-a-side'] as PF[], price_per_hour: 3200, rating: 4.6, amenities: ['Floodlights', 'Changing room', 'Water'], slot_hours: [18, 19, 20, 21, 22, 23, 0, 1], lat: 23.7547, lng: 90.3753 },
  { id: 'web-mirpur', name: 'Mirpur Floodlight Park', area: 'Mirpur 10', address: 'Near Mirpur 10 circle', rooftop: false, formats: ['6-a-side', '7-a-side'] as PF[], price_per_hour: 2600, rating: 4.3, amenities: ['Floodlights', 'Parking', 'Canteen'], slot_hours: [18, 19, 20, 21, 22, 23, 0, 1], lat: 23.8069, lng: 90.3687 },
  { id: 'web-banani', name: 'Banani Kickoff', area: 'Banani 11', address: 'Road 11, level 6', rooftop: true, formats: ['5-a-side'] as PF[], price_per_hour: 4200, rating: 4.8, amenities: ['Floodlights', 'Showers', 'Bibs'], slot_hours: [18, 19, 20, 21, 22, 23, 0], lat: 23.7937, lng: 90.4066 },
  { id: 'web-uttara', name: 'Sector 7 Turf', area: 'Uttara', address: 'Sector 7, Road 18', rooftop: false, formats: ['7-a-side'] as PF[], price_per_hour: 3000, rating: 4.2, amenities: ['Floodlights', 'Parking'], slot_hours: [18, 19, 20, 21, 22, 23, 0], lat: 23.8728, lng: 90.3984 },
  { id: 'web-bash', name: 'Block C Arena', area: 'Bashundhara R/A', address: 'Block C, near Apollo', rooftop: false, formats: ['5-a-side', '7-a-side'] as PF[], price_per_hour: 3500, rating: 4.5, amenities: ['Floodlights', 'Changing room', 'Café'], slot_hours: [18, 19, 20, 21, 22, 23], lat: 23.8193, lng: 90.4526 },
  { id: 'web-mpur', name: 'Town Hall Pitch', area: 'Mohammadpur', address: 'Behind Town Hall market', rooftop: false, formats: ['6-a-side'] as PF[], price_per_hour: 2400, rating: 4.0, amenities: ['Floodlights'], slot_hours: [18, 19, 20, 21, 22, 23], lat: 23.759, lng: 90.362 },
  { id: 'web-kala', name: 'Kalabagan Cage', area: 'Kalabagan', address: 'Lake Circus, level 7 rooftop', rooftop: true, formats: ['5-a-side'] as PF[], price_per_hour: 2500, rating: 4.4, amenities: ['Floodlights', 'Water'], slot_hours: [18, 19, 20, 21, 22, 23, 0], lat: 23.748, lng: 90.383 },
  { id: 'web-shyam', name: 'Shyamoli Turf Club', area: 'Shyamoli', address: 'Ring Road, near Shishu Mela', rooftop: false, formats: ['6-a-side', '7-a-side'] as PF[], price_per_hour: 2700, rating: 4.1, amenities: ['Floodlights', 'Parking'], slot_hours: [18, 19, 20, 21, 22, 23, 0, 1], lat: 23.771, lng: 90.365 },
  { id: 'web-hatir', name: 'Hatirjheel Five', area: 'Hatirjheel', address: 'Beside the lake, Begunbari', rooftop: false, formats: ['5-a-side', '6-a-side'] as PF[], price_per_hour: 2800, rating: 4.3, amenities: ['Floodlights', 'Lake view', 'Café'], slot_hours: [18, 19, 20, 21, 22, 23], lat: 23.759, lng: 90.401 },
  { id: 'web-gulshan', name: 'Gulshan Sky Pitch', area: 'Gulshan 1', address: 'Gulshan Avenue, level 11', rooftop: true, formats: ['5-a-side'] as PF[], price_per_hour: 4000, rating: 4.7, amenities: ['Floodlights', 'Showers', 'Bibs', 'Café'], slot_hours: [18, 19, 20, 21, 22, 23, 0], lat: 23.7806, lng: 90.417 },
];

// Tonight's bookings: a few taken slots per turf to make the grid realistic.
const tonight = nightKey();
const bookings = [
  { id: 'wb-1', turf_id: 'web-dhan', night: tonight, hour: 18, price: 3200, label: 'Dhanmondi FC' },
  { id: 'wb-2', turf_id: 'web-dhan', night: tonight, hour: 19, price: 3200, label: 'Thursday Regulars' },
  { id: 'wb-3', turf_id: 'web-dhan', night: tonight, hour: 21, price: 3200, label: 'Team Noor' },
  { id: 'wb-4', turf_id: 'web-mirpur', night: tonight, hour: 20, price: 2600, label: 'M10 Strikers' },
  { id: 'wb-5', turf_id: 'web-mirpur', night: tonight, hour: 21, price: 2600, label: 'Mirpur Legends' },
  { id: 'wb-6', turf_id: 'web-banani', night: tonight, hour: 19, price: 4200, label: 'Night Shift' },
  { id: 'wb-7', turf_id: 'web-banani', night: tonight, hour: 20, price: 4200, label: 'Banani United' },
  { id: 'wb-8', turf_id: 'web-banani', night: tonight, hour: 21, price: 4200, label: 'Corporate League' },
  { id: 'wb-9', turf_id: 'web-uttara', night: tonight, hour: 22, price: 3000, label: 'Sector 7 Boys' },
  { id: 'wb-10', turf_id: 'web-bash', night: tonight, hour: 21, price: 3500, label: 'Block Party' },
  { id: 'wb-11', turf_id: 'web-bash', night: tonight, hour: 22, price: 3500, label: 'Apollo FC' },
  { id: 'wb-12', turf_id: 'web-mpur', night: tonight, hour: 19, price: 2400, label: 'Old Boys' },
  { id: 'wb-13', turf_id: 'web-kala', night: tonight, hour: 20, price: 2500, label: 'Lake Circus' },
  { id: 'wb-14', turf_id: 'web-gulshan', night: tonight, hour: 19, price: 4000, label: 'Sky League' },
  { id: 'wb-15', turf_id: 'web-gulshan', night: tonight, hour: 20, price: 4000, label: 'Gulshan Friday' },
  { id: 'wb-16', turf_id: 'web-shyam', night: tonight, hour: 18, price: 2700, label: 'Ring Road FC' },
  { id: 'wb-17', turf_id: 'web-shyam', night: tonight, hour: 21, price: 2700, label: 'Shyamoli Stars' },
  { id: 'wb-18', turf_id: 'web-hatir', night: tonight, hour: 19, price: 2800, label: 'Lakeside Legends' },
  { id: 'wb-19', turf_id: 'web-hatir', night: tonight, hour: 20, price: 2800, label: 'Begunbari FC' },
];

async function run() {
  console.log(`Seeding ${turfs.length} turfs and ${bookings.length} bookings for ${tonight}…`);

  // Upsert turfs (all verified).
  for (const t of turfs) {
    const { error } = await db.from('turfs').upsert(
      { ...t, verified_at: new Date().toISOString(), contact_phone: null },
      { onConflict: 'id' },
    );
    if (error) console.error(`turf ${t.id}:`, error.message);
  }
  console.log(`✓ ${turfs.length} turfs upserted (all verified)`);

  // Upsert bookings (paid, so they show as taken in turf_nights).
  for (const b of bookings) {
    const { error } = await db.from('bookings').upsert(
      { ...b, paid: true, paid_method: 'bKash' },
      { onConflict: 'id' },
    );
    if (error) {
      if (error.code === '23505') continue; // duplicate — fine
      console.error(`booking ${b.id}:`, error.message);
    }
  }
  console.log(`✓ ${bookings.length} bookings upserted for tonight (${tonight})`);

  console.log('Done. The public API should now return turfs and slots.');
}

run().catch((e) => { console.error(e); process.exit(1); });
