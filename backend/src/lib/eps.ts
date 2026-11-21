/**
 * EPS payment gateway, server side. Ported from the mobile app's Expo Router
 * API route (apps/mobile/src/server/eps.ts) into this Express server — same
 * protocol, now the one place payments are initialised and verified.
 *
 * Follows EPS's official Node SDK (github.com/EPS-PG/EPS_Nodejs):
 *   1. POST /v1/Auth/GetToken with userName and password, x-hash = HMAC(userName)
 *   2. POST /v1/EPSEngine/InitializeEPS with the order, x-hash = HMAC(merchantTransactionId)
 *      and a Bearer token. The response has RedirectURL, EPS's hosted checkout.
 *   3. GET /v1/EPSEngine/CheckMerchantTransactionStatus?merchantTransactionId=...
 *      to confirm the result. Never trust the redirect alone.
 * Every x-hash is HMAC-SHA512 keyed with the UTF-8 hash key, sent as base64.
 *
 * Environment (never commit real values):
 *   EPS_USERNAME, EPS_PASSWORD, EPS_HASH_KEY, EPS_MERCHANT_ID, EPS_STORE_ID
 *   EPS_SANDBOX   "false" for live payments, anything else uses the sandbox
 *   PUBLIC_URL    where this server is reachable, for EPS's return URLs
 */

export type EpsConfig = {
  username: string;
  password: string;
  hashKey: string;
  merchantId: string;
  storeId: string;
  sandbox: boolean;
  publicUrl: string;
};

const env = (k: string) => process.env[k] ?? '';

export function epsConfig(): EpsConfig | null {
  const c = {
    username: env('EPS_USERNAME'),
    password: env('EPS_PASSWORD'),
    hashKey: env('EPS_HASH_KEY'),
    merchantId: env('EPS_MERCHANT_ID'),
    storeId: env('EPS_STORE_ID'),
    sandbox: env('EPS_SANDBOX') !== 'false',
    publicUrl: env('PUBLIC_URL'),
  };
  return c.username && c.password && c.hashKey && c.merchantId && c.storeId ? c : null;
}

/** Test mode is only allowed outside production, so a misconfigured live server fails closed. */
export const demoAllowed = () => process.env.NODE_ENV !== 'production';

const base = (c: EpsConfig) => (c.sandbox ? 'https://sandboxpgapi.eps.com.bd/v1' : 'https://pgapi.eps.com.bd/v1');

async function hmac(value: string, key: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(value)));
  let bin = '';
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin);
}

let cached: { token: string; until: number } | null = null;

async function token(c: EpsConfig) {
  if (cached && Date.now() < cached.until) return cached.token;
  const res = await fetch(`${base(c)}/Auth/GetToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hash': await hmac(c.username, c.hashKey) },
    body: JSON.stringify({ userName: c.username, password: c.password }),
  });
  const data = (await res.json()) as { token?: string; expireDate?: string; errorMessage?: string };
  if (!res.ok || !data.token) throw new Error(data.errorMessage || `EPS sign-in failed (${res.status})`);
  const until = data.expireDate ? new Date(data.expireDate).getTime() - 60_000 : Date.now() + 50 * 60_000;
  cached = { token: data.token, until };
  return data.token;
}

/** 17-digit, time-based, unique per attempt. */
export const newTransactionId = () => {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${p(d.getMilliseconds(), 3)}`;
};

export type InitInput = {
  merchantTransactionId: string;
  orderId: string;
  amount: number;
  productName: string;
  customer: { name: string; phone: string; email?: string };
  returnUrl: (status: 'success' | 'fail' | 'cancel') => string;
};

export async function initialize(c: EpsConfig, i: InitInput) {
  const res = await fetch(`${base(c)}/EPSEngine/InitializeEPS`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hash': await hmac(i.merchantTransactionId, c.hashKey),
      Authorization: `Bearer ${await token(c)}`,
    },
    body: JSON.stringify({
      merchantId: c.merchantId,
      storeId: c.storeId,
      CustomerOrderId: i.orderId,
      merchantTransactionId: i.merchantTransactionId,
      transactionTypeId: 1,
      financialEntityId: 0,
      transitionStatusId: 0,
      totalAmount: i.amount,
      ipAddress: '0.0.0.0',
      version: '1',
      successUrl: i.returnUrl('success'),
      failUrl: i.returnUrl('fail'),
      cancelUrl: i.returnUrl('cancel'),
      customerName: i.customer.name,
      customerEmail: i.customer.email || 'player@lineup.app',
      CustomerAddress: 'Dhaka',
      CustomerAddress2: '',
      CustomerCity: 'Dhaka',
      CustomerState: 'Dhaka',
      CustomerPostcode: '1000',
      CustomerCountry: 'BD',
      CustomerPhone: i.customer.phone,
      ShipmentName: '',
      ShipmentAddress: '',
      ShipmentAddress2: '',
      ShipmentCity: '',
      ShipmentState: '',
      ShipmentPostcode: '',
      ShipmentCountry: '',
      ValueA: '',
      ValueB: '',
      ValueC: '',
      ValueD: '',
      ShippingMethod: 'NO',
      NoOfItem: '1',
      ProductName: i.productName,
      ProductProfile: 'general',
      ProductCategory: 'sports',
      ProductList: [],
    }),
  });
  const data = (await res.json()) as { RedirectURL?: string; TransactionId?: string; ErrorMessage?: string; ErrorCode?: string };
  if (!res.ok || !data.RedirectURL) throw new Error(data.ErrorMessage || `EPS couldn’t start the payment (${res.status})`);
  return { redirectUrl: data.RedirectURL, epsTransactionId: data.TransactionId };
}

export async function verify(c: EpsConfig, merchantTransactionId: string) {
  const res = await fetch(`${base(c)}/EPSEngine/CheckMerchantTransactionStatus?merchantTransactionId=${encodeURIComponent(merchantTransactionId)}`, {
    headers: { 'x-hash': await hmac(merchantTransactionId, c.hashKey), Authorization: `Bearer ${await token(c)}` },
  });
  const data = (await res.json()) as { Status?: string; TotalAmount?: string; EpsTransactionId?: string; FinancialEntity?: string; ErrorMessage?: string };
  if (!res.ok) throw new Error(data.ErrorMessage || `EPS status check failed (${res.status})`);
  return { status: data.Status ?? 'Pending', amount: Number(data.TotalAmount ?? 0), epsTransactionId: data.EpsTransactionId, method: data.FinancialEntity };
}
