/**
 * Bangla QR is Bangladesh Bank's interoperable QR standard, built on EMVCo's
 * merchant-presented QR format: a string of tag, length, value fields ending
 * in a CRC. Any bKash, Nagad, Rocket or bank app that supports Bangla QR can
 * pay one. This encodes and reads that format.
 *
 * The network identifier and merchant accounts come from the Bangla QR
 * acquirer once LineUp is onboarded as a merchant. Until then the values below are placeholders
 * and the codes only work inside LineUp's test mode.
 */

import { paymentsConfig } from './config';

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC-16/CCITT-FALSE, as EMVCo specifies for tag 63. */
export function crc16(input: string) {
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
  /** Bill or booking reference. */
  reference?: string;
  /** Merchant category: 7941 is sports clubs, fields and promoters. */
  mcc?: string;
};

export function encodeBanglaQR({ merchantName, city = 'Dhaka', account, amount, reference, mcc = '7941' }: QrMerchant) {
  let p =
    tlv('00', '01') +
    tlv('01', amount ? '12' : '11') +
    tlv('26', tlv('00', paymentsConfig.banglaQrNetwork) + tlv('01', account)) +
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

function fields(payload: string) {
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

/** Reads a scanned code. Returns null when it isn't a valid EMV merchant QR. */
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

/** The desk code for a turf: static, the player types the amount. */
export const turfQr = (turf: { id: string; name: string }) => encodeBanglaQR({ merchantName: turf.name, account: `LINEUP-${turf.id.toUpperCase()}` });
