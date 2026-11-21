/**
 * The pieces booking is built from: nights, slots, the two sides, the share
 * meter, invite buttons and the friend picker. Shared by Book, the game room,
 * Kickoff and the owner's schedule.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, withSpring } from 'react-native-reanimated';

import { coreOn, KICKOFF_RADII, kitInk, kitName, nextNights, nightLabel, onSide, paidCount, seats, teamCore, type SlotInfo } from '@/booking/rules';
import { creditBalance, useBook } from '@/booking/useBook';
import type { Side, SlotGame, Spot } from '@/data/types';
import { positionName } from '@/data/rating';
import { useNow } from '@/hooks/useNow';
import { ME_ID, useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, look, radius, space, spring } from '@/theme/tokens';

import { frosted } from './glass';
import { Avatar, Button, hourLabel, Icon, Sheet, taka, tap, Txt, type IconName } from './ui';

/* ---------- Picking a night and a slot ---------- */

export function NightStrip({ value, onChange, days = 7 }: { value: string; onChange: (key: string) => void; days?: number }) {
  const nights = nextNights(days);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} accessibilityRole="radiogroup" accessibilityLabel="Night">
      {nights.map((n) => {
        const on = n.key === value;
        return (
          <Pressable
            key={n.key}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${n.weekday} ${n.date}`}
            onPress={() => {
              tap();
              onChange(n.key);
            }}
            style={({ pressed }) => [styles.night, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }, pressed && { transform: [{ scale: 0.97 }] }]}>
            <Txt v="label" tint={on ? look.onPick : color.inkDim} style={{ fontFamily: font.bodySemi }}>
              {n.day}
            </Txt>
            <Txt v="headline" tint={on ? look.onPick : color.ink} style={{ fontFamily: font.display, fontSize: 20, lineHeight: 24 }}>
              {n.date}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const stateCopy: Record<SlotInfo['state'], { word: string; icon: IconName }> = {
  free: { word: 'Free', icon: 'check-circle' },
  held: { word: 'Filling', icon: 'timer-sand' },
  booked: { word: 'Booked', icon: 'lock-outline' },
  blocked: { word: 'Blocked', icon: 'calendar-remove-outline' },
  past: { word: 'Started', icon: 'clock-outline' },
};

/** The night's hours. Only free ones you can play the whole game in are tappable. */
export function SlotGrid({ slots, minutes, value, onChange, price }: { slots: SlotInfo[]; minutes: 60 | 90; value: number | null; onChange: (h: number) => void; price: number }) {
  if (!slots.length) {
    return (
      <Txt v="dim" style={{ paddingVertical: space.md }}>
        This turf hasn’t put any slots on LineUp.
      </Txt>
    );
  }
  return (
    <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Kick-off time">
      {slots.map((s) => {
        const fits = s.state === 'free' && s.minutesFree >= minutes;
        const on = value === s.hour && fits;
        const tooShort = s.state === 'free' && !fits;
        const copy = stateCopy[s.state];
        const word = tooShort ? '60 min only' : copy.word;
        return (
          <Pressable
            key={s.hour}
            disabled={!fits}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: !fits }}
            accessibilityLabel={`${hourLabel(s.hour)}, ${word}${fits ? `, ${taka(price)}` : ''}`}
            onPress={() => {
              tap();
              onChange(s.hour);
            }}
            style={({ pressed }) => [
              styles.slot,
              frosted(),
              !fits && styles.slotOff,
              on && { backgroundColor: color.accent, borderColor: color.accent },
              pressed && fits && { transform: [{ scale: 0.97 }] },
            ]}>
            <Txt tint={on ? color.onAccent : fits ? color.ink : color.inkFaint} style={styles.slotHour}>
              {hourLabel(s.hour)}
            </Txt>
            <View style={styles.slotState}>
              <Icon name={on ? 'check-circle' : tooShort ? 'clock-outline' : copy.icon} size={14} tint={on ? color.onAccent : fits ? color.go : color.inkFaint} />
              <Txt v="caption" tint={on ? color.onAccent : fits ? color.inkDim : color.inkFaint} numberOfLines={1}>
                {word}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Two options side by side, like 60 / 90 minutes. */
export function Toggle<T extends string | number>({ options, value, onChange, label }: { options: { value: T; label: string; caption?: string; disabled?: boolean }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <View style={styles.toggle} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            disabled={o.disabled}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: o.disabled }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            style={[styles.toggleOpt, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }, o.disabled && { opacity: 0.45 }]}>
            <Txt v="headline" tint={on ? look.onPick : color.ink}>
              {o.label}
            </Txt>
            {o.caption ? (
              <Txt v="caption" tint={on ? look.onPick : color.inkDim}>
                {o.caption}
              </Txt>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** How far you'll go: a row of distances. LineUp picks the pitch inside it. */
export function RadiusPicker({ value, onChange }: { value: number; onChange: (km: number) => void }) {
  return (
    <View style={styles.radii} accessibilityRole="radiogroup" accessibilityLabel="How far you’ll travel">
      {KICKOFF_RADII.map((km) => {
        const on = km === value;
        return (
          <Pressable
            key={km}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`Within ${km} kilometres`}
            onPress={() => {
              tap();
              onChange(km);
            }}
            style={[styles.radius, frosted(), on && { backgroundColor: look.pick, borderColor: look.pick }]}>
            <Txt tint={on ? look.onPick : color.ink} style={styles.km}>
              {km}
            </Txt>
            <Txt v="caption" tint={on ? look.onPick : color.inkDim}>
              km
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}


/* ---------- A game in shares ---------- */

/** How many have paid, as a bar that fills with lime. */
export function ShareMeter({ game, dark }: { game: SlotGame; dark?: boolean }) {
  const paid = paidCount(game);
  const all = seats(game);
  const fill = useAnimatedStyle(() => ({ width: withSpring(`${Math.round((paid / all) * 100)}%`, spring.press) }), [paid, all]);
  return (
    <View style={{ gap: 6 }} accessible accessibilityRole="progressbar" accessibilityLabel={`${paid} of ${all} shares paid`} accessibilityValue={{ min: 0, max: all, now: paid }}>
      <View style={[styles.meter, dark && { backgroundColor: color.boardLine }]}>
        <Animated.View style={[styles.meterFill, fill]} />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Txt v="label" tint={dark ? color.onBoard : color.ink} style={{ fontFamily: font.bodySemi }}>
          {paid} of {all} paid
        </Txt>
        <Txt v="label" tint={dark ? color.onBoardDim : color.inkDim}>
          {game.spots.length < all ? `${all - game.spots.length} spots open` : paid < all ? `${all - paid} to pay` : 'Everyone’s in'}
        </Txt>
      </View>
    </View>
  );
}

const viaWord: Record<Spot['via'], string> = { host: 'Host', friend: 'Friend', team: 'Team', solo: 'Solo' };

function SpotRow({ spot, game }: { spot: Spot; game: SlotGame }) {
  const p = useLineUp((s) => s.players[spot.playerId]);
  const now = useNow(30_000);
  const name = spot.playerId === ME_ID ? 'You' : (p?.name ?? 'Player');
  const left = spot.payBy && !spot.paidAt ? Math.max(0, Math.round((spot.payBy - now) / 60_000)) : null;
  const status = spot.paidAt ? 'Paid' : left != null ? `Pays in ${left} min` : 'Paying';
  return (
    <View style={styles.spot} accessible accessibilityLabel={`${name}, ${viaWord[spot.via]}, ${status}`}>
      <View style={[styles.shirtChip, { backgroundColor: game.kits?.[spot.side] ?? color.surfaceAlt }]}>
        <Txt style={[styles.shirtNum, { color: game.kits ? kitInk(game.kits[spot.side]) : color.ink }]}>{spot.shirt ?? ''}</Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt v="label" tint={color.ink} numberOfLines={1} style={{ fontFamily: font.bodySemi }}>
          {name}
        </Txt>
        <Txt v="caption" numberOfLines={1}>
          {spot.position ? positionName[spot.position] : (p?.position ?? '')}
          {spot.via === 'solo' ? ', added by LineUp' : spot.via === 'host' ? (game.kind === 'kickoff' ? ', captain' : ', host') : ''}
        </Txt>
      </View>
      <View style={[styles.paid, spot.paidAt ? { backgroundColor: color.goSoft } : { backgroundColor: color.surfaceAlt }]}>
        <Icon name={spot.paidAt ? 'check' : 'timer-sand'} size={12} tint={spot.paidAt ? color.go : color.inkDim} />
        <Txt v="caption" tint={spot.paidAt ? color.go : color.inkDim} style={{ fontFamily: font.bodySemi }}>
          {status}
        </Txt>
      </View>
    </View>
  );
}

/** One side of the pitch: who's on it, and what's still open. */
export function SideList({ game, side }: { game: SlotGame; side: Side }) {
  const teams = useLineUp((s) => s.teams);
  const spots = onSide(game, side);
  const team = side === 'A' ? (game.teamId ? teams[game.teamId] : undefined) : game.teamB ? teams[game.teamB] : undefined;
  const open = game.perSide - spots.length;
  const core = coreOn(game, side);
  const need = game.kind === 'kickoff' ? Math.max(0, teamCore(game.perSide) - core) : 0;
  const title = game.kind === 'kickoff' ? (team?.name ?? (side === 'B' ? 'Waiting for a team' : 'Side A')) : `${kitName(game.kits?.[side])} side`;
  return (
    <View style={[styles.side, frosted()]}>
      <View style={styles.sideHead}>
        <View style={[styles.sideDot, { backgroundColor: game.kits?.[side] ?? team?.kit ?? (side === 'A' ? color.accent : color.ink) }]} />
        <Txt v="headline" style={{ flex: 1 }} numberOfLines={1}>
          {title}
        </Txt>
        <Txt v="label" style={{ fontVariant: ['tabular-nums'] }}>
          {spots.length}/{game.perSide}
        </Txt>
      </View>
      {spots.map((s) => (
        <SpotRow key={s.playerId} spot={s} game={game} />
      ))}
      {Array.from({ length: Math.max(0, open) }, (_, i) => {
        const solo = game.kind === 'kickoff' && i >= need;
        return (
          <View key={`open-${i}`} style={styles.openSpot}>
            <Icon name={solo ? 'account-search-outline' : 'account-plus-outline'} size={18} tint={color.inkFaint} />
            <Txt v="label" style={{ flex: 1 }}>
              {game.kind === 'kickoff' ? (solo ? (need ? 'Solo spot: LineUp fills it once the team is in' : 'Solo spot: LineUp is finding someone') : side === 'B' && !game.teamB ? 'For the team that takes this on' : 'Teammate') : 'Open spot'}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

/** A game in a list: where, when, how full. */
export function GameCard({ game, action }: { game: SlotGame; action?: { label: string; onPress: () => void } }) {
  const turf = useLineUp((s) => s.turfs[game.turfId]);
  const team = useLineUp((s) => (game.teamId ? s.teams[game.teamId] : undefined));
  const paid = paidCount(game);
  const state = game.status === 'confirmed' ? 'Booked' : game.status === 'cancelled' ? 'Cancelled' : 'Filling';
  const open = () => router.push({ pathname: '/squad/[id]', params: { id: game.id } });
  const players = game.spots.length || game.playerCount || 0;
  return (
    <View style={[styles.gameCard, frosted()]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${game.kind === 'kickoff' ? 'Kickoff' : 'Squad game'} at ${turf?.name}, ${nightLabel(game.date)} ${hourLabel(game.hour)}. ${state}, ${paid} of ${seats(game)} paid`}
        onPress={open}
        style={({ pressed }) => [styles.gameMain, pressed && { opacity: 0.8 }]}>
        <View style={styles.gameTime}>
          <Txt v="caption" tint={color.onAccent} style={{ fontFamily: font.bodySemi }}>
            {nightLabel(game.date)}
          </Txt>
          <Txt tint={color.onAccent} style={{ fontFamily: font.display, fontSize: 22, lineHeight: 26 }}>
            {hourLabel(game.hour)}
          </Txt>
        </View>
        <View style={{ flex: 1, gap: 4, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Txt v="caption" tint={color.accent} style={{ fontFamily: font.bodySemi }}>
              {game.kind === 'kickoff' ? 'KICKOFF' : 'SQUAD'}
            </Txt>
            <Txt v="caption">
              {game.perSide}-a-side, {game.minutes} min
            </Txt>
          </View>
          <Txt v="headline" numberOfLines={1}>
            {game.kind === 'kickoff' && team ? team.name : turf?.name}
          </Txt>
          <Txt v="label" numberOfLines={1}>
            {game.kind === 'kickoff' ? `${turf?.name}, ` : ''}
            {state !== 'Filling' ? state : game.spots.length ? `${paid} of ${seats(game)} paid, ${taka(game.share)} each` : `${players} in, ${taka(game.share)} each`}
          </Txt>
        </View>
        {action ? null : <Icon name="chevron-right" tint={color.inkFaint} />}
      </Pressable>
      {action ? <Button compact label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

/* ---------- Credit ---------- */

/** Your credit, as taka off your next share. Opens Invite friends. */
export function CreditPill() {
  const credit = useBook(creditBalance);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={credit > 0 ? `${taka(credit)} off your next game. Invite friends for more` : 'Invite friends for credit'}
      onPress={() => router.push('/invite')}
      style={({ pressed }) => [styles.creditPill, frosted(), pressed && { transform: [{ scale: 0.97 }] }]}>
      <Icon name="tag-outline" size={18} tint={color.accent} />
      <Txt v="headline" style={{ fontFamily: font.display, fontSize: 20, lineHeight: 24 }}>
        {taka(credit)}
      </Txt>
      <Txt v="caption">off</Txt>
      <Icon name="chevron-right" size={16} tint={color.inkFaint} />
    </Pressable>
  );
}

/* ---------- Inviting ---------- */

type ShareApp = 'messenger' | 'whatsapp' | 'instagram' | 'more';

/** Opens Messenger, WhatsApp or Instagram with the link, or the phone's share sheet. */
export async function shareTo(app: ShareApp, url: string, text: string) {
  const msg = `${text} ${url}`;
  const native: Record<Exclude<ShareApp, 'more' | 'instagram'>, string> = {
    messenger: `fb-messenger://share/?link=${encodeURIComponent(url)}`,
    whatsapp: `whatsapp://send?text=${encodeURIComponent(msg)}`,
  };
  const web: Record<Exclude<ShareApp, 'more' | 'instagram'>, string> = {
    messenger: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    whatsapp: `https://wa.me/?text=${encodeURIComponent(msg)}`,
  };
  try {
    if (app === 'messenger' || app === 'whatsapp') {
      if (Platform.OS !== 'web' && (await Linking.canOpenURL(native[app]))) return void (await Linking.openURL(native[app]));
      return void (await Linking.openURL(web[app]));
    }
    // Instagram has no share link for text: its DMs pick it up from the share sheet.
    await Share.share({ message: msg, url, title: 'Play on LineUp' });
  } catch {
    useLineUp.getState().showToast('Couldn’t open that app. Copy the link instead');
  }
}

const APPS: { app: ShareApp; label: string; icon: IconName; tint: string }[] = [
  { app: 'messenger', label: 'Messenger', icon: 'facebook-messenger', tint: '#0A84FF' },
  { app: 'whatsapp', label: 'WhatsApp', icon: 'whatsapp', tint: '#25D366' },
  { app: 'instagram', label: 'Instagram', icon: 'instagram', tint: '#E1306C' },
  { app: 'more', label: 'More', icon: 'share-variant', tint: color.inkDim },
];

/** A row of share targets for an invite link. */
export function ShareRow({ url, text, onShared }: { url: string; text: string; onShared?: () => void }) {
  return (
    <View style={styles.shareRow}>
      {APPS.map((a) => (
        <Pressable
          key={a.app}
          accessibilityRole="button"
          accessibilityLabel={`Share the link on ${a.label}`}
          onPress={async () => {
            tap();
            await shareTo(a.app, url, text);
            onShared?.();
          }}
          style={({ pressed }) => [styles.shareBtn, pressed && { transform: [{ scale: 0.95 }] }]}>
          <View style={[styles.shareIcon, frosted()]}>
            <Icon name={a.icon} size={24} tint={a.tint} />
          </View>
          <Txt v="caption" tint={color.ink}>
            {a.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** The link itself, tappable to copy. */
export function LinkField({ url }: { url: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Copy invite link, ${url}`}
      onPress={async () => {
        tap('success');
        try {
          if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) await navigator.clipboard.writeText(url);
          else await Share.share({ message: url });
          useLineUp.getState().showToast('Link copied');
        } catch {
          useLineUp.getState().showToast(url);
        }
      }}
      style={[styles.link, frosted()]}>
      <Icon name="link-variant" size={18} tint={color.accent} />
      <Txt v="label" tint={color.ink} numberOfLines={1} style={{ flex: 1, fontFamily: font.bodySemi }}>
        {url.replace(/^https:\/\//, '')}
      </Txt>
      <Txt v="label" tint={color.accent} style={{ fontFamily: font.bodySemi }}>
        Copy
      </Txt>
    </Pressable>
  );
}

/** Connect Facebook: friends who play on LineUp show up here, ready to add. */
export function FacebookCard({ compact }: { compact?: boolean }) {
  const facebook = useBook((s) => s.facebook);
  const connect = useBook((s) => s.connectFacebook);
  const [busy, setBusy] = useState(false);
  if (facebook) return null;
  return (
    <View style={[styles.fb, frosted()]}>
      <View style={styles.fbIcon}>
        <Icon name="facebook" size={22} tint="#FFFFFF" />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="headline">Find friends from Facebook</Txt>
        {!compact ? <Txt v="label">See which friends play on LineUp and add them in one tap. We never post for you.</Txt> : null}
      </View>
      <Button
        compact
        kind="secondary"
        label={busy ? 'Connecting…' : 'Connect'}
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          const { connectFacebookFriends } = await import('@/auth/social');
          const r = await connectFacebookFriends();
          setBusy(false);
          if (r.error) useLineUp.getState().showToast(r.error);
          else {
            connect();
            tap('success');
            useLineUp.getState().showToast(r.found ? `${r.found} friends from Facebook are on LineUp` : 'Facebook connected');
          }
        }}
      />
    </View>
  );
}

/** Pick friends (or teammates) to add to a game. */
export function FriendPicker({ open, onClose, pool, max, onAdd, title }: { open: boolean; onClose: () => void; pool: string[]; max: number; onAdd: (ids: string[]) => void; title: string }) {
  const players = useLineUp((s) => s.players);
  const [picked, setPicked] = useState<string[]>([]);
  const close = () => {
    setPicked([]);
    onClose();
  };
  return (
    <Sheet open={open} title={title} onClose={close}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <FacebookCard compact />
        {pool.length ? (
          <View style={{ gap: space.xs }}>
            {pool.map((id) => {
              const p = players[id];
              if (!p) return null;
              const on = picked.includes(id);
              const full = !on && picked.length >= max;
              return (
                <Pressable
                  key={id}
                  disabled={full}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: full }}
                  accessibilityLabel={`${p.name}, @${p.handle.replace(/^@/, '')}, ${p.position}`}
                  onPress={() => {
                    tap();
                    setPicked((x) => (on ? x.filter((y) => y !== id) : [...x, id]));
                  }}
                  style={[styles.friend, on && { backgroundColor: color.accentSoft, borderColor: color.accent }, full && { opacity: 0.45 }]}>
                  <Avatar name={p.name} sizePx={40} kit={p.kit} />
                  <View style={{ flex: 1 }}>
                    <Txt v="headline">{p.name}</Txt>
                    <Txt v="label">
                      @{p.handle.replace(/^@/, '')}, {p.position}, {p.area}
                    </Txt>
                  </View>
                  <Icon name={on ? 'check-circle' : 'plus-circle-outline'} tint={on ? color.accent : color.inkFaint} />
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Txt v="dim">No friends to add yet. Share the link, or connect Facebook to find friends who play.</Txt>
        )}
        <Txt v="caption">
          {max > 0 ? `Room for ${max}. ` : ''}Each friend pays their own share from their phone.
        </Txt>
        <Button
          icon="account-multiple-plus"
          label={picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'player' : 'players'}` : 'Pick players'}
          disabled={!picked.length}
          onPress={() => {
            onAdd(picked);
            close();
          }}
        />
      </View>
    </Sheet>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    strip: { gap: space.sm, paddingRight: space.lg },
    night: { minWidth: 76, minHeight: 64, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md + 4, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, justifyContent: 'center', gap: 2 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    slot: { flexGrow: 1, flexBasis: '30%', minHeight: 72, padding: space.md, borderRadius: radius.md + 4, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, justifyContent: 'center', gap: 4 },
    slotOff: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: color.line },
    slotHour: { fontFamily: font.display, fontSize: 22, lineHeight: 26 },
    slotState: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    toggle: { flexDirection: 'row', gap: space.sm },
    radii: { flexDirection: 'row', gap: space.sm },
    radius: { flex: 1, minHeight: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md + 4, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    km: { fontFamily: font.display, fontSize: 24, lineHeight: 28 },
    toggleOpt: { flex: 1, minHeight: 56, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md + 4, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, justifyContent: 'center' },
    meter: { height: 10, borderRadius: 5, backgroundColor: color.surfaceAlt, overflow: 'hidden' },
    meterFill: { height: '100%', borderRadius: 5, backgroundColor: color.accent },
    side: { flex: 1, minWidth: 260, gap: space.sm, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    sideHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingBottom: space.xs },
    sideDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: color.lineStrong },
    shirtChip: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.lineStrong },
    shirtNum: { fontFamily: font.display, fontSize: 16, lineHeight: 20 },
    spot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
    paid: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.sm, paddingVertical: 4, borderRadius: radius.pill },
    openSpot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.sm, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: color.lineStrong },
    gameCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    gameMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md, minWidth: 0 },
    gameTime: { width: 72, minHeight: 64, borderRadius: radius.md + 2, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center', paddingVertical: space.xs },
    creditPill: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    shareRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
    shareBtn: { flex: 1, alignItems: 'center', gap: 6, minHeight: 72 },
    shareIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge, alignItems: 'center', justifyContent: 'center' },
    link: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    fb: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: look.edge },
    fbIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1877F2', alignItems: 'center', justifyContent: 'center' },
    friend: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, padding: space.sm, borderRadius: radius.md + 4, borderWidth: 1, borderColor: 'transparent' },
  }),
);
