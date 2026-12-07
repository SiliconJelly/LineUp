import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Children, isValidElement, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSync } from '@/backend/status';
import type { Result } from '@/data/types';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useLineUp } from '@/store/useLineUp';
import { avatarTint, color, font, grad, radius, size, space } from '@/theme/tokens';
import { themed } from '@/theme/scheme';

import { Art, type ArtKind } from './art';
import { Backdrop } from './backdrop';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size: s = 22, tint = color.ink }: { name: IconName; size?: number; tint?: string }) {
  return <MaterialCommunityIcons name={name} size={s} color={tint} aria-hidden />;
}

/** Back, or home when the screen was opened from a link with no history. */
/**
 * Where "home" is for whoever is using the app. `/` is the player home, which
 * owners, referees and signed-out visitors can't open, so a screen reached
 * without history (a reload, a shared link) needs the right one to go back to.
 */
export function homeHref() {
  const s = useLineUp.getState().session;
  if (!s) return '/welcome' as const;
  if (!s.userId) return '/onboarding' as const;
  if (s.role === 'owner') return '/owner' as const;
  if (s.role === 'referee') return '/referee' as const;
  return '/' as const;
}

export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace(homeHref());
}

export function tap(kind: 'light' | 'success' | 'heavy' = 'light') {
  if (Platform.OS === 'web') return;
  if (kind === 'success') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  else Haptics.impactAsync(kind === 'heavy' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/* ---------- Type ---------- */

const variants = themed(() => ({
  largeTitle: { fontFamily: font.bodyBold, fontSize: size.largeTitle, lineHeight: 36, letterSpacing: -0.6, color: color.ink },
  title: { fontFamily: font.bodySemi, fontSize: size.title, lineHeight: 28, letterSpacing: -0.3, color: color.ink },
  headline: { fontFamily: font.bodySemi, fontSize: size.headline, lineHeight: 24, color: color.ink },
  body: { fontFamily: font.body, fontSize: size.body, lineHeight: 24, color: color.ink },
  dim: { fontFamily: font.body, fontSize: size.body, lineHeight: 24, color: color.inkDim },
  label: { fontFamily: font.bodyMedium, fontSize: size.label, lineHeight: 20, color: color.inkDim },
  caption: { fontFamily: font.body, fontSize: size.caption, lineHeight: 18, color: color.inkFaint },
  numeral: { fontFamily: font.display, fontSize: size.numeral, lineHeight: 34, color: color.ink, fontVariant: ['tabular-nums'] },
  score: { fontFamily: font.display, fontSize: size.score, lineHeight: size.score + 8, color: color.ink, fontVariant: ['tabular-nums'] },
}) satisfies Record<string, TextStyle>);

export type TxtVariant = 'largeTitle' | 'title' | 'headline' | 'body' | 'dim' | 'label' | 'caption' | 'numeral' | 'score';

export function Txt({ v = 'body', style, tint, ...rest }: TextProps & { v?: TxtVariant; tint?: string; style?: StyleProp<TextStyle> }) {
  return <Text {...rest} style={[variants[v], tint ? { color: tint } : null, style]} />;
}

/* ---------- Layout ---------- */

/**
 * Every screen: optional back button, a large title, then content in one column
 * with a steady 24pt rhythm. `footer` pins one primary action to the bottom.
 */
export function Screen({
  title,
  subtitle,
  back,
  right,
  footer,
  children,
  scroll = true,
  bg,
  glow = 1,
}: {
  title?: string;
  subtitle?: string;
  back?: boolean;
  right?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  /** A flat colour instead of the moving backdrop, for boards and full-bleed screens. */
  bg?: string;
  /** How strong the backdrop's light is. */
  glow?: number;
}) {
  const insets = useSafeAreaInsets();
  const top = (
    <>
      <SyncBanner />
      {back || right ? (
        <View style={styles.topBar}>
          {back ? <IconButton icon="arrow-left" label="Back" onPress={goBack} /> : <View />}
          <View style={{ flexDirection: 'row', gap: space.xs }}>{right}</View>
        </View>
      ) : null}
      {title ? (
        <View style={{ gap: space.xs, marginTop: back || right ? 0 : space.sm }}>
          <Txt v="largeTitle" accessibilityRole="header">
            {title}
          </Txt>
          {subtitle ? <Txt v="dim">{subtitle}</Txt> : null}
        </View>
      ) : null}
    </>
  );
  const pad = { paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, gap: space.lg };

  return (
    <View style={{ flex: 1, backgroundColor: bg ?? color.bg }}>
      {bg ? null : <Backdrop intensity={glow} />}
      {scroll ? (
        <ScrollView
          contentContainerStyle={[pad, { paddingBottom: (footer ? 120 : space.xxxl) + insets.bottom }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {top}
          {children}
        </ScrollView>
      ) : (
        <View style={[pad, { flex: 1 }]}>
          {top}
          {children}
        </View>
      )}
      {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>{footer}</View> : null}
    </View>
  );
}

/** A white card. Pressable when given `onPress`. */
export function Card({
  children,
  onPress,
  label,
  style,
  padded = true,
}: {
  children: ReactNode;
  onPress?: () => void;
  label?: string;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
}) {
  const base = [styles.card, padded && { padding: space.lg }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [...base, pressed && { backgroundColor: color.surfaceAlt, transform: [{ scale: 0.985 }] }]}>
      {children}
    </Pressable>
  );
}

/** A titled group. The action is a quiet text link, like "See all". */
export function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.sectionHead}>
        <Txt v="headline" accessibilityRole="header">
          {title}
        </Txt>
        {action ? (
          <Pressable accessibilityRole="button" accessibilityLabel={action.label} hitSlop={10} onPress={action.onPress}>
            <Txt v="label" tint={color.accent}>
              {action.label}
            </Txt>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Divider({ inset = 0, style }: { inset?: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ height: StyleSheet.hairlineWidth * 2, backgroundColor: color.line, marginLeft: inset }, style]} />;
}

/** Rows in one card, with hairlines between them. */
export function List({ children, inset = space.lg }: { children: ReactNode; inset?: number }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <Card padded={false}>
      {items.map((child, i) => (
        <View key={child.key ?? i}>
          {i ? <Divider inset={inset} /> : null}
          {child}
        </View>
      ))}
    </Card>
  );
}

export function ListRow({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron = !!onPress,
  label,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  label?: string;
}) {
  const body = (
    <>
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof title === 'string' ? (
          <Txt v="headline" numberOfLines={1}>
            {title}
          </Txt>
        ) : (
          title
        )}
        {typeof subtitle === 'string' ? (
          <Txt v="label" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : (
          subtitle
        )}
      </View>
      {right}
      {chevron ? <Icon name="chevron-right" size={20} tint={color.inkFaint} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: color.surfaceAlt }]}>
      {body}
    </Pressable>
  );
}

