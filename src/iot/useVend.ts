import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { backendEnabled } from '@/backend/client';
import type { ShopOrder, WalletApp } from '@/data/types';
import { encodeBanglaQR } from '@/payments/banglaqr';
import { openWallet, WALLETS, type Opened } from '@/payments/wallets';
import { ME_ID, useLineUp } from '@/store/useLineUp';

import * as api from './api';
import { radio } from './ble';
import { askToNotify, notifyPaid } from './notify';
import type { Command, MachineEvent } from './protocol';
import type { Link, RadioState } from './radio';

/** Where the machine is, as far as this phone can tell. */
export type Proximity =
  | { k: 'searching' }
  | { k: 'near'; metres: number; linked: boolean }
  | { k: 'away' }
  | { k: 'off'; why: RadioState };

export type VendPhase = 'pick' | 'pay' | 'dropping' | 'done' | 'ended';

/** How long the QR stays on the machine, as the server's vend_window(). */
export const VEND_WINDOW_MS = 3 * 60 * 1000;

const LIVE: ShopOrder['status'][] = ['awaiting_payment', 'paid', 'dispensing'];
const fromEvent: Partial<Record<MachineEvent['t'], ShopOrder['status']>> = { vending: 'dispensing', dispensed: 'dispensed', failed: 'failed' };

/**
 * Everything that happens at a vending machine, for one screen:
 *
 * 1. Find the machine over Bluetooth and connect, for "Within 4 m" and so
 *    the phone can carry signed commands to it.
 * 2. Buy: the server holds the can and makes the QR. The phone puts it on
 *    the machine's screen (the machine also gets it over its own internet).
 * 3. Hand off to bKash (or the player's wallet) to scan and pay.
 * 4. Catch the payment: realtime, a quick check whenever LineUp comes back to
 *    the front, and a notification if it lands while you're still in bKash.
 * 5. Carry the signed vend ticket to the machine, and its signed "dispensed"
 *    back to the server.
 *
 * In the offline demo the server and the bank are simulated; the phone side is the same.
 */
