import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import Animated, { FadeInDown, FadeInUp, LinearTransition, ZoomIn } from 'react-native-reanimated';

import { backendEnabled } from '@/backend/client';
import { Art } from '@/components/art';
import { HeroCluster } from '@/components/hero';
import { Tile } from '@/components/tile';
import { TopUpSheet } from '@/components/topup';
import { Button, Chip, Empty, Icon, IconButton, pts, Screen, Segmented, Sheet, tap, Txt } from '@/components/ui';
import type { ShopItem, ShopLine, ShopOrder } from '@/data/types';
import { useAtTurf } from '@/hooks/useAtTurf';
import { useNow } from '@/hooks/useNow';
import { useTurfy, walletBalance } from '@/store/useTurfy';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

type Cart = Record<string, ShopLine>;
const lineKey = (itemId: string, size?: string) => `${itemId}:${size ?? ''}`;

/** What happens after you pay: a code for the desk, or the machine dropping your drink. */
function Receipt({ order, onClose }: { order: ShopOrder; onClose: () => void }) {
  const items = useTurfy((s) => s.shopItems);
  const markOrder = useTurfy((s) => s.markOrder);
  const live = useTurfy((s) => s.orders[order.id]) ?? order;
  const [vending, setVending] = useState(false);
  const [dropped, setDropped] = useState(live.status === 'dispensed');
  const drinks = live.lines.filter((l) => items[l.itemId]?.kind === 'drink');
  const rentals = live.lines.filter((l) => items[l.itemId]?.kind === 'rental');
  const machine = drinks.length ? items[drinks[0].itemId]?.machine : undefined;

  const dispense = () => {
    tap('heavy');
    setVending(true);
    // The machine hears the order and drops it; here it takes a moment, as it would.
    setTimeout(() => {
      if (!rentals.length) markOrder(live.id, 'dispensed');
      setVending(false);
      setDropped(true);
      tap('success');
    }, 2200);
  };

  return (
    <View style={{ padding: space.lg, gap: space.lg }}>
      <View style={styles.codeCard} accessible accessibilityLabel={`Pickup code ${live.code.split('').join(' ')}`}>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt v="label">Your code</Txt>
          <Txt style={styles.code}>{live.code}</Txt>
          <Txt v="caption">
            {live.total} points paid. {rentals.length ? 'Show this at the desk.' : 'The machine checks it too.'}
          </Txt>
        </View>
        <View style={styles.qr}>
          <QRCode value={`TURFY-ORDER:${live.id}:${live.code}`} size={88} color="#15132B" backgroundColor="#FFFFFF" />
        </View>
      </View>

      {drinks.length ? (
        <View style={styles.machine}>
          <View style={styles.machineWin}>
            {vending ? (
              <Animated.View entering={FadeInDown.springify().damping(9)}>
                <Art kind={items[drinks[0].itemId]?.art ?? 'can'} size={70} tone={items[drinks[0].itemId]?.tone} />
              </Animated.View>
            ) : dropped ? (
              <Animated.View entering={ZoomIn}>
                <Icon name="check-circle" size={44} tint={color.go} />
              </Animated.View>
            ) : (
              <Art kind="can" size={56} tone="berry" />
            )}
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt v="headline">{dropped ? 'Take your drink' : vending ? 'Dropping it now…' : `At ${machine ?? 'the machine'}`}</Txt>
            <Txt v="label">
              {dropped
                ? 'Enjoy. Bin the can on your way out.'
                : drinks.map((l) => `${items[l.itemId]?.name}, slot ${items[l.itemId]?.slot}`).join('. ')}
            </Txt>
            {!dropped ? <Button compact icon="arrow-down-bold-box-outline" label={vending ? 'Dispensing…' : 'Dispense'} disabled={vending} onPress={dispense} style={{ alignSelf: 'flex-start', marginTop: space.xs }} /> : null}
          </View>
        </View>
      ) : null}

      {rentals.length ? (
        <View style={styles.rentals}>
          {rentals.map((l) => {
            const it = items[l.itemId];
            return (
              <View key={lineKey(l.itemId, l.size)} style={styles.rentalRow}>
                <Art kind={it?.art ?? 'ball'} size={40} tone={it?.tone} />
                <Txt v="body" style={{ flex: 1 }}>
                  {l.qty > 1 ? `${l.qty} × ` : ''}
                  {it?.name}
                  {l.size ? `, size ${l.size}` : ''}
                </Txt>
                <Icon name={live.status === 'collected' ? 'check-circle' : 'clock-outline'} tint={live.status === 'collected' ? color.go : color.inkFaint} />
              </View>
            );
          })}
          <Txt v="caption">Pick them up at the desk. Hand everything back when your slot ends.</Txt>
        </View>
      ) : null}
      <Button kind={dropped || !drinks.length ? 'primary' : 'secondary'} label="Done" onPress={onClose} />
    </View>
  );
}

/**
 * Rentals and drinks at a turf, paid with points. Boots, kits, balls,
 * gloves and bibs come from the desk; drinks come from the turf's Bangla QR
 * vending machine. You can look from anywhere, and buy once you're there.
 */
