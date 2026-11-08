import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backendEnabled, problem } from '@/backend/client';
import { sendCode as textCode, verifyCode } from '@/backend/sync';
import { Art } from '@/components/art';
import { Backdrop, Float } from '@/components/backdrop';
import { BallMark } from '@/components/brand';
import { HeroCluster } from '@/components/hero';
import { OtpBoxes, PhoneField, prettyPhone, ResendTimer, validPhone, type OtpState } from '@/components/otp';
import { Button, Checkbox, IconButton, StepBar, tap, Txt } from '@/components/ui';
import { useTurfy } from '@/store/useTurfy';
import { themed } from '@/theme/scheme';
import { color, font, space, spring } from '@/theme/tokens';

type Step = 'intro' | 'phone' | 'code';

/** Forward slides in from the right, back from the left. */
const motionFor = (dir: 1 | -1) => ({
  entering: (dir > 0 ? FadeInRight : FadeInLeft).springify().damping(spring.step.damping).stiffness(spring.step.stiffness),
  exiting: (dir > 0 ? FadeOutLeft : FadeOutRight).duration(160),
});

function Intro({ onStart }: { onStart: () => void }) {
  return (
    <View style={{ flex: 1, gap: space.xl }}>
      <HeroCluster
        height={330}
        items={[
          { kind: 'ball', x: 0.5, y: 0.48, size: 156, depth: 1.1 },
          { kind: 'coin', x: 0.84, y: 0.16, size: 66, depth: 1.7, rotate: 14 },
          { kind: 'shirt', x: 0.14, y: 0.2, size: 76, depth: 0.7, tone: 'coral', rotate: -14 },
          { kind: 'cone', x: 0.12, y: 0.74, size: 68, depth: 0.9, rotate: -8 },
          { kind: 'can', x: 0.86, y: 0.72, size: 72, depth: 1.4, tone: 'berry', rotate: 12 },
          { kind: 'pin', x: 0.4, y: 0.06, size: 46, depth: 1.9, tone: 'teal' },
        ]}
        chips={[
          { icon: 'soccer', text: '12 games tonight', x: 0.02, y: 0.46, tint: '#0F766E' },
          { icon: 'plus', text: '500 points', x: 0.6, y: 0.9, tint: '#5B3DF5' },
        ]}
      />
      <View style={{ gap: space.sm }}>
        <Txt accessibilityRole="header" style={styles.hero}>
          Your next game is one tap away.
        </Txt>
        <Txt v="dim" style={{ fontSize: 17, lineHeight: 25 }}>
          Find a match tonight, pay at the turf with points, and watch your player card grow with every game.
        </Txt>
      </View>
      <View style={{ flex: 1 }} />
      <View style={{ gap: space.md }}>
        <Button label="Get started" icon="arrow-right" onPress={onStart} />
        <Txt v="caption" style={{ textAlign: 'center' }}>
          Players, turf owners and referees all sign in here.
        </Txt>
      </View>
    </View>
  );
}

