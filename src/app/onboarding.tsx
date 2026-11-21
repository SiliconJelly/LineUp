import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Animated, { FadeInLeft, FadeInRight, FadeOutLeft, FadeOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backendEnabled } from '@/backend/client';
import { refereeInvite, type RefereeInvite } from '@/backend/sync';
import { claimUsername, confirmEmailCode, confirmPhoneCode, sendEmailCode, sendPhoneCode, signupNeeds, usernameFree, validEmail, type SignupNeeds } from '@/auth/social';
import { suggestUsername, usernameProblem, WELCOME_CREDIT } from '@/booking/rules';
import { useBook } from '@/booking/useBook';
import { Art } from '@/components/art';
import { Backdrop, Float } from '@/components/backdrop';
import { HeroCluster } from '@/components/hero';
import { OtpBoxes, PhoneField, prettyPhone, ResendTimer, validPhone, type OtpState } from '@/components/otp';
import { Tile } from '@/components/tile';
import { Button, Card, Checkbox, Chip, Field, Icon, IconButton, StepBar, taka, tap, Txt } from '@/components/ui';
import { features } from '@/config/features';
import { areaCoords, NEARBY_KM, nearestArea, turfsNear } from '@/data/nearby';
import type { Format, PayoutMethod } from '@/data/types';
import { locateMe } from '@/hooks/useHere';
import { ME_ID, useLineUp, type KycInput, type NewTurf } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, KITS, radius, space, spring } from '@/theme/tokens';

const AREAS = ['Dhanmondi', 'Gulshan', 'Banani', 'Mirpur', 'Uttara', 'Mohammadpur', 'Bashundhara'];
const FORMATS: Format[] = ['5-a-side', '6-a-side', '7-a-side'];
const PAYOUTS: { value: PayoutMethod; tone: 'berry' | 'ember' | 'violet' | 'ocean'; caption: string }[] = [
  { value: 'bKash', tone: 'berry', caption: 'Mobile wallet' },
  { value: 'Nagad', tone: 'ember', caption: 'Mobile wallet' },
  { value: 'Rocket', tone: 'violet', caption: 'Mobile wallet' },
  { value: 'Bank', tone: 'ocean', caption: 'Bank account' },
];

type Step = 'email' | 'role' | 'name' | 'phone' | 'username' | 'nearby' | 'turf' | 'newTurf' | 'verify' | 'payout' | 'review' | 'referee';
type Docs = KycInput['docs'];

const phoneKey = (p: string) => p.replace(/\D/g, '').slice(-10);

/** One screen of the flow: a title, a line under it, the content and one button. */
function Stage({ art, title, body, children, footer }: { art?: ReactNode; title: string; body?: string; children?: ReactNode; footer?: ReactNode }) {
  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ gap: space.xl, paddingBottom: space.xl }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {art}
        <View style={{ gap: space.sm }}>
          <Txt v="largeTitle" accessibilityRole="header">
            {title}
          </Txt>
          {body ? <Txt v="dim">{body}</Txt> : null}
        </View>
        {children}
      </ScrollView>
      {footer ? <View style={{ gap: space.sm, paddingTop: space.sm }}>{footer}</View> : null}
    </View>
  );
}

