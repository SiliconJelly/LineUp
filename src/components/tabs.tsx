import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, font } from '@/theme/tokens';

import { BallMark } from './brand';
import { Icon, type IconName } from './ui';

/** Options for one bottom tab: outline icon at rest, filled when active. */
export const tab = (title: string, icon: IconName, activeIcon: IconName) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => <Icon name={focused ? activeIcon : icon} size={24} tint={focused ? color.accent : color.inkFaint} />,
});

/** The centre tab: the ball on a floodlight-gold disc. Play is the heart of the app. */
export const ballTab = (title: string) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => (
    <View
      style={{
        width: 44,
        height: 44,
        marginTop: -6,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.accent,
        borderWidth: 3,
        borderColor: focused ? color.ink : color.surface,
      }}>
      <BallMark size={28} />
    </View>
  ),
});

/** The shared tab bar: night surface, hairline on top, gold when active. */
export function useTabBarStyle() {
  const insets = useSafeAreaInsets();
  return {
    headerShown: false,
    animation: 'shift',
    sceneStyle: { backgroundColor: color.bg },
    tabBarActiveTintColor: color.accent,
    tabBarInactiveTintColor: color.inkFaint,
    tabBarStyle: { backgroundColor: color.surface, borderTopColor: color.line, borderTopWidth: 1, height: 64 + insets.bottom, paddingTop: 8 },
    tabBarLabelStyle: { fontFamily: font.bodyMedium, fontSize: 12 },
    tabBarBadgeStyle: { backgroundColor: color.live, color: color.onBoard, fontFamily: font.bodySemi, fontSize: 11 },
  } as const;
}
