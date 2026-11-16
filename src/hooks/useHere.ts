import * as Location from 'expo-location';
import { useEffect } from 'react';

import type { LatLng } from '@/data/dhaka';
import { areaCoords, outsideDhaka } from '@/data/nearby';
import { ME_ID, useLineUp } from '@/store/useLineUp';

export type Here = {
  coords: LatLng;
  /** GPS when you've allowed location and you're in Dhaka, otherwise the middle of your area. */
  source: 'gps' | 'area';
  area: string;
  accuracy?: number;
  /** You allowed location but you're outside Dhaka, so we show your area instead. */
  away?: boolean;
};

/** Where distances are measured from. */
export function useHere(): Here {
  const gps = useLineUp((s) => s.here);
  const area = useLineUp((s) => s.players[ME_ID].area);
  if (gps && !outsideDhaka(gps.coords)) return { coords: gps.coords, source: 'gps', area, accuracy: gps.accuracy };
  return { coords: areaCoords(area), source: 'area', area, away: !!gps };
}

const save = (pos: Location.LocationObject) =>
  useLineUp.getState().setHere({ coords: { lat: pos.coords.latitude, lng: pos.coords.longitude }, accuracy: pos.coords.accuracy ?? undefined });

/**
 * Keeps your position fresh while a map is on screen. Only runs if you've
 * already allowed location; it never asks on its own.
 */
export function useWatchLocation(active = true) {
  useEffect(() => {
    if (!active) return;
    let sub: Location.LocationSubscription | undefined;
    let stopped = false;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || stopped) return;
        const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
        if (last && !stopped) save(last);
        const s = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 50 }, save);
        if (stopped) s.remove();
        else sub = s;
      } catch {
        // Location is a nice-to-have here; the map falls back to your area.
      }
    })();
    return () => {
      stopped = true;
      sub?.remove();
    };
  }, [active]);
}

/** Asks for location once, when you tap "Use my location". */
export async function locateMe(): Promise<'ok' | 'denied' | 'away' | 'error'> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return 'denied';
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    save(pos);
    return outsideDhaka({ lat: pos.coords.latitude, lng: pos.coords.longitude }) ? 'away' : 'ok';
  } catch {
    return 'error';
  }
}
