import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, { FadeIn, FadeInDown, FadeInUp, useAnimatedStyle, useSharedValue, withRepeat, withTiming, ZoomIn } from 'react-native-reanimated';

import { backendEnabled } from '@/backend/client';
import { Art } from '@/components/art';
import { MachineArt, type MachineScreen } from '@/components/machine';
import { Button, Empty, Icon, Screen, tap, Txt, type IconName } from '@/components/ui';
import type { ShopItem, WalletApp } from '@/data/types';
import { useNow } from '@/hooks/useNow';
import { useVend, VEND_WINDOW_MS, type Proximity } from '@/iot/useVend';
import { handoffCopy, WALLET_ORDER, WALLETS } from '@/payments/wallets';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space, vivid } from '@/theme/tokens';

/** "Within 4 m", "Looking…", or why Bluetooth isn't helping, with a pulse while it searches. */
function Nearby({ prox, kind }: { prox: Proximity; kind: 'bluetooth' | 'demo' | 'none' }) {
  const pulse = useSharedValue(0);
  const searching = prox.k === 'searching' || (prox.k === 'near' && !prox.linked);
  useEffect(() => {
    pulse.set(searching ? withRepeat(withTiming(1, { duration: 1400 }), -1, false) : 0);
  }, [searching, pulse]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.5 * (1 - pulse.get()), transform: [{ scale: 1 + pulse.get() * 0.9 }] }));

  const [icon, title, body]: [IconName, string, string] =
    prox.k === 'near'
      ? ['bluetooth-connect', 'Nearby vending machine', `Within ${prox.metres} m${prox.linked ? ', connected' : ', connecting…'}`]
      : prox.k === 'searching'
        ? ['bluetooth', 'Looking for the machine…', 'Stand near it with Bluetooth on']
        : prox.k === 'away'
          ? ['bluetooth-off', 'Not in range yet', 'Walk up to it. You can still pay: it gets your order over its own internet.']
          : prox.why === 'off'
            ? ['bluetooth-off', 'Bluetooth is off', 'Turn it on to connect to the machine. Paying still works without it.']
            : prox.why === 'denied'
              ? ['bluetooth-off', 'Bluetooth isn’t allowed', 'Allow it for LineUp in Settings to connect. Paying still works.']
              : kind === 'none' && Platform.OS === 'web'
                ? ['cellphone-wireless', 'Bluetooth is in the phone app', 'On your phone, LineUp connects to the machine directly.']
                : ['wifi', 'Over the internet', 'This build has no Bluetooth, so the machine gets your order online.'];
  return (
    <View style={styles.nearby} accessible accessibilityLabel={`${title}. ${body}`}>
      <View style={styles.nearIcon}>
        <Animated.View style={[styles.nearRing, ring]} />
        <Icon name={icon} size={22} tint={prox.k === 'near' ? color.onAccent : color.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="headline">{title}</Txt>
        <Txt v="caption">{body}</Txt>
      </View>
    </View>
  );
}

/**
 * A volt leader line from the QR on the cooler's screen to a short note:
 * point the camera at it and LineUp opens this machine and links over
 * Bluetooth. Once linked, it says so.
 */
function LinkPointer({ linked, machineWidth }: { linked: boolean; machineWidth: number }) {
  return (
    <View style={[styles.pointer, { marginLeft: -machineWidth * 0.3, marginTop: machineWidth * 0.44 }]} accessible accessibilityLabel={linked ? 'Linked to this cooler' : 'Linking to this cooler. If it stalls, scan the QR on its screen.'}>
      <View style={styles.leader}>
        <View style={styles.leaderDot} />
        <View style={styles.leaderLine} />
      </View>
      <View style={styles.pointerCard}>
        <View style={styles.pointerHead}>
          <Icon name={linked ? 'link-variant' : 'qrcode-scan'} size={16} tint={linked ? color.go : color.accent} />
          <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
            {linked ? 'Linked' : 'Linking…'}
          </Txt>
        </View>
        <Txt v="caption">{linked ? 'Your phone is talking to this cooler.' : 'Connecting over Bluetooth. If it stalls, scan the QR on the cooler.'}</Txt>
      </View>
    </View>
  );
}

