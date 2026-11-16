import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { accessToken, backendEnabled } from '@/backend/client';
import type { WalletMethod } from '@/data/types';

import { paymentsConfig } from './config';

/**
 * What's being paid for, in the database's terms. The server prices it
 * itself: a booking's slot fee, a plan, a cup's entry fee. Only top-ups and
 * desk payments carry an amount, within limits the server sets.
 */
export type Order = { purpose: 'booking' | 'membership' | 'entry' | 'desk' | 'topup'; ref?: string };

export type CheckoutRequest = {
  amount: number;
  /** Shown on EPS's checkout and the receipt, e.g. "LineUp top up". */
  purpose: string;
  /** Your order: a booking, membership, entry or top-up id. */
  orderId: string;
  customer: { name: string; phone: string };
  /** With a backend: what the server should charge for. */
  order?: Order;
};

export type CheckoutOutcome =
  /** No gateway configured (development only): the app shows its test checkout. */
  | { kind: 'test'; txn?: string }
  | { kind: 'paid'; method: WalletMethod; ref: string }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

const api = (path: string) => `${paymentsConfig.apiBase}${path}`;

/** EPS reports the wallet or bank used as a "financial entity". */
function methodFrom(entity?: string): WalletMethod {
  const e = (entity ?? '').toLowerCase();
  if (e.includes('bkash')) return 'bKash';
  if (e.includes('nagad')) return 'Nagad';
  if (e.includes('rocket')) return 'Rocket';
  if (e.includes('qr')) return 'Bangla QR';
  if (e.includes('visa') || e.includes('master') || e.includes('amex') || e.includes('card')) return 'Card';
  return 'Bank';
}

/**
 * Pays through EPS: our server starts the payment, EPS's hosted checkout
 * opens in an in-app browser (bKash, Nagad, Rocket, cards, banks), and when
 * it hands back we ask the server to confirm with EPS.
 */
export async function checkout(req: CheckoutRequest): Promise<CheckoutOutcome> {
  const returnTo = Linking.createURL('payments/return');
  let init: { mode?: string; redirectUrl?: string; merchantTransactionId?: string; error?: string };
  try {
    const res = await fetch(api('/api/payments/eps/initiate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ ...req, returnTo }),
    });
    init = await res.json();
    if (!res.ok) return { kind: 'failed', message: init.error ?? 'EPS couldn’t start the payment.' };
  } catch {
    // Development builds without the payments server still let you try the flow.
    return __DEV__ ? { kind: 'test' } : { kind: 'failed', message: 'Couldn’t reach payments. Check your connection and try again.' };
  }
  if (init.mode === 'demo') return { kind: 'test', txn: init.merchantTransactionId };
  if (!init.redirectUrl || !init.merchantTransactionId) return { kind: 'failed', message: 'EPS didn’t return a checkout page.' };

  const session = await WebBrowser.openAuthSessionAsync(init.redirectUrl, returnTo);
  if (session.type !== 'success') return { kind: 'cancelled' };

  try {
    const res = await fetch(api(`/api/payments/eps/verify?merchantTransactionId=${init.merchantTransactionId}`), { headers: await authHeader() });
    const v = (await res.json()) as { status?: string; method?: string; epsTransactionId?: string; error?: string };
    if (!res.ok) return { kind: 'failed', message: v.error ?? 'Couldn’t confirm the payment.' };
    if (v.status?.toLowerCase() === 'success') return { kind: 'paid', method: methodFrom(v.method), ref: v.epsTransactionId ?? init.merchantTransactionId };
    const back = new URL(session.url).searchParams.get('status');
    return back === 'cancel' ? { kind: 'cancelled' } : { kind: 'failed', message: v.status === 'Pending' ? 'EPS is still processing this payment. We’ll update you when it clears.' : 'The payment didn’t go through. No money was taken.' };
  } catch {
    return { kind: 'failed', message: 'Couldn’t confirm the payment. If money left your account, it will show up here once EPS confirms.' };
  }
}

/** Signed-in requests carry the person's Supabase token, so the server knows who's paying. */
async function authHeader(): Promise<Record<string, string>> {
  if (!backendEnabled) return {};
  const token = await accessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Development servers without EPS: marks a test payment paid, as EPS would. Refused in production. */
export async function confirmTest(txn: string) {
  const res = await fetch(api(`/api/payments/eps/verify?merchantTransactionId=${encodeURIComponent(txn)}&test=1`), { headers: await authHeader() });
  const v = (await res.json()) as { status?: string; error?: string };
  if (!res.ok || v.status?.toLowerCase() !== 'success') throw new Error(v.error ?? 'The test payment didn’t go through.');
}
