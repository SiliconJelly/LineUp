import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { emailSignIn, emailSignUp, sendCode, socialProviders, socialSignIn, verifyCode, type Provider } from '@/auth';
import { backendEnabled, problem } from '@/backend/client';
import { Art } from '@/components/art';
import { Backdrop, Float } from '@/components/backdrop';
import { Wordmark } from '@/components/brand';
import { HeroCluster } from '@/components/hero';
import { OtpBoxes, PhoneField, prettyPhone, ResendTimer, validPhone, type OtpState } from '@/components/otp';
import { Button, Checkbox, Field, IconButton, Segmented, StepBar, tap, Txt } from '@/components/ui';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, space, spring } from '@/theme/tokens';

type Step = 'intro' | 'method' | 'phone' | 'code' | 'email' | 'check';

/** Where Back goes from each step. */
const BACK: Partial<Record<Step, Step>> = { method: 'intro', phone: 'method', code: 'phone', email: 'method', check: 'email' };
/** Where each step sits on the progress bar: choose, then enter, then confirm. */
const PLACE: Partial<Record<Step, number>> = { method: 0, phone: 1, email: 1, code: 2, check: 2 };

const PROVIDER_NAME: Record<Provider, string> = { google: 'Google', apple: 'Apple' };

/** Forward slides in from the right, back from the left. */
const motionFor = (dir: 1 | -1) => ({
  entering: (dir > 0 ? FadeInRight : FadeInLeft).springify().damping(spring.step.damping).stiffness(spring.step.stiffness),
  exiting: (dir > 0 ? FadeOutLeft : FadeOutRight).duration(160),
});

const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

function ErrorLine({ text, center }: { text: string | null; center?: boolean }) {
  if (!text) return null;
  return (
    <Txt v="label" tint={color.live} accessibilityRole="alert" style={center ? { textAlign: 'center' } : undefined}>
      {text}
    </Txt>
  );
}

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
          { icon: 'plus', text: '500 points', x: 0.6, y: 0.9, tint: '#3F6B00' },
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

/**
 * How you'd like to sign in. Phone is the main way (referees and listed turfs
 * are matched by number); email, Google and Apple land on the same kind of
 * account, and any of them can be added to it later. The terms are agreed
 * here, once, whichever way you pick.
 */
function MethodStep({ onPhone, onEmail }: { onPhone: () => void; onEmail: () => void }) {
  const agreedAt = useLineUp((s) => s.agreedAt);
  const agree = useLineUp((s) => s.agreeTerms);
  const [error, setError] = useState<string | null>(null);
  const [social, setSocial] = useState<Provider[]>([]);
  const [busy, setBusy] = useState<Provider | null>(null);

  useEffect(() => {
    let on = true;
    socialProviders()
      .then((p) => on && setSocial(p))
      .catch(() => {});
    return () => {
      on = false;
    };
  }, []);

  const agreed = () => {
    if (agreedAt) return true;
    setError('Tick the box to agree to the terms and privacy policy.');
    tap('heavy');
    return false;
  };

  const withProvider = (p: Provider) => {
    if (!agreed() || busy) return;
    setError(null);
    setBusy(p);
    // Once you're in, the app moves on by itself when your account has loaded.
    socialSignIn(p)
      .then((done) => {
        if (done) tap('success');
        else setBusy(null);
      })
      .catch((e) => {
        setBusy(null);
        setError(problem(e));
      });
  };

  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, gap: space.xl }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Float depth={1.2} rotate={-10} style={{ alignSelf: 'flex-start' }}>
        <Art kind="shirt" size={72} tone="volt" />
      </Float>
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          How do you want to sign in?
        </Txt>
        <Txt v="dim">Pick one. You can add another way to the same account later.</Txt>
      </View>
      <Checkbox
        checked={!!agreedAt}
        onChange={(v) => {
          agree(v);
          setError(null);
        }}
        label="I agree to the Terms of use and Privacy policy">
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
      <ErrorLine text={error} />
      <View style={{ flex: 1 }} />
      <View style={{ gap: space.sm }}>
        <Button label="Continue with phone" icon="cellphone-message" disabled={!!busy} onPress={() => agreed() && onPhone()} />
        <Button label="Continue with email" icon="email-outline" kind="secondary" disabled={!!busy} onPress={() => agreed() && onEmail()} />
        {social.map((p) => (
          <Button
            key={p}
            label={busy === p ? `Signing in with ${PROVIDER_NAME[p]}…` : `Continue with ${PROVIDER_NAME[p]}`}
            icon={busy === p ? undefined : p}
            kind="secondary"
            disabled={!!busy}
            onPress={() => withProvider(p)}
          />
        ))}
        {!backendEnabled ? (
          <Txt v="caption" style={{ textAlign: 'center' }}>
            Demo build: nothing is sent. Every way in works with any details.
          </Txt>
        ) : null}
      </View>
    </ScrollView>
  );
}

