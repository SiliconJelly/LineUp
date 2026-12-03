import * as Sharing from 'expo-sharing';
import { useEffect, useId, useState, type ComponentRef, type Ref, type RefObject } from 'react';
import { PixelRatio, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { ClipPath, Defs, G, Image as SvgImage, Line, LinearGradient as SvgLinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';

import { playerCard, positionName } from '@/data/rating';
import type { Game, Player } from '@/data/types';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useLineUp } from '@/store/useLineUp';
import { color, DEFAULT_KIT, flagBD, font, tier as tiers } from '@/theme/tokens';

import { LineUpMark } from './brand';
import { Floodlight } from './glow';
import { Icon } from './ui';

/** Bangladesh, for the nationality mark. */
function Flag({ w }: { w: number }) {
  const h = w * 0.6;
  return (
    <View style={{ width: w, height: h, backgroundColor: flagBD.green, borderRadius: 2 }}>
      <View style={{ position: 'absolute', width: h * 0.66, height: h * 0.66, borderRadius: h, backgroundColor: flagBD.red, top: h * 0.17, left: w * 0.45 - h * 0.33 }} />
    </View>
  );
}

/* ---------- Card geometry, in a 100 by 145 box ---------- */

/** A cut-corner shield: square shoulders, a point at the bottom. */
const OUTER = 'M10 0 H90 L100 10 V124 L50 145 L0 124 V10 Z';
const INNER = 'M11.3 3.2 H88.7 L96.8 11.3 V122 L50 141.4 L3.2 122 V11.3 Z';
/** The photo window leans like the L in LineUp's mark. */
const WINDOW = 'M45 8 H89 L94 13 V74 H32 Z';
const WINDOW_EDGE = { x1: 45, y1: 8, x2: 32, y2: 74 };

/** Black or white, whichever reads on this colour. */
function inkOn(hex: string) {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(n)) return '#FFFFFF';
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0B0D0C' : '#FFFFFF';
}

/** The team badge: the team's kit colour and short name, or the LineUp mark. */
function Badge({ player, size }: { player: Player; size: number }) {
  const team = useLineUp((s) => (player.teamIds[0] ? s.teams[player.teamIds[0]] : undefined));
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: team?.kit ?? '#0B0D0C', borderWidth: Math.max(1, size * 0.07), borderColor: 'rgba(127,127,127,0.55)', alignItems: 'center', justifyContent: 'center' }}>
      {team ? (
        <Text style={{ fontFamily: font.display, fontSize: size * 0.36, color: inkOn(team.kit) }} numberOfLines={1}>
          {team.short.slice(0, 3)}
        </Text>
      ) : (
        <LineUpMark size={size * 0.42} />
      )}
    </View>
  );
}

