import { Tabs } from 'expo-router/js-tabs';

import { ballTab, tab, useTabBarStyle } from '@/components/tabs';

export default function PlayerTabs() {
  const screenOptions = useTabBarStyle();
  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home')} />
      <Tabs.Screen name="cups" options={tab('Cups', 'trophy-outline', 'trophy')} />
      <Tabs.Screen name="play" options={ballTab('Play')} />
      <Tabs.Screen name="wallet" options={tab('Points', 'circle-multiple-outline', 'circle-multiple')} />
      <Tabs.Screen name="me" options={tab('Me', 'card-account-details-outline', 'card-account-details')} />
    </Tabs>
  );
}
