import * as Sharing from 'expo-sharing';
import { useEffect, useEffectEvent, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, { cancelAnimation, Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withTiming, ZoomIn } from 'react-native-reanimated';
import { captureRef } from 'react-native-view-shot';

import { backendEnabled, problem } from '@/backend/client';
import { paymentStatus, refresh, startQrTopUp } from '@/backend/sync';
import { encodeBanglaQR } from '@/payments/banglaqr';
import { useLineUp, walletBalance } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

import { Art } from './art';
import { Float } from './backdrop';
import { Button, Icon, IconButton, pts, Sheet, taka, tap, Txt } from './ui';

const AMOUNTS = [200, 500, 1000, 2000];

type Phase = { k: 'amount' } | { k: 'qr'; ref: string; paymentId?: string } | { k: 'done' } | { k: 'error'; message: string };

/** A line sweeping down the code while we wait, so it's clear the screen is live. */
function ScanLine() {
  const y = useSharedValue(0);
  useEffect(() => {
    y.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(y);
  }, [y]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() * 196 }] }));
  return <Animated.View pointerEvents="none" style={[styles.scan, moved]} />;
}

/**
 * Buying points. Pick an amount and LineUp shows a Bangla QR for exactly that
 * much. Pay it from any bank or wallet app (save the code and scan it from
 * your photos, or scan it from another phone) and the points land the moment
 * the payment does.
 */
