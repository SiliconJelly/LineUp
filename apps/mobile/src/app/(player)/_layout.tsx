import { Tabs } from 'expo-router/js-tabs';

import { ballTab, tab, useTabBarStyle } from '@/components/tabs';
import { myBookings } from '@/data/bookings';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';

export default function PlayerTabs() {
  const screenOptions = useTabBarStyle();
  const now = useNow(30_000);
  const bookings = useLineUp((s) => s.bookings);
  const slots = useLineUp((s) => s.slots);
  const shares = useLineUp((s) => s.shares);
  const lobbies = useLineUp((s) => s.lobbies);
  const toPay = myBookings({ bookings, slots, shares, lobbies }, ME_ID, now).toPay.length;
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home')} />
      <Tabs.Screen name="bookings" options={{ ...tab('Bookings', 'calendar-check-outline', 'calendar-check'), tabBarBadge: toPay || undefined }} />
      {/* Cups launch after v1. To bring them back, swap this for: options={tab('Cups', 'trophy-outline', 'trophy')} */}
      <Tabs.Screen name="cups" options={{ href: null }} />
      <Tabs.Screen name="play" options={ballTab('Play')} />
      <Tabs.Screen name="wallet" options={tab('Points', 'circle-multiple-outline', 'circle-multiple')} />
      <Tabs.Screen name="me" options={tab('Me', 'card-account-details-outline', 'card-account-details')} />
    </Tabs>
  );
}
