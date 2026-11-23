import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { backendEnabled, problem } from '@/backend/client';
import { payWithWallet, refresh } from '@/backend/sync';
import type { WalletMethod, WalletTxn } from '@/data/types';
import { checkout, confirmTest, paymentMethods, type Order, type PaymentMethods } from '@/payments/checkout';
import { useLineUp, walletBalance } from '@/store/useLineUp';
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
  Wallet: 'wallet-outline',
};

/** An order id when the caller didn't give one: what it's for and when. */
const orderIdFor = (kind: string) => `${kind}-${Date.now()}`;

const TEST_METHODS: WalletMethod[] = ['bKash', 'Nagad', 'Rocket', 'Card', 'Bank', 'Bangla QR'];

type Phase = { k: 'choose' } | { k: 'working' } | { k: 'test'; txn?: string } | { k: 'done'; method: WalletMethod } | { k: 'error'; message: string };

/**
 * One way to pay everywhere in LineUp: from your balance, straight from bKash,
 * or through SSLCommerz (Nagad, Rocket, cards, banks, and bKash too). Top-ups
 * here use bKash or SSLCommerz; the Bangla QR top-up is its own sheet.
 * The online options are the ones the server offers (GET /api/payments/methods).
 * Records the money movement in the wallet, then calls `onPaid`.
 */
