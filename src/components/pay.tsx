import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { backendEnabled, problem } from '@/backend/client';
import { refresh } from '@/backend/sync';
import type { WalletMethod } from '@/data/types';
import { checkout, confirmTest, type Order } from '@/payments/checkout';
import { useLineUp } from '@/store/useLineUp';
import { themed } from '@/theme/scheme';
import { color, font, radius, space } from '@/theme/tokens';

import { Button, Icon, Sheet, taka, tap, Txt, type IconName } from './ui';

export const methodIcons: Record<WalletMethod, IconName> = {
  bKash: 'cellphone',
  Nagad: 'cellphone-wireless',
  Rocket: 'rocket-launch-outline',
  Card: 'credit-card-outline',
  Bank: 'bank-outline',
  'Bangla QR': 'qrcode',
  Credit: 'tag-outline',
};

const TEST_METHODS: WalletMethod[] = ['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Bangla QR'];

type Phase = { k: 'ready' } | { k: 'working' } | { k: 'test'; txn?: string } | { k: 'done'; method: WalletMethod; paid: number; off: number } | { k: 'error'; message: string };

/**
 * One way to pay in LineUp: the gateway's secure checkout (bKash, Nagad,
 * Rocket, cards, banks, Bangla QR). There's no balance to pay from. A
 * discount, when there is one, is shown and already taken off `amount`.
 */
export function PaySheet({
  open,
  onClose,
  amount,
  title,
  kind,
  orderId,
  onPaid,
  order,
  discount = 0,
}: {
  open: boolean;
  onClose: () => void;
  /** What's charged, after any discount. */
  amount: number;
  /** What it's for, as the receipt will say it. */
  title: string;
  kind: 'share' | 'booking' | 'membership' | 'entry' | 'qr';
  orderId?: string;
  /** Runs once the money is confirmed. */
  onPaid: (p: { method: WalletMethod; ref?: string }) => void;
  /**
   * What the server charges for, when the app has a backend: it looks the
   * price up itself. A function runs first, to make what's being paid for.
   */
  order?: Order | (() => Promise<Order>);
  /** Taka of credit taken off the price, shown on the receipt. */
  discount?: number;
}) {
  const me = useLineUp((s) => s.session);
  const [phase, setPhase] = useState<Phase>({ k: 'ready' });

  const close = () => {
    setPhase({ k: 'ready' });
    onClose();
  };

  const settled = (method: WalletMethod, ref: string) => {
    if (backendEnabled) void refresh();
    tap('success');
    // What was paid, kept as it was: the credit is spent the moment this lands.
    setPhase({ k: 'done', method, paid: amount, off: discount });
    onPaid({ method, ref });
  };

  const pay = async () => {
    setPhase({ k: 'working' });
    try {
      const o = typeof order === 'function' ? await order() : order;
      if (backendEnabled && !o) throw new Error('This can’t be paid for in the app yet.');
      const r = await checkout({ amount, purpose: title, orderId: orderId ?? `${kind}-${Date.now()}`, customer: { name: me?.name ?? 'LineUp player', phone: '' }, order: o });
      if (r.kind === 'test') setPhase({ k: 'test', txn: r.txn });
      else if (r.kind === 'paid') settled(r.method, r.ref);
      else if (r.kind === 'cancelled') setPhase({ k: 'ready' });
      else setPhase({ k: 'error', message: r.message });
    } catch (e) {
      setPhase({ k: 'error', message: problem(e) });
    }
  };

  /** Test mode on a development server: marked paid, as the gateway would. */
  const testPay = (m: WalletMethod) => {
    setPhase({ k: 'working' });
    if (backendEnabled && phase.k === 'test' && phase.txn) {
      const txn = phase.txn;
      confirmTest(txn)
        .then(() => settled(m, txn))
        .catch((e) => setPhase({ k: 'error', message: problem(e) }));
      return;
    }
    setTimeout(() => settled(m, `TEST-${Date.now().toString().slice(-8)}`), 900);
  };

  return (
    <Sheet open={open} title={phase.k === 'done' ? 'Paid' : `Pay ${taka(amount)}`} onClose={close}>
      <View style={styles.body}>
        {phase.k === 'done' ? (
          <View style={styles.centre}>
            <View style={styles.tick}>
              <Icon name="check" size={30} tint={color.onAccent} />
            </View>
            <Txt v="title" style={{ fontFamily: font.display, fontSize: 40, lineHeight: 44 }}>
              {taka(phase.paid)}
            </Txt>
            <Txt v="dim" style={{ textAlign: 'center' }}>
              {title}. Paid with {phase.method}
              {phase.off ? `, ${taka(phase.off)} off with your credit` : ''}.
            </Txt>
            <Button label="Done" style={{ alignSelf: 'stretch' }} onPress={close} />
          </View>
        ) : phase.k === 'working' ? (
          <View style={[styles.centre, { paddingVertical: space.xxl }]}>
            <ActivityIndicator color={color.accent} />
            <Txt v="dim">Opening secure checkout…</Txt>
          </View>
        ) : phase.k === 'test' ? (
          <View style={{ gap: space.md }}>
            <View style={styles.testBanner} accessibilityRole="alert">
              <Icon name="flask-outline" size={18} tint={color.warn} />
              <Txt v="label" tint={color.warn} style={{ flex: 1 }}>
                Test mode. The payment gateway isn’t connected here, so no money moves. Pick how you’d pay.
              </Txt>
            </View>
            <View style={styles.grid}>
              {TEST_METHODS.map((m) => (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityLabel={`Pay ${taka(amount)} with ${m}, test mode`}
                  onPress={() => testPay(m)}
                  style={({ pressed }) => [styles.method, pressed && { backgroundColor: color.surfaceAlt }]}>
                  <Icon name={methodIcons[m]} tint={color.ink} />
                  <Txt v="label" tint={color.ink}>
                    {m}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <Button kind="ghost" label="Back" onPress={() => setPhase({ k: 'ready' })} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            <View style={styles.receipt}>
              <Txt v="dim" style={{ flex: 1 }}>
                {title}
              </Txt>
              <Txt v="headline" style={styles.num}>
                {taka(amount + discount)}
              </Txt>
            </View>
            {discount ? (
              <View style={styles.receipt}>
                <View style={styles.row}>
                  <Icon name="tag-outline" size={16} tint={color.accent} />
                  <Txt v="label" tint={color.ink}>
                    Your credit
                  </Txt>
                </View>
                <Txt v="headline" tint={color.go} style={styles.num}>
                  −{taka(discount)}
                </Txt>
              </View>
            ) : null}
            <View style={styles.option}>
              <View style={styles.optionIcon}>
                <Icon name="shield-lock-outline" tint={color.ink} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt v="headline">bKash, Nagad, card or bank</Txt>
                <Txt v="label">Secure checkout. Rocket and Bangla QR too.</Txt>
              </View>
            </View>
            {phase.k === 'error' ? (
              <Txt v="label" tint={color.live} accessibilityRole="alert">
                {phase.message}
              </Txt>
            ) : null}
            <Button icon="lock-outline" label={`Pay ${taka(amount)}`} onPress={pay} />
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    body: { padding: space.lg, gap: space.md },
    centre: { alignItems: 'center', gap: space.md },
    tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
    testBanner: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.warnSoft },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    method: { width: '31.5%', minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: radius.md, borderWidth: 1, borderColor: color.line, backgroundColor: color.surface },
    receipt: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
    num: { fontVariant: ['tabular-nums'] },
    option: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.accent, backgroundColor: color.accentSoft },
    optionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  }),
);
