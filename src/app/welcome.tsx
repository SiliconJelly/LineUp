import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BallMark } from '@/components/brand';
import { PlayerCard } from '@/components/card';
import { Floodlight } from '@/components/glow';
import { Button, IconButton, Txt } from '@/components/ui';
import { useTurfy } from '@/store/useTurfy';
import { color, font, radius, size, space } from '@/theme/tokens';

/** Bangladesh mobile numbers: 01XXXXXXXXX, typed here without the leading 0. */
const validPhone = (digits: string) => /^1[3-9]\d{8}$/.test(digits);
const pretty = (d: string) => `+880 ${d.slice(0, 4)} ${d.slice(4)}`;

/** What you get: a player card built from your real games, under the floodlights. */
function Glimpse() {
  const sample = useTurfy((s) => s.players['p-sakib']);
  const games = useTurfy((s) => s.games);
  return (
    <View style={styles.glimpse}>
      <Floodlight tint={color.flood} strength={0.45} cx={0.5} cy={0.5} rx={0.75} ry={0.5} />
      <View style={{ transform: [{ rotate: '-6deg' }] }}>
        <PlayerCard player={{ ...sample, kit: '#4F8BFF', number: 9 }} games={games} width={170} />
      </View>
    </View>
  );
}

export default function Welcome() {
  const signIn = useTurfy((s) => s.signIn);
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const digits = phone.replace(/\D/g, '').replace(/^0/, '');

  const sendCode = () => {
    if (!validPhone(digits)) {
      setError('Enter an 11-digit Bangladesh mobile number, like 017 1234 5678.');
      return;
    }
    setError(null);
    setSending(true);
    // Stand-in for an SMS provider: the code "arrives" after a beat.
    setTimeout(() => {
      setSending(false);
      setStep('code');
    }, 700);
  };

  const verify = () => {
    if (!/^\d{6}$/.test(code)) {
      setError('The code is 6 digits. Check your messages.');
      return;
    }
    signIn(pretty(digits));
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.wrap, { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.brand}>
          <BallMark size={30} />
          <Txt v="headline" style={{ fontFamily: font.display, fontSize: 26, lineHeight: 30 }}>
            Turfy
          </Txt>
        </View>

        {step === 'phone' ? (
          <View style={{ gap: space.xl }}>
            <Glimpse />
            <View style={{ gap: space.sm }}>
              <Txt v="largeTitle" accessibilityRole="header">
                Every game counts.
              </Txt>
              <Txt v="dim">Find a game near you, build your player card from real matches, and play cups for prize money. Turf owners run members and payments here too.</Txt>
            </View>
          </View>
        ) : (
          <View style={{ gap: space.sm }}>
            <View style={{ marginHorizontal: -space.sm }}>
              <IconButton
                icon="arrow-left"
                label="Change number"
                onPress={() => {
                  setStep('phone');
                  setCode('');
                  setError(null);
                }}
              />
            </View>
            <Txt v="largeTitle" accessibilityRole="header">
              Enter your code
            </Txt>
            <Txt v="dim">We sent a 6-digit code to {pretty(digits)}.</Txt>
          </View>
        )}

        <View style={{ flex: 1 }} />

        <View style={{ gap: space.md }}>
          {step === 'phone' ? (
            <>
              <Txt v="label" tint={color.ink}>
                Mobile number
              </Txt>
              <View style={[styles.phoneBox, error ? { borderColor: color.live } : null]}>
                <Txt v="headline" tint={color.inkDim}>
                  +880
                </Txt>
                <View style={styles.phoneDivider} />
                <TextInput
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t);
                    setError(null);
                  }}
                  placeholder="1712 345678"
                  placeholderTextColor={color.inkFaint}
                  keyboardType="phone-pad"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  accessibilityLabel="Mobile number"
                  onSubmitEditing={sendCode}
                  style={styles.phoneInput}
                  maxLength={13}
                />
              </View>
            </>
          ) : (
            <>
              <Txt v="label" tint={color.ink}>
                Code
              </Txt>
              <TextInput
                value={code}
                onChangeText={(t) => {
                  setCode(t.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                placeholder="••••••"
                placeholderTextColor={color.inkFaint}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                accessibilityLabel="6-digit code"
                autoFocus
                onSubmitEditing={verify}
                style={[styles.codeInput, error ? { borderColor: color.live } : null]}
              />
            </>
          )}
          {error ? (
            <Txt v="caption" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : step === 'code' && __DEV__ ? (
            <Txt v="caption">Demo build: no SMS is sent. Any 6 digits work.</Txt>
          ) : (
            <Txt v="caption">We’ll text you a code. No password to remember.</Txt>
          )}
          {step === 'phone' ? (
            <Button label={sending ? 'Sending code…' : 'Continue'} disabled={sending} onPress={sendCode} />
          ) : (
            <Button label="Verify and continue" disabled={code.length < 6} onPress={verify} />
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: space.lg, gap: space.xl, width: '100%', maxWidth: 520, alignSelf: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  glimpse: { alignItems: 'center', justifyContent: 'center', paddingVertical: space.xl, marginHorizontal: -space.lg },
  phoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 56,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
  },
  phoneDivider: { width: 1, height: 24, backgroundColor: color.line },
  phoneInput: { flex: 1, minHeight: 54, fontFamily: font.bodyMedium, fontSize: size.headline + 1, color: color.ink },
  codeInput: {
    minHeight: 64,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    textAlign: 'center',
    fontFamily: font.display,
    fontSize: 36,
    letterSpacing: 12,
    color: color.ink,
  },
});
