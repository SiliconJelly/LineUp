import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect } from 'react-native-svg';

import { AIRPORT, LABELS, LAKES, PARKS, RIVERS, ROADS, type LatLng } from '@/data/dhaka';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { themed } from '@/theme/scheme';
import { color, font, mapColor, radius, space } from '@/theme/tokens';

import { Icon, tap, type IconName } from './ui';

const native = Platform.OS !== 'web';

/* ---------- Projection ---------- */

function projector(center: LatLng, w: number, h: number, radiusKm: number) {
  const pxPerKm = (Math.min(w, h) / 2 - 20) / radiusKm;
  const kx = 111.32 * Math.cos((center.lat * Math.PI) / 180) * pxPerKm;
  const ky = 110.574 * pxPerKm;
  const xy = (lat: number, lng: number) => ({ x: w / 2 + (lng - center.lng) * kx, y: h / 2 - (lat - center.lat) * ky });
  const line = (pts: [number, number][]) =>
    pts
      .map(([la, ln]) => {
        const p = xy(la, ln);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');
  return { pxPerKm, xy, line };
}

/* ---------- Pins ---------- */

export type PinTone = 'live' | 'game' | 'empty' | 'full' | 'mine' | 'team' | 'player';

export type MapPin = {
  id: string;
  at: LatLng;
  tone: PinTone;
  /** Text on the pin. Full turfs have none and show as a small dot until selected. */
  label?: string;
  icon?: IconName;
  /** Team kit colour. */
  kit?: string;
  /** Player name, for their initials. */
  name?: string;
  /** What a screen reader says. */
  a11y: string;
  dim?: boolean;
};

const pinStyle = themed<Record<PinTone, { bg: string; fg: string; border: string }>>(() => ({
  live: { bg: color.live, fg: '#FFFFFF', border: color.live },
  game: { bg: color.go, fg: color.onAccent, border: color.go },
  empty: { bg: color.surface, fg: color.accent, border: color.accent },
  full: { bg: color.surface, fg: color.inkDim, border: color.lineStrong },
  mine: { bg: color.ink, fg: color.surface, border: color.ink },
  team: { bg: color.surface, fg: color.ink, border: color.lineStrong },
  player: { bg: color.surface, fg: color.ink, border: color.surface },
}));

const PIN_W = 180;
const PILL_H = 30;
/** Pill, stem and half the dot: how far a label sits from its point. */
const REACH = PILL_H + 5 + 6;

type Place = 'above' | 'below' | 'dot';
type Box = { x0: number; y0: number; x1: number; y1: number };

/** Rough pill width from its text, good enough to stop labels piling up. */
const pillWidth = (pin: MapPin) => 24 + (pin.icon ? 19 : 0) + (pin.kit ? 15 : 0) + (pin.label?.length ?? 0) * 7.4;

/**
 * Most important pins get their label above the point, then below if that's
 * taken, otherwise they shrink to a dot until you tap them.
 */
function placeLabels(pins: MapPin[], selectedId: string | null | undefined, xy: (p: MapPin) => { x: number; y: number }) {
  const rank: Record<PinTone, number> = { live: 0, game: 1, mine: 2, empty: 3, team: 4, player: 5, full: 6 };
  const order = [...pins].sort(
    (a, b) => Number(b.id === selectedId) - Number(a.id === selectedId) || Number(!!a.dim) - Number(!!b.dim) || rank[a.tone] - rank[b.tone],
  );
  const taken: Box[] = [];
  const hits = (b: Box) => taken.some((t) => b.x0 < t.x1 + 4 && b.x1 > t.x0 - 4 && b.y0 < t.y1 + 2 && b.y1 > t.y0 - 2);
  const out = new Map<string, Place>();
  for (const pin of order) {
    const { x, y } = xy(pin);
    if (pin.tone === 'player') {
      taken.push({ x0: x - 16, x1: x + 16, y0: y - 16, y1: y + 16 });
      continue;
    }
    const wantsPill = !!pin.label && (pin.tone !== 'full' || pin.id === selectedId);
    if (!wantsPill) {
      out.set(pin.id, 'dot');
      continue;
    }
    const w = pillWidth(pin);
    const above = { x0: x - w / 2, x1: x + w / 2, y0: y - REACH, y1: y - 6 };
    const below = { x0: x - w / 2, x1: x + w / 2, y0: y + 6, y1: y + REACH };
    if (pin.id === selectedId || !hits(above)) {
      taken.push(above);
      out.set(pin.id, 'above');
    } else if (!hits(below)) {
      taken.push(below);
      out.set(pin.id, 'below');
    } else out.set(pin.id, 'dot');
  }
  return { places: out, taken, hits };
}

function Pin({ pin, x, y, place, selected, onPress, reduced }: { pin: MapPin; x: number; y: number; place: Place; selected: boolean; onPress: () => void; reduced: boolean }) {
  const [ping] = useState(() => new Animated.Value(1));
  const last = useRef(pin.label);
  // A ripple when the pin changes live: a spot taken, a slot booked.
  useEffect(() => {
    if (last.current === pin.label) return;
    last.current = pin.label;
    if (reduced) return;
    ping.setValue(0);
    Animated.timing(ping, { toValue: 1, duration: 1100, useNativeDriver: native }).start();
  }, [pin.label, ping, reduced]);
  // A match is being played there right now: the pin keeps pulsing.
  useEffect(() => {
    if (pin.tone !== 'live' || reduced) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(ping, { toValue: 0, duration: 0, useNativeDriver: native }), Animated.timing(ping, { toValue: 1, duration: 1400, useNativeDriver: native })]));
    loop.start();
    return () => loop.stop();
  }, [pin.tone, ping, reduced]);

  const st = selected ? { bg: color.ink, fg: color.surface, border: color.ink } : pinStyle[pin.tone];
  const ring = (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ping,
        { borderColor: pin.tone === 'game' ? color.go : pin.tone === 'live' ? color.live : color.ink },
        { opacity: ping.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }), transform: [{ scale: ping.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.8] }) }] },
      ]}
    />
  );

  if (pin.tone === 'player') {
    const initials = (pin.name ?? '?')
      .split(' ')
      .map((w) => w[0])
      .join('')
      .slice(0, 2);
    return (
      <View pointerEvents="box-none" style={[styles.pinBox, { left: x - 22, top: y - 22, width: 44 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={pin.a11y}
          accessibilityState={{ selected }}
          hitSlop={6}
          onPress={onPress}
          style={[styles.playerDot, selected && { backgroundColor: color.ink, transform: [{ scale: 1.12 }] }, pin.dim && { opacity: 0.45 }]}>
          <Text style={[styles.playerInitials, selected && { color: color.surface }]}>{initials}</Text>
        </Pressable>
      </View>
    );
  }

  const pill =
    place === 'dot' ? null : (
      <View style={[styles.pill, { backgroundColor: st.bg, borderColor: st.border }, selected && { transform: [{ scale: 1.06 }] }]}>
        {pin.kit ? <View style={[styles.kit, { backgroundColor: pin.kit }]} /> : null}
        {pin.icon ? <Icon name={pin.icon} size={14} tint={st.fg} /> : null}
        <Text style={[styles.pillText, { color: st.fg }]} numberOfLines={1}>
          {pin.label}
        </Text>
      </View>
    );
  const stem = place === 'dot' ? null : <View style={[styles.stem, { backgroundColor: st.border }]} />;
  const dot = (
    <View style={styles.dotWrap}>
      {ring}
      <View style={[styles.dot, { backgroundColor: pin.tone === 'full' && !selected ? color.lineStrong : st.border }]} />
    </View>
  );
  return (
    <View pointerEvents="box-none" style={[styles.pinBox, { left: x - PIN_W / 2, top: place === 'above' ? y - REACH : y - 6, width: PIN_W }, pin.dim && !selected && { opacity: 0.45 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={pin.a11y}
        accessibilityState={{ selected }}
        hitSlop={place === 'dot' ? 16 : 10}
        onPress={onPress}
        style={{ alignItems: 'center' }}>
        {place === 'above' ? (
          <>
            {pill}
            {stem}
            {dot}
          </>
        ) : (
          <>
            {dot}
            {stem}
            {pill}
          </>
        )}
      </Pressable>
    </View>
  );
}

/* ---------- The map ---------- */

/**
 * Dhaka around you: the radius you're searching, live pins for turfs, games,
 * teams or players, and an optional route to one of them.
 */
export function NearbyMap({
  me,
  meAccuracy,
  center = me,
  radiusKm,
  pins,
  selectedId,
  onSelect,
  route,
  searching,
  height = 300,
  ring = true,
  children,
}: {
  me: LatLng;
  meAccuracy?: number;
  center?: LatLng;
  radiusKm: number;
  pins: MapPin[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** Draws a dashed line from you to here. */
  route?: LatLng | null;
  /** Radar sweep while looking for a game. */
  searching?: boolean;
  height?: number;
  ring?: boolean;
  /** Controls laid over the map. */
  children?: ReactNode;
}) {
  const [w, setW] = useState(0);
  const reduced = useReducedMotion();
  const [sweep] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!searching || reduced) return;
    sweep.setValue(0);
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1300, useNativeDriver: native }));
    loop.start();
    return () => loop.stop();
  }, [searching, reduced, sweep]);

  const p = w ? projector(center, w, height, radiusKm) : null;
  const meXY = p?.xy(me.lat, me.lng);
  const ringR = p ? radiusKm * p.pxPerKm : 0;
  const routeXY = p && route ? p.xy(route.lat, route.lng) : null;
  const visible = (x: number, y: number) => x > -40 && x < w + 40 && y > -20 && y < height + 40;

  const ordered = [...pins].sort((a, b) => Number(a.id === selectedId) - Number(b.id === selectedId) || Number(!a.dim) - Number(!b.dim));
  const placed = p ? placeLabels(pins, selectedId, (pin) => p.xy(pin.at.lat, pin.at.lng)) : null;
  const places = placed?.places ?? new Map<string, Place>();
  // Neighbourhood names give way to pins, to you and to each other.
  const labels =
    p && placed && meXY
      ? (() => {
          placed.taken.push({ x0: meXY.x - 12, x1: meXY.x + 12, y0: meXY.y - 12, y1: meXY.y + 12 });
          return LABELS.flatMap((l) => {
            const xy = p.xy(l.at[0], l.at[1]);
            const half = (l.name.length * 6.6) / 2 + 2;
            const box = { x0: xy.x - half, x1: xy.x + half, y0: xy.y - 8, y1: xy.y + 8 };
            if (!visible(xy.x, xy.y) || placed.hits(box)) return [];
            placed.taken.push(box);
            return [{ ...l, xy }];
          });
        })()
      : [];

  return (
    <View style={[styles.frame, { height }]} onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
      {p && meXY ? (
        <>
          <Pressable style={StyleSheet.absoluteFill} accessible={false} aria-hidden onPress={() => onSelect?.(null)}>
            <Svg width={w} height={height}>
              <Rect x={0} y={0} width={w} height={height} fill={mapColor.land} />
              {PARKS.map(([s, west, n, e], i) => {
                const a = p.xy(n, west);
                const b = p.xy(s, e);
                return <Rect key={`p${i}`} x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} rx={6} fill={mapColor.park} />;
              })}
              {(() => {
                const a = p.xy(AIRPORT[2], AIRPORT[1]);
                const b = p.xy(AIRPORT[0], AIRPORT[3]);
                return <Rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} rx={8} fill={mapColor.airport} />;
              })()}
              {RIVERS.map((r, i) => (
                <Polyline key={`r${i}`} points={p.line(r.pts)} fill="none" stroke={mapColor.water} strokeWidth={Math.max(5, (r.m / 1000) * p.pxPerKm)} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {LAKES.map((r, i) => (
                <Polyline key={`l${i}`} points={p.line(r.pts)} fill="none" stroke={mapColor.water} strokeWidth={Math.max(3, (r.m / 1000) * p.pxPerKm)} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              {ROADS.map((r, i) => {
                const rw = Math.min(5, Math.max(1.5, p.pxPerKm * 0.06));
                return <Polyline key={`e${i}`} points={p.line(r)} fill="none" stroke={mapColor.roadEdge} strokeWidth={rw + 1.6} strokeLinecap="round" strokeLinejoin="round" />;
              })}
              {ROADS.map((r, i) => {
                const rw = Math.min(5, Math.max(1.5, p.pxPerKm * 0.06));
                return <Polyline key={`w${i}`} points={p.line(r)} fill="none" stroke={mapColor.road} strokeWidth={rw} strokeLinecap="round" strokeLinejoin="round" />;
              })}
              {ring ? <Circle cx={meXY.x} cy={meXY.y} r={ringR} fill={color.accent} fillOpacity={0.05} stroke={color.accent} strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="5 6" /> : null}
              {routeXY ? (
                <>
                  <Line x1={meXY.x} y1={meXY.y} x2={routeXY.x} y2={routeXY.y} stroke={color.surface} strokeWidth={7} strokeLinecap="round" />
                  <Line x1={meXY.x} y1={meXY.y} x2={routeXY.x} y2={routeXY.y} stroke={color.ink} strokeWidth={3} strokeDasharray="2 7" strokeLinecap="round" />
                </>
              ) : null}
              {meAccuracy && meAccuracy > 30 ? (
                <Circle cx={meXY.x} cy={meXY.y} r={Math.min(ringR, (meAccuracy / 1000) * p.pxPerKm)} fill={mapColor.me} fillOpacity={0.08} />
              ) : null}
            </Svg>
          </Pressable>

          {labels.map((l) => (
            <Text key={l.name} pointerEvents="none" accessible={false} style={[styles.areaLabel, { left: l.xy.x - 60, top: l.xy.y - 8 }]} numberOfLines={1}>
              {l.name}
            </Text>
          ))}

          {searching ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.sweep,
                { left: meXY.x - ringR, top: meXY.y - ringR, width: ringR * 2, height: ringR * 2, borderRadius: ringR },
                { opacity: sweep.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.5, 0.2, 0] }), transform: [{ scale: sweep.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }] },
              ]}
            />
          ) : null}

          {ordered.map((pin) => {
            const xy = p.xy(pin.at.lat, pin.at.lng);
            if (!visible(xy.x, xy.y)) return null;
            return (
              <Pin
                key={pin.id}
                pin={pin}
                x={xy.x}
                y={xy.y}
                place={places.get(pin.id) ?? 'dot'}
                reduced={reduced}
                selected={pin.id === selectedId}
                onPress={() => {
                  tap();
                  onSelect?.(pin.id === selectedId ? null : pin.id);
                }}
              />
            );
          })}

          <View pointerEvents="none" accessible accessibilityLabel="You are here" style={[styles.me, { left: meXY.x - 11, top: meXY.y - 11 }]}>
            <View style={styles.meCore} />
          </View>

          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            {children}
          </View>
        </>
      ) : null}
    </View>
  );
}

