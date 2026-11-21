/**
 * Inviting friends needs Facebook connected (the phone number and email are
 * already confirmed at sign-up). This is where Facebook is asked for your
 * friends who play, once Meta approves it. A phone step shows only for an
 * account that somehow has none. What the server does with all of it (one
 * person, one account) stays on the server.
 */
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { confirmPhoneCode, connectFacebookFriends, sendPhoneCode, signupNeeds } from '@/auth/social';
import { verifyIdentity } from '@/booking/actions';
import { useBook } from '@/booking/useBook';
import { features } from '@/config/features';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space } from '@/theme/tokens';

import { frosted } from './glass';
import { OtpBoxes, PhoneField, prettyPhone, ResendTimer, validPhone, type OtpState } from './otp';
import { Button, Icon, Sheet, StepBar, tap, Txt, type IconName } from './ui';

type Step = 'facebook' | 'phone' | 'code' | 'done';

const e164 = (digits: string) => `+880${digits}`;

function Done({ onDone }: { onDone: () => void }) {
  return (
    <Animated.View entering={FadeIn} style={{ alignItems: 'center', gap: space.md }}>
      <View style={styles.tick}>
        <Icon name="check" size={30} tint={color.onAccent} />
      </View>
      <Txt v="title" style={{ textAlign: 'center' }}>
        You’re verified
      </Txt>
      <Txt v="dim" style={{ textAlign: 'center' }}>
        {features.facebookFriends
          ? 'Invite friends from the link, Messenger or WhatsApp. Friends on LineUp show up to add in one tap.'
          : 'Invite friends from the link, on Messenger, WhatsApp or Instagram.'}
      </Txt>
      <Button label="Invite friends" icon="account-multiple-plus" style={{ alignSelf: 'stretch' }} onPress={onDone} />
    </Animated.View>
  );
}