/** A photo slot for verification: tap to take the picture, tap again to retake. */
function DocSlot({ label, uri, onPick, optional }: { label: string; uri?: string; onPick: (uri: string) => void; optional?: boolean }) {
  const pick = async () => {
    tap();
    try {
      let res: ImagePicker.ImagePickerResult;
      if (Platform.OS === 'web') res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.6 });
      else {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        res = perm.granted ? await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 0.6 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.6 });
      }
      if (!res.canceled && res.assets?.[0]) onPick(res.assets[0].uri);
    } catch {
      useLineUp.getState().showToast('Couldn’t open the camera. Try choosing a photo instead');
    }
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}${uri ? ', added. Tap to retake' : optional ? ', optional' : ''}`} onPress={pick} style={({ pressed }) => [styles.doc, uri && { borderStyle: 'solid', borderColor: color.go }, pressed && { transform: [{ scale: 0.97 }] }]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
      <View style={[styles.docBadge, uri && { backgroundColor: color.go }]}>
        <Icon name={uri ? 'check-bold' : 'camera-plus-outline'} size={18} tint={uri ? '#FFFFFF' : color.accent} />
      </View>
      <View style={[styles.docLabel, uri && { backgroundColor: 'rgba(0,0,0,0.55)' }]}>
        <Txt v="label" tint={uri ? '#FFFFFF' : color.ink} numberOfLines={1}>
          {label}
        </Txt>
        {optional && !uri ? <Txt v="caption">Optional</Txt> : null}
      </View>
    </Pressable>
  );
}

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <View style={styles.stepper}>
      <IconButton icon="minus" label={`Lower ${label}`} filled onPress={() => onChange(Math.max(500, value - 100))} />
      <Txt accessibilityLiveRegion="polite" style={styles.stepValue}>
        {taka(value)}
      </Txt>
      <IconButton icon="plus" label={`Raise ${label}`} filled onPress={() => onChange(Math.min(20000, value + 100))} />
    </View>
  );
}

/**
 * The player's last step: one permission, then the turfs. Allow location and
 * every turf within 30 km is listed, nearest first. Say no, or be out of
 * town, and you pick an area instead. Nothing else is asked.
 */
function Nearby({ name, onDone }: { name: string; onDone: (area: string) => void }) {
  const turfs = useLineUp((s) => s.turfs);
  const gps = useLineUp((s) => s.here);
  const [state, setState] = useState<'ask' | 'asking' | 'found' | 'manual'>('ask');
  const [why, setWhy] = useState<'denied' | 'away' | 'error' | 'skip'>('skip');
  const [picked, setPicked] = useState('Dhanmondi');
  const found = state === 'found' && !!gps;
  const area = found ? nearestArea(gps.coords) : picked;
  const near = turfsNear(turfs, found ? gps.coords : areaCoords(picked));

  const ask = async () => {
    tap();
    setState('asking');
    const res = await locateMe();
    if (res === 'ok') return setState('found');
    setWhy(res);
    setState('manual');
  };

  if (state === 'ask' || state === 'asking') {
    return (
      <Stage
        art={
          <Float depth={1.2} rotate={-8} style={{ alignSelf: 'flex-start' }}>
            <Art kind="pin" size={96} tone="volt" />
          </Float>
        }
        title={`Turfs near you, ${name.split(' ')[0]}`}
        body={`Allow location and LineUp lists every turf and open game within ${NEARBY_KM} km. It’s only used while the app is open.`}
        footer={
          <>
            <Button label={state === 'asking' ? 'Finding you…' : 'Use my location'} icon="crosshairs-gps" disabled={state === 'asking'} onPress={ask} />
            <Button
              kind="ghost"
              label="Pick my area instead"
              onPress={() => {
                setWhy('skip');
                setState('manual');
              }}
            />
          </>
        }>
        <Card style={{ gap: space.md }}>
          {[
            { icon: 'map-marker-radius-outline' as const, text: `Turfs and games within ${NEARBY_KM} km, nearest first` },
            { icon: 'map-marker-check-outline' as const, text: 'Check in by walking up to the turf' },
            { icon: 'lock-outline' as const, text: 'Other players never see where you are' },
          ].map((p) => (
            <View key={p.text} style={styles.perk}>
              <View style={styles.perkIcon}>
                <Icon name={p.icon} size={18} tint={color.accent} />
              </View>
              <Txt v="body" style={{ flex: 1 }}>
                {p.text}
              </Txt>
            </View>
          ))}
        </Card>
      </Stage>
    );
  }

  const reason =
    why === 'denied'
      ? 'Location is off, so pick the area you play in. You can turn it on later in Settings.'
      : why === 'away'
        ? 'LineUp is in Dhaka for now. Pick the area you’ll play in.'
        : why === 'error'
          ? 'We couldn’t find you just now. Pick the area you play in.'
          : 'Pick the area you play in. Turfs are listed from the middle of it.';
  return (
    <Stage
      title={near.length ? `${near.length} ${near.length === 1 ? 'turf' : 'turfs'} within ${NEARBY_KM} km` : `No turfs within ${NEARBY_KM} km yet`}
      body={found ? `You’re near ${area}. Nearest first.` : reason}
      footer={<Button label="Start playing" icon="soccer" onPress={() => onDone(area)} />}>
      {!found ? (
        <View style={styles.wrapRow} accessibilityRole="radiogroup" accessibilityLabel="Your area">
          {AREAS.map((a) => (
            <Chip key={a} label={a} active={picked === a} onPress={() => setPicked(a)} />
          ))}
        </View>
      ) : null}
      <View style={{ gap: space.sm }}>
        {near.slice(0, 4).map(({ turf, m }, i) => (
          <Animated.View key={turf.id} entering={FadeInRight.delay(i * 50).springify().damping(spring.step.damping).stiffness(spring.step.stiffness)}>
            <View style={styles.turfRow} accessible accessibilityLabel={`${turf.name}, ${turf.area}, ${(m / 1000).toFixed(1)} kilometres away, ${taka(turf.pricePerHour)} an hour`}>
              <View style={styles.turfIcon}>
                <Icon name={turf.rooftop ? 'office-building-outline' : 'soccer-field'} size={22} tint={color.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline" numberOfLines={1}>
                  {turf.name}
                </Txt>
                <Txt v="caption">
                  {turf.area}, {(m / 1000).toFixed(1)} km away
                </Txt>
              </View>
              <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
                {taka(turf.pricePerHour)}
              </Txt>
            </View>
          </Animated.View>
        ))}
        {near.length > 4 ? <Txt v="caption">And {near.length - 4} more on the Play tab.</Txt> : null}
      </View>
    </Stage>
  );
}

/**
 * Setting up after the code: who you are and what you'll do. Players give
 * a name and their location, and they're in. Owners name their turf, show their ID and say
 * where to be paid, then wait a day at most. Referees don't sign up at all:
 * the turf adds their number, and signing in with it is enough.
 */
/**
 * Your username is your whole profile name: no real name, email or phone.
 * Checked as you type. A friend's username here makes you friends and counts
 * towards their bonus.
 */
function UsernameStep({ onDone }: { onDone: (handle: string) => void }) {
  const me = useLineUp((s) => s.players[ME_ID]);
  const referred = useBook((s) => s.referredBy);
  const claimLocal = useBook((s) => s.claimUsername);
  const [handle, setHandle] = useState(() => (me?.handle && !usernameProblem(me.handle) ? me.handle : suggestUsername(me?.name ?? '')));
  const [ref, setRef] = useState(referred ?? '');
  const [check, setCheck] = useState<{ h: string; free: boolean | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shape = usernameProblem(handle);
  const state: 'idle' | 'checking' | 'free' | 'taken' = shape ? 'idle' : check?.h !== handle ? 'checking' : check.free == null ? 'idle' : check.free ? 'free' : 'taken';

  useEffect(() => {
    if (shape) return;
    const t = setTimeout(() => {
      usernameFree(handle)
        .then((free) => setCheck({ h: handle, free }))
        .catch(() => setCheck({ h: handle, free: null }));
    }, 350);
    return () => clearTimeout(t);
  }, [handle, shape]);

  const submit = async () => {
    if (shape) return setError(shape);
    if (state === 'taken') return setError(`@${handle} is taken. Try another.`);
    setBusy(true);
    setError(null);
    try {
      const h = await claimUsername(handle, ref.trim() || null);
      claimLocal(h, ref.trim() || null);
      tap('success');
      onDone(h);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save that username.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stage
      art={
        <Float depth={1} rotate={10} style={{ alignSelf: 'flex-start' }}>
          <Art kind="shirt" size={84} tone="volt" />
        </Float>
      }
      title="Pick a username"
      body="It’s your name on LineUp: on your card, the scoreboard and invites. Friends find you by it."
      footer={<Button label={busy ? 'Saving…' : 'Continue'} icon="arrow-right" disabled={busy || !!shape || state === 'taken' || state === 'checking'} onPress={submit} />}>
      <View style={[styles.bigInput, styles.handleRow, (error || state === 'taken') && { borderColor: color.live }]}>
        <Txt style={styles.at}>@</Txt>
        <TextInput
          value={handle}
          onChangeText={(t) => {
            setHandle(t.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20));
            setError(null);
          }}
          placeholder="rafi.10"
          placeholderTextColor={color.inkFaint}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          textContentType="username"
          accessibilityLabel="Username"
          onSubmitEditing={submit}
          style={styles.handleInput}
        />
        {state === 'checking' ? <Icon name="timer-sand" size={20} tint={color.inkFaint} /> : state === 'free' ? <Icon name="check-circle" size={22} tint={color.go} /> : state === 'taken' ? <Icon name="close-circle" size={22} tint={color.live} /> : null}
      </View>
      <Txt v="label" tint={error || state === 'taken' ? color.live : state === 'free' ? color.go : undefined} accessibilityLiveRegion="polite">
        {error ?? (state === 'taken' ? `@${handle} is taken.` : state === 'free' ? `@${handle} is yours.` : shape ?? '3 to 20 letters, numbers, dots or underscores.')}
      </Txt>
      <Field
        label="Invited by a friend? (optional)"
        value={ref}
        onChangeText={(t) => setRef(t.toLowerCase().replace(/[^a-z0-9_.]/g, ''))}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Their username"
        helper={`You both become friends. You get ৳${WELCOME_CREDIT} off your first game either way.`}
      />
    </Stage>
  );
}

/**
 * Every account confirms a mobile number by SMS: Google, Facebook and Apple
 * don't give us one. It keeps one person to one account, and for owners the
 * turf's listed number gets them approved straight away.
 */
function PhoneStep({ onDone }: { onDone: (e164: string) => void }) {
  const [digits, setDigits] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [otp, setOtp] = useState<OtpState>('idle');
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const e164 = `+880${digits}`;

  const send = async () => {
    if (!validPhone(digits)) return setError('Enter an 11-digit Bangladesh mobile number, like 017 1234 5678.');
    setBusy(true);
    setError(null);
    const r = await sendPhoneCode(e164);
    setBusy(false);
    if (r.error) return setError(r.error);
    setSent(true);
  };

  const confirm = async (c: string) => {
    setOtp('busy');
    setError(null);
    const r = await confirmPhoneCode(e164, c);
    if (r.error) {
      setOtp('error');
      tap('heavy');
      return setError(r.error);
    }
    setOtp('ok');
    tap('success');
    onDone(e164);
  };

  return (
    <Stage
      art={
        <Float depth={1} rotate={-8} style={{ alignSelf: 'flex-start' }}>
          <Art kind="shield" size={84} tone="teal" />
        </Float>
      }
      title={sent ? 'Enter the code' : 'Your mobile number'}
      body={
        sent
          ? `Sent to ${prettyPhone(digits)}.`
          : 'Every LineUp account has one. We text you a code, and other players never see it. Running a turf? Use the number listed for it and you’re approved straight away.'
      }
      footer={sent ? <Button kind="ghost" label="Change number" onPress={() => { setSent(false); setCode(''); setOtp('idle'); setError(null); }} /> : <Button label={busy ? 'Sending…' : 'Send code'} icon="message-processing-outline" disabled={busy || !validPhone(digits)} onPress={send} />}>
      {sent ? (
        <>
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
              void sendPhoneCode(e164);
            }}
          />
        </>
      ) : (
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
      )}
      {error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
    </Stage>
  );
}

/** An email, when the sign-in didn't bring one (a Facebook account made with a phone number). */
function EmailStep({ onDone }: { onDone: (email: string) => void }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [otp, setOtp] = useState<OtpState>('idle');
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (!validEmail(email)) return setError('Enter an email like name@gmail.com.');
    setBusy(true);
    setError(null);
    const r = await sendEmailCode(email);
    setBusy(false);
    if (r.error) return setError(r.error);
    setSent(true);
  };

  const confirm = async (c: string) => {
    setOtp('busy');
    setError(null);
    const r = await confirmEmailCode(email, c);
    if (r.error) {
      setOtp('error');
      tap('heavy');
      return setError(r.error);
    }
    setOtp('ok');
    tap('success');
    onDone(email.trim().toLowerCase());
  };

  return (
    <Stage
      art={
        <Float depth={1} rotate={8} style={{ alignSelf: 'flex-start' }}>
          <Art kind="pin" size={84} tone="teal" />
        </Float>
      }
      title={sent ? 'Check your email' : 'Your email'}
      body={sent ? `We sent a 6-digit code to ${email.trim().toLowerCase()}.` : 'Your sign-in didn’t share one. Receipts and refunds go here. We never show it to anyone.'}
      footer={
        sent ? (
          <Button kind="ghost" label="Change email" onPress={() => { setSent(false); setCode(''); setOtp('idle'); setError(null); }} />
        ) : (
          <Button label={busy ? 'Sending…' : 'Send code'} icon="email-outline" disabled={busy || !validEmail(email)} onPress={send} />
        )
      }>
      {sent ? (
        <>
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
              void sendEmailCode(email);
            }}
          />
        </>
      ) : (
        <TextInput
          value={email}
          onChangeText={(t) => {
            setEmail(t.trim());
            setError(null);
          }}
          placeholder="name@gmail.com"
          placeholderTextColor={color.inkFaint}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          keyboardType="email-address"
          textContentType="emailAddress"
          accessibilityLabel="Email"
          onSubmitEditing={send}
          style={[styles.bigInput, error ? { borderColor: color.live } : null]}
        />
      )}
      {error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
    </Stage>
  );
}

export default function Onboarding() {
  const insets = useSafeAreaInsets();
  const finish = useLineUp((s) => s.finishOnboarding);
  const signOut = useLineUp((s) => s.signOut);
  const turfs = useLineUp((s) => s.turfs);
  const referees = useLineUp((s) => s.referees);
  const phone = useLineUp((s) => s.session?.phone ?? '');
  const base = useLineUp((s) => s.players[ME_ID]);

  // Did a turf already add this number as a referee?
  const local = Object.values(referees).find((r) => phoneKey(r.phone) === phoneKey(phone));
  const localInvite: RefereeInvite | null = local ? { id: local.id, name: local.name, turfs: local.turfIds.map((id) => turfs[id]?.name ?? id) } : null;
  const [remoteInvite, setRemoteInvite] = useState<RefereeInvite | null | undefined>(backendEnabled ? undefined : null);
  useEffect(() => {
    if (!backendEnabled) return;
    refereeInvite()
      .then(setRemoteInvite)
      .catch(() => setRemoteInvite(null));
  }, []);
  // Referees signing in to their own view comes in version 2; until then everyone here plays or runs a turf.
  const invite = features.referees ? (backendEnabled ? remoteInvite : localInvite) : null;

  // Every account confirms a mobile number, and an email if the sign-in didn't bring one. First, before anything else.
  const email = useLineUp((s) => s.session?.email);
  const [needs, setNeeds] = useState<SignupNeeds | null>(null);
  useEffect(() => {
    signupNeeds({ phone, email })
      .then(setNeeds)
      .catch(() => setNeeds({ phone: true, email: true }));
    // Only on arriving: the steps below mark each one done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [step, setStep] = useState<Step | null>(null);
  const [dir, setDir] = useState<1 | -1>(1);
  const [history, setHistory] = useState<Step[]>([]);
  const afterContact: Step = invite ? 'referee' : 'role';
  const current: Step = step ?? (needs?.email ? 'email' : needs?.phone ? 'phone' : afterContact);

  const [role, setRole] = useState<'player' | 'owner'>('player');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Player
  // Owner
  const [query, setQuery] = useState('');
  const [turfId, setTurfId] = useState<string | null>(null);
  const [nt, setNt] = useState<NewTurf>({ name: '', area: 'Dhanmondi', address: '', pricePerHour: 3000, formats: ['5-a-side'], rooftop: false, coords: areaCoords('Dhanmondi') });
  const [exact, setExact] = useState(false);
  const [nid, setNid] = useState('');
  const [docs, setDocs] = useState<Docs>({});
  const [payout, setPayout] = useState<PayoutMethod>('bKash');
  const [account, setAccount] = useState(phone.replace(/\D/g, '').slice(-10) ? `0${phone.replace(/\D/g, '').slice(-10)}` : '');
  const [accountName, setAccountName] = useState('');

  const go = (to: Step) => {
    setError(null);
    setDir(1);
    setHistory((h) => [...h, current]);
    setStep(to);
  };
  const back = () => {
    setError(null);
    setDir(-1);
    const prev = history.at(-1);
    setHistory((h) => h.slice(0, -1));
    if (prev) setStep(prev);
  };

  const contact: Step[] = [...(needs?.email ? (['email'] as const) : []), ...(needs?.phone ? (['phone'] as const) : [])];
  const ownerFlow: Step[] = [...contact, 'role', 'name', 'turf', 'verify', 'payout', 'review'];
  const playerFlow: Step[] = [...contact, 'role', 'username', 'nearby'];
  const flow = role === 'owner' ? ownerFlow : playerFlow;
  const at = Math.max(0, flow.indexOf(current === 'newTurf' ? 'turf' : current));

  const m = {
    entering: (dir > 0 ? FadeInRight : FadeInLeft).springify().damping(spring.step.damping).stiffness(spring.step.stiffness),
    exiting: (dir > 0 ? FadeOutLeft : FadeOutRight).duration(150),
  };

  const needName = () => {
    if (name.trim().length < 2) {
      setError(role === 'owner' ? 'Add your full name, as it is on your ID.' : 'Add your name so teammates know who you are.');
      return false;
    }
    return true;
  };

  const kycInput = (): KycInput => ({
    legalName: name.trim(),
    nidLast4: nid.slice(-4),
    docs,
    payout: { method: payout, account: account.trim(), name: accountName.trim() || name.trim() },
  });

  const listed = Object.values(turfs).filter((t) => !query.trim() || `${t.name} ${t.area}`.toLowerCase().includes(query.trim().toLowerCase()));
  const chosenTurf = turfId ? turfs[turfId] : null;

  let content: ReactNode;
  switch (current) {
    case 'referee':
      content = (
        <Stage
          art={
            <Float depth={1.2} rotate={-10} style={{ alignSelf: 'flex-start' }}>
              <Art kind="whistle" size={96} tone="coral" />
            </Float>
          }
          title="You’re on the referee list"
          body={`${invite?.turfs.slice(0, 2).join(' and ')}${(invite?.turfs.length ?? 0) > 2 ? ` and ${(invite?.turfs.length ?? 0) - 2} more` : ''} added this number. Matches they give you show up as soon as you’re in.`}
          footer={
            <>
              <Button
                label="Start refereeing"
                icon="whistle"
                onPress={() => {
                  const n = (name || invite?.name || '').trim();
                  if (n.length < 2) return setError('Add your name.');
                  if (!invite) return;
                  tap('success');
                  finish({ role: 'referee', name: n, refereeId: invite.id });
                }}
              />
              <Button kind="ghost" label="I’m here to play instead" onPress={() => go('role')} />
            </>
          }>
          <Field
            label="Your name"
            value={name || invite?.name || ''}
            onChangeText={(t) => {
              setName(t);
              setError(null);
            }}
            autoCapitalize="words"
            autoComplete="name"
            helper="Players see this on the scoreboard."
            error={error ?? undefined}
          />
          <Card style={{ gap: space.md }}>
            {[
              { icon: 'calendar-check-outline' as const, text: 'Tonight’s matches, sorted by kick-off' },
              { icon: 'gesture-tap-button' as const, text: 'Log goals, cards and subs with one tap' },
              { icon: 'cash-multiple' as const, text: 'See what you’ve earned this month' },
            ].map((r) => (
              <View key={r.text} style={styles.perk}>
                <View style={styles.perkIcon}>
                  <Icon name={r.icon} size={18} tint={color.accent} />
                </View>
                <Txt v="body" style={{ flex: 1 }}>
                  {r.text}
                </Txt>
              </View>
            ))}
          </Card>
        </Stage>
      );
      break;

    case 'role':
      content = (
        <Stage
          title="How will you use LineUp?"
          body="Pick one. You can sign out and switch any time."
          footer={<Button kind="ghost" label="Sign out" onPress={signOut} />}>
          <View style={{ gap: space.md }} accessibilityRole="radiogroup">
            <Tile
              tone="volt"
              art="ball"
              size="lg"
              role="radio"
              selected={role === 'player' && !!step}
              title="I play"
              caption="Book with friends, join a Kickoff, and a player card that grows"
              onPress={() => {
                setRole('player');
                go('username');
              }}
            />
            <Tile
              tone="teal"
              art="store"
              size="lg"
              role="radio"
              selected={role === 'owner' && !!step}
              title="I run a turf"
              caption={features.referees ? 'Bookings, earnings, payouts and your referees in one place' : 'Bookings, earnings and payouts in one place'}
              onPress={() => {
                setRole('owner');
                go('name');
              }}
            />
          </View>
          {features.referees ? (
            <View style={styles.note}>
              <Icon name="whistle-outline" size={20} tint={color.inkDim} />
              <Txt v="label" style={{ flex: 1 }}>
                Referee? Ask your turf to add this number. Sign in again and the referee view opens by itself.
              </Txt>
            </View>
          ) : null}
        </Stage>
      );
      break;

    case 'name':
      content = (
        <Stage
          art={
            <Float depth={1} rotate={role === 'owner' ? -8 : 10} style={{ alignSelf: 'flex-start' }}>
              <Art kind={role === 'owner' ? 'shield' : 'shirt'} size={84} tone={role === 'owner' ? 'teal' : 'volt'} />
            </Float>
          }
          title={role === 'owner' ? 'Your full name' : 'What should teammates call you?'}
          body={role === 'owner' ? 'As it is on your national ID. Players see your turf’s name, not yours.' : 'It goes on your player card and the scoreboard.'}
          footer={<Button label="Continue" icon="arrow-right" onPress={() => needName() && go(role === 'owner' ? 'turf' : 'nearby')} />}>
          <TextInput
            value={name}
            onChangeText={(t) => {
              setName(t);
              setError(null);
            }}
            placeholder={role === 'owner' ? 'Kamal Hossain' : 'Rafi Ahmed'}
            placeholderTextColor={color.inkFaint}
            autoFocus
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            accessibilityLabel="Your name"
            onSubmitEditing={() => needName() && go(role === 'owner' ? 'turf' : 'nearby')}
            style={[styles.bigInput, error ? { borderColor: color.live } : null]}
          />
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
        </Stage>
      );
      break;

    case 'email':
      content = (
        <EmailStep
          onDone={(e) => {
            const session = useLineUp.getState().session;
            if (session) useLineUp.setState({ session: { ...session, email: e } });
            go(needs?.phone ? 'phone' : afterContact);
          }}
        />
      );
      break;

    case 'phone':
      content = (
        <PhoneStep
          onDone={(e164) => {
            const session = useLineUp.getState().session;
            if (session) useLineUp.setState({ session: { ...session, phone: e164 } });
            if (!account) setAccount(`0${e164.slice(-10)}`);
            go(afterContact);
          }}
        />
      );
      break;

    case 'username':
      content = (
        <UsernameStep
          onDone={(handle) => {
            setName(handle);
            go('nearby');
          }}
        />
      );
      break;

    case 'nearby':
      content = (
        <Nearby
          name={name.trim()}
          onDone={(area) => {
            tap('success');
            // Kit, number, position and the rest have sensible defaults; Settings changes them.
            finish({ role: 'player', name: name.trim(), profile: { area, position: 'MID', availability: ['Thu', 'Fri'], kit: KITS[0].hex, number: base.number ?? 10 } });
          }}
        />
      );
      break;

    case 'turf':
      content = (
        <Stage
          title="Which turf is yours?"
          body="Pick it from the list, or add it if it isn’t on LineUp yet."
          footer={
            <Button
              label="Continue"
              icon="arrow-right"
              disabled={!turfId}
              onPress={() => go('verify')}
            />
          }>
          <Tile tone="teal" art="store" size="sm" title="My turf isn’t listed" caption="Add it in a minute" onPress={() => { setTurfId(null); go('newTurf'); }} />
          <Field label="Search" value={query} onChangeText={setQuery} placeholder="Turf name or area" autoCorrect={false} />
          <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
            {listed.slice(0, 12).map((t) => {
              const on = turfId === t.id;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${t.name}, ${t.area}`}
                  onPress={() => {
                    tap();
                    setTurfId(t.id);
                  }}
                  style={[styles.turfRow, on && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
                  <View style={styles.turfIcon}>
                    <Icon name={t.rooftop ? 'office-building-outline' : 'soccer-field'} size={22} tint={color.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt v="headline" numberOfLines={1}>
                      {t.name}
                    </Txt>
                    <Txt v="caption">{t.area}</Txt>
                  </View>
                  <Icon name={on ? 'radiobox-marked' : 'radiobox-blank'} tint={on ? color.accent : color.lineStrong} />
                </Pressable>
              );
            })}
          </View>
        </Stage>
      );
      break;

    case 'newTurf':
      content = (
        <Stage
          title="Add your turf"
          body="Players see this. You can change prices and slots later."
          footer={
            <Button
              label="Continue"
              icon="arrow-right"
              onPress={() => {
                if (nt.name.trim().length < 3) return setError('Give your turf a name players will recognise.');
                if (nt.address.trim().length < 5) return setError('Add the road and building so players can find you.');
                go('verify');
              }}
            />
          }>
          <Field label="Turf name" value={nt.name} onChangeText={(t) => { setNt({ ...nt, name: t }); setError(null); }} placeholder="e.g. Skyline Rooftop Arena" autoCapitalize="words" />
          <Field label="Address" value={nt.address} onChangeText={(t) => { setNt({ ...nt, address: t }); setError(null); }} placeholder="Road 12, level 8 rooftop" />
          <View style={{ gap: space.sm }}>
            <Txt v="label" tint={color.ink}>
              Area
            </Txt>
            <View style={styles.wrapRow}>
              {AREAS.map((a) => (
                <Chip key={a} label={a} active={nt.area === a} onPress={() => setNt({ ...nt, area: a, coords: exact ? nt.coords : areaCoords(a) })} />
              ))}
            </View>
          </View>
          <Card style={{ gap: space.md }}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Txt v="headline">Price an hour</Txt>
                <Txt v="caption">What a slot costs</Txt>
              </View>
              <Stepper value={nt.pricePerHour} label="price" onChange={(v) => setNt({ ...nt, pricePerHour: v })} />
            </View>
            <View style={[styles.wrapRow, styles.rule]}>
              {FORMATS.map((f) => (
                <Chip
                  key={f}
                  label={f}
                  active={nt.formats.includes(f)}
                  onPress={() => setNt({ ...nt, formats: nt.formats.includes(f) ? (nt.formats.length > 1 ? nt.formats.filter((x) => x !== f) : nt.formats) : [...nt.formats, f] })}
                />
              ))}
            </View>
            <View style={styles.rule}>
              <Checkbox checked={nt.rooftop} onChange={(v) => setNt({ ...nt, rooftop: v })} label="It’s on a rooftop">
                <Txt v="body">It’s on a rooftop</Txt>
              </Checkbox>
            </View>
          </Card>
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              tap();
              const r = await locateMe();
              const here = useLineUp.getState().here;
              if (r === 'ok' && here) {
                setNt((cur) => ({ ...cur, coords: here.coords }));
                setExact(true);
              } else useLineUp.getState().showToast(r === 'denied' ? 'Location is off. We’ll pin the middle of your area' : 'Couldn’t find you here. We’ll pin the middle of your area');
            }}
            style={styles.locate}>
            <Art kind="pin" size={44} tone="teal" />
            <View style={{ flex: 1 }}>
              <Txt v="headline">{exact ? 'Pinned where you are' : 'Pin it on the map'}</Txt>
              <Txt v="caption">{exact ? 'Players check in within 250 m of this spot' : 'Tap while you’re at the turf, so check-in works'}</Txt>
            </View>
            <Icon name={exact ? 'check-circle' : 'crosshairs-gps'} tint={exact ? color.go : color.accent} />
          </Pressable>
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
        </Stage>
      );
      break;

    case 'verify': {
      const nidOk = /^(\d{10}|\d{13}|\d{17})$/.test(nid);
      const docsOk = !!(docs.nidFront && docs.nidBack && docs.selfie);
      content = (
        <Stage
          art={
            <Float depth={1.1} rotate={-6} style={{ alignSelf: 'flex-start' }}>
              <Art kind="shield" size={88} tone="volt" />
            </Float>
          }
          title="Show us it’s you"
          body="LineUp checks every owner before players can book. Only our verification team sees these."
          footer={
            <Button
              label="Continue"
              icon="arrow-right"
              onPress={() => {
                if (!nidOk) return setError('Your NID number is 10, 13 or 17 digits.');
                if (!docsOk) return setError('Add both sides of your ID and a selfie holding it.');
                go('payout');
              }}
            />
          }>
          <Field
            label="NID number"
            value={nid}
            onChangeText={(t) => {
              setNid(t.replace(/\D/g, '').slice(0, 17));
              setError(null);
            }}
            keyboardType="number-pad"
            placeholder="10, 13 or 17 digits"
            helper="We keep only the last four digits on this phone."
          />
          <View style={styles.docs}>
            <DocSlot label="ID front" uri={docs.nidFront} onPick={(u) => setDocs({ ...docs, nidFront: u })} />
            <DocSlot label="ID back" uri={docs.nidBack} onPick={(u) => setDocs({ ...docs, nidBack: u })} />
            <DocSlot label="Selfie with ID" uri={docs.selfie} onPick={(u) => setDocs({ ...docs, selfie: u })} />
            <DocSlot label="Trade licence" optional uri={docs.licence} onPick={(u) => setDocs({ ...docs, licence: u })} />
          </View>
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
        </Stage>
      );
      break;
    }

    case 'payout':
      content = (
        <Stage
          title="Where should we pay you?"
          body="Online bookings, memberships and points spent at your turf are paid out here every week."
          footer={
            <Button
              label="Continue"
              icon="arrow-right"
              onPress={() => {
                const digits = account.replace(/\D/g, '');
                if (payout === 'Bank' ? digits.length < 8 : !/^01[3-9]\d{8}$/.test(digits)) return setError(payout === 'Bank' ? 'Add your bank account number.' : `Add the 11-digit ${payout} number.`);
                go('review');
              }}
            />
          }>
          <View style={styles.payouts} accessibilityRole="radiogroup">
            {PAYOUTS.map((p) => (
              <Tile
                key={p.value}
                tone={p.tone}
                size="sm"
                role="radio"
                selected={payout === p.value}
                title={p.value}
                caption={p.caption}
                onPress={() => {
                  setPayout(p.value);
                  setError(null);
                }}
                style={{ flexBasis: '47%', flexGrow: 1 }}
              />
            ))}
          </View>
          <Field
            label={payout === 'Bank' ? 'Account number' : `${payout} number`}
            value={account}
            onChangeText={(t) => {
              setAccount(t);
              setError(null);
            }}
            keyboardType="number-pad"
            placeholder={payout === 'Bank' ? 'Account number' : '01712 345678'}
          />
          <Field label="Name on the account" value={accountName} onChangeText={setAccountName} placeholder={name.trim() || 'Account holder'} autoCapitalize="words" helper={payout === 'Bank' ? 'Add the bank and branch too, like “City Bank, Gulshan”.' : undefined} />
          {error ? (
            <Txt v="label" tint={color.live} accessibilityRole="alert">
              {error}
            </Txt>
          ) : null}
        </Stage>
      );
      break;

    case 'review': {
      const turfName = chosenTurf?.name ?? nt.name.trim();
      const turfArea = chosenTurf?.area ?? nt.area;
      content = (
        <Stage
          art={
            <HeroCluster
              height={150}
              glow={color.go}
              items={[
                { kind: 'store', x: 0.5, y: 0.5, size: 110, depth: 1, tone: 'teal' },
                { kind: 'shield', x: 0.18, y: 0.35, size: 54, depth: 1.6, tone: 'volt', rotate: -12 },
                { kind: 'coin', x: 0.82, y: 0.3, size: 50, depth: 1.8, rotate: 10 },
              ]}
            />
          }
          title="Ready to send"
          body="Check it over. LineUp usually verifies within a day, and texts you when it’s done."
          footer={
            <Button
              label="Submit for verification"
              icon="send-check-outline"
              onPress={() => {
                tap('success');
                finish(
                  chosenTurf
                    ? { role: 'owner', name: name.trim(), turfId: chosenTurf.id, kyc: kycInput(), nid }
                    : { role: 'owner', name: name.trim(), newTurf: { ...nt, name: nt.name.trim(), address: nt.address.trim() }, kyc: kycInput(), nid },
                );
              }}
            />
          }>
          <Card padded={false}>
            {[
              { icon: 'store-outline' as const, title: turfName, sub: `${turfArea}${chosenTurf ? ', listed on LineUp' : ', new listing'}` },
              { icon: 'card-account-details-outline' as const, title: name.trim(), sub: `NID ending ${nid.slice(-4)}, ${docs.licence ? '4' : '3'} photos` },
              { icon: 'bank-transfer-in' as const, title: `${payout}, ${account.replace(/\D/g, '').replace(/.(?=.{4})/g, '•')}`, sub: 'Weekly payouts' },
            ].map((r, i) => (
              <View key={r.icon} style={[styles.sumRow, i > 0 && styles.rule]}>
                <View style={styles.perkIcon}>
                  <Icon name={r.icon} size={18} tint={color.accent} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt v="headline" numberOfLines={1}>
                    {r.title}
                  </Txt>
                  <Txt v="caption">{r.sub}</Txt>
                </View>
              </View>
            ))}
          </Card>
          <View style={{ gap: space.md }}>
            {[
              { done: true, text: 'You send your details' },
              { done: false, text: 'LineUp checks your ID and turf, usually within a day' },
              { done: false, text: 'Your turf goes live and players can book' },
            ].map((s, i) => (
              <View key={s.text} style={styles.perk}>
                <View style={[styles.timeDot, s.done && { backgroundColor: color.go, borderColor: color.go }]}>
                  {s.done ? <Icon name="check-bold" size={12} tint="#FFFFFF" /> : <Txt v="caption">{i + 1}</Txt>}
                </View>
                <Txt v="body" style={{ flex: 1 }}>
                  {s.text}
                </Txt>
              </View>
            ))}
          </View>
        </Stage>
      );
      break;
    }
  }

  if (features.referees && backendEnabled && remoteInvite === undefined) return <View style={{ flex: 1, backgroundColor: color.bg }}><Backdrop /></View>;

  // Until we know whether a number or email is still owed, show nothing to tap.
  if (!needs) content = <Stage title="One moment" body="Checking your account…" />;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Backdrop intensity={1.15} />
      <View style={[styles.wrap, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.lg }]}>
        <View style={styles.top}>
          <View style={{ marginLeft: -space.sm, opacity: history.length ? 1 : 0 }} pointerEvents={history.length ? 'auto' : 'none'}>
            <IconButton icon="arrow-left" label="Back" onPress={back} />
          </View>
          {current !== 'referee' ? (
            <View style={{ flex: 1 }}>
              <StepBar step={at} steps={flow.length} />
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
        </View>
        <Animated.View key={current} entering={m.entering} exiting={m.exiting} style={{ flex: 1 }}>
          {content}
        </Animated.View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, paddingHorizontal: space.lg, gap: space.lg, width: '100%', maxWidth: 560, alignSelf: 'center' },
    top: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
    handleRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    at: { fontFamily: font.bodyBold, fontSize: 28, color: color.inkFaint },
    handleInput: { flex: 1, minWidth: 0, fontFamily: font.bodyBold, fontSize: 28, color: color.ink, paddingVertical: 0 },
    bigInput: {
      minHeight: 68,
      borderRadius: radius.card,
      borderWidth: 2,
      borderColor: color.glassLine,
      backgroundColor: color.glass,
      paddingHorizontal: space.lg,
      fontFamily: font.bodySemi,
      fontSize: 24,
      color: color.ink,
    },
    note: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    perk: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    perkIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
    wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    turfRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, borderWidth: 1.5, borderColor: color.glassLine, backgroundColor: color.glass },
    turfIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    rule: { borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.md },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    stepValue: { minWidth: 76, textAlign: 'center', fontFamily: font.display, fontSize: 20, color: color.ink },
    locate: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    docs: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    doc: {
      flexBasis: '46%',
      flexGrow: 1,
      aspectRatio: 1.35,
      borderRadius: radius.card,
      borderWidth: 2,
      borderStyle: 'dashed',
      borderColor: color.lineStrong,
      backgroundColor: color.glass,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    docBadge: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
    docLabel: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingVertical: 6, paddingHorizontal: space.sm, alignItems: 'center' },
    payouts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    sumRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
    timeDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: color.lineStrong, alignItems: 'center', justifyContent: 'center' },
  }),
);