/* ---------- Controls ---------- */

type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'board' | 'light';

const buttonPalette = themed<Record<ButtonKind, { bg: string; fg: string; border: string }>>(() => ({
  primary: { bg: color.accent, fg: color.onAccent, border: color.accent },
  secondary: { bg: color.surface, fg: color.ink, border: color.lineStrong },
  ghost: { bg: 'transparent', fg: color.accent, border: 'transparent' },
  danger: { bg: color.liveSoft, fg: color.live, border: color.liveSoft },
  board: { bg: color.boardRaised, fg: color.onBoard, border: color.boardLine },
  light: { bg: color.onBoard, fg: color.board, border: color.onBoard },
}));

export function Button({
  label,
  onPress,
  kind = 'primary',
  icon,
  disabled,
  style,
  compact,
  accessibilityHint,
}: {
  label: string;
  onPress?: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  accessibilityHint?: string;
}) {
  const p = buttonPalette[kind];
  const gradient = kind === 'primary' && !disabled;
  // The volt gradient always takes black text; a disabled primary sits on flat accent.
  const fg = gradient ? color.onAction : p.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: p.bg, borderColor: gradient ? 'transparent' : p.border, opacity: disabled ? 0.4 : pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        gradient && styles.buttonLift,
        style,
      ]}>
      {gradient ? <LinearGradient colors={grad.action} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: compact ? radius.md : 18 }]} /> : null}
      {icon ? <Icon name={icon} size={compact ? 18 : 20} tint={fg} /> : null}
      <Text style={[styles.buttonText, compact && { fontSize: size.label }, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  onPress,
  tint = color.ink,
  filled,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tint?: string;
  filled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.iconButton, filled && styles.iconFilled, pressed && { opacity: 0.6 }]}>
      <Icon name={icon} tint={tint} />
    </Pressable>
  );
}

/** Filter or choice pill. Selected fills with ink. */
export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={onPress ? { selected: !!active } : undefined}
      onPress={
        onPress
          ? () => {
              tap();
              onPress();
            }
          : undefined
      }
      hitSlop={4}
      style={[styles.chip, active && { backgroundColor: color.accent, borderColor: color.accent }]}>
      {icon ? <Icon name={icon} size={16} tint={active ? color.onAccent : color.inkDim} /> : null}
      <Text style={[styles.chipText, active && { color: color.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

/** Two to four mutually exclusive views. */
export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.segTrack} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.segItem, on && styles.segOn]}>
            <Text style={[styles.segText, on && { color: color.ink }]} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type Tone = 'neutral' | 'accent' | 'go' | 'live' | 'warn' | 'board';
