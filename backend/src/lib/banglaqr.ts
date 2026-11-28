/**
 * Bangla QR, server side: Bangladesh Bank's interoperable QR standard, built
 * on EMVCo's merchant-presented format (tag, length, value fields ending in a
 * CRC). Any bKash, Nagad, Rocket or bank app that supports Bangla QR can pay
 * one. The server encodes the per-vend QR a drinks machine shows.
 *
 * Mirrors the app's encoder and reader (apps/mobile/src/payments/banglaqr.ts);
 * the only difference is where the network id comes from (server env, not the
 * app's public config). test:iot decodes the vend QR the server makes.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC-16/CCITT-FALSE, as EMVCo specifies for tag 63. */
export function crc16(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export type QrMerchant = {
  merchantName: string;
  city?: string;
  /** Merchant account issued by the acquirer. */
  account: string;
  /** Fixed amount for a dynamic code. Leave out for a printed desk code. */
  amount?: number;
  /** Bill or payment reference, matched against the acquirer's notification. */
  reference?: string;
  /** Merchant category: 7941 is sports clubs, 5814 is fast food / drinks. */
  mcc?: string;
  /** Bangla QR network id the acquirer assigns. Defaults to the server's configured one. */
  network?: string;
};

export function encodeBanglaQR({ merchantName, city = 'Dhaka', account, amount, reference, mcc = '7941', network = env.banglaQr.network }: QrMerchant): string {
  let p =
    tlv('00', '01') +
    tlv('01', amount ? '12' : '11') +
    tlv('26', tlv('00', network) + tlv('01', account)) +
    tlv('52', mcc) +
    tlv('53', '050') +
    (amount ? tlv('54', amount.toFixed(2)) : '') +
    tlv('58', 'BD') +
    tlv('59', merchantName.slice(0, 25)) +
    tlv('60', city.slice(0, 15)) +
    (reference ? tlv('62', tlv('05', reference.slice(0, 25))) : '');
  p += '6304';
  return p + crc16(p);
}

function fields(payload: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  let i = 0;
  while (i + 4 <= payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    if (!Number.isFinite(len)) return null;
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return i === payload.length ? out : null;
}

export type ScannedQr = {
  merchantName: string;
  city: string;
  account?: string;
  network?: string;
  amount?: number;
  reference?: string;
  /** In BDT (050)? */
  taka: boolean;
};

/** Reads a code. Returns null when it isn't a valid EMV merchant QR. */
export function parseBanglaQR(payload: string): ScannedQr | null {
  const raw = payload.trim();
  if (!raw.startsWith('000201') || raw.length < 30) return null;
  if (crc16(raw.slice(0, -4)) !== raw.slice(-4).toUpperCase()) return null;
  const f = fields(raw);
  if (!f || !f['59']) return null;
  const account = Object.keys(f)
    .filter((k) => Number(k) >= 26 && Number(k) <= 51)
    .map((k) => fields(f[k]))
    .find(Boolean);
  const extra = f['62'] ? fields(f['62']) : null;
  return {
    merchantName: f['59'],
    city: f['60'] ?? '',
    network: account?.['00'],
    account: account?.['01'],
    amount: f['54'] ? Number(f['54']) : undefined,
    reference: extra?.['05'] ?? extra?.['01'],
    taka: f['53'] === '050',
  };
}

/* ---------- Payment notifications from the QR's acquirer ---------- */

/**
 * Bangla QR has no standard notification API: each acquiring bank or wallet
 * tells merchants about payments its own way (bKash, for one, posts signed
 * notifications without our reference, and offers a transaction search). So
 * LineUp takes one notification shape, and a small adapter per acquirer turns
 * the acquirer's callback (or a poll of its API) into it:
 *
 *   POST /api/payments/banglaqr/notify
 *   x-lineup-timestamp: <unix seconds>
 *   x-lineup-signature: hex HMAC-SHA256(BANGLA_QR_WEBHOOK_SECRET, "<timestamp>.<raw body>")
 *   { "reference": "<our payment id, the QR's tag 62/05>", "amount": 500, "currency": "BDT",
 *     "status": "success", "acquirerRef": "<the acquirer's transaction id>", "payerApp": "bKash" }
 *
 * The amount is checked against the payment by settle_payment(), and only a
 * payment started as a Bangla QR can be settled this way.
 */

/** How old a notification may be before it's refused as a replay. */
export const NOTIFY_SKEW_S = 300;

export function signNotification(secret: string, ts: number | string, raw: string): string {
  return createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
}

/** Checks a notification's signature and age. */
export function notificationOk(secret: string, h: { ts: string; sig: string; raw: string }, nowS = Math.floor(Date.now() / 1000)): 'ok' | 'stale' | 'bad-signature' {
  const ts = Number(h.ts);
  if (!Number.isFinite(ts) || Math.abs(nowS - ts) > NOTIFY_SKEW_S) return 'stale';
  const want = Buffer.from(signNotification(secret, h.ts, h.raw), 'hex');
  const got = /^[0-9a-f]{64}$/i.test(h.sig) ? Buffer.from(h.sig, 'hex') : Buffer.alloc(0);
  return got.length === want.length && timingSafeEqual(got, want) ? 'ok' : 'bad-signature';
}

/**
 * Can this server take a Bangla QR payment? Only if something can settle it:
 * an acquirer's signed notifications, or (outside production) the
 * development switch. Otherwise a player could pay a QR that never counts.
 */
export function assertQrSettles(): void {
  if (env.banglaQr.webhookSecret || env.nodeEnv !== 'production') return;
  throw Object.assign(new Error("Bangla QR payments aren't available yet. Pay with bKash, Nagad, a card or your bank."), { status: 503 });
}
