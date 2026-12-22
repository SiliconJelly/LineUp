import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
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
export type Order = { purpose: 'booking' | 'membership' | 'entry' | 'desk' | 'topup' | 'share'; ref?: string };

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

/** The checkouts the app can open: SSLCommerz (every wallet, card and bank) or bKash's own. */
export type Gateway = 'sslcommerz' | 'bkash';
/** live: real money. test: a development server without credentials. off: not offered. */
export type Availability = 'live' | 'test' | 'off';
export type PaymentMethods = { sslcommerz: Availability; bkash: Availability; banglaqr: Availability };

let methods: Promise<PaymentMethods> | null = null;

/** Which ways to pay the server offers, asked once per launch. */
export function paymentMethods(): Promise<PaymentMethods> {
  // The demo pretends every way works, in test mode.
  if (!backendEnabled) return Promise.resolve({ sslcommerz: 'test', bkash: 'test', banglaqr: 'test' });
  methods ??= fetch(api('/api/payments/methods'))
    .then((r) => (r.ok ? (r.json() as Promise<PaymentMethods>) : Promise.reject(new Error(String(r.status)))))
    .catch(() => {
      methods = null;
      // Can't tell yet: offer the checkout that covers everything; the server says if it's off.
      return { sslcommerz: 'live', bkash: 'off', banglaqr: 'off' } as PaymentMethods;
    });
  return methods;
}

/** What the server says after asking the gateway. The method is already in LineUp's words. */
type Verified = { status?: 'paid' | 'pending'; method?: WalletMethod | null; providerRef?: string; held?: string; error?: string };

/**
 * Where the checkout hands back to. Expo Go 58 calls itself a bare app, so
 * createURL gives lineup://, which Expo Go can't open: the player was left on
 * the checkout's last page. In Expo Go, link to the dev server's exp:// address.
 */
function returnLink() {
  const host = Constants.expoConfig?.hostUri;
  return isRunningInExpoGo() && host ? `exp://${host}/--/payments/return` : Linking.createURL('payments/return');
}

/**
 * Pays online: our server starts the payment, the gateway's page opens in an
 * in-app browser (SSLCommerz: bKash, Nagad, Rocket, cards, banks; or bKash's
 * own), and when it hands back we ask the server, which asks the gateway.
 */
export async function checkout(req: CheckoutRequest, gateway: Gateway = 'sslcommerz'): Promise<CheckoutOutcome> {
  const via = gateway === 'bkash' ? 'bKash' : 'SSLCommerz';
  const returnTo = returnLink();
  let init: { mode?: string; redirectUrl?: string; merchantTransactionId?: string; error?: string };
  const auth = await authHeader();
  // Signed in on screen, but the sign-in couldn't be renewed: say so, instead of the server's "Sign in to pay."
  if (backendEnabled && !auth.Authorization) return { kind: 'failed', message: 'Couldn’t renew your sign-in. Check your connection and try again. If it keeps happening, sign out and sign back in.' };
  try {
    const res = await fetch(api(gateway === 'bkash' ? '/api/payments/bkash/initiate' : '/api/payments/initiate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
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
  // Closed before the checkout handed back: it may still have been paid, so ask either way.
  const back = session.type === 'success' ? new URL(session.url).searchParams.get('status') : 'cancel';

  try {
    const res = await fetch(api(`/api/payments/verify?merchantTransactionId=${init.merchantTransactionId}`), { headers: await authHeader() });
    const v = (await res.json()) as Verified;
    if (!res.ok) return back === 'cancel' ? { kind: 'cancelled' } : { kind: 'failed', message: v.error ?? 'Couldn’t confirm the payment.' };
    if (v.status === 'paid') return { kind: 'paid', method: v.method ?? 'Bank', ref: v.providerRef ?? init.merchantTransactionId };
    if (v.held) return { kind: 'failed', message: `${via} is reviewing this payment. It shows up here once it clears.` };
    if (back === 'cancel') return { kind: 'cancelled' };
    return {
      kind: 'failed',
      message: back === 'success' ? `${via} is still processing this payment. It shows up here once it clears.` : 'The payment didn’t go through. No money was taken.',
    };
  } catch {
    if (back === 'cancel') return { kind: 'cancelled' };
    return { kind: 'failed', message: `Couldn’t confirm the payment. If money left your account, it shows up here once ${via} confirms.` };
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