export function TopUpSheet({ open, onClose, need }: { open: boolean; onClose: () => void; /** Points you're short of, to suggest an amount. */ need?: number }) {
  const balance = useLineUp(walletBalance);
  const topUp = useLineUp((s) => s.topUp);
  const suggested = need ? AMOUNTS.find((a) => a >= need) ?? Math.ceil(need / 100) * 100 : 500;
  const [amount, setAmount] = useState<number | null>(null);
  const amt = amount ?? suggested;
  const [phase, setPhase] = useState<Phase>({ k: 'amount' });
  const qrBox = useRef<ComponentRef<typeof View>>(null);

  const close = () => {
    setPhase({ k: 'amount' });
    setAmount(null);
    onClose();
  };

  const landed = (ref: string) => {
    if (!backendEnabled) topUp(amt, 'Bangla QR', ref);
    else void refresh();
    tap('success');
    setPhase({ k: 'done' });
  };

  // Waiting for the money: the server settles it; the demo pretends to after a few seconds.
  const onLanded = useEffectEvent(landed);
  const onFailed = useEffectEvent(() => setPhase({ k: 'error', message: 'The payment didn’t go through. Try again.' }));
  const ref = phase.k === 'qr' ? phase.ref : null;
  const paymentId = phase.k === 'qr' ? phase.paymentId : undefined;
  useEffect(() => {
    if (!ref) return;
    if (!backendEnabled) {
      const t = setTimeout(() => onLanded(ref), 6000);
      return () => clearTimeout(t);
    }
    if (!paymentId) return;
    const t = setInterval(() => {
      paymentStatus(paymentId)
        .then((s) => {
          if (s === 'paid') onLanded(ref);
          else if (s === 'failed') onFailed();
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [ref, paymentId]);

  const showQr = async () => {
    tap();
    if (!backendEnabled) return setPhase({ k: 'qr', ref: `TP${Date.now().toString().slice(-10)}` });
    try {
      const r = await startQrTopUp(amt);
      setPhase({ k: 'qr', ref: r.txn, paymentId: r.id });
    } catch (e) {
      setPhase({ k: 'error', message: problem(e) });
    }
  };

  const saveQr = async () => {
    try {
      const uri = await captureRef(qrBox as unknown as Parameters<typeof captureRef>[0], { format: 'png', quality: 1, result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile' });
      if (Platform.OS === 'web') {
        const a = document.createElement('a');
        a.href = uri;
        a.download = 'lineup-points-qr.png';
        a.click();
      } else await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Save or open in your bank app' });
    } catch {
      useLineUp.getState().showToast('Couldn’t save the code. Take a screenshot instead');
    }
  };

  const payload = phase.k === 'qr' ? encodeBanglaQR({ merchantName: 'LineUp Points', account: 'LINEUP-POINTS', amount: amt, reference: phase.ref }) : '';

  return (
    <Sheet open={open} title={phase.k === 'done' ? 'Points added' : phase.k === 'qr' ? `Pay ${taka(amt)}` : 'Buy points'} onClose={close}>
      <View style={styles.body}>
        {phase.k === 'amount' ? (
          <>
            <View style={styles.amountRow}>
              <Float depth={1} rotate={-12}>
                <Art kind="coin" size={72} />
              </Float>
              <View style={{ flex: 1 }}>
                <Txt v="label">You get</Txt>
                <Txt style={styles.amount}>{pts(amt)}</Txt>
                <Txt v="caption">You pay {taka(amt)}. One point is ৳1.</Txt>
              </View>
            </View>
            <View style={styles.grid} accessibilityRole="radiogroup">
              {AMOUNTS.map((a) => (
                <Pressable
                  key={a}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: amt === a }}
                  onPress={() => {
                    tap();
                    setAmount(a);
                  }}
                  style={[styles.option, amt === a && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
                  <Txt style={styles.optionValue}>{a.toLocaleString('en-IN')}</Txt>
                  <Txt v="caption">points</Txt>
                </Pressable>
              ))}
            </View>
            <View style={styles.stepRow}>
              <IconButton icon="minus" label="100 fewer points" filled onPress={() => setAmount(Math.max(100, amt - 100))} />
              <Txt v="label" style={{ flex: 1, textAlign: 'center' }}>
                Or adjust by 100
              </Txt>
              <IconButton icon="plus" label="100 more points" filled onPress={() => setAmount(Math.min(50000, amt + 100))} />
            </View>
            <Button icon="qrcode" label={`Show my Bangla QR for ${taka(amt)}`} onPress={showQr} />
            <Txt v="caption" style={{ textAlign: 'center' }}>
              Works with bKash, Nagad, Rocket and any bank app that scans Bangla QR.
            </Txt>
          </>
        ) : phase.k === 'qr' ? (
          <>
            <View style={styles.qrWrap}>
              <View ref={qrBox} collapsable={false} style={styles.qrCard} accessible accessibilityRole="image" accessibilityLabel={`Bangla QR code for ${taka(amt)} of LineUp points`}>
                <QRCode value={payload} size={196} color="#0B0D0C" backgroundColor="#FFFFFF" />
                <ScanLine />
                <Txt style={styles.qrAmount}>{taka(amt)}</Txt>
                <Txt v="caption" tint="#4E4B6B">
                  LineUp points, ref {phase.ref}
                </Txt>
              </View>
            </View>
            <View style={styles.waiting} accessibilityLiveRegion="polite">
              <ActivityIndicator color={color.accent} />
              <Txt v="label" tint={color.ink}>
                Waiting for your payment…
              </Txt>
            </View>
            <View style={{ gap: space.sm }}>
              {[
                { icon: 'download' as const, text: 'Save the code, then open your bank or wallet app and scan it from your photos' },
                { icon: 'cellphone-screenshot' as const, text: 'Or scan it from another phone' },
              ].map((r) => (
                <View key={r.text} style={styles.how}>
                  <Icon name={r.icon} size={18} tint={color.accent} />
                  <Txt v="label" style={{ flex: 1 }}>
                    {r.text}
                  </Txt>
                </View>
              ))}
            </View>
            <Button kind="secondary" icon="tray-arrow-down" label="Save the code" onPress={saveQr} />
            {!backendEnabled ? (
              <Txt v="caption" style={{ textAlign: 'center' }}>
                Demo build: no money moves. The payment arrives by itself in a few seconds.
              </Txt>
            ) : null}
          </>
        ) : phase.k === 'done' ? (
          <Animated.View entering={FadeIn} style={styles.centre}>
            <Animated.View entering={ZoomIn.springify().damping(12)}>
              <Art kind="coin" size={110} />
            </Animated.View>
            <Txt style={[styles.amount, { color: color.go }]}>+{pts(amt)}</Txt>
            <Txt v="dim" style={{ textAlign: 'center' }}>
              Paid by Bangla QR. You have {pts(balance)} now.
            </Txt>
            <Button label="Done" style={{ alignSelf: 'stretch' }} onPress={close} />
          </Animated.View>
        ) : (
          <View style={styles.centre}>
            <Icon name="alert-circle-outline" size={36} tint={color.live} />
            <Txt v="dim" style={{ textAlign: 'center' }}>
              {phase.message}
            </Txt>
            <Button label="Try again" style={{ alignSelf: 'stretch' }} onPress={() => setPhase({ k: 'amount' })} />
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    body: { padding: space.lg, gap: space.lg },
    amountRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
    amount: { fontFamily: font.display, fontSize: 40, lineHeight: 44, color: color.ink, fontVariant: ['tabular-nums'] },
    grid: { flexDirection: 'row', gap: space.sm },
    option: { flex: 1, minHeight: 72, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md + 2, borderWidth: 2, borderColor: color.line, backgroundColor: color.surfaceAlt },
    optionValue: { fontFamily: font.display, fontSize: 24, lineHeight: 28, color: color.ink },
    stepRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    qrWrap: { alignItems: 'center' },
    qrCard: { alignItems: 'center', gap: space.xs, padding: space.lg, borderRadius: radius.card, backgroundColor: '#FFFFFF', overflow: 'hidden' },
    scan: { position: 'absolute', top: space.lg, left: space.lg, right: space.lg, height: 3, borderRadius: 2, backgroundColor: '#8CC414', opacity: 0.8 },
    qrAmount: { fontFamily: font.display, fontSize: 30, lineHeight: 34, color: '#0B0D0C', marginTop: space.sm },
    waiting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm },
    how: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    centre: { alignItems: 'center', gap: space.md },
  }),
);