export function VerifySheet({ open, onClose, onVerified }: { open: boolean; onClose: () => void; onVerified?: () => void }) {
  const facebook = useBook((s) => s.facebook);
  const markFacebook = useBook((s) => s.connectFacebook);
  const [step, setStep] = useState<Step | null>(null);
  const current: Step = step ?? (facebook ? 'phone' : 'facebook');
  const [digits, setDigits] = useState('');
  const [code, setCode] = useState('');
  const [otp, setOtp] = useState<OtpState>('idle');
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setStep(null);
    setCode('');
    setError(null);
    onClose();
  };

  const connect = async () => {
    setBusy(true);
    setError(null);
    const r = await connectFacebookFriends();
    if (r.error) {
      setBusy(false);
      return setError(r.error);
    }
    markFacebook();
    tap('success');
    // The number was confirmed at sign-up, so that's usually everything.
    const session = useLineUp.getState().session;
    const needs = await signupNeeds({ phone: session?.phone || 'demo', email: session?.email }).catch(() => ({ phone: true, email: false }));
    if (needs.phone) {
      setBusy(false);
      return setStep('phone');
    }
    await finishVerify();
    setBusy(false);
  };

  const finishVerify = async () => {
    const v = await verifyIdentity();
    if ('error' in v) {
      setError(v.error);
      return false;
    }
    // Inside an InviteGate the sheet goes as the invite buttons appear, so say it here too.
    useLineUp.getState().showToast('Facebook connected. Invite away');
    setStep('done');
    return true;
  };

  const send = async () => {
    if (!validPhone(digits)) return setError('Enter an 11-digit Bangladesh mobile number, like 017 1234 5678.');
    setBusy(true);
    setError(null);
    const r = await sendPhoneCode(e164(digits));
    setBusy(false);
    if (r.error) return setError(r.error);
    setStep('code');
  };

  const confirm = async (c: string) => {
    setOtp('busy');
    setError(null);
    const r = await confirmPhoneCode(e164(digits), c);
    if (r.error) {
      setOtp('error');
      tap('heavy');
      return setError(r.error);
    }
    if (!(await finishVerify())) return setOtp('error');
    setOtp('ok');
    tap('success');
  };

  const twoSteps = current === 'phone' || current === 'code';
  return (
    <Sheet open={open} title={current === 'done' ? 'All set' : 'Connect Facebook to invite'} onClose={close}>
      <View style={{ padding: space.lg, gap: space.lg }}>
        {twoSteps ? <StepBar step={1} steps={2} /> : null}
        {current === 'facebook' ? (
          <>
            <View style={{ gap: space.xs }}>
              <Txt v="headline">Connect your Facebook</Txt>
              <Txt v="dim">
                {features.facebookFriends
                  ? 'So friends know the invite is really from you, and friends who play on LineUp show up straight away. We never post for you.'
                  : 'So friends know the invite is really from you. We never post for you, and friends only see your username.'}
              </Txt>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Continue with Facebook"
              disabled={busy}
              onPress={connect}
              style={({ pressed }) => [styles.fb, pressed && { transform: [{ scale: 0.98 }] }]}>
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Icon name="facebook" size={22} tint="#FFFFFF" />}
              <Txt style={styles.fbText}>Continue with Facebook</Txt>
            </Pressable>
          </>
        ) : current === 'phone' ? (
          <>
            <View style={{ gap: space.xs }}>
              <Txt v="headline">Confirm your number</Txt>
              <Txt v="dim">We text you a 6-digit code. Friends never see your number.</Txt>
            </View>
            <PhoneField
              value={digits}
              onChange={(d) => {
                setDigits(d);
                setError(null);
              }}
              onSubmit={send}
              error={!!error}
              autoFocus
            />
            <Button label={busy ? 'Sending…' : 'Send code'} icon="message-processing-outline" disabled={busy || !validPhone(digits)} onPress={send} />
          </>
        ) : current === 'code' ? (
          <>
            <View style={{ gap: space.xs }}>
              <Txt v="headline">Enter the code</Txt>
              <Txt v="dim">
                Sent to {prettyPhone(digits)}.{' '}
                <Txt v="dim" tint={color.accent} accessibilityRole="link" onPress={() => setStep('phone')} style={{ textDecorationLine: 'underline' }}>
                  Change number
                </Txt>
              </Txt>
            </View>
            <OtpBoxes
              value={code}
              state={otp}
              onChange={(c) => {
                setCode(c);
                if (otp === 'error') setOtp('idle');
                if (c.length === 6) void confirm(c);
              }}
            />
            <ResendTimer
              nonce={nonce}
              onResend={() => {
                setCode('');
                setNonce((n) => n + 1);
                void sendPhoneCode(e164(digits));
              }}
            />
          </>
        ) : (
          <Done
            onDone={() => {
              close();
              onVerified?.();
            }}
          />
        )}
        {error ? (
          <Txt v="label" tint={color.live} accessibilityRole="alert">
            {error}
          </Txt>
        ) : null}
      </View>
    </Sheet>
  );
}

const PERKS: { icon: IconName; text: string }[] = [
  features.facebookFriends
    ? { icon: 'facebook', text: 'Friends who play on LineUp show up to add in one tap' }
    : { icon: 'facebook', text: 'Friends see the invite is really from you' },
  { icon: 'shield-check', text: 'We never post for you' },
];

/**
 * Shows its children (invite links, share buttons, friend pickers) once
 * you're verified. Until then, a card that opens the two-step sheet.
 */
export function InviteGate({ children, compact }: { children: ReactNode; compact?: boolean }) {
  const verified = useBook((s) => s.verified);
  const [open, setOpen] = useState(false);
  if (verified) return <>{children}</>;
  return (
    <View style={compact ? styles.gateFlat : [styles.gate, frosted()]}>
      <View style={styles.row}>
        <View style={styles.gateIcon}>
          <Icon name="shield-check" tint={color.onAccent} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="headline">Connect Facebook to invite friends</Txt>
          <Txt v="label">Once, in a tap. Every game on LineUp is real players.</Txt>
        </View>
      </View>
      {!compact
        ? PERKS.map((p) => (
            <View key={p.text} style={styles.row}>
              <Icon name={p.icon} size={18} tint={color.accent} />
              <Txt v="label" tint={color.ink} style={{ flex: 1 }}>
                {p.text}
              </Txt>
            </View>
          ))
        : null}
      <Button icon="facebook" label="Connect Facebook" onPress={() => setOpen(true)} />
      <VerifySheet open={open} onClose={() => setOpen(false)} />
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    fb: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 56, borderRadius: radius.pill, backgroundColor: '#1877F2' },
    fbText: { fontFamily: font.bodySemi, fontSize: 17, color: '#FFFFFF' },
    gateFlat: { gap: space.md },
    gate: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    gateIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  }),
);