function PhoneStep({ digits, setDigits, onSent }: { digits: string; setDigits: (d: string) => void; onSent: () => void }) {
  const agreedAt = useTurfy((s) => s.agreedAt);
  const agree = useTurfy((s) => s.agreeTerms);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const ok = validPhone(digits);

  const send = () => {
    if (!ok) {
      setError('Enter an 11-digit Bangladesh mobile number, like 017 1234 5678.');
      return;
    }
    if (!agreedAt) {
      setError('Tick the box to agree to the terms and privacy policy.');
      return;
    }
    setError(null);
    setSending(true);
    const done = () => {
      setSending(false);
      tap('success');
      onSent();
    };
    if (backendEnabled) {
      textCode(digits)
        .then(done)
        .catch((e) => {
          setSending(false);
          setError(problem(e));
        });
      return;
    }
    // Demo: no SMS is sent. The code "arrives" after a beat.
    setTimeout(done, 650);
  };

  return (
    <View style={{ flex: 1, gap: space.xl }}>
      <Float depth={1.2} rotate={-10} style={{ alignSelf: 'flex-start' }}>
        <Art kind="pin" size={72} tone="violet" />
      </Float>
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          What’s your number?
        </Txt>
        <Txt v="dim">We’ll text you a 6-digit code. No password to remember.</Txt>
      </View>
      <PhoneField
        value={digits}
        onChange={(d) => {
          setDigits(d);
          setError(null);
        }}
        onSubmit={send}
        error={!!error && !ok}
        autoFocus
      />
      <Checkbox checked={!!agreedAt} onChange={(v) => { agree(v); setError(null); }} label="I agree to the Terms of use and Privacy policy">
        <Txt v="label">
          I agree to the{' '}
          <Txt v="label" tint={color.accent} accessibilityRole="link" onPress={() => router.push({ pathname: '/terms', params: { consent: '1' } })} style={styles.link}>
            Terms of use
          </Txt>{' '}
          and{' '}
          <Txt v="label" tint={color.accent} accessibilityRole="link" onPress={() => router.push({ pathname: '/privacy', params: { consent: '1' } })} style={styles.link}>
            Privacy policy
          </Txt>
        </Txt>
      </Checkbox>
      {error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      <View style={{ flex: 1 }} />
      <Button label={sending ? 'Sending code…' : 'Send code'} icon={sending ? undefined : 'message-processing-outline'} disabled={sending || !ok || !agreedAt} onPress={send} />
    </View>
  );
}

function CodeStep({ digits, onChange }: { digits: string; onChange: () => void }) {
  const signIn = useTurfy((s) => s.signIn);
  const [code, setCode] = useState('');
  const [state, setState] = useState<OtpState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const verify = (c: string) => {
    setState('busy');
    setError(null);
    const pass = () => {
      setState('ok');
      tap('success');
    };
    if (backendEnabled) {
      // On success the app moves on by itself once your account has loaded.
      verifyCode(digits, c)
        .then(pass)
        .catch((e) => {
          setState('error');
          tap('heavy');
          setError(problem(e));
        });
      return;
    }
    setTimeout(() => {
      pass();
      setTimeout(() => signIn(prettyPhone(digits)), 450);
    }, 500);
  };

  const resend = () => {
    setCode('');
    setState('idle');
    setNonce((n) => n + 1);
    if (backendEnabled) textCode(digits).catch((e) => setError(problem(e)));
    useTurfy.getState().showToast('New code sent');
  };

  return (
    <View style={{ flex: 1, gap: space.xl }}>
      <Float depth={1.2} rotate={8} style={{ alignSelf: 'flex-start' }}>
        <Art kind="chat" size={76} tone="teal" />
      </Float>
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          Enter the code
        </Txt>
        <Txt v="dim">
          Sent to <Txt v="body" style={{ fontFamily: font.bodySemi }}>{prettyPhone(digits)}</Txt>.{' '}
          <Txt v="dim" tint={color.accent} accessibilityRole="link" onPress={onChange} style={styles.link}>
            Change number
          </Txt>
        </Txt>
      </View>
      <OtpBoxes
        value={code}
        state={state}
        onChange={(c) => {
          setCode(c);
          if (state === 'error') setState('idle');
          if (c.length === 6) verify(c);
        }}
      />
      {error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert" style={{ textAlign: 'center' }}>
          {error}
        </Txt>
      ) : state === 'ok' ? (
        <Animated.View entering={FadeIn}>
          <Txt v="label" tint={color.go} style={{ textAlign: 'center' }}>
            Verified. Setting things up…
          </Txt>
        </Animated.View>
      ) : (
        <ResendTimer onResend={resend} nonce={nonce} />
      )}
      <View style={{ flex: 1 }} />
      {!backendEnabled ? (
        <Txt v="caption" style={{ textAlign: 'center' }}>
          Demo build: no SMS is sent, any 6 digits work. Sign in as 01711 204455 to see the referee side.
        </Txt>
      ) : null}
    </View>
  );
}

/**
 * Signing in: a look at what Turfy is, your number, the code. One thing per
 * screen, each sliding in from the last, and the code checks itself the
 * moment all six digits are in.
 */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('intro');
  const [dir, setDir] = useState<1 | -1>(1);
  const [digits, setDigits] = useState('');
  const go = (s: Step, d: 1 | -1 = 1) => {
    setDir(d);
    setStep(s);
  };
  const m = motionFor(dir);
  const index = step === 'phone' ? 0 : step === 'code' ? 1 : -1;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Backdrop intensity={1.25} />
      <View style={[styles.wrap, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.top}>
          {step === 'intro' ? (
            <View style={styles.brand}>
              <BallMark size={30} />
              <Txt style={styles.word}>Turfy</Txt>
            </View>
          ) : (
            <>
              <View style={{ marginLeft: -space.sm }}>
                <IconButton icon="arrow-left" label="Back" onPress={() => go(step === 'code' ? 'phone' : 'intro', -1)} />
              </View>
              <View style={{ flex: 1 }}>
                <StepBar step={index} steps={3} />
              </View>
            </>
          )}
        </View>
        <Animated.View key={step} entering={m.entering} exiting={m.exiting} style={{ flex: 1 }}>
          {step === 'intro' ? (
            <Intro onStart={() => go('phone')} />
          ) : step === 'phone' ? (
            <PhoneStep digits={digits} setDigits={setDigits} onSent={() => go('code')} />
          ) : (
            <CodeStep digits={digits} onChange={() => go('phone', -1)} />
          )}
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, paddingHorizontal: space.lg, gap: space.lg, width: '100%', maxWidth: 520, alignSelf: 'center' },
    top: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
    brand: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    word: { fontFamily: font.display, fontSize: 28, lineHeight: 32, color: color.ink },
    hero: { fontFamily: font.bodyBold, fontSize: 38, lineHeight: 42, letterSpacing: -1, color: color.ink },
    link: { textDecorationLine: 'underline' },
  }),
);
