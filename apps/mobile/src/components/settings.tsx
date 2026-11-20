import { LinearGradient } from 'expo-linear-gradient';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Switch, useColorScheme, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';

import { WALLET_ORDER, WALLETS } from '@/payments/wallets';
import { useLineUp } from '@/store/useLineUp';
import { rememberPlace, themed, type ThemePref } from '@/theme/scheme';
import { backdrop, color, gradients, palettes, radius, space, spring } from '@/theme/tokens';

import { Icon, tap, Txt } from './ui';

/** A tiny phone showing one look: its light, a glass card and its button. */
function Preview({ look }: { look: 'dark' | 'light' }) {
  const p = palettes[look];
  const b = backdrop[look];
  return (
    <View style={[styles.phone, { backgroundColor: b.base, borderColor: p.lineStrong }]}>
      <Svg style={StyleSheet.absoluteFill}>
        <Defs>
          {b.blobs.map((blob, i) => (
            <RadialGradient key={i} id={`pv${look}${i}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={blob.tint} stopOpacity={blob.alpha} />
              <Stop offset="1" stopColor={blob.tint} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {b.blobs.map((blob, i) => (
          <Circle key={i} cx={`${blob.x * 100}%`} cy={`${blob.y * 100}%`} r={blob.r * 90} fill={`url(#pv${look}${i})`} />
        ))}
      </Svg>
      <View style={[styles.bar, { width: '55%', backgroundColor: p.ink }]} />
      <View style={[styles.bar, { width: '35%', backgroundColor: p.inkFaint, height: 4 }]} />
      <View style={[styles.miniCard, { backgroundColor: p.glass, borderColor: p.glassLine }]}>
        <View style={[styles.dot, { backgroundColor: p.go }]} />
        <View style={[styles.bar, { flex: 1, backgroundColor: p.inkDim, height: 4, marginTop: 0 }]} />
      </View>
      <View style={[styles.miniCard, { backgroundColor: p.glass, borderColor: p.glassLine }]}>
        <View style={[styles.dot, { backgroundColor: p.live }]} />
        <View style={[styles.bar, { flex: 1, backgroundColor: p.inkDim, height: 4, marginTop: 0 }]} />
      </View>
      <View style={{ flex: 1 }} />
      <LinearGradient colors={gradients[look].action} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.miniButton} />
    </View>
  );
}

function LookTile({ value, title, caption, selected, onPress, look, split }: { value: ThemePref; title: string; caption: string; selected: boolean; onPress: (v: ThemePref) => void; look: 'dark' | 'light'; split?: boolean }) {
  const s = useSharedValue(1);
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${caption}`}
      onPressIn={() => s.set(withSpring(0.95, spring.press))}
      onPressOut={() => s.set(withSpring(1, spring.press))}
      onPress={() => {
        tap();
        onPress(value);
      }}
      style={{ flex: 1 }}>
      <Animated.View style={[styles.look, selected && { borderColor: color.accent, backgroundColor: color.accentSoft }, pressed]}>
        {split ? (
          <View style={styles.split}>
            <View style={{ flex: 1, overflow: 'hidden' }}>
              <Preview look="light" />
            </View>
            <View style={{ flex: 1, overflow: 'hidden', alignItems: 'flex-end' }}>
              <Preview look="dark" />
            </View>
          </View>
        ) : (
          <Preview look={look} />
        )}
        <View style={{ alignItems: 'center' }}>
          <Txt v="headline" style={{ fontSize: 15 }}>
            {title}
          </Txt>
          <Txt v="caption" style={{ textAlign: 'center' }}>
            {caption}
          </Txt>
        </View>
        <View style={[styles.radio, selected && { backgroundColor: color.accent, borderColor: color.accent }]}>
          {selected ? <Icon name="check-bold" size={13} tint={color.onAccent} /> : null}
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * How LineUp looks: Day, Night or whatever the phone is set to, shown as
 * little previews; and whether the light moves. The screens remount in the
 * new palette and you stay where you are.
 */
export function AppearancePicker() {
  const pref = useLineUp((s) => s.themePref);
  const setPref = useLineUp((s) => s.setThemePref);
  const motion = useLineUp((s) => s.motionPref);
  const setMotion = useLineUp((s) => s.setMotionPref);
  const system = useColorScheme() === 'light' ? 'light' : 'dark';
  const here = usePathname();
  const pick = (p: ThemePref) => {
    if (p === pref) return;
    rememberPlace(here);
    setPref(p);
  };
  return (
    <View style={{ gap: space.md }}>
      <Txt v="headline" accessibilityRole="header">
        Look
      </Txt>
      <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="radiogroup">
        <LookTile value="light" look="light" title="Day" caption="Chalk with soft light" selected={pref === 'light'} onPress={pick} />
        <LookTile value="dark" look="dark" title="Night" caption="Black and volt" selected={pref === 'dark'} onPress={pick} />
        <LookTile value="system" look={system} split title="Auto" caption="Follows your phone" selected={pref === 'system'} onPress={pick} />
      </View>
      <View style={styles.motionRow}>
        <View style={styles.motionIcon}>
          <Icon name="rotate-3d-variant" size={20} tint={color.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline" style={{ fontSize: 16 }}>
            Moving light
          </Txt>
          <Txt v="caption">The background leans as you tilt your phone. Off when your phone reduces motion.</Txt>
        </View>
        <Switch
          accessibilityLabel="Moving light"
          value={motion === 'on'}
          onValueChange={(v) => {
            tap();
            setMotion(v ? 'on' : 'off');
          }}
          trackColor={{ true: color.accent, false: color.lineStrong }}
          thumbColor="#FFFFFF"
        />
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wallet: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 44, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.lineStrong, backgroundColor: color.glass },
    walletDot: { width: 10, height: 10, borderRadius: 5 },
    look: { gap: space.sm, padding: space.sm, paddingBottom: space.md, borderRadius: radius.card, borderWidth: 2, borderColor: color.glassLine, backgroundColor: color.glass, alignItems: 'center' },
    phone: { width: 78, height: 124, borderRadius: 16, borderWidth: 1, overflow: 'hidden', padding: 8, gap: 5 },
    split: { flexDirection: 'row', width: 78, height: 124, borderRadius: 16, overflow: 'hidden' },
    bar: { height: 6, borderRadius: 3, marginTop: 2 },
    miniCard: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 5, borderRadius: 6, borderWidth: 1 },
    dot: { width: 8, height: 8, borderRadius: 4 },
    miniButton: { height: 12, borderRadius: 6 },
    radio: { position: 'absolute', top: space.sm + 2, right: space.sm + 2, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: color.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface },
    motionRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    motionIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
  }),
);


/** Which wallet app opens when you pay a drinks machine. */
export function WalletPicker() {
  const app = useLineUp((s) => s.walletApp);
  const setApp = useLineUp((s) => s.setWalletApp);
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Txt v="headline" accessibilityRole="header">
          Pay machines with
        </Txt>
        <Txt v="caption">This app opens when you buy from a drinks machine, ready to scan its QR.</Txt>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }} accessibilityRole="radiogroup">
        {WALLET_ORDER.map((k) => {
          const w = WALLETS[k];
          const on = app === k;
          return (
            <Pressable
              key={k}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={w.name}
              onPress={() => {
                tap();
                setApp(k);
              }}
              style={[styles.wallet, on && { backgroundColor: w.tint, borderColor: w.tint }]}>
              <View style={[styles.walletDot, { backgroundColor: on ? w.ink : w.tint }]} />
              <Txt v="label" tint={on ? w.ink : color.ink}>
                {w.name}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
