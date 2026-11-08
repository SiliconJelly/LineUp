import { nightKey } from '@/data/game';
import { metres } from '@/data/nearby';
import { ME_ID, useTurfy } from '@/store/useTurfy';

/** How close counts as "at the turf": the same as check-in. */
export const AT_TURF_M = 250;

/**
 * The turf you're at right now, if any: you checked in to a game there
 * tonight, or your phone's location puts you within 250 m of it. That's when
 * rentals and the vending machine open up.
 */
export function useAtTurf(now: number): { turfId: string; how: 'checked-in' | 'nearby' } | null {
  const bookings = useTurfy((s) => s.bookings);
  const turfs = useTurfy((s) => s.turfs);
  const gps = useTurfy((s) => s.here);
  const tonight = nightKey(now);
  const checked = Object.values(bookings).find((b) => b.date === tonight && b.checkedInIds.includes(ME_ID));
  if (checked) return { turfId: checked.turfId, how: 'checked-in' };
  if (!gps) return null;
  let best: { id: string; m: number } | null = null;
  for (const t of Object.values(turfs)) {
    const m = metres(gps.coords, t.coords);
    if (m <= AT_TURF_M && (!best || m < best.m)) best = { id: t.id, m };
  }
  return best ? { turfId: best.id, how: 'nearby' } : null;
}