export default function Shop() {
  const { turfId, tab: initial } = useLocalSearchParams<{ turfId: string; tab?: 'rental' | 'drink' }>();
  const now = useNow(30_000);
  const turf = useTurfy((s) => s.turfs[turfId]);
  const all = useTurfy((s) => s.shopItems);
  const balance = useTurfy(walletBalance);
  const buy = useTurfy((s) => s.buyAtTurf);
  const at = useAtTurf(now);
  const [tab, setTab] = useState<'rental' | 'drink'>(initial === 'drink' ? 'drink' : 'rental');
  const [cart, setCart] = useState<Cart>({});
  const [sizing, setSizing] = useState<ShopItem | null>(null);
  const [topUp, setTopUp] = useState(false);
  const [receipt, setReceipt] = useState<ShopOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pretend, setPretend] = useState(false);

  if (!turf) {
    return (
      <Screen back title="Turf not found">
        <Empty icon="store-off-outline" title="This turf isn’t on Turfy" body="Go back and pick another." />
      </Screen>
    );
  }

  const here = at?.turfId === turf.id || pretend;
  const items = Object.values(all).filter((i) => i.turfId === turf.id && i.kind === tab);
  const lines = Object.values(cart);
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const total = lines.reduce((n, l) => n + (all[l.itemId]?.price ?? 0) * l.qty, 0);
  const inCart = (id: string) => lines.filter((l) => l.itemId === id).reduce((n, l) => n + l.qty, 0);
  const short = total - balance;

  const add = (it: ShopItem, size?: string) => {
    if (inCart(it.id) >= it.stock) {
      setError(`Only ${it.stock} ${it.name.toLowerCase()} left here.`);
      return;
    }
    tap();
    setError(null);
    const k = lineKey(it.id, size);
    setCart((c) => ({ ...c, [k]: { itemId: it.id, size, qty: (c[k]?.qty ?? 0) + 1 } }));
  };
  const remove = (k: string) => {
    tap();
    setCart((c) => {
      const cur = c[k];
      if (!cur) return c;
      const { [k]: _gone, ...rest } = c;
      return cur.qty > 1 ? { ...c, [k]: { ...cur, qty: cur.qty - 1 } } : rest;
    });
  };

  const pay = () => {
    if (!here) return setError('Buying opens when you’re at the turf. Check in to your game, or turn on location.');
    if (short > 0) return setTopUp(true);
    const r = buy(turf.id, lines);
    if ('error' in r) return setError(r.error);
    tap('success');
    setCart({});
    setReceipt(useTurfy.getState().orders[r.id] ?? null);
  };

  return (
    <Screen
      back
      glow={1.1}
      footer={
        count ? (
          <Animated.View entering={FadeInUp.springify()} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Txt v="headline">{pts(total)}</Txt>
              <Txt v="caption">
                {count} {count === 1 ? 'thing' : 'things'}
                {short > 0 ? `, ${pts(short)} short` : ''}
              </Txt>
            </View>
            <Button label={short > 0 ? `Top up ${short}` : 'Pay with points'} icon={short > 0 ? 'plus' : 'check'} onPress={pay} style={{ flex: 1.3 }} />
          </Animated.View>
        ) : undefined
      }>
      <HeroCluster
        height={150}
        style={{ marginTop: -space.lg }}
        glow={color.accent}
        items={
          tab === 'rental'
            ? [
                { kind: 'boot', x: 0.5, y: 0.52, size: 120, depth: 1.1, tone: 'violet', rotate: -8 },
                { kind: 'ball', x: 0.16, y: 0.4, size: 58, depth: 1.6 },
                { kind: 'shirt', x: 0.84, y: 0.36, size: 62, depth: 1.4, tone: 'ocean', rotate: 12 },
              ]
            : [
                { kind: 'can', x: 0.5, y: 0.5, size: 116, depth: 1.1, tone: 'berry', rotate: 8 },
                { kind: 'bottle', x: 0.17, y: 0.42, size: 64, depth: 1.6, tone: 'sun', rotate: -10 },
                { kind: 'can', x: 0.84, y: 0.38, size: 58, depth: 1.4, tone: 'coral', rotate: 14 },
              ]
        }
      />
      <View style={{ gap: space.xs }}>
        <Txt v="largeTitle" accessibilityRole="header">
          {tab === 'rental' ? 'Rent gear' : 'Cold drinks'}
        </Txt>
        <Txt v="dim">
          At {turf.name}.{' '}
          {here ? (tab === 'rental' ? 'Collect at the desk with your code.' : 'Tap Dispense at the machine.') : 'You can look now. Buying opens when you’re at the turf.'}
        </Txt>
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={`${pts(balance)}. Buy more points`} onPress={() => setTopUp(true)} style={styles.balance}>
        <Art kind="coin" size={40} />
        <View style={{ flex: 1 }}>
          <Txt v="caption">Your points</Txt>
          <Txt v="headline" style={{ fontFamily: font.display, fontSize: 24, lineHeight: 28 }}>
            {balance.toLocaleString('en-IN')}
          </Txt>
        </View>
        <View style={styles.topUp}>
          <Icon name="qrcode" size={16} tint={color.onAccent} />
          <Txt v="label" tint={color.onAccent} style={{ fontFamily: font.bodySemi }}>
            Buy points
          </Txt>
        </View>
      </Pressable>

      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'rental', label: 'Rent gear' },
          { value: 'drink', label: 'Drinks' },
        ]}
      />

      {error ? (
        <Txt v="label" tint={color.live} accessibilityRole="alert">
          {error}
        </Txt>
      ) : null}
      {!here && !backendEnabled ? (
        <Pressable accessibilityRole="button" onPress={() => setPretend(true)} hitSlop={8}>
          <Txt v="caption" tint={color.accent} style={{ textDecorationLine: 'underline' }}>
            Demo: pretend I’m at {turf.name}
          </Txt>
        </Pressable>
      ) : null}

      <Animated.View layout={LinearTransition} style={styles.grid}>
        {items.map((it, i) => {
          const n = inCart(it.id);
          const out = it.stock <= 0;
          return (
            <Animated.View key={it.id} entering={FadeInDown.delay(i * 40).springify()} style={styles.cell}>
              <Tile
                tone={out ? 'violet' : it.tone}
                art={it.art}
                size="md"
                title={it.name}
                caption={`${it.price} points`}
                badge={out ? 'Out' : it.stock <= 3 ? `${it.stock} left` : n ? `${n} in bag` : undefined}
                label={`${it.name}, ${it.price} points. ${out ? 'Out of stock' : `${it.stock} available`}${n ? `, ${n} in your bag` : ''}`}
                hint={out ? undefined : it.sizes ? 'Pick a size' : 'Adds one to your bag'}
                onPress={out ? undefined : () => (it.sizes ? setSizing(it) : add(it))}
                style={out ? { opacity: 0.45 } : undefined}
              />
              {n ? (
                <View style={styles.qty}>
                  <Txt v="label" tint="#15132B" style={{ fontFamily: font.bodyBold }}>
                    {n}
                  </Txt>
                </View>
              ) : null}
            </Animated.View>
          );
        })}
      </Animated.View>

      {lines.length ? (
        <View style={{ gap: space.sm }}>
          <Txt v="headline">Your bag</Txt>
          {Object.entries(cart).map(([k, l]) => (
            <View key={k} style={styles.bagRow}>
              <Art kind={all[l.itemId]?.art ?? 'ball'} size={36} tone={all[l.itemId]?.tone} />
              <Txt v="body" style={{ flex: 1 }} numberOfLines={1}>
                {all[l.itemId]?.name}
                {l.size ? `, size ${l.size}` : ''}
              </Txt>
              <IconButton icon="minus" label={`One less ${all[l.itemId]?.name}`} filled onPress={() => remove(k)} />
              <Txt v="headline" style={{ minWidth: 20, textAlign: 'center' }}>
                {l.qty}
              </Txt>
              <IconButton icon="plus" label={`One more ${all[l.itemId]?.name}`} filled onPress={() => all[l.itemId] && add(all[l.itemId], l.size)} />
            </View>
          ))}
        </View>
      ) : null}

      <Sheet open={!!sizing} title={sizing ? `${sizing.name}: pick a size` : ''} onClose={() => setSizing(null)}>
        <View style={{ padding: space.lg, gap: space.lg }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {sizing?.sizes?.map((sz) => (
              <Chip
                key={sz}
                label={sz}
                onPress={() => {
                  if (sizing) add(sizing, sz);
                  setSizing(null);
                }}
              />
            ))}
          </View>
          <Txt v="caption">{sizing?.detail}</Txt>
        </View>
      </Sheet>

      <Sheet open={!!receipt} title={receipt && receipt.lines.every((l) => all[l.itemId]?.kind === 'drink') ? 'Paid. Grab your drink' : 'Paid. Collect at the desk'} onClose={() => setReceipt(null)}>
        {receipt ? <Receipt order={receipt} onClose={() => setReceipt(null)} /> : null}
      </Sheet>

      <TopUpSheet open={topUp} onClose={() => setTopUp(false)} need={short > 0 ? short : undefined} />
    </Screen>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    balance: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    topUp: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 40, borderRadius: radius.pill, backgroundColor: color.accent },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
    cell: { flexBasis: '47%', flexGrow: 1 },
    qty: { position: 'absolute', bottom: space.md, right: space.md, width: 30, height: 30, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    bagRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, paddingLeft: space.md, borderRadius: radius.card, backgroundColor: color.glass, borderWidth: 1, borderColor: color.glassLine },
    codeCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: color.surfaceAlt },
    code: { fontFamily: font.display, fontSize: 52, lineHeight: 56, letterSpacing: 6, color: color.ink },
    qr: { padding: 8, borderRadius: radius.md, backgroundColor: '#FFFFFF' },
    machine: { flexDirection: 'row', gap: space.md, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: color.line },
    machineWin: { width: 96, height: 112, borderRadius: radius.md, backgroundColor: color.board, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: space.sm, overflow: 'hidden' },
    rentals: { gap: space.sm },
    rentalRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  }),
);