function PhoneStep({ digits, setDigits, onSent }: { digits: string; setDigits: (d: string) => void; onSent: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const ok = validPhone(digits);

  const send = () => {
    if (!ok) {
      setError('Enter an 11-digit Bangladesh mobile number, like 017 1234 5678.');
      return;
    }
    setError(null);
    setSending(true);
    sendCode(digits)
      .then(() => {
        setSending(false);
        tap('success');
        onSent();
      })
      .catch((e) => {
        setSending(false);
        setError(problem(e));
      });
  };

  return (
    <View style={{ flex: 1, gap: space.xl }}>
      <Float depth={1.2} rotate={-10} style={{ alignSelf: 'flex-start' }}>
        <Art kind="pin" size={72} tone="volt" />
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
      <ErrorLine text={error} />
      <View style={{ flex: 1 }} />
      <Button label={sending ? 'Sending code…' : 'Send code'} icon={sending ? undefined : 'message-processing-outline'} disabled={sending || !ok} onPress={send} />
    </View>
  );
}

function CodeStep({ digits, onChange }: { digits: string; onChange: () => void }) {
  const [code, setCode] = useState('');
  const [state, setState] = useState<OtpState>('idle');
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const verify = (c: string) => {
    setState('busy');
    setError(null);
    // On success the app moves on by itself once your account has loaded.
    verifyCode(digits, c)
      .then(() => {
        setState('ok');
        tap('success');
      })
      .catch((e) => {
        setState('error');
        tap('heavy');
        setError(problem(e));
      });
  };

  const resend = () => {
    setCode('');
    setState('idle');
    setNonce((n) => n + 1);
    sendCode(digits)
      .then(() => useLineUp.getState().showToast('New code sent'))
      .catch((e) => setError(problem(e)));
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
        <ErrorLine text={error} center />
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

type EmailMode = 'signin' | 'signup';

/** Email and password: sign in, or make an account (which may ask you to confirm your email first). */
function EmailStep({
  email,
  setEmail,
  password,
  setPassword,
  onConfirm,
}: {
  email: string;
  setEmail: (e: string) => void;
  password: string;
  setPassword: (p: string) => void;
  onConfirm: () => void;
}) {
  const [mode, setMode] = useState<EmailMode>('signin');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const ok = validEmail(email) && password.length >= (mode === 'signup' ? 8 : 1);

  const submit = () => {
    if (!validEmail(email)) return setError('Enter a valid email address, like you@example.com.');
    if (mode === 'signup' && password.length < 8) return setError('Use at least 8 characters for your password.');
    if (!password) return setError('Enter your password.');
    setError(null);
    setBusy(true);
    const go = mode === 'signin' ? emailSignIn(email, password).then(() => 'signedIn' as const) : emailSignUp(email, password);
    go.then((r) => {
      setBusy(false);
      tap('success');
      if (r === 'confirm') onConfirm();
      // Signed in: the app moves on by itself once your account has loaded.
      else setDone(true);
    }).catch((e) => {
      setBusy(false);
      tap('heavy');
      setError(problem(e));
    });
  };

  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1, gap: space.xl }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Float depth={1.2} rotate={-8} style={{ alignSelf: 'flex-start' }}>
        <Art kind="card" size={72} tone="volt" />
      </Float>
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          {mode === 'signin' ? 'Sign in with email' : 'Make an account'}
        </Txt>
        <Txt v="dim">{mode === 'signin' ? 'Use the email and password you signed up with.' : 'Pick a password with at least 8 characters.'}</Txt>
      </View>
      <Segmented<EmailMode>
        options={[
          { value: 'signin', label: 'I have an account' },
          { value: 'signup', label: 'I’m new' },
        ]}
        value={mode}
        onChange={(m) => {
          setMode(m);
          setError(null);
        }}
      />
      <View style={{ gap: space.md }}>
        <Field
          label="Email"
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            setError(null);
          }}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          inputMode="email"
          autoFocus
        />
        <Field
          label="Password"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            setError(null);
          }}
          placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          textContentType={mode === 'signup' ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={submit}
        />
      </View>
      {error ? (
        <ErrorLine text={error} />
      ) : done ? (
        <Animated.View entering={FadeIn}>
          <Txt v="label" tint={color.go}>
            Signed in. Setting things up…
          </Txt>
        </Animated.View>
      ) : null}
      <View style={{ flex: 1 }} />
      <Button
        label={busy ? (mode === 'signin' ? 'Signing in…' : 'Making your account…') : mode === 'signin' ? 'Sign in' : 'Make my account'}
        icon={busy ? undefined : 'arrow-right'}
        disabled={busy || done || !ok}
        onPress={submit}
      />
      {!backendEnabled ? (
        <Txt v="caption" style={{ textAlign: 'center' }}>
          Demo build: no email is sent, any address and password work.
        </Txt>
      ) : null}
    </ScrollView>
  );
}

