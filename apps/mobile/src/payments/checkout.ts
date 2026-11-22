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
  /** Shown on the checkout page and the receipt, e.g. "LineUp top up". */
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

/** What the server says after asking SSLCommerz. The method is already in LineUp's words. */
type Verified = { status?: 'paid' | 'pending'; method?: WalletMethod | null; providerRef?: string; held?: string; error?: string };

/**
 * Pays through SSLCommerz: our server starts the payment, SSLCommerz's hosted
 * checkout opens in an in-app browser (bKash, Nagad, Rocket, cards, banks),
 * and when it hands back we ask the server, which asks SSLCommerz itself.
 */
export async function checkout(req: CheckoutRequest): Promise<CheckoutOutcome> {
  const returnTo = Linking.createURL('payments/return');
  let init: { mode?: string; redirectUrl?: string; merchantTransactionId?: string; error?: string };
  try {
    const res = await fetch(api('/api/payments/initiate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify({ ...req, returnTo }),
    });
    init = await res.json();
    if (!res.ok) return { kind: 'failed', message: init.error ?? 'Couldn’t start the payment. Try again.' };
  } catch {
    // Development builds without the payments server still let you try the flow.
    return __DEV__ ? { kind: 'test' } : { kind: 'failed', message: 'Couldn’t reach payments. Check your connection and try again.' };
  }
  if (init.mode === 'test') return { kind: 'test', txn: init.merchantTransactionId };
  if (!init.redirectUrl || !init.merchantTransactionId) return { kind: 'failed', message: 'The checkout page didn’t open. Try again.' };

  const session = await WebBrowser.openAuthSessionAsync(init.redirectUrl, returnTo);
  if (session.type !== 'success') return { kind: 'cancelled' };

  try {
    const res = await fetch(api(`/api/payments/verify?merchantTransactionId=${init.merchantTransactionId}`), { headers: await authHeader() });
    const v = (await res.json()) as Verified;
    if (!res.ok) return { kind: 'failed', message: v.error ?? 'Couldn’t confirm the payment.' };
    if (v.status === 'paid') return { kind: 'paid', method: v.method ?? 'Bank', ref: v.providerRef ?? init.merchantTransactionId };
    if (v.held) return { kind: 'failed', message: 'SSLCommerz is reviewing this payment. It shows up here once it clears.' };
    const back = new URL(session.url).searchParams.get('status');
    if (back === 'cancel') return { kind: 'cancelled' };
    return {
      kind: 'failed',
      message: back === 'success' ? 'SSLCommerz is still processing this payment. It shows up here once it clears.' : 'The payment didn’t go through. No money was taken.',
    };
  } catch {
    return { kind: 'failed', message: 'Couldn’t confirm the payment. If money left your account, it shows up here once SSLCommerz confirms.' };
  }
}

/** Signed-in requests carry the person's Supabase token, so the server knows who's paying. */
async function authHeader(): Promise<Record<string, string>> {
  if (!backendEnabled) return {};
  const token = await accessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Development servers without a gateway: marks a test payment paid, as SSLCommerz would. Refused in production. */
export async function confirmTest(txn: string) {
  const res = await fetch(api(`/api/payments/verify?merchantTransactionId=${encodeURIComponent(txn)}&test=1`), { headers: await authHeader() });
  const v = (await res.json()) as Verified;
  if (!res.ok || v.status !== 'paid') throw new Error(v.error ?? 'The test payment didn’t go through.');
}
