import { Tabs } from 'expo-router/js-tabs';

import { ballTab, tab, TabBar, TabShell, useTabBarStyle } from '@/components/tabs';

export default function PlayerTabs() {
  const screenOptions = useTabBarStyle();
  return (
    <TabShell>
      <Tabs screenOptions={screenOptions} tabBar={(p) => <TabBar {...p} />}>
        <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home')} />
        <Tabs.Screen name="play" options={ballTab('Play')} />
        <Tabs.Screen name="kickoff" options={tab('Kickoff', 'whistle-outline', 'whistle')} />
        <Tabs.Screen name="me" options={tab('Me', 'card-account-details-outline', 'card-account-details')} />
      </Tabs>
    </TabShell>
  );
}