const toneColors = themed<Record<Tone, { bg: string; fg: string }>>(() => ({
  neutral: { bg: color.surfaceAlt, fg: color.inkDim },
  accent: { bg: color.accentSoft, fg: color.accent },
  go: { bg: color.goSoft, fg: color.go },
  live: { bg: color.liveSoft, fg: color.live },
  warn: { bg: color.warnSoft, fg: color.warn },
  board: { bg: color.boardRaised, fg: color.onBoard },
}));

/** A small status label. Always words, never colour alone. */
export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const t = toneColors[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      {icon ? <Icon name={icon} size={14} tint={t.fg} /> : null}
      <Text style={[styles.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function Field({ label, helper, error, style, ...input }: TextInputProps & { label: string; helper?: string; error?: string }) {
  // Password fields get an eye button to show what you typed.
  const secret = !!input.secureTextEntry;
  const [shown, setShown] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt v="label" tint={color.ink}>
        {label}
      </Txt>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={color.inkFaint}
          {...input}
          secureTextEntry={secret && !shown}
          style={[styles.input, secret ? { paddingRight: 52 } : null, error ? { borderColor: color.live } : null, style]}
        />
        {secret ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={shown ? 'Hide password' : 'Show password'}
            onPress={() => setShown((v) => !v)}
            style={styles.eye}>
            <Icon name={shown ? 'eye-off-outline' : 'eye-outline'} size={22} tint={color.inkDim} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Txt v="caption" tint={color.live} accessibilityRole="alert">
          {error}
        </Txt>
      ) : helper ? (
        <Txt v="caption">{helper}</Txt>
      ) : null}
    </View>
  );
}

/** A tick box with its label beside it; the whole row is the target. */
export function Checkbox({ checked, onChange, children, label }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; label: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={() => {
        tap();
        onChange(!checked);
      }}
      hitSlop={6}
      style={styles.checkRow}>
      <View style={[styles.checkBox, checked && { backgroundColor: color.accent, borderColor: color.accent }]}>
        {checked ? <Icon name="check-bold" size={16} tint={color.onAccent} /> : null}
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Pressable>
  );
}

