import { LinearGradient } from 'expo-linear-gradient';
import * as Sharing from 'expo-sharing';
import { useEffect, useState, type ComponentRef, type Ref, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, PixelRatio, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { playerCard, positionName } from '@/data/rating';
import type { Game, Player } from '@/data/types';
import { themed } from '@/theme/scheme';
import { color, DEFAULT_KIT, flagBD, font, tier as tiers } from '@/theme/tokens';

import { BallMark } from './brand';
import { Floodlight } from './glow';
import { Icon } from './ui';

const native = Platform.OS !== 'web';

/** Bangladesh, for the nationality mark. */
function Flag({ w }: { w: number }) {
  const h = w * 0.6;
  return (
    <View style={{ width: w, height: h, backgroundColor: flagBD.green, borderRadius: 2 }}>
      <View style={{ position: 'absolute', width: h * 0.66, height: h * 0.66, borderRadius: h, backgroundColor: flagBD.red, top: h * 0.17, left: w * 0.45 - h * 0.33 }} />
    </View>
  );
}

/**
 * The player card. Rating top left, your shirt in your kit colour, six
 * attributes underneath. Metallic by tier, or floodlit when you're in form.
 * A light sweeps across when it appears and when you tap it.
 */
export function PlayerCard({
  player,
  games,
  width = 260,
  compact,
  onPress,
}: {
  player: Player;
  games: Record<string, Game>;
  width?: number;
  /** Small version: rating, shirt and name only. */
  compact?: boolean;
  onPress?: () => void;
}) {
  const card = playerCard(player, games);
  const t = tiers[card.tier];
  const kit = player.kit ?? DEFAULT_KIT;
  const W = width;
  const H = Math.round(W * 1.42);
  const ink = t.ink;
  const [sweep] = useState(() => new Animated.Value(0));
  const [reduced, setReduced] = useState(true);

  const shine = () => {
    if (reduced) return;
    sweep.setValue(0);
    Animated.timing(sweep, { toValue: 1, duration: 950, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  };

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => {
      if (!alive) return;
      setReduced(r);
      if (!r) {
        sweep.setValue(0);
        Animated.timing(sweep, { toValue: 1, duration: 1100, delay: 250, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
      }
    });
    return () => {
      alive = false;
    };
  }, [sweep]);

  const label = `${player.name}. ${t.name} card, overall ${card.ovr}, ${positionName[player.position]}${card.inForm ? ', in form' : ''}.${
    compact ? '' : ` ${card.attrs.map((a) => `${a.label} ${a.value}`).join(', ')}.`
  }`;

  const body = (
    <View style={[styles.card, { width: W, height: H, borderRadius: W * 0.09 }]}>
      <LinearGradient colors={[t.from, t.to]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFill} />
      {/* Mowed-turf stripes */}
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]} pointerEvents="none">
        {Array.from({ length: 8 }, (_, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: i % 2 ? 'transparent' : card.tier === 'floodlit' ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.09)' }} />
        ))}
      </View>
      <Floodlight tint={kit} strength={card.tier === 'floodlit' ? 0.75 : 0.35} cx={0.72} cy={0.12} rx={0.7} ry={0.45} />
      <View style={[styles.frame, { inset: W * 0.035, borderRadius: W * 0.07, borderColor: card.tier === 'floodlit' ? 'rgba(255,201,60,0.55)' : 'rgba(0,0,0,0.18)' }]} />

      {/* Rating, position, nation, club */}
      <View style={{ position: 'absolute', left: W * 0.09, top: H * 0.075, alignItems: 'center', gap: W * 0.012 }}>
        <Text style={{ fontFamily: font.display, fontSize: W * 0.2, lineHeight: W * 0.21, color: card.tier === 'floodlit' ? color.flood : ink }}>{card.ovr}</Text>
        <Text style={{ fontFamily: font.bodyBold, fontSize: W * 0.068, lineHeight: W * 0.08, color: ink }}>{player.position}</Text>
        <View style={{ height: 1, width: W * 0.1, backgroundColor: ink, opacity: 0.3, marginVertical: W * 0.01 }} />
        <Flag w={W * 0.1} />
        <View style={{ width: W * 0.075, height: W * 0.075, borderRadius: W, backgroundColor: kit, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.6)' }} />
      </View>

      {/* The shirt, in your kit colour */}
      <View style={{ position: 'absolute', right: W * 0.04, top: H * 0.035, width: W * 0.6, height: W * 0.6, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="tshirt-crew" size={W * 0.58} tint={kit} />
        {/* An outline keeps the shirt readable when the kit matches the card */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="tshirt-crew-outline" size={W * 0.58} tint={card.tier === 'floodlit' ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.28)'} />
          </View>
        </View>
        <Text style={{ position: 'absolute', top: W * 0.2, fontFamily: font.display, fontSize: W * 0.17, color: 'rgba(0,0,0,0.55)' }}>{player.number ?? 10}</Text>
      </View>

      <View style={{ position: 'absolute', left: W * 0.06, right: W * 0.06, top: compact ? H * 0.66 : H * 0.49, alignItems: 'center' }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.display, fontSize: W * (compact ? 0.14 : 0.115), lineHeight: W * (compact ? 0.16 : 0.13), color: ink }}>
          {compact ? player.name.split(' ')[0] : player.name}
        </Text>
        {!compact ? <View style={{ height: 1, width: '70%', backgroundColor: ink, opacity: 0.25, marginTop: W * 0.02 }} /> : null}
      </View>

      {!compact ? (
        <View style={{ position: 'absolute', left: W * 0.13, right: W * 0.13, top: H * 0.62, flexDirection: 'row', justifyContent: 'space-between' }}>
          {[0, 1].map((col) => (
            <View key={col} style={{ gap: W * 0.012 }}>
              {card.attrs.slice(col * 3, col * 3 + 3).map((a) => (
                <View key={a.key} style={{ flexDirection: 'row', alignItems: 'baseline', gap: W * 0.025 }}>
                  <Text style={{ fontFamily: font.display, fontSize: W * 0.085, lineHeight: W * 0.1, color: ink, minWidth: W * 0.1 }}>{a.value}</Text>
                  <Text style={{ fontFamily: font.bodySemi, fontSize: W * 0.052, color: ink, opacity: 0.75 }}>{a.key}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ position: 'absolute', bottom: H * 0.045, left: 0, right: 0, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: W * 0.02 }}>
        <BallMark size={W * 0.06} ball={card.tier === 'floodlit' ? color.ink : ink} panel={card.tier === 'floodlit' ? color.board : t.from} />
        <Text style={{ fontFamily: font.bodySemi, fontSize: Math.max(9, W * 0.045), color: ink, opacity: 0.8 }}>
          {t.name}
          {card.inForm ? ', in form' : ''}
        </Text>
      </View>

      {/* Light sweep */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: -H * 0.2,
          width: W * 0.45,
          height: H * 1.4,
          transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-W * 0.6, W * 1.2] }) }, { rotate: '18deg' }],
        }}>
        <LinearGradient colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.32)', 'rgba(255,255,255,0)']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );

  if (!onPress) {
    return (
      <Pressable accessible accessibilityRole="image" accessibilityLabel={label} onPress={shine}>
        {body}
      </Pressable>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        shine();
        onPress();
      }}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      {body}
    </Pressable>
  );
}

/**
 * What gets posted: the card on a floodlit night background with the season
 * in one line. 4:5, the shape Instagram and Facebook feeds show in full.
 */
type ViewRef = ComponentRef<typeof View>;

export function ShareFrame({ player, games, width, ref }: { player: Player; games: Record<string, Game>; width: number; ref?: Ref<ViewRef> }) {
  const card = playerCard(player, games);
  const kit = player.kit ?? DEFAULT_KIT;
  const s = card.stats;
  return (
    <View ref={ref} collapsable={false} style={{ width, height: width * 1.25, backgroundColor: color.bg, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: width * 0.05 }}>
      <Floodlight tint={kit} strength={0.6} cx={0.5} cy={0.05} rx={0.9} ry={0.55} />
      <PlayerCard player={player} games={games} width={width * 0.62} />
      <View style={{ alignItems: 'center', gap: 2 }}>
        <Text style={{ fontFamily: font.display, fontSize: width * 0.075, color: color.ink }}>
          {s.matches} games, {s.goals} goals, {s.assists} assists
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <BallMark size={14} />
          <Text style={{ fontFamily: font.bodySemi, fontSize: 13, color: color.inkDim }}>Built from real games on Turfy</Text>
        </View>
      </View>
    </View>
  );
}

/** Turns a view into a PNG and opens the share sheet. On the web it downloads, or uses the browser's share sheet. */
export async function shareView(ref: RefObject<ViewRef | null>, filename: string): Promise<'shared' | 'saved'> {
  if (!ref.current) throw new Error('Nothing to share yet');
  if (Platform.OS === 'web') {
    const target = ref as unknown as Parameters<typeof captureRef>[0];
    const uri = await captureRef(target, { format: 'png', result: 'data-uri' });
    const blob = await (await fetch(uri)).blob();
    const file = new File([blob], `${filename}.png`, { type: 'image/png' });
    const nav = globalThis.navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: 'My Turfy card' });
      return 'shared';
    }
    const a = document.createElement('a');
    a.href = uri;
    a.download = `${filename}.png`;
    a.click();
    return 'saved';
  }
  const px = 1080 / PixelRatio.get();
  const uri = await captureRef(ref as unknown as Parameters<typeof captureRef>[0], { format: 'png', quality: 1, result: 'tmpfile', width: px, height: px * 1.25 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device');
  await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your Turfy card', UTI: 'public.png' });
  return 'shared';
}

const styles = themed(() => StyleSheet.create({
  card: { overflow: 'hidden' },
  frame: { position: 'absolute', borderWidth: 1 },
}));