export function useVend(machineId: string, startOrder?: string) {
  const [prox, setProx] = useState<Proximity>({ k: 'searching' });
  const [orderId, setOrderId] = useState<string | null>(startOrder ?? null);
  const order = useLineUp((s) => (orderId ? s.orders[orderId] : undefined));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const link = useRef<Link | null>(null);
  const nonce = useRef<string | null>(null);
  const sentVend = useRef<string | null>(null);

  const setStatus = useCallback((id: string, status: ShopOrder['status']) => useLineUp.getState().vendUpdate(id, status), []);

  /* The machine's own reports, carried by this phone. */
  const onEvent = useCallback(
    (e: MachineEvent) => {
      if (!e.order) return;
      const next = fromEvent[e.t];
      if (next) setStatus(e.order, next);
      if (backendEnabled) api.relay([e]).catch(() => {});
    },
    [setStatus],
  );

  /* 1. Find and connect. */
  useEffect(() => {
    let alive = true;
    let stop = () => {};
    let lastSeen = 0;
    let connecting = false;
    radio.ready().then((state) => {
      if (!alive) return;
      if (state !== 'on') {
        setProx({ k: 'off', why: state });
        return;
      }
      stop = radio.find(machineId, (f) => {
        if (!alive) return;
        lastSeen = Date.now();
        setProx((p) => (p.k === 'near' && p.metres === f.metres ? p : { k: 'near', metres: f.metres, linked: !!link.current }));
        if (link.current || connecting) return;
        connecting = true;
        radio
          .connect(f)
          .then((l) => {
            if (!alive) return l.close();
            link.current = l;
            nonce.current = l.info.nonce;
            l.onInfo((i) => (nonce.current = i.nonce));
            l.onEvent(onEvent);
            setProx({ k: 'near', metres: f.metres, linked: true });
          })
          .catch(() => {
            connecting = false;
          });
      });
    });
    const away = setInterval(() => {
      if (alive && Date.now() - lastSeen > 10000) setProx((p) => (p.k === 'off' ? p : { k: 'away' }));
    }, 5000);
    return () => {
      alive = false;
      stop();
      clearInterval(away);
      link.current?.close();
      link.current = null;
    };
  }, [machineId, onEvent]);

  /** Signs (or, in the demo, makes) the command for this order and the machine's nonce, and carries it over. */
  const carry = useCallback(async (o: ShopOrder) => {
    const l = link.current;
    if (!l || !nonce.current) return false;
    let cmd: Command | null = null;
    if (backendEnabled) cmd = (await api.commandFor(o.id, nonce.current).catch(() => null))?.command ?? null;
    else {
      const it = useLineUp.getState().shopItems[o.lines[0]?.itemId];
      const slot = it?.slot ?? 'A1';
      cmd =
        o.status === 'awaiting_payment'
          ? { t: 'show', order: o.id, qr: '', amount: o.total, label: it?.name ?? 'Drink', slot, nonce: nonce.current, sig: 'demo' }
          : o.status === 'paid' || o.status === 'dispensing'
            ? { t: 'vend', order: o.id, slot, nonce: nonce.current, sig: 'demo' }
            : { t: 'cancel', order: o.id, nonce: nonce.current, sig: 'demo' };
    }
    if (!cmd) return false;
    await l.send(cmd).catch(() => {});
    return true;
  }, []);

  /* 4 and 5. Paid: drop it. */
  const status = order?.status;
  useEffect(() => {
    if (!order || (status !== 'paid' && status !== 'dispensing') || sentVend.current === order.id) return;
    sentVend.current = order.id;
    const item = useLineUp.getState().shopItems[order.lines[0]?.itemId];
    if (order.paidWith === 'wallet') notifyPaid('Paid. It’s dropping', `Your ${item?.name.toLowerCase() ?? 'drink'} is on its way down. Tap to come back to LineUp.`, `/vend/${machineId}?order=${order.id}`);
    carry(order).then((carried) => {
      // Nobody near the machine with Bluetooth: in the demo, play the drop ourselves.
      // A live machine fetches its ticket over its own internet.
      if (carried || backendEnabled) return;
      setTimeout(() => setStatus(order.id, 'dispensing'), 500);
      setTimeout(() => setStatus(order.id, 'dispensed'), 2600);
    });
  }, [order, status, carry, machineId, setStatus]);

  /* 4. Watch the payment. */
  useEffect(() => {
    if (!order || !LIVE.includes(order.status)) return;
    const id = order.id;
    const check = async () => {
      if (backendEnabled) {
        const s = await api.orderStatus(id).catch(() => null);
        if (s) setStatus(id, s);
      }
    };
    let away = false;
    let demoPay: ReturnType<typeof setTimeout> | undefined;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') {
        away = true;
        // Demo: the "bank" confirms a few seconds after you reach the wallet.
        if (!backendEnabled && useLineUp.getState().orders[id]?.status === 'awaiting_payment') demoPay = setTimeout(() => setStatus(id, 'paid'), 4000);
      }
      if (s === 'active') {
        check();
        if (away && !backendEnabled) setTimeout(() => setStatus(id, 'paid'), 900);
        away = false;
      }
    });
    const every = backendEnabled ? setInterval(check, 2500) : undefined;
    // Demo with no wallet app to leave for (the web): the "bank" answers on its own.
    const web = !backendEnabled && opened === 'none' && order.status === 'awaiting_payment' ? setTimeout(() => setStatus(id, 'paid'), 5000) : undefined;
    // The QR runs out.
    const left = order.at + VEND_WINDOW_MS - Date.now();
    const expire = order.status === 'awaiting_payment' ? setTimeout(() => (backendEnabled ? check() : setStatus(id, 'cancelled')), Math.max(0, left)) : undefined;
    return () => {
      sub.remove();
      clearInterval(every);
      clearTimeout(web);
      clearTimeout(expire);
      clearTimeout(demoPay);
    };
  }, [order, opened, setStatus]);

  /* 2 and 3. Buy one. */
  const buy = useCallback(
    async (itemId: string, pay: WalletApp | 'points') => {
      setBusy(true);
      setError(null);
      setOpened(null);
      sentVend.current = null;
      try {
        let id: string;
        const st = useLineUp.getState();
        const machine = st.machines[machineId];
        const item = st.shopItems[itemId];
        if (backendEnabled) {
          const r = await api.startVend({ machine: machineId, item: itemId, method: pay === 'points' ? 'LineUp wallet' : WALLETS[pay].method, nonce: nonce.current ?? undefined });
          id = r.order;
          st.putOrder({
            id,
            turfId: machine?.turfId ?? item?.turfId ?? '',
            playerId: ME_ID,
            lines: [{ itemId, qty: 1 }],
            total: r.amount,
            status: r.status,
            code: r.code,
            at: Date.now(),
            machineId,
            paidWith: pay === 'points' ? 'points' : 'wallet',
            method: pay === 'points' ? 'LineUp wallet' : WALLETS[pay].method,
            txn: r.txn ?? undefined,
          });
          setQr(r.qr);
          if (r.command && link.current) {
            await link.current.send(r.command).catch(() => {});
            if (r.command.t === 'vend') sentVend.current = id;
          }
        } else {
          const r = st.startVend(machineId, itemId, pay);
          if ('error' in r) throw new Error(r.error);
          id = r.id;
          const o = useLineUp.getState().orders[id];
          setQr(encodeBanglaQR({ merchantName: `LineUp ${st.turfs[o.turfId]?.name ?? ''}`, account: 'LINEUP-VEND', amount: o.total, reference: o.txn, mcc: '5814' }));
          if (o.status === 'awaiting_payment') await carry(o);
        }
        setOrderId(id);
        if (pay !== 'points') {
          await askToNotify();
          setOpened(await openWallet(pay));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Couldn’t start that. Try again.');
      } finally {
        setBusy(false);
      }
    },
    [machineId, carry],
  );

  const reopen = useCallback(async () => {
    if (order?.paidWith !== 'wallet') return;
    const app = (Object.keys(WALLETS) as WalletApp[]).find((k) => WALLETS[k].method === order.method) ?? 'bkash';
    setOpened(await openWallet(app));
  }, [order]);

  const cancel = useCallback(async () => {
    if (!order || order.status !== 'awaiting_payment') return;
    try {
      if (backendEnabled) await api.cancelVend(order.id);
      setStatus(order.id, 'cancelled');
      await carry({ ...order, status: 'cancelled' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t cancel. It runs out on its own in a few minutes.');
    }
  }, [order, carry, setStatus]);

  const reset = useCallback(() => {
    setOrderId(null);
    setOpened(null);
    setQr(null);
    setError(null);
  }, []);

  const phase: VendPhase = !order
    ? 'pick'
    : order.status === 'awaiting_payment'
      ? 'pay'
      : order.status === 'paid' || order.status === 'dispensing'
        ? 'dropping'
        : order.status === 'dispensed'
          ? 'done'
          : 'ended';

  return { prox, radioKind: radio.kind, order, phase, busy, error, opened, qr, buy, reopen, cancel, reset, setError };
}
