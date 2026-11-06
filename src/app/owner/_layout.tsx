import { Tabs } from 'expo-router/js-tabs';

import { tab, useTabBarStyle } from '@/components/tabs';
import { memberStatus } from '@/data/business';
import { useTurfy } from '@/store/useTurfy';

export default function OwnerTabs() {
  const screenOptions = useTabBarStyle();
  const overdue = useTurfy((s) => Object.values(s.members).filter((m) => m.turfId === s.session?.turfId && memberStatus(m) === 'overdue').length);
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tab('Today', 'view-dashboard-outline', 'view-dashboard')} />
      <Tabs.Screen name="members" options={{ ...tab('Members', 'card-account-details-outline', 'card-account-details'), tabBarBadge: overdue || undefined }} />
      <Tabs.Screen name="payments" options={tab('Payments', 'cash-multiple', 'cash-multiple')} />
      <Tabs.Screen name="account" options={tab('Turf', 'store-outline', 'store')} />
    </Tabs>
  );
}
