import { LinearGradient } from 'expo-linear-gradient';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { color, font, grad } from '@/theme/tokens';

import { BallMark } from './brand';
import { Icon, type IconName } from './ui';

/** Options for one bottom tab: outline icon at rest, filled when active. */
export const tab = (title: string, icon: IconName, activeIcon: IconName) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => <Icon name={focused ? activeIcon : icon} size={24} tint={focused ? color.accent : color.inkFaint} />,
});

/** The centre tab: the ball on a glowing violet disc. Play is the heart of the app. */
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
        overflow: 'hidden',
        borderWidth: 3,
        borderColor: focused ? color.ink : color.surface,
      }}>
      <LinearGradient colors={grad.action} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <BallMark size={28} ball={color.onBoard} panel={color.board} />
    </View>
  ),
});

/** The shared tab bar: an opaque surface with rounded shoulders, violet when active. */
export function useTabBarStyle() {
  const insets = useSafeAreaInsets();
  return {
    headerShown: false,
    animation: 'shift',
    sceneStyle: { backgroundColor: color.bg, paddingBottom: 64 + insets.bottom - 24 },
    tabBarActiveTintColor: color.accent,
    tabBarInactiveTintColor: color.inkFaint,
    tabBarStyle: {
      backgroundColor: color.surface,
      borderTopColor: color.line,
      borderTopWidth: 1,
      height: 64 + insets.bottom,
      paddingTop: 8,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      position: 'absolute' as const,
    },
    tabBarLabelStyle: { fontFamily: font.bodyMedium, fontSize: 12 },
    tabBarBadgeStyle: { backgroundColor: color.live, color: color.onBoard, fontFamily: font.bodySemi, fontSize: 11 },
  } as const;
}
