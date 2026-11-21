import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { themed } from '@/theme/scheme';
import { color, font, grad, look, space, spring } from '@/theme/tokens';

import { BallMark } from './brand';
import { Pane } from './glass';
import { TabInset } from './tabinset';
import { Icon, tap, type IconName } from './ui';

/** Options for one bottom tab: outline icon at rest, solid when active. */
export const tab = (title: string, icon: IconName, activeIcon: IconName) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => (
    // Dark puts the active icon on a lime pill, so it turns black; Light keeps it ink on glass.
    <Icon name={focused ? activeIcon : icon} size={24} tint={focused ? color.ink : color.inkFaint} />
  ),
});

/** The Play tab: the ball on a volt disc. Playing is what the app is for. */
export const ballTab = (title: string) => ({
  title,
  tabBarIcon: ({ focused }: { focused: boolean }) => (
    <View style={[styles.ball, { borderColor: focused ? color.ink : 'transparent' }]}>
      <LinearGradient colors={grad.action} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <BallMark size={26} ball={color.onAction} panel="#C6F432" />
    </View>
  ),
  /** The disc is its own highlight. */
  tabBarShowLabel: true,
  tabBarAccessibilityLabel: title,
  tabBarButtonTestID: 'ball',
});

/** Hides a screen from the bar while keeping its route, for features parked for later. */
export const hiddenTab = { tabBarItemStyle: { display: 'none' as const } };

const BAR = 72;
const FLOAT = 64;
const FLOAT_GAP = 12;

/** Wraps a tabs layout so its screens know to keep clear of the bar. */
export function TabShell({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const inset = look.tabBar === 'float' ? FLOAT + Math.max(insets.bottom, FLOAT_GAP) + space.sm : BAR + insets.bottom;
  return <TabInset.Provider value={inset}>{children}</TabInset.Provider>;
}

function Item({ label, focused, ball, badge, icon, onPress, onLongPress }: { label: string; focused: boolean; ball: boolean; badge?: string | number; icon: ReactNode; onPress: () => void; onLongPress: () => void }) {
  const on = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    on.set(withSpring(focused ? 1 : 0, spring.press));
  }, [focused, on]);
  const bar = look.tabBar === 'bar';
  // Dark: the pill grows from the middle behind the icon. Light: a glass lozenge fades in behind the whole tab.
  const pill = useAnimatedStyle(() => ({ opacity: on.get(), transform: [{ scaleX: bar ? 0.5 + on.get() * 0.5 : 0.92 + on.get() * 0.08 }] }));
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.item}>
      {!bar && !ball ? <Animated.View style={[styles.lozenge, pill]} /> : null}
      <View style={styles.iconWrap}>
        {bar && !ball ? <Animated.View style={[styles.pill, pill]} /> : null}
        {icon}
        {badge != null ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[styles.label, focused && { color: color.ink, fontFamily: font.bodySemi }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * The tab bar, in the theme's material.
 *
 * Light: a capsule of glass floating above the screen, with a brighter
 * lozenge behind the tab you're on. Dark: a full-width tonal bar where the
 * active icon sits on a lime pill.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const float = look.tabBar === 'float';
  const items = state.routes.map((route, i) => {
    const { options } = descriptors[route.key];
    if ((options as { hidden?: boolean }).hidden || StyleSheet.flatten(options.tabBarItemStyle)?.display === 'none') return null;
    const focused = state.index === i;
    const label = options.title ?? route.name;
    return (
      <Item
        key={route.key}
        label={label}
        focused={focused}
        ball={options.tabBarButtonTestID === 'ball'}
        badge={options.tabBarBadge}
        icon={options.tabBarIcon?.({ focused, color: color.ink, size: 24 })}
        onPress={() => {
          tap();
          const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !e.defaultPrevented) navigateToTab(route.key);
        }}
        onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
      />
    );
  });
  if (float) {
    return (
      <View pointerEvents="box-none" style={[styles.floatWrap, { bottom: Math.max(insets.bottom, FLOAT_GAP) }]}>
        <Pane radius={FLOAT / 2} style={styles.float}>
          <View accessibilityRole="tablist" style={styles.row}>
            {items}
          </View>
        </Pane>
      </View>
    );
  }
  return (
    <Pane style={[styles.bar, { height: BAR + insets.bottom, paddingBottom: insets.bottom }]}>
      <View accessibilityRole="tablist" style={styles.row}>
        {items}
      </View>
    </Pane>
  );
}

/** Screen options every tabs layout shares. The bar itself is `TabBar`. */
export function useTabBarStyle() {
  return {
    headerShown: false,
    animation: 'shift',
    sceneStyle: { backgroundColor: color.bg },
  } as const;
}

const styles = themed(() =>
  StyleSheet.create({
    bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: 1, borderTopColor: color.line },
    floatWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
    float: { width: '100%', maxWidth: 460, height: FLOAT, boxShadow: look.floatShadow },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs },
    item: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
    iconWrap: { width: 64, height: 32, alignItems: 'center', justifyContent: 'center' },
    pill: { position: 'absolute', width: 64, height: 32, borderRadius: 16, backgroundColor: color.accent },
    lozenge: { position: 'absolute', top: 0, bottom: 0, left: 2, right: 2, borderRadius: 28, backgroundColor: look.lozenge, borderWidth: 1, borderColor: look.lozengeLine, boxShadow: look.lozengeShadow },
    label: { fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 16, color: color.inkFaint },
    ball: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 2 },
    badge: { position: 'absolute', top: -2, right: 10, minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: color.live, alignItems: 'center', justifyContent: 'center' },
    badgeText: { fontFamily: font.bodySemi, fontSize: 11, lineHeight: 14, color: '#FFFFFF' },
  }),
);
