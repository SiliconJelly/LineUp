import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import type { ShopItem } from '@/data/types';
import { font } from '@/theme/tokens';

import { Art } from './art';
import { LineUpMark } from './brand';

export type MachineScreen = { k: 'idle'; link?: string } | { k: 'qr'; value: string; amount: number; wallet: string } | { k: 'drop'; item?: ShopItem } | { k: 'done'; item?: ShopItem };

/**
 * A LineUp drinks machine, drawn: black body, volt edge, a screen and a
 * tray. It shows what the real one is doing: idle, your QR, the can falling,
 * the can waiting in the tray. Decorative; the screen around it says it in words.
 */
export function MachineArt({ width = 220, screen }: { width?: number; screen: MachineScreen }) {
  const h = width * 1.32;
  const scan = useSharedValue(0);
  const drop = useSharedValue(0);
  useEffect(() => {
    if (screen.k === 'qr') scan.set(withRepeat(withTiming(1, { duration: 1600, easing: Easing.inOut(Easing.quad) }), -1, true));
    else scan.set(0);
    if (screen.k === 'drop') drop.set(withRepeat(withSequence(withTiming(0, { duration: 0 }), withDelay(200, withSpring(1, { damping: 7, stiffness: 120 }))), -1, false));
    else drop.set(screen.k === 'done' ? 1 : 0);
  }, [screen.k, scan, drop]);
  const scanStyle = useAnimatedStyle(() => ({ transform: [{ translateY: scan.get() * width * 0.4 }] }));
  const canStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (drop.get() - 1) * h * 0.42 }], opacity: drop.get() > 0.02 ? 1 : 0 }));
  const screenW = width * 0.72;
  const qrSize = width * 0.42;
  const item = screen.k === 'drop' || screen.k === 'done' ? screen.item : undefined;

  return (
    <View aria-hidden style={{ width, height: h }}>
      <View style={[styles.body, { borderRadius: width * 0.1 }]}>
        <LinearGradient colors={['#DBFF5C', '#8CC414']} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={[styles.edge, { width: width * 0.09, borderTopLeftRadius: width * 0.1, borderBottomLeftRadius: width * 0.1 }]} />
        <View style={[styles.screen, { left: width * 0.17, width: screenW, top: width * 0.1, height: width * 0.78, borderRadius: width * 0.05 }]}>
          <View style={styles.screenTop}>
            <LineUpMark size={width * 0.06} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={[styles.dot, { backgroundColor: screen.k === 'drop' ? '#FFFFFF' : '#C6F432' }]} />
              <Text style={[styles.tiny, { fontSize: Math.max(8, width * 0.045) }]}>{screen.k === 'drop' ? 'Dropping' : screen.k === 'qr' ? 'Waiting' : 'Ready'}</Text>
            </View>
          </View>
          {screen.k === 'qr' ? (
            <View style={{ alignItems: 'center', gap: width * 0.025 }}>
              <Text style={[styles.screenTitle, { fontSize: Math.max(10, width * 0.06) }]}>Scan with {screen.wallet}</Text>
              <View style={[styles.qr, { padding: width * 0.02, borderRadius: width * 0.03 }]}>
                <QRCode value={screen.value || 'LINEUP'} size={qrSize} color="#0B0D0C" backgroundColor="#FFFFFF" />
                <Animated.View style={[styles.scanLine, { top: width * 0.03, width: qrSize }, scanStyle]} />
              </View>
              <Text style={[styles.amount, { fontSize: Math.max(12, width * 0.085) }]}>৳{screen.amount}</Text>
            </View>
          ) : screen.k === 'idle' && screen.link ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: width * 0.03 }}>
              <View style={[styles.qr, { padding: width * 0.018, borderRadius: width * 0.03 }]}>
                <QRCode value={screen.link} size={width * 0.3} color="#0B0D0C" backgroundColor="#FFFFFF" />
              </View>
              <Text style={[styles.screenTitle, { fontSize: Math.max(9, width * 0.055) }]}>Scan to link</Text>
            </View>
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: width * 0.03 }}>
              {item ? <Art kind={item.art} size={width * 0.3} tone={item.tone} /> : <LineUpMark size={width * 0.16} />}
              <Text style={[styles.screenTitle, { fontSize: Math.max(10, width * 0.06) }]}>{screen.k === 'drop' ? 'Here it comes' : screen.k === 'done' ? 'Take it from the tray' : 'Pick a drink in LineUp'}</Text>
            </View>
          )}
        </View>
        <View style={[styles.tray, { left: width * 0.17, width: screenW, bottom: width * 0.1, height: width * 0.22, borderRadius: width * 0.04 }]}>
          <View style={[styles.trayGlow, { width: screenW * 0.5 }]} />
          {item ? (
            <Animated.View style={[{ position: 'absolute', bottom: width * 0.02 }, canStyle]}>
              <View style={{ transform: [{ rotate: '90deg' }] }}>
                <Art kind={item.art} size={width * 0.2} tone={item.tone} />
              </View>
            </Animated.View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { flex: 1, backgroundColor: '#141714', borderWidth: 1, borderColor: '#2B312C', overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 16 }, elevation: 10 },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  screen: { position: 'absolute', backgroundColor: '#0B0D0C', borderWidth: 1, borderColor: '#2B312C', padding: 8, gap: 6 },
  screenTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  tiny: { color: '#C9D1C7', fontFamily: font.bodyMedium },
  screenTitle: { color: '#F4F7F2', fontFamily: font.bodySemi, textAlign: 'center' },
  qr: { backgroundColor: '#FFFFFF', overflow: 'hidden' },
  scanLine: { position: 'absolute', left: 6, height: 2, backgroundColor: '#8CC414', opacity: 0.85 },
  amount: { color: '#C6F432', fontFamily: font.display },
  tray: { position: 'absolute', backgroundColor: '#070908', borderWidth: 1, borderColor: '#2B312C', alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  trayGlow: { position: 'absolute', top: 6, height: 3, borderRadius: 2, backgroundColor: '#E8F5D0', opacity: 0.85 },
});