/** One drink in the machine: big art, the price you'll pay, what's left. */
function Product({ item, selected, onPress }: { item: ShopItem; selected: boolean; onPress: () => void }) {
  const out = item.stock <= 0;
  const t = vivid[item.tone];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: out }}
      accessibilityLabel={`${item.name}, ${item.detail}. ৳${item.price}. ${out ? 'Sold out' : `${item.stock} left`}. Slot ${item.slot}`}
      disabled={out}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.product, selected && styles.productOn, out && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.97 }] }]}>
      <View style={[styles.productArt, { backgroundColor: t.to }]}>
        <Art kind={item.art} size={84} tone={item.tone} />
        <View style={styles.slot}>
          <Txt v="caption" tint="#FFFFFF" style={{ fontFamily: font.bodySemi }}>
            {item.slot}
          </Txt>
        </View>
      </View>
      <View style={{ flex: 1, gap: 2, paddingHorizontal: space.md, paddingBottom: space.md }}>
        <Txt v="headline" numberOfLines={2}>
          {item.name}
        </Txt>
        <Txt v="caption" numberOfLines={1}>
          {item.detail.split(',')[0]}
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 4 }}>
          <Txt style={styles.price}>৳{item.price}</Txt>
          <Txt v="caption" tint={out ? color.live : item.stock <= 3 ? color.warn : color.inkFaint}>
            {out ? 'Sold out' : `${item.stock} left`}
          </Txt>
        </View>
      </View>
      {selected ? (
        <Animated.View entering={ZoomIn.springify()} style={styles.check}>
          <Icon name="check" size={16} tint={color.onAccent} />
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

/** bKash, Nagad, Rocket or any bank app. */
function PayWith({ value, onChange }: { value: WalletApp; onChange: (v: WalletApp) => void }) {
  const all: WalletApp[] = WALLET_ORDER;
  return (
    <View style={styles.payRow} accessibilityRole="radiogroup">
      {all.map((k) => {
        const on = value === k;
        const w = WALLETS[k];
        return (
          <Pressable
            key={k}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={w.name}
            onPress={() => {
              tap();
              onChange(k);
            }}
            style={[styles.payChip, on && { borderColor: w.tint, backgroundColor: w.tint }]}>
            <View style={[styles.payDot, { backgroundColor: on ? w.ink : w.tint }]} />
            <Txt v="label" tint={on ? w.ink : color.ink} style={{ fontFamily: font.bodySemi }}>
              {w.name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Three steps: QR on the machine, pay in the wallet, drop. */
function Steps({ at, wallet, onMachine }: { at: 0 | 1 | 2 | 3; wallet: string; onMachine: string }) {
  const rows = [`QR on the machine ${onMachine}`, `Pay in ${wallet}`, 'The machine drops it'];
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((r, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={[styles.step, done && { backgroundColor: color.go, borderColor: color.go }, now && { borderColor: color.accent }]}>
              {done ? <Icon name="check" size={14} tint={color.onAccent} /> : <Txt v="caption" style={{ fontFamily: font.bodySemi }}>{i + 1}</Txt>}
            </View>
            <Txt v={now ? 'headline' : 'label'} tint={done ? color.inkDim : undefined}>
              {r}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * A turf's drinks machine. Pick a drink, then pay one of two ways:
 * bKash (or Nagad, Rocket, any bank app) by scanning the QR the machine puts
 * on its screen. Over Bluetooth the phone
 * finds the machine and carries its signed orders; the machine drops the drink.
 */
export default function Vend() {
  const { machineId, order: fromLink, item: preselected } = useLocalSearchParams<{ machineId: string; order?: string; item?: string }>();
  const machine = useLineUp((s) => s.machines[machineId]);
  const turf = useLineUp((s) => (machine ? s.turfs[machine.turfId] : undefined));
  const all = useLineUp((s) => s.shopItems);
  const pref = useLineUp((s) => s.walletApp);
  const setPref = useLineUp((s) => s.setWalletApp);
  const v = useVend(machineId, fromLink);
  const now = useNow(1000);
  const items = Object.values(all)
    .filter((i) => i.machineId === machineId)
    .sort((a, b) => (a.slot ?? '').localeCompare(b.slot ?? ''));
  const [pick, setPick] = useState<string | null>(preselected ?? null);
  const [pay, setPay] = useState<WalletApp>(pref);
  const [showQr, setShowQr] = useState(false);
  const chosen = pick ? all[pick] : items.find((i) => i.stock > 0);

  if (!machine || !turf) {
    return (
      <Screen back title="Machine not found">
        <Empty icon="fridge-off-outline" art="can" title="This machine isn’t on LineUp" body="Check the id on its sticker, or ask the desk." />
      </Screen>
    );
  }

  const online = !!machine.lastSeen && now - machine.lastSeen < 120_000;
  const linked = v.prox.k === 'near' && v.prox.linked;
  // The QR and its pointer only while a phone is connecting or connected;
  // otherwise the machine shows its usual idle screen.
  const linking = v.prox.k === 'near';
  const status = machine.fault ? { label: 'Needs a look', tint: color.warn } : online || linked ? { label: 'Online', tint: color.go } : { label: 'Offline', tint: color.inkFaint };
  const chilled = !machine.fault && (online || linked) && machine.tempC != null ? `Chilled ${machine.tempC}°C` : null;
  const o = v.order;
  const item = o ? all[o.lines[0]?.itemId] : chosen;
  const walletName = o?.method === 'LineUp wallet' ? 'LineUp' : (o?.method ?? WALLETS[pay].name);

  const screen: MachineScreen =
    v.phase === 'pay' ? { k: 'qr', value: v.qr ?? '', amount: o?.total ?? 0, wallet: walletName } : v.phase === 'dropping' ? { k: 'drop', item } : v.phase === 'done' ? { k: 'done', item } : { k: 'idle', link: linking ? `lineup://m/${machine.id}` : undefined };

  const start = () => {
    if (!chosen) return;
    if (pay !== pref) setPref(pay);
    v.buy(chosen.id, pay);
  };

  const footer =
    v.phase === 'pick' ? (
      <View style={{ flex: 1, gap: space.sm }}>
        <Button
          label={!chosen ? 'Sold out' : pay === 'bank' ? `Pay ৳${chosen.price} with a bank app` : `Scan with ${WALLETS[pay].name}  ·  ৳${chosen.price}`}
          icon="qrcode-scan"
          disabled={!chosen || v.busy || !!machine.fault}
          onPress={start}
        />
        <Txt v="caption" style={{ textAlign: 'center' }}>
          {handoffCopy(pay)}
        </Txt>
      </View>
    ) : v.phase === 'pay' ? (
      <View style={{ flex: 1, gap: space.sm }}>
        {Platform.OS !== 'web' && o?.method !== 'Bangla QR' ? <Button label={`Open ${walletName} again`} icon="open-in-app" onPress={v.reopen} /> : null}
        <Button kind="ghost" label="Cancel" onPress={v.cancel} />
      </View>
    ) : v.phase === 'done' || v.phase === 'ended' ? (
      <View style={{ flex: 1, flexDirection: 'row', gap: space.md }}>
        <Button kind="secondary" label="Buy another" onPress={v.reset} style={{ flex: 1 }} />
        <Button label="Done" onPress={() => router.back()} style={{ flex: 1 }} />
      </View>
    ) : undefined;

  return (
    <Screen back glow={1.15} footer={footer}>
      <View style={styles.venue}>
        <Txt v="largeTitle" accessibilityRole="header">
          {turf.name}
        </Txt>
        <View style={styles.spotRow}>
          <Icon name="map-marker-radius-outline" size={18} tint={color.accent} />
          <Txt v="dim" style={{ flex: 1 }}>
            {machine.spot ? `${machine.name}, ${machine.spot.charAt(0).toLowerCase()}${machine.spot.slice(1)}` : machine.name}
          </Txt>
        </View>
        <View style={styles.status} accessible accessibilityLabel={`Machine ${status.label}${machine.fault ? `: ${machine.fault}` : ''}${chilled ? `, ${chilled}` : ''}`}>
          <View style={[styles.statusDot, { backgroundColor: status.tint }]} />
          <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
            {status.label}
          </Txt>
          {chilled ? (
            <>
              <Txt v="label" tint={color.inkFaint}>
                •
              </Txt>
              <Icon name="snowflake" size={14} tint={color.ice} />
              <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi, fontVariant: ['tabular-nums'] }}>
                {chilled}
              </Txt>
            </>
          ) : machine.fault ? (
            <Txt v="label" tint={color.inkDim} numberOfLines={1} style={{ flexShrink: 1 }}>
              • {machine.fault}
            </Txt>
          ) : null}
        </View>
      </View>

      <Animated.View key={v.phase} entering={FadeIn.duration(260)} style={styles.stage}>
        <MachineArt width={v.phase === 'pick' ? 168 : 220} screen={screen} />
        {v.phase === 'pick' && linking ? <LinkPointer linked={linked} machineWidth={168} /> : null}
      </Animated.View>

      {v.phase === 'pick' ? <Nearby prox={v.prox} kind={v.radioKind} /> : null}

      {v.error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {v.error}
        </Txt>
      ) : null}

      {v.phase === 'pick' ? (
        <>
          <Txt v="headline">Pick a drink</Txt>
          <View style={styles.grid} accessibilityRole="radiogroup">
            {items.map((it, i) => (
              <Animated.View key={it.id} entering={FadeInDown.delay(i * 40).springify()} style={styles.cell}>
                <Product item={it} selected={chosen?.id === it.id} onPress={() => setPick(it.id)} />
              </Animated.View>
            ))}
          </View>
          <Txt v="headline">Pay with</Txt>
          <PayWith value={pay} onChange={setPay} />
          {!backendEnabled ? (
            <Txt v="caption">Demo: no money moves. The bank confirms a few seconds after you leave for the wallet app, or on its own in a browser.</Txt>
          ) : null}
        </>
      ) : null}

      {v.phase === 'pay' && o && item ? (
        <Animated.View entering={FadeInUp.springify()} style={{ gap: space.lg }}>
          <View style={{ gap: space.xs }}>
            <Txt v="title">Scan the machine’s screen</Txt>
            <Txt v="dim">
              {o.method === 'Bangla QR' ? 'Open your bank app, tap Scan QR' : `In ${walletName}, tap Scan QR`} and point it at the code on the machine. ৳{o.total} for {item.name.toLowerCase()}.
            </Txt>
          </View>
          <View style={styles.timer} accessible accessibilityLabel={`The QR stays on the machine for ${clock(o.at + VEND_WINDOW_MS - now)}`}>
            <Icon name="timer-sand" size={18} tint={color.ink} />
            <Txt v="label">QR on the machine for {clock(o.at + VEND_WINDOW_MS - now)}</Txt>
          </View>
          <Steps at={1} wallet={walletName} onMachine={linked ? 'over Bluetooth' : 'over the internet'} />
          <Pressable accessibilityRole="button" onPress={() => setShowQr((x) => !x)} hitSlop={8}>
            <Txt v="label" tint={color.accent} style={{ fontFamily: font.bodySemi }}>
              {showQr ? 'Hide the QR' : 'Machine screen not working? Show the QR here'}
            </Txt>
          </Pressable>
          {showQr && v.qr ? (
            <Animated.View entering={FadeIn} style={styles.phoneQr}>
              <QRCode value={v.qr} size={200} color="#0B0D0C" backgroundColor="#FFFFFF" />
              <Txt v="caption" tint="#0B0D0C" style={{ textAlign: 'center' }}>
                Scan this from a friend’s phone. You can’t scan your own screen.
              </Txt>
            </Animated.View>
          ) : null}
          <Txt v="caption">Order {o.code}. Nothing is charged unless you pay in {walletName}.</Txt>
        </Animated.View>
      ) : null}

      {v.phase === 'dropping' && item ? (
        <Animated.View entering={FadeInUp.springify()} style={{ gap: space.lg, alignItems: 'center' }}>
          <Txt v="title" style={{ textAlign: 'center' }}>
            Paid. Dropping your {item.name.toLowerCase()}
          </Txt>
          <Txt v="dim" style={{ textAlign: 'center' }}>
            From slot {item.slot}. Keep your hand out of the tray until it lands.
          </Txt>
          <Steps at={2} wallet={walletName} onMachine={linked ? 'over Bluetooth' : 'over the internet'} />
        </Animated.View>
      ) : null}

      {v.phase === 'done' && o && item ? (
        <Animated.View entering={FadeInUp.springify()} style={{ gap: space.lg }}>
          <View style={{ alignItems: 'center', gap: space.xs }}>
            <Animated.View entering={ZoomIn.springify()} style={styles.doneTick}>
              <Icon name="check-bold" size={30} tint={color.onAccent} />
            </Animated.View>
            <Txt v="title" style={{ textAlign: 'center' }}>
              Grab your {item.name.toLowerCase()}
            </Txt>
            <Txt v="dim">It’s in the tray at the bottom.</Txt>
          </View>
          <View style={styles.receipt}>
            {[
              ['Paid', `৳${o.total} with ${walletName}`],
              ['Machine', `${machine.name}, slot ${item.slot}`],
              ['Order', o.code],
            ].map(([k, val]) => (
              <View key={k} style={styles.receiptRow}>
                <Txt v="label">{k}</Txt>
                <Txt v="label" tint={color.ink} style={{ fontFamily: font.bodySemi }}>
                  {val}
                </Txt>
              </View>
            ))}
          </View>
        </Animated.View>
      ) : null}

      {v.phase === 'ended' && o ? (
        <Animated.View entering={FadeInUp.springify()} style={{ gap: space.sm, alignItems: 'center' }}>
          <Art kind={o.status === 'failed' ? 'coin' : 'qr'} size={72} tone="carbon" />
          <Txt v="title" style={{ textAlign: 'center' }}>
            {o.status === 'failed' ? 'The machine couldn’t drop it' : 'QR cancelled'}
          </Txt>
          <Txt v="dim" style={{ textAlign: 'center' }}>
            {o.status === 'failed'
              ? `Your ৳${o.total} goes back to ${walletName} in 3 to 5 days. The turf has been told.`
              : 'Nothing was charged. If you paid just as it ran out, the money goes back to your wallet.'}
          </Txt>
        </Animated.View>
      ) : null}

    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    venue: { gap: space.sm },
    spotRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
    status: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    stage: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', marginVertical: space.sm },
    pointer: { flexShrink: 1, maxWidth: 190, flexDirection: 'row', alignItems: 'flex-start' },
    leader: { flexDirection: 'row', alignItems: 'center', width: 64, marginTop: 14 },
    leaderDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent, borderWidth: 2, borderColor: color.bg },
    leaderLine: { flex: 1, height: 0, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: color.accent },
    pointerCard: { flex: 1, gap: 2, padding: space.sm, borderRadius: radius.tile, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    pointerHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    nearby: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    nearIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    nearRing: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: color.accent },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    cell: { flexBasis: '47%', flexGrow: 1 },
    product: { flex: 1, borderRadius: radius.tile, backgroundColor: color.glass, borderWidth: 2, borderColor: color.glassLine, overflow: 'hidden', gap: space.sm },
    productOn: { borderColor: color.accent },
    productArt: { height: 112, alignItems: 'center', justifyContent: 'center' },
    slot: { position: 'absolute', top: space.sm, left: space.sm, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: 'rgba(0,0,0,0.35)' },
    price: { fontFamily: font.display, fontSize: 26, lineHeight: 30, color: color.ink },
    check: { position: 'absolute', top: space.sm, right: space.sm, width: 28, height: 28, borderRadius: 14, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    payRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    payChip: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 44, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.lineStrong, backgroundColor: color.glass },
    payDot: { width: 10, height: 10, borderRadius: 5 },
    timer: { flexDirection: 'row', alignItems: 'center', gap: space.sm, alignSelf: 'flex-start', paddingHorizontal: space.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: color.surfaceAlt },
    step: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: color.lineStrong, alignItems: 'center', justifyContent: 'center' },
    phoneQr: { alignSelf: 'center', alignItems: 'center', gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: '#FFFFFF', maxWidth: 260 },
    doneTick: { width: 64, height: 64, borderRadius: 32, backgroundColor: color.go, alignItems: 'center', justifyContent: 'center' },
    receipt: { borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine, padding: space.md, gap: space.sm },
    receiptRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md },
  }),
);