/** A round control on the map: zoom, recentre. */
export function MapButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.mapButton, pressed && { backgroundColor: color.surfaceAlt }, disabled && { opacity: 0.4 }]}>
      <Icon name={icon} size={20} />
    </Pressable>
  );
}

/** Small key under a map, so pins read without relying on colour. */
export function MapKey({ items }: { items: { tone: PinTone; label: string }[] }) {
  return (
    <View style={styles.key} accessible accessibilityLabel={`Map key: ${items.map((i) => i.label).join(', ')}`}>
      {items.map((i) => (
        <View key={i.label} style={styles.keyItem}>
          <View style={[styles.keyDot, { backgroundColor: i.tone === 'full' ? color.lineStrong : pinStyle[i.tone].border }, i.tone === 'empty' && styles.keyHollow]} />
          <Text style={styles.keyText}>{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  frame: { borderRadius: radius.tile, overflow: 'hidden', borderWidth: 1, borderColor: color.glassLine, backgroundColor: mapColor.land },
  areaLabel: { position: 'absolute', width: 120, textAlign: 'center', fontFamily: font.bodyMedium, fontSize: 12, lineHeight: 16, color: mapColor.label },
  pinBox: { position: 'absolute', alignItems: 'center' },
  pill: {
    height: PILL_H,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    borderWidth: 1.5,
    maxWidth: PIN_W,
  },
  pillText: { fontFamily: font.bodySemi, fontSize: 13, lineHeight: 18 },
  kit: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: color.lineStrong },
  stem: { width: 2, height: 5 },
  dotWrap: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: color.surface },
  ping: { position: 'absolute', width: 40, height: 40, borderRadius: 20, borderWidth: 2 },
  playerDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: color.surface,
    borderWidth: 2,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerInitials: { fontFamily: font.bodySemi, fontSize: 12, color: color.ink },
  sweep: { position: 'absolute', backgroundColor: color.accent, borderWidth: 2, borderColor: color.accent },
  me: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.line,
  },
  meCore: { width: 12, height: 12, borderRadius: 6, backgroundColor: mapColor.me },
  mapButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  key: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, alignItems: 'center' },
  keyItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyDot: { width: 10, height: 10, borderRadius: 5 },
  keyHollow: { backgroundColor: color.surface, borderWidth: 2, borderColor: color.accent },
  keyText: { fontFamily: font.body, fontSize: 13, lineHeight: 18, color: color.inkDim },
}));