/** A new email account waiting on its confirmation link. */
function CheckStep({ email, password, onChange }: { email: string; password: string; onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const confirmed = () => {
    setError(null);
    setBusy(true);
    emailSignIn(email, password)
      .then(() => tap('success'))
      .catch((e) => {
        setBusy(false);
        setError(problem(e));
      });
  };

  return (
    <View style={{ flex: 1, gap: space.xl }}>
      <Float depth={1.2} rotate={8} style={{ alignSelf: 'flex-start' }}>
        <Art kind="chat" size={76} tone="teal" />
      </Float>
      <View style={{ gap: space.sm }}>
        <Txt v="largeTitle" accessibilityRole="header">
          Check your email
        </Txt>
        <Txt v="dim">
          We sent a link to <Txt v="body" style={{ fontFamily: font.bodySemi }}>{email.trim()}</Txt>. Open it to confirm your address, then come back here.{' '}
          <Txt v="dim" tint={color.accent} accessibilityRole="link" onPress={onChange} style={styles.link}>
            Change email
          </Txt>
        </Txt>
      </View>
      <ErrorLine text={error} />
      <View style={{ flex: 1 }} />
      <Txt v="caption" style={{ textAlign: 'center' }}>
        No email after a few minutes? Check spam, or sign in with your phone number instead.
      </Txt>
      <Button label={busy ? 'Signing in…' : 'I’ve confirmed it, sign me in'} icon={busy ? undefined : 'check'} disabled={busy} onPress={confirmed} />
    </View>
  );
}

/**
 * Signing in: a look at what LineUp is, how you'd like in, then your number
 * and code, your email, or a Google or Apple sheet. One thing per screen,
 * each sliding in from the last.
 */
export default function Welcome() {
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('intro');
  const [dir, setDir] = useState<1 | -1>(1);
  const [digits, setDigits] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const go = (s: Step, d: 1 | -1 = 1) => {
    setDir(d);
    setStep(s);
  };
  const m = motionFor(dir);
  const back = BACK[step];

  let content;
  switch (step) {
    case 'intro':
      content = <Intro onStart={() => go('method')} />;
      break;
    case 'method':
      content = <MethodStep onPhone={() => go('phone')} onEmail={() => go('email')} />;
      break;
    case 'phone':
      content = <PhoneStep digits={digits} setDigits={setDigits} onSent={() => go('code')} />;
      break;
    case 'code':
      content = <CodeStep digits={digits} onChange={() => go('phone', -1)} />;
      break;
    case 'email':
      content = <EmailStep email={email} setEmail={setEmail} password={password} setPassword={setPassword} onConfirm={() => go('check')} />;
      break;
    case 'check':
      content = <CheckStep email={email} password={password} onChange={() => go('email', -1)} />;
      break;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Backdrop intensity={1.25} />
      <View style={[styles.wrap, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.top}>
          {!back ? (
            <View style={styles.brand}>
              <Wordmark size={28} />
            </View>
          ) : (
            <>
              <View style={{ marginLeft: -space.sm }}>
                <IconButton icon="arrow-left" label="Back" onPress={() => go(back, -1)} />
              </View>
              <View style={{ flex: 1 }}>
                <StepBar step={PLACE[step] ?? 0} steps={3} />
              </View>
            </>
          )}
        </View>
        <Animated.View key={step} entering={m.entering} exiting={m.exiting} style={{ flex: 1 }}>
          {content}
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
    hero: { fontFamily: font.bodyBold, fontSize: 38, lineHeight: 42, letterSpacing: -1, color: color.ink },
    link: { textDecorationLine: 'underline' },
  }),
);
