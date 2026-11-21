import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, ClipPath, Defs, Rect } from 'react-native-svg';

import { themed } from '@/theme/scheme';
import { color, flagBD, font, radius, space } from '@/theme/tokens';

/** Bangladesh mobile numbers: 01XXXXXXXXX, typed here without the leading 0. */
export const validPhone = (digits: string) => /^1[3-9]\d{8}$/.test(digits);
export const phoneDigits = (typed: string) => typed.replace(/\D/g, '').replace(/^880/, '').replace(/^0/, '').slice(0, 10);
export const prettyPhone = (d: string) => `+880 ${d.slice(0, 4)} ${d.slice(4)}`;
/** 1712 345 678, as you type. */
const grouped = (d: string) => [d.slice(0, 4), d.slice(4, 7), d.slice(7)].filter(Boolean).join(' ');

function Flag() {
  return (
    <Svg width={26} height={18} viewBox="0 0 26 18" aria-hidden>
      <Defs>
        <ClipPath id="bdflag">
          <Rect x={0} y={0} width={26} height={18} rx={4} />
        </ClipPath>
      </Defs>
      <Rect x={0} y={0} width={26} height={18} rx={4} fill={flagBD.green} />
      <Circle cx={11.5} cy={9} r={5} fill={flagBD.red} clipPath="url(#bdflag)" />
    </Svg>
  );
}

/**
 * The number, big. Spaces itself as you type, so it's easy to check before
 * the code goes out. Paste a number with +880 or a leading 0 and it still fits.
 */
export function PhoneField({ value, onChange, onSubmit, error, autoFocus }: { value: string; onChange: (digits: string) => void; onSubmit?: () => void; error?: boolean; autoFocus?: boolean }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.phone, focused && { borderColor: color.accent }, error && { borderColor: color.live }]}>
      <View style={styles.code}>
        <Flag />
        <Text style={styles.codeText}>+880</Text>
      </View>
      <TextInput
        value={grouped(value)}
        onChangeText={(t) => onChange(phoneDigits(t))}
        placeholder="1712 345 678"
        placeholderTextColor={color.inkFaint}
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        accessibilityLabel="Mobile number"
        onSubmitEditing={onSubmit}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        autoFocus={autoFocus}
        maxLength={14}
        style={styles.phoneInput}
      />
    </View>
  );
}

function Caret() {
  const o = useSharedValue(1);
  useEffect(() => {
    o.set(withRepeat(withSequence(withTiming(0, { duration: 450 }), withTiming(1, { duration: 450 })), -1));
    return () => cancelAnimation(o);
  }, [o]);
  const blink = useAnimatedStyle(() => ({ opacity: o.get() }));
  return <Animated.View style={[styles.caret, blink]} />;
}

export type OtpState = 'idle' | 'busy' | 'error' | 'ok';

/**
 * Six boxes over one real text field, so the phone can fill the code from
 * the SMS, you can paste it, and screen readers hear a single input. Shakes
 * when the code is wrong; turns green when it's right.
 */
export function OtpBoxes({ value, onChange, state = 'idle', length = 6 }: { value: string; onChange: (code: string) => void; state?: OtpState; length?: number }) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(true);
  const shake = useSharedValue(0);
  const pop = useSharedValue(1);
  useEffect(() => {
    if (state === 'error') shake.set(withSequence(withTiming(-10, { duration: 50 }), withTiming(10, { duration: 70 }), withTiming(-7, { duration: 70 }), withTiming(5, { duration: 70 }), withTiming(0, { duration: 60 })));
    if (state === 'ok') pop.set(withSequence(withTiming(1.06, { duration: 120 }), withSpring(1, { damping: 10 })));
  }, [state, shake, pop]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }, { scale: pop.get() }] }));
  const tint = state === 'error' ? color.live : state === 'ok' ? color.go : color.accent;

  return (
    <Pressable onPress={() => input.current?.focus()} accessible={false}>
      <Animated.View style={[styles.boxes, moved]}>
        {Array.from({ length }, (_, i) => {
          const ch = value[i];
          const active = focused && state !== 'ok' && (i === value.length || (i === length - 1 && value.length === length));
          return (
            <View
              key={i}
              style={[
                styles.box,
                ch ? { borderColor: state === 'idle' || state === 'busy' ? color.lineStrong : tint } : null,
                active && { borderColor: tint, backgroundColor: color.accentSoft },
                state === 'ok' && { backgroundColor: color.goSoft, borderColor: color.go },
                state === 'error' && { borderColor: color.live },
              ]}>
              {ch ? <Text style={[styles.digit, state === 'ok' && { color: color.go }]}>{ch}</Text> : active ? <Caret /> : null}
            </View>
          );
        })}
      </Animated.View>
      <TextInput
        ref={input}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        accessibilityLabel={`${length}-digit code`}
        accessibilityHint="Fills from your messages, or type it"
        autoFocus
        maxLength={length}
        editable={state !== 'busy' && state !== 'ok'}
        caretHidden
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.hidden}
      />
    </Pressable>
  );
}

/** "Resend in 0:24", then a link. */
export function ResendTimer({ seconds = 30, onResend, nonce }: { seconds?: number; onResend: () => void; nonce: number }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => {
      const l = Math.max(0, seconds - Math.floor((Date.now() - started) / 1000));
      setLeft(l);
      if (!l) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [seconds, nonce]);
  if (left > 0)
    return (
      <Text style={styles.resend} accessibilityLiveRegion="polite">
        Resend code in 0:{String(left).padStart(2, '0')}
      </Text>
    );
  return (
    <Pressable accessibilityRole="button" hitSlop={10} onPress={onResend}>
      <Text style={[styles.resend, { color: color.accent, fontFamily: font.bodySemi }]}>Resend code</Text>
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    phone: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 68,
      borderRadius: radius.card,
      borderWidth: 2,
      borderColor: color.glassLine,
      backgroundColor: color.glass,
      paddingLeft: space.sm,
      paddingRight: space.lg,
      gap: space.md,
    },
    code: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: color.surfaceAlt },
    codeText: { fontFamily: font.bodySemi, fontSize: 17, color: color.ink },
    phoneInput: { flex: 1, minWidth: 0, minHeight: 64, fontFamily: font.display, fontSize: 30, letterSpacing: 1, color: color.ink, fontVariant: ['tabular-nums'] },
    boxes: { flexDirection: 'row', gap: space.sm, justifyContent: 'center' },
    box: {
      flex: 1,
      maxWidth: 56,
      aspectRatio: 0.82,
      borderRadius: radius.md + 2,
      borderWidth: 2,
      borderColor: color.glassLine,
      backgroundColor: color.glass,
      alignItems: 'center',
      justifyContent: 'center',
    },
    digit: { fontFamily: font.display, fontSize: 34, color: color.ink },
    caret: { width: 2.5, height: 28, borderRadius: 2, backgroundColor: color.accent },
    hidden: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.011, color: 'transparent', fontSize: 1 },
    resend: { fontFamily: font.bodyMedium, fontSize: 15, color: color.inkFaint, textAlign: 'center' },
  }),
);