export function PaySheet({
  open,
  onClose,
  amount,
  title,
  kind,
  orderId,
  onPaid,
  amountOptions,
  order,
  note,
}: {
  open: boolean;
  onClose: () => void;
  amount: number;
  /** What it's for, as the receipt will say it. */
  title: string;
  kind: WalletTxn['kind'];
  /** Your order id. Made up from the kind and time if you leave it out. */
  orderId?: string;
  /** Runs once the money is confirmed. */
  onPaid: (p: { method: WalletMethod; ref?: string }) => void;
  /** For top-ups: amounts to pick from. */
  amountOptions?: number[];
  /**
   * What the server charges for, when the app has a backend: it looks the price
   * up itself. A function runs first, to make the membership or cup entry
   * that's being paid for.
   */
  order?: Order | (() => Promise<Order>);
  /** One plain line above the Pay button: what happens to the money if things don't go ahead. */
  note?: string;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const amt = chosen ?? amount;
  const balance = useLineUp(walletBalance);
  const me = useLineUp((s) => s.session);
  const topUp = useLineUp((s) => s.topUp);
  const spend = useLineUp((s) => s.spend);
  const isTopUp = kind === 'topup';
  const canWallet = !isTopUp && balance >= amt;
  const [source, setSource] = useState<'wallet' | 'bkash' | 'gateway' | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: 'choose' });
  const [offered, setOffered] = useState<PaymentMethods | null>(null);
  useEffect(() => {
    if (open) void paymentMethods().then(setOffered);
  }, [open]);
  const bkashOn = !!offered && offered.bkash !== 'off';
  const sslOn = !offered || offered.sslcommerz !== 'off';
  const pick = source ?? (canWallet ? 'wallet' : bkashOn ? 'bkash' : 'gateway');
  const online = pick === 'bkash' ? 'bkash' : 'sslcommerz';
  const onlineName = pick === 'bkash' ? 'bKash' : 'SSLCommerz';

  const close = () => {
    setPhase({ k: 'choose' });
    setSource(null);
    setChosen(null);
    onClose();
  };

  /** Money arrived online (bKash or SSLCommerz): top-ups stay in the wallet, purchases pass straight through. */
  const settleOnline = (method: WalletMethod, ref: string) => {
    if (backendEnabled) {
      // The server recorded it when the gateway confirmed; fetch the new balance and records.
      void refresh();
    } else {
      topUp(amt, method, ref);
      if (!isTopUp) spend(amt, title, kind, method);
    }
    tap('success');
    setPhase({ k: 'done', method });
    onPaid({ method, ref });
  };

  /** What the server is being asked to charge for, made first if it doesn't exist yet. */
  const resolveOrder = async (): Promise<Order | undefined> => (typeof order === 'function' ? order() : order);

  const pay = async () => {
    if (backendEnabled) return payLive();
    if (pick === 'wallet') {
      if (!spend(amt, title, kind)) return setPhase({ k: 'error', message: `Your balance is ${taka(balance)}. Top up or pay with bKash, Nagad, a card or your bank.` });
      tap('success');
      setPhase({ k: 'done', method: 'Wallet' });
      onPaid({ method: 'Wallet' });
      return;
    }
    setPhase({ k: 'working' });
    const r = await checkout({ amount: amt, purpose: title, orderId: orderId ?? orderIdFor(kind), customer: { name: me?.name ?? '', phone: me?.phone ?? '' } }, online);
    if (r.kind === 'test') setPhase({ k: 'test' });
    else if (r.kind === 'paid') settleOnline(r.method, r.ref);
    else if (r.kind === 'cancelled') setPhase({ k: 'choose' });
    else setPhase({ k: 'error', message: r.message });
  };

  /** With a backend: the server prices it, takes it from the balance or settles it with bKash or SSLCommerz. */
  const payLive = async () => {
    setPhase({ k: 'working' });
    try {
      const o = await resolveOrder();
      if (!o) throw new Error('This can’t be paid for in the app yet.');
      if (pick === 'wallet') {
        await payWithWallet(o.purpose, o.ref ?? null, o.purpose === 'desk' ? amt : undefined);
        tap('success');
        setPhase({ k: 'done', method: 'Wallet' });
        onPaid({ method: 'Wallet' });
        return;
      }
      const r = await checkout({ amount: amt, purpose: title, orderId: orderId ?? orderIdFor(kind), customer: { name: me?.name ?? '', phone: me?.phone ?? '' }, order: o }, online);
      if (r.kind === 'test') setPhase({ k: 'test', txn: r.txn });
      else if (r.kind === 'paid') settleOnline(r.method, r.ref);
      else if (r.kind === 'cancelled') setPhase({ k: 'choose' });
      else setPhase({ k: 'error', message: r.message });
    } catch (e) {
      setPhase({ k: 'error', message: problem(e) });
    }
  };

  /** Test mode on a development server: the server marks it paid, as the gateway would. */
  const testPay = (m: WalletMethod) => {
    setPhase({ k: 'working' });
    if (backendEnabled && phase.k === 'test' && phase.txn) {
      const txn = phase.txn;
      confirmTest(txn)
        .then(() => settleOnline(m, txn))
        .catch((e) => setPhase({ k: 'error', message: problem(e) }));
      return;
    }
    setTimeout(() => settleOnline(m, `TEST-${Date.now().toString().slice(-8)}`), 1100);
  };

  const sheetTitle = phase.k === 'done' ? (isTopUp ? 'Money added' : 'Paid') : isTopUp ? `Top up ${taka(amt)}` : `Pay ${taka(amt)}`;

  return (
    <Sheet open={open} title={sheetTitle} onClose={close}>
      <View style={styles.body}>
        {phase.k === 'done' ? (
          <View style={styles.centre}>
            <View style={styles.tick}>
              <Icon name="check" size={30} tint={color.onAccent} />
            </View>
            <Txt v="title" style={{ fontFamily: font.display, fontSize: 40, lineHeight: 44 }}>
              {taka(amt)}
            </Txt>
            <Txt v="dim" style={{ textAlign: 'center' }}>
              {isTopUp ? `Added with ${phase.method}. Your balance is ${taka(balance)}.` : `${title}. Paid with ${phase.method === 'Wallet' ? 'your LineUp balance' : phase.method}.`}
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
                Test mode. {onlineName} isn’t connected on this server yet, so no money moves. Pick how you’d pay.
              </Txt>
            </View>
            <View style={styles.grid}>
              {TEST_METHODS.map((m) => (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityLabel={`Pay ${taka(amt)} with ${m}, test mode`}
                  onPress={() => testPay(m)}
                  style={({ pressed }) => [styles.method, pressed && { backgroundColor: color.surfaceAlt }]}>
                  <Icon name={methodIcons[m]} tint={color.ink} />
                  <Txt v="label" tint={color.ink}>
                    {m}
                  </Txt>
                </Pressable>
              ))}
            </View>
            <Button kind="ghost" label="Back" onPress={() => setPhase({ k: 'choose' })} />
          </View>
        ) : (
          <View style={{ gap: space.md }}>
            {amountOptions ? (
              <View style={styles.amounts} accessibilityRole="radiogroup" accessibilityLabel="Amount">
                {amountOptions.map((a) => (
                  <Pressable
                    key={a}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: a === amt }}
                    onPress={() => {
                      tap();
                      setChosen(a);
                    }}
                    style={[styles.amount, a === amt && { borderColor: color.accent, backgroundColor: color.accentSoft }]}>
                    <Txt v="headline" style={{ fontFamily: font.display, fontSize: 22 }} tint={a === amt ? color.accent : color.ink}>
                      {taka(a)}
                    </Txt>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Txt v="dim">{title}</Txt>
            <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
              {!isTopUp ? (
                <Option
                  icon="wallet-outline"
                  title="LineUp balance"
                  body={canWallet ? `${taka(balance)} available` : `${taka(balance)} available. Top up ${taka(amt - balance)} more to use it`}
                  selected={pick === 'wallet'}
                  disabled={!canWallet}
                  onPress={() => setSource('wallet')}
                />
              ) : null}
              {bkashOn ? (
                <Option icon={methodIcons.bKash} title="bKash" body="Approve it in your bKash app" selected={pick === 'bkash'} onPress={() => setSource('bkash')} />
              ) : null}
              {sslOn ? (
                <Option
                  icon="shield-lock-outline"
                  title={bkashOn ? 'Nagad, Rocket, card or bank' : 'bKash, Nagad, card or bank'}
                  body={bkashOn ? 'Secure checkout by SSLCommerz. bKash works here too.' : 'Secure checkout by SSLCommerz. Rocket too.'}
                  selected={pick === 'gateway'}
                  onPress={() => setSource('gateway')}
                />
              ) : null}
            </View>
            {note ? (
              <View style={styles.note}>
                <Icon name="shield-check-outline" size={18} tint={color.go} />
                <Txt v="label" style={{ flex: 1 }}>
                  {note}
                </Txt>
              </View>
            ) : null}
            {phase.k === 'error' ? (
              <Txt v="label" tint={color.live} accessibilityRole="alert">
                {phase.message}
              </Txt>
            ) : null}
            <Button icon={pick === 'wallet' ? 'check' : 'lock-outline'} label={`${isTopUp ? 'Add' : 'Pay'} ${taka(amt)}`} onPress={pay} />
          </View>
        )}
      </View>
    </Sheet>
  );
}

function Option({ icon, title, body, selected, disabled, onPress }: { icon: IconName; title: string; body: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={`${title}. ${body}`}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.option, selected && { borderColor: color.accent, backgroundColor: color.accentSoft }, disabled && { opacity: 0.5 }]}>
      <View style={styles.optionIcon}>
        <Icon name={icon} tint={selected ? color.accent : color.ink} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt v="headline">{title}</Txt>
        <Txt v="label">{body}</Txt>
      </View>
      <Icon name={selected ? 'radiobox-marked' : 'radiobox-blank'} tint={selected ? color.accent : color.lineStrong} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  body: { padding: space.lg, gap: space.md },
  centre: { alignItems: 'center', gap: space.md },
  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  testBanner: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: color.warnSoft },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  amounts: { flexDirection: 'row', gap: space.sm },
  amount: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  method: {
    width: '31.5%',
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
  },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line },
  note: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  optionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
}));
