import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Circle, Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';

import type { LatLng } from '@/data/dhaka';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { scheme } from '@/theme/scheme';
import { color, radius } from '@/theme/tokens';
import { darkMapStyle, lightMapStyle } from '@/theme/mapStyles';

import type { MapPin, PinTone } from './map';
import { Icon, tap } from './ui';

const pinColor: Record<PinTone, { dark: string; light: string }> = {
  live: { dark: '#FF5C6C', light: '#D7263D' },
  game: { dark: '#4ADE9A', light: '#0B7A4B' },
  empty: { dark: '#C6F432', light: '#3F6B00' },
  full: { dark: '#939D91', light: '#5B6356' },
  mine: { dark: '#F4F7F2', light: '#0E110C' },
  team: { dark: '#F4F7F2', light: '#0E110C' },
  player: { dark: '#F4F7F2', light: '#0E110C' },
};

const KM_TO_LAT_DEG = 1 / 110.574;
const KM_TO_LNG_DEG = (lat: number) => 1 / (111.32 * Math.cos((lat * Math.PI) / 180));

export type GoogleMapProps = {
  me: LatLng;
  meAccuracy?: number;
  center?: LatLng;
  radiusKm: number;
  pins: MapPin[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  route?: LatLng | null;
  searching?: boolean;
  height?: number;
  ring?: boolean;
  children?: React.ReactNode;
};

export function GoogleMap({
  me,
  meAccuracy,
  center,
  radiusKm,
  pins,
  selectedId,
  onSelect,
  route,
  height = 300,
  ring = true,
  children,
}: GoogleMapProps) {
  const mapRef = useRef<MapView>(null);
  const reduced = useReducedMotion();
  const dark = scheme() === 'dark';
  const mapStyle = dark ? darkMapStyle : lightMapStyle;
  const c = center ?? me;

  const region = useMemo(
    () => ({
      latitude: c.lat,
      longitude: c.lng,
      latitudeDelta: radiusKm * 2 * KM_TO_LAT_DEG * 1.15,
      longitudeDelta: radiusKm * 2 * KM_TO_LNG_DEG(c.lat) * 1.15,
    }),
    [c.lat, c.lng, radiusKm],
  );

  useEffect(() => {
    if (reduced) {
      mapRef.current?.setCamera({ center: { latitude: c.lat, longitude: c.lng } });
    } else {
      mapRef.current?.animateToRegion(region, 300);
    }
  }, [c.lat, c.lng, radiusKm, reduced, region]);

  const handlePress = useCallback((e: { nativeEvent: { action?: string } }) => {
    if (e.nativeEvent.action === 'marker-press') return;
    onSelect?.(null);
  }, [onSelect]);

  const meColor = dark ? '#F4F7F2' : '#0E110C';
  const accentColor = dark ? '#C6F432' : '#3F6B00';

  return (
    <View style={[styles.frame, { height }]}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        customMapStyle={mapStyle}
        initialRegion={region}
        showsUserLocation={false}
        showsMyLocationButton={false}
        showsCompass={false}
        showsScale={false}
        showsIndoors={false}
        showsBuildings={false}
        showsTraffic={false}
        showsPointsOfInterests={false}
        toolbarEnabled={false}
        mapPadding={{ top: 0, right: 0, bottom: 0, left: 0 }}
        onPress={handlePress}
        rotateEnabled={false}
        pitchEnabled={false}>
        {ring ? (
          <Circle
            center={{ latitude: c.lat, longitude: c.lng }}
            radius={radiusKm * 1000}
            strokeColor={accentColor + '8C'}
            strokeWidth={1.5}
            fillColor={accentColor + '0D'}
            lineDashPattern={[5, 6]}
          />
        ) : null}

        {route ? (
          <Polyline
            coordinates={[
              { latitude: me.lat, longitude: me.lng },
              { latitude: route.lat, longitude: route.lng },
            ]}
            strokeColor={dark ? '#F4F7F2' : '#0E110C'}
            strokeWidth={3}
            lineDashPattern={[2, 7]}
            lineCap="round"
          />
        ) : null}

        {pins.map((pin) => (
          <TrackedPin key={pin.id} pin={pin} selectedId={selectedId} onSelect={onSelect} dark={dark} />
        ))}

        <Marker
          coordinate={{ latitude: me.lat, longitude: me.lng }}
          tracksViewChanges={false}
          anchor={{ x: 0.5, y: 0.5 }}
          zIndex={1000}>
          <View style={[styles.me, { borderColor: dark ? 'rgba(244,247,242,0.09)' : 'rgba(14,17,12,0.09)' }]}>
            <View style={[styles.meCore, { backgroundColor: meColor }]} />
          </View>
        </Marker>
      </MapView>

      <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
        {children}
      </View>
    </View>
  );
}

function TrackedPin({ pin, selectedId, onSelect, dark }: { pin: MapPin; selectedId?: string | null; onSelect?: (id: string | null) => void; dark: boolean }) {
  const selected = pin.id === selectedId;
  const tint = selected
    ? dark ? '#F4F7F2' : '#0E110C'
    : pinColor[pin.tone][dark ? 'dark' : 'light'];
  // Track view changes for 500ms after the pin's look changes, then freeze it.
  const look = `${pin.label}|${pin.tone}|${selected}`;
  const [frozen, setFrozen] = useState<string | null>(null);
  const track = frozen !== look;
  useEffect(() => {
    const t = setTimeout(() => setFrozen(look), 500);
    return () => clearTimeout(t);
  }, [look]);

  return (
    <Marker
      identifier={pin.id}
      coordinate={{ latitude: pin.at.lat, longitude: pin.at.lng }}
      tracksViewChanges={track}
      onPress={() => {
        tap();
        onSelect?.(pin.id === selectedId ? null : pin.id);
      }}
      anchor={{ x: 0.5, y: 1 }}
      opacity={pin.dim && !selected ? 0.45 : 1}>
      <PinMarker pin={pin} tint={tint} selected={selected} dark={dark} />
    </Marker>
  );
}

function PinMarker({ pin, tint, selected, dark }: { pin: MapPin; tint: string; selected: boolean; dark: boolean }) {
  const bg = selected
    ? dark ? '#F4F7F2' : '#0E110C'
    : pin.tone === 'full'
      ? dark ? '#161A18' : '#FFFFFF'
      : dark ? '#161A18' : '#FFFFFF';
  const fg = selected
    ? dark ? '#0B0D0C' : '#F4F6EF'
    : tint;

  if (pin.tone === 'player') {
    return (
      <View style={[styles.playerDot, selected && { backgroundColor: dark ? '#F4F7F2' : '#0E110C' }]}>
        <Icon name="account" size={14} tint={selected ? (dark ? '#0B0D0C' : '#F4F6EF') : (dark ? '#F4F7F2' : '#0E110C')} />
      </View>
    );
  }

  if (pin.tone === 'full' && !selected) {
    return <View style={[styles.dot, { backgroundColor: tint }]} />;
  }

  return (
    <View style={styles.pinWrap}>
      <View style={[styles.pill, { backgroundColor: bg, borderColor: tint }]}>
        {pin.kit ? <View style={[styles.kit, { backgroundColor: pin.kit }]} /> : null}
        {pin.icon ? <Icon name={pin.icon} size={12} tint={fg} /> : null}
        {pin.label ? (
          <View style={{ maxWidth: 120, minHeight: 16, justifyContent: 'center' }}>
            <MarkerText text={pin.label} color={fg} />
          </View>
        ) : null}
      </View>
      <View style={[styles.stem, { backgroundColor: tint }]} />
      <View style={[styles.dotSmall, { backgroundColor: tint }]} />
    </View>
  );
}

function MarkerText({ text, color: c }: { text: string; color: string }) {
  return (
    <Text numberOfLines={1} style={{ fontWeight: '600', fontSize: 11, color: c }}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: radius.tile,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: color.glassLine,
  },
  me: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: color.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  meCore: { width: 12, height: 12, borderRadius: 6 },
  pinWrap: { alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 15,
    borderWidth: 1.5,
  },
  stem: { width: 2, height: 5 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotSmall: { width: 8, height: 8, borderRadius: 4 },
  kit: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)' },
  playerDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: color.surface,
    borderWidth: 2,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