/** How far through a flow you are: one bar per step, filled up to here. */
export function StepBar({ step, steps }: { step: number; steps: number }) {
  return (
    <View style={styles.stepBar} accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${step + 1} of ${steps}`}>
      {Array.from({ length: steps }, (_, i) => (
        <View key={i} style={[styles.stepSeg, { backgroundColor: i <= step ? color.accent : color.lineStrong }]} />
      ))}
    </View>
  );
}

/* ---------- Identity ---------- */


/** Initials on a soft tint picked from the name, so people are recognisable at a glance. */
export function Avatar({ name, sizePx = 44, kit, ring }: { name: string; sizePx?: number; kit?: string; ring?: string }) {
  const initials = name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const tint = avatarTint([...name].reduce((n, c) => n + c.charCodeAt(0), 0));
  return (
    <View
      aria-hidden
      style={{
        width: sizePx,
        height: sizePx,
        borderRadius: sizePx / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: tint,
        borderWidth: ring ? 2 : 0,
        borderColor: ring,
      }}>
      <Text style={{ fontFamily: font.bodySemi, fontSize: sizePx * 0.36, color: color.ink }}>{initials}</Text>
      {kit ? (
        <View
          style={{
            position: 'absolute',
            bottom: -1,
            right: -1,
            width: sizePx * 0.32,
            height: sizePx * 0.32,
            borderRadius: sizePx,
            backgroundColor: kit,
            borderWidth: 2,
            borderColor: color.surface,
          }}
        />
      ) : null}
    </View>
  );
}

export function KitSwatch({ kit, sizePx = 12 }: { kit: string; sizePx?: number }) {
  return (
    <View
      style={{
        width: sizePx,
        height: sizePx * 1.15,
        borderRadius: 3,
        backgroundColor: kit,
        borderTopLeftRadius: sizePx / 2.4,
        borderTopRightRadius: sizePx / 2.4,
        borderWidth: 1,
        borderColor: color.lineStrong,
      }}
    />
  );
}

export function LiveTag({ minute }: { minute?: number }) {
  const [pulse] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let loop: Animated.CompositeAnimation | undefined;
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 0.25, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: Platform.OS !== 'web' }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [pulse]);
  return (
    <View style={[styles.pill, { backgroundColor: color.liveSoft }]} accessibilityLabel={minute != null ? `Live, minute ${minute}` : 'Live'}>
      <Animated.View style={[styles.liveDot, { opacity: pulse }]} />
      <Text style={[styles.pillText, { color: color.live }]}>{minute != null ? `Live ${minute}′` : 'Live'}</Text>
    </View>
  );
}

const resultWord: Record<Result, string> = { W: 'win', D: 'draw', L: 'loss' };
const resultStyle = themed<Record<Result, { bg: string; fg: string }>>(() => ({
  W: { bg: color.accent, fg: color.onAccent },
  D: { bg: color.surfaceAlt, fg: color.inkDim },
  L: { bg: color.liveSoft, fg: color.live },
}));

/** Last results, oldest first. Letter and colour, so it reads without colour. */
export function FormStrip({ form }: { form: Result[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`Last ${form.length} results: ${form.map((r) => resultWord[r]).join(', ')}`}>
      {form.map((r, i) => (
        <View key={i} style={[styles.formCell, { backgroundColor: resultStyle[r].bg }]}>
          <Text style={{ fontFamily: font.bodySemi, fontSize: 12, color: resultStyle[r].fg }}>{r}</Text>
        </View>
      ))}
    </View>
  );
}

/** A number with a label. */
export function Stat({ value, label, tint }: { value: string | number; label: string; tint?: string }) {
  return (
    <View style={{ flex: 1, flexBasis: 0, minWidth: 0, gap: 2 }} accessible accessibilityLabel={`${label}: ${value}`}>
      <Txt v="numeral" tint={tint} numberOfLines={1}>
        {value}
      </Txt>
      <Txt v="caption" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/** A small dashboard widget: icon, big number, label. */
export function StatTile({ icon, value, label, hint, tone }: { icon: IconName; value: string | number; label: string; hint?: string; tone?: Tone }) {
  const t = tone ? toneColors[tone] : { bg: color.surfaceAlt, fg: color.ink };
  return (
    <View style={[styles.card, styles.tile]} accessible accessibilityLabel={`${label}: ${value}${hint ? `. ${hint}` : ''}`}>
      <View style={[styles.tileIcon, { backgroundColor: t.bg }]}>
        <Icon name={icon} size={18} tint={t.fg} />
      </View>
      <Txt v="numeral" numberOfLines={1}>
        {value}
      </Txt>
      <Txt v="label" numberOfLines={1}>
        {label}
      </Txt>
      {hint ? (
        <Txt v="caption" numberOfLines={1}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

/* ---------- Feedback ---------- */

/**
 * Says so when the phone couldn't load from the server (offline, a slow
 * connection, the server down), so an empty list never pretends there's
 * nothing there. Tries again by itself (sync.ts); this offers it now. Live
 * mode only: the demo never sets an error.
 */
export function SyncBanner() {
  const error = useSync((s) => s.error);
  const retrying = useSync((s) => s.retrying);
  const retry = useSync((s) => s.retry);
  if (!error) return null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.syncBanner}>
      <Icon name="wifi-off" size={18} tint={color.warn} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="label" tint={color.warn}>
          Not up to date
        </Txt>
        <Txt v="caption">{error}</Txt>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy: retrying, disabled: retrying }}
        disabled={retrying}
        hitSlop={10}
        onPress={() => {
          tap();
          retry();
        }}>
        <Txt v="label" tint={color.accent}>
          {retrying ? 'Trying…' : 'Try again'}
        </Txt>
      </Pressable>
    </View>
  );
}

/** A bottom sheet. Tap outside or the close button to dismiss. */
export function Sheet({ open, title, onClose, children, dark }: { open: boolean; title: string; onClose: () => void; children: ReactNode; dark?: boolean }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  return (
    <Modal visible={open} transparent animationType={reduced ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: color.scrim }]} />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, dark && { backgroundColor: color.board }, { paddingBottom: insets.bottom + space.lg, maxHeight: height * 0.85 }]}>
          <View style={[styles.grabber, dark && { backgroundColor: color.boardLine }]} />
          <View style={styles.sheetHead}>
            <Txt v="title" accessibilityRole="header" tint={dark ? color.onBoard : undefined} style={{ flex: 1 }}>
              {title}
            </Txt>
            <IconButton icon="close" label="Close" onPress={onClose} tint={dark ? color.onBoard : color.ink} />
          </View>
          <ScrollView bounces={false} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function ToastHost() {
  const toast = useLineUp((s) => s.toast);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [y] = useState(() => new Animated.Value(-120));
  useEffect(() => {
    if (!toast) return;
    const native = Platform.OS !== 'web';
    // Less motion: it appears and goes, without sliding.
    if (reduced) y.setValue(0);
    else Animated.spring(y, { toValue: 0, useNativeDriver: native, damping: 18 }).start();
    const t = setTimeout(() => (reduced ? y.setValue(-140) : Animated.timing(y, { toValue: -140, duration: 180, useNativeDriver: native }).start()), 3200);
    return () => clearTimeout(t);
  }, [toast, y, reduced]);
  if (!toast) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
      style={[styles.toast, { top: insets.top + space.sm, transform: [{ translateY: y }] }]}>
      <Icon name="check-circle" size={18} tint={color.flood} />
      <Text style={styles.toastText}>{toast.text}</Text>
    </Animated.View>
  );
}

export function Empty({ icon, art, title, body, action }: { icon: IconName; art?: ArtKind; title: string; body: string; action?: ReactNode }) {
  return (
    <Card style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.xl }}>
      {art ? (
        <Art kind={art} size={72} />
      ) : (
        <View style={[styles.tileIcon, { width: 48, height: 48, borderRadius: 24, backgroundColor: color.surfaceAlt }]}>
          <Icon name={icon} size={24} tint={color.inkDim} />
        </View>
      )}
      <Txt v="headline" style={{ textAlign: 'center' }}>
        {title}
      </Txt>
      <Txt v="dim" style={{ textAlign: 'center', maxWidth: 300 }}>
        {body}
      </Txt>
      {action ? <View style={{ marginTop: space.sm }}>{action}</View> : null}
    </Card>
  );
}

/* ---------- Formatting ---------- */

export const taka = (n: number) => '৳' + n.toLocaleString('en-IN');
/** LineUp points. One point is worth ৳1. */
export const pts = (n: number) => `${n.toLocaleString('en-IN')} ${Math.abs(n) === 1 ? 'point' : 'points'}`;
export const hourLabel = (h: number) => {
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}${h < 12 ? 'am' : 'pm'}`;
};
export const firstName = (name?: string) => name?.split(' ')[0] ?? '';

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const styles = themed(() => StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -space.sm, marginBottom: -space.sm },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: color.surface,
    borderTopWidth: 1,
    borderTopColor: color.line,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  card: { backgroundColor: color.glass, borderRadius: radius.card, borderWidth: 1, borderColor: color.glassLine },
  sectionHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 60 },
  button: {
    minHeight: 54,
    paddingHorizontal: space.xl,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonCompact: { minHeight: 44, paddingHorizontal: space.lg, borderRadius: radius.md },
  buttonLift: { shadowColor: '#8CC414', shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  checkBox: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: color.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: color.surface },
  stepBar: { flexDirection: 'row', gap: 6 },
  stepSeg: { flex: 1, height: 5, borderRadius: 3 },
  buttonText: { fontFamily: font.bodySemi, fontSize: size.body, lineHeight: 22 },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  iconFilled: { backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.glassLine,
    backgroundColor: color.glass,
  },
  chipText: { fontFamily: font.bodyMedium, fontSize: size.label, color: color.ink },
  segTrack: { flexDirection: 'row', backgroundColor: color.glass, borderRadius: radius.md, padding: 3, borderWidth: 1, borderColor: color.glassLine },
  segItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: space.sm },
  segOn: { backgroundColor: color.surface, borderWidth: 1, borderColor: color.line },
  segText: { fontFamily: font.bodySemi, fontSize: size.label, color: color.inkDim },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start' },
  pillText: { fontFamily: font.bodySemi, fontSize: 12, lineHeight: 18 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.live },
  input: {
    minHeight: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.lineStrong,
    backgroundColor: color.surface,
    paddingHorizontal: space.lg,
    fontFamily: font.body,
    fontSize: size.body,
    color: color.ink,
  },
  eye: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 52, alignItems: 'center', justifyContent: 'center' },
  formCell: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  tile: { flex: 1, flexBasis: 0, minWidth: 0, padding: space.md, gap: 2 },
  tileIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: space.sm },
  sheet: { backgroundColor: color.surface, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.lineStrong, marginTop: space.sm },
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.sm, paddingTop: space.sm, paddingBottom: space.xs },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.warn,
    backgroundColor: color.warnSoft,
  },
  toast: {
    position: 'absolute',
    left: space.lg,
    right: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.card,
    backgroundColor: color.board,
    zIndex: 100,
  },
  toastText: { flex: 1, fontFamily: font.bodyMedium, fontSize: size.label + 1, lineHeight: 20, color: color.onBoard },
}));
