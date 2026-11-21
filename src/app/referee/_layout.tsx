import { Tabs } from 'expo-router/js-tabs';

import { tab, TabBar, TabShell, useTabBarStyle } from '@/components/tabs';

export default function RefereeTabs() {
  const screenOptions = useTabBarStyle();
  return (
    <TabShell>
    <Tabs screenOptions={screenOptions} tabBar={(p) => <TabBar {...p} />}>
      <Tabs.Screen name="index" options={tab('Matches', 'whistle-outline', 'whistle')} />
      <Tabs.Screen name="profile" options={tab('Me', 'account-circle-outline', 'account-circle')} />
    </Tabs>
    </TabShell>
  );
}
