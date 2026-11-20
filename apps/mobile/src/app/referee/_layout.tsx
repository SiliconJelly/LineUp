import { Tabs } from 'expo-router/js-tabs';

import { tab, useTabBarStyle } from '@/components/tabs';

export default function RefereeTabs() {
  const screenOptions = useTabBarStyle();
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tab('Matches', 'whistle-outline', 'whistle')} />
      <Tabs.Screen name="profile" options={tab('Me', 'account-circle-outline', 'account-circle')} />
    </Tabs>
  );
}
