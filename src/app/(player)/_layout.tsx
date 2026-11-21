import { Tabs } from 'expo-router/js-tabs';

import { ballTab, hiddenTab, tab, TabBar, TabShell, useTabBarStyle } from '@/components/tabs';
import { features } from '@/config/features';

export default function PlayerTabs() {
  const screenOptions = useTabBarStyle();
  return (
    <TabShell>
      <Tabs screenOptions={screenOptions} tabBar={(p) => <TabBar {...p} />}>
        <Tabs.Screen name="index" options={tab('Home', 'home-outline', 'home')} />
        <Tabs.Screen name="play" options={ballTab('Play')} />
        <Tabs.Screen name="cups" options={features.cups ? tab('Cups', 'trophy-outline', 'trophy') : { title: 'Cups', ...hiddenTab }} />
        <Tabs.Screen name="kickoff" options={tab('Kickoff', 'whistle-outline', 'whistle')} />
        <Tabs.Screen name="me" options={tab('Me', 'card-account-details-outline', 'card-account-details')} />
      </Tabs>
    </TabShell>
  );
}