/**
 * The player card. LineUp's own shape: a cut-corner shield with a photo
 * window that leans like the L. Rating, position, nation and team down the
 * left; your photo (or your shirt in your kit colour) on the right; six
 * attributes underneath. Bronze, Silver and Gold are foiled metal; Floodlit,
 * for players who've won four of their last five, is black with volt light.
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
  /** Small version: rating, photo or shirt, and first name. */
  compact?: boolean;
  onPress?: () => void;
}) {
  const card = playerCard(player, games);
  const t = tiers[card.tier];
  const lit = card.tier === 'floodlit';
  const kit = player.kit ?? DEFAULT_KIT;
  const id = `c${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const W = width;
  const k = W / 100;
  const H = 145 * k;
  const ink = t.ink;
  const accent = lit ? '#C6F432' : ink;
  const [sweep, setSweep] = useState<number | null>(null);
  const reduced = useReducedMotion();

  const shine = () => {
    if (reduced) return;
    let first: number | null = null;
    const step = (ts: number) => {
      first ??= ts;
      const p = Math.min(1, (ts - first) / 950);
      setSweep(-40 + 180 * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
      else setSweep(null);
    };
    requestAnimationFrame(step);
  };

  useEffect(() => {
    if (reduced) return;
    const t0 = setTimeout(shine, 250);
    return () => clearTimeout(t0);
    // Once, when the card first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduced]);

  const label = `${player.name}. ${t.name} card, overall ${card.ovr}, ${positionName[player.position]}${card.inForm ? ', in form' : ''}.${
    compact ? '' : ` ${card.attrs.map((a) => `${a.label} ${a.value}`).join(', ')}.`
  }`;
  const at = (x: number, y: number) => ({ position: 'absolute' as const, left: x * k, top: y * k });

  const body = (
    <View style={{ width: W, height: H }}>
      <Svg width={W} height={H} viewBox="0 0 100 145" style={StyleSheet.absoluteFill}>
        <Defs>
          <SvgLinearGradient id={`${id}f`} x1="0.1" y1="0" x2="0.9" y2="1">
            <Stop offset="0" stopColor={t.from} />
            <Stop offset="1" stopColor={t.to} />
          </SvgLinearGradient>
          <RadialGradient id={`${id}g`} cx="78%" cy="10%" r="70%">
            <Stop offset="0" stopColor={lit ? '#C6F432' : '#FFFFFF'} stopOpacity={lit ? 0.45 : 0.35} />
            <Stop offset="1" stopColor={lit ? '#C6F432' : '#FFFFFF'} stopOpacity={0} />
          </RadialGradient>
          <SvgLinearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={lit ? 0.22 : 0.4} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
          </SvgLinearGradient>
          <SvgLinearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0.55" stopColor="#000000" stopOpacity={0} />
            <Stop offset="1" stopColor="#000000" stopOpacity={0.35} />
          </SvgLinearGradient>
          <ClipPath id={`${id}o`}>
            <Path d={OUTER} />
          </ClipPath>
          <ClipPath id={`${id}p`}>
            <Path d={WINDOW} />
          </ClipPath>
        </Defs>

        <G clipPath={`url(#${id}o)`}>
          <Path d={OUTER} fill={`url(#${id}f)`} />
          {/* Mowing lines, leaning like the L */}
          {Array.from({ length: 9 }, (_, i) => (
            <Path key={i} d={`M${i * 16 - 30} 145 L${i * 16 - 2} 0 H${i * 16 + 6} L${i * 16 - 22} 145 Z`} fill={lit ? '#C6F432' : '#FFFFFF'} fillOpacity={lit ? 0.035 : 0.09} />
          ))}
          <Path d={OUTER} fill={`url(#${id}g)`} />

          {/* Photo window */}
          <G clipPath={`url(#${id}p)`}>
            <Path d={WINDOW} fill={lit ? '#141A10' : '#000000'} fillOpacity={lit ? 1 : 0.14} />
            {player.photo ? <SvgImage key={player.photo} href={player.photo} x={30} y={8} width={66} height={66} preserveAspectRatio="xMidYMid slice" /> : null}
            <Path d={WINDOW} fill={`url(#${id}w)`} />
          </G>
          <Path d={WINDOW} fill="none" stroke={lit ? '#C6F432' : ink} strokeOpacity={lit ? 0.5 : 0.25} strokeWidth={0.6} />
          <Line {...WINDOW_EDGE} stroke={accent} strokeOpacity={lit ? 1 : 0.55} strokeWidth={1.6} />

          {sweep !== null ? <Rect x={sweep} y={-10} width={34} height={170} fill={`url(#${id}s)`} transform={`rotate(14 ${sweep + 17} 72)`} /> : null}
        </G>
        <Path d={INNER} fill="none" stroke={lit ? '#C6F432' : ink} strokeOpacity={lit ? 0.7 : 0.28} strokeWidth={0.7} />
        <Path d={OUTER} fill="none" stroke={lit ? '#C6F432' : 'rgba(0,0,0,0.25)'} strokeWidth={lit ? 1.4 : 0.8} />
      </Svg>

      {/* No photo yet: your shirt in your kit colour, with your number */}
      {!player.photo ? (
        <View pointerEvents="none" style={[at(38, 12), { width: 54 * k, height: 58 * k, alignItems: 'center', justifyContent: 'center' }]}>
          <Icon name="tshirt-crew" size={50 * k} tint={kit} />
          <View style={StyleSheet.absoluteFill}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="tshirt-crew-outline" size={50 * k} tint={lit ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.25)'} />
            </View>
          </View>
          <Text style={{ position: 'absolute', top: 20 * k, fontFamily: font.display, fontSize: 15 * k, color: 'rgba(0,0,0,0.55)' }}>{player.number ?? 10}</Text>
        </View>
      ) : null}

      {/* Rating, position, nation, team */}
      <View style={[at(5, 9), { width: 26 * k, alignItems: 'center', gap: 1.2 * k }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.display, fontSize: 26 * k, lineHeight: 28 * k, color: accent }}>{card.ovr}</Text>
        <Text style={{ fontFamily: font.displayMedium, fontSize: 8.5 * k, lineHeight: 10 * k, color: ink }}>{player.position}</Text>
        <View style={{ height: Math.max(1, 0.3 * k), width: 11 * k, backgroundColor: ink, opacity: 0.35, marginVertical: 1.2 * k }} />
        <Flag w={10 * k} />
        <View style={{ height: 1.5 * k }} />
        <Badge player={player} size={9.5 * k} />
      </View>

      {/* Name */}
      <View style={[at(6, compact ? 82 : 78), { width: 88 * k, alignItems: 'center' }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: font.display, fontSize: (compact ? 15 : 12) * k, lineHeight: (compact ? 17 : 13.5) * k, color: ink, letterSpacing: 0.4 * k }}>
          {(compact ? player.name.split(' ')[0] : player.name).toUpperCase()}
        </Text>
        <View style={{ height: Math.max(1, 0.3 * k), width: 70 * k, backgroundColor: ink, opacity: 0.28, marginTop: 1.6 * k }} />
      </View>

      {/* Six attributes, two columns */}
      {!compact ? (
        <View style={[at(10, 94), { width: 80 * k, flexDirection: 'row' }]}>
          {[0, 1].map((col) => (
            <View key={col} style={{ flex: 1, gap: 0, alignItems: 'center', borderLeftWidth: col ? Math.max(1, 0.3 * k) : 0, borderColor: ink === '#FFFFFF' ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.2)' }}>
              {card.attrs.slice(col * 3, col * 3 + 3).map((a) => (
                <View key={a.key} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 2.4 * k, width: 30 * k, paddingVertical: 0.4 * k }}>
                  <Text style={{ fontFamily: font.display, fontSize: 10.5 * k, lineHeight: 12 * k, color: ink, minWidth: 13 * k, fontVariant: ['tabular-nums'] }}>{a.value}</Text>
                  <Text style={{ fontFamily: font.bodySemi, fontSize: 6.2 * k, color: ink, opacity: 0.8 }}>{a.key}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}

      {/* LineUp mark and tier */}
      <View style={[at(0, compact ? 126 : 129.5), { width: 100 * k, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 1.4 * k }]}>
        {lit ? <LineUpMark size={4.6 * k} /> : <LineUpMark size={4.6 * k} tint={ink} />}
        {!compact ? (
          <Text style={{ fontFamily: font.bodySemi, fontSize: Math.max(8, 4 * k), lineHeight: Math.max(10, 5 * k), color: ink, opacity: 0.75 }}>
            {t.name}
            {card.inForm ? ', in form' : ''}
          </Text>
        ) : null}
      </View>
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
          <LineUpMark size={13} />
          <Text style={{ fontFamily: font.bodySemi, fontSize: 13, color: color.inkDim }}>Built from real games on LineUp</Text>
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
      await nav.share({ files: [file], title: 'My LineUp card' });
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
  await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share your LineUp card', UTI: 'public.png' });
  return 'shared';
}

