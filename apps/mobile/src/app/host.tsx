import { Redirect, useLocalSearchParams } from 'expo-router';

import { freeSlots, metres } from '@/data/nearby';
import { useHere } from '@/hooks/useHere';
import { useNow } from '@/hooks/useNow';
import { useLineUp } from '@/store/useLineUp';

/**
 * "Start a game" used to open a game paid at the turf. LineUp is cashless, so
 * it now goes to the turf's page, where the slot is split or paid in the app.
 */
export default function Host() {
  const { turfId } = useLocalSearchParams<{ turfId?: string }>();
  const here = useHere();
  const now = useNow(30_000);
  const turfs = useLineUp((s) => s.turfs);
  const lobbies = useLineUp((s) => s.lobbies);

  const nearest = Object.values(turfs)
    .filter((t) => freeSlots(t, lobbies, now).length)
    .sort((a, b) => metres(here.coords, a.coords) - metres(here.coords, b.coords))[0];
  const id = turfId && turfs[turfId] ? turfId : nearest?.id;
  return id ? <Redirect href={{ pathname: '/turf/[id]', params: { id } }} /> : <Redirect href="/find" />;
}
