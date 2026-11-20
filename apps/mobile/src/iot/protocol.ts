/**
 * LineUp Vend Protocol, version 1.
 *
 * How the app, the server and a LineUp vending machine (an ESP32-S3, see
 * firmware/lineup-vend) talk. The same messages travel two ways:
 *
 *   over HTTPS     the machine polls POST /api/iot/poll every couple of seconds
 *   over Bluetooth the phone in your hand carries them, so a machine with no
 *                  internet still sells, and the phone knows it's in range
 *
 * Every command a machine acts on is signed by the server with that machine's
 * own key (HMAC-SHA256), and bound to a nonce the machine picks and rotates
 * after each drop, so a phone can carry a command but can't forge or replay
 * one. Every event a machine reports is signed with the same key, so a phone
 * can carry it back but can't invent a "dispensed".
 *
 * This file has no imports on purpose: the server, the app, the tests and the
 * firmware's C++ (protocol.cpp) all follow it line for line.
 */

export const PROTOCOL_VERSION = 1;

/** Bluetooth service and characteristics. "LU" (0x4C55) then "lineupvend". */
export const BLE = {
  service: '4c550001-6c69-6e65-7570-76656e640000',
  /** Read and notify: the machine's state as JSON (MachineInfo). */
  info: '4c550002-6c69-6e65-7570-76656e640000',
  /** Write: a framed, signed command from the phone. */
  command: '4c550003-6c69-6e65-7570-76656e640000',
  /** Notify: framed, signed events from the machine. */
  event: '4c550004-6c69-6e65-7570-76656e640000',
  /** Machines advertise their id as the device name, e.g. "vm-kala". */
  namePrefix: 'vm-',
} as const;

export type MachineState = 'idle' | 'showing' | 'vending' | 'fault';

/** What the info characteristic reads, and what the machine sends with each poll. */
export interface MachineInfo {
  v: 1;
  /** Machine id, e.g. "vm-kala". */
  id: string;
  fw: string;
  /** Changes after every drop and on every boot. Commands must carry the current one. */
  nonce: string;
  state: MachineState;
  /** The order on screen or dropping, if any. */
  order?: string;
  /** Whether the machine itself can reach the server right now. */
  online: boolean;
  /** Cans or bottles left in each slot, as the machine counts them. */
  slots: { s: string; n: number }[];
}

/* ---------- Commands: server signs, machine obeys ---------- */

/** Put this Bangla QR on the screen for this order. */
export interface ShowCommand {
  t: 'show';
  order: string;
  /** The full EMV Bangla QR payload, amount and reference inside. */
  qr: string;
  amount: number;
  /** What's being bought, for the screen: "Energy drink". */
  label: string;
  slot: string;
  nonce: string;
  sig: string;
}

/** This order is paid: drop one from this slot. */
export interface VendCommand {
  t: 'vend';
  order: string;
  slot: string;
  nonce: string;
  sig: string;
}

/** Take the QR off the screen. */
export interface CancelCommand {
  t: 'cancel';
  order: string;
  nonce: string;
  sig: string;
}

export type Command = ShowCommand | VendCommand | CancelCommand;
export type PollReply = Command | { t: 'idle' };

/* ---------- Events: machine signs, server records ---------- */

export type EventType = 'vending' | 'dispensed' | 'failed' | 'fault' | 'ok';

export interface MachineEvent {
  t: EventType;
  /** Machine id. */
  m: string;
  order?: string;
  /** Why it failed or what's wrong, in words for the turf: "Coil A2 jammed". */
  note?: string;
  /** Machine's own counter, so each event signs differently. */
  seq: number;
  sig: string;
}

/* ---------- What gets signed ---------- */

/**
 * The exact strings each side feeds to HMAC-SHA256, hex-encoded lowercase.
 * Fields are joined with "|"; none of them may contain one.
 */
export const canonical = {
  show: (m: string, c: Omit<ShowCommand, 'sig' | 't'>) => `show|${m}|${c.order}|${c.amount}|${c.slot}|${c.nonce}|${c.qr}`,
  vend: (m: string, c: Omit<VendCommand, 'sig' | 't'>) => `vend|${m}|${c.order}|${c.slot}|${c.nonce}`,
  cancel: (m: string, c: Omit<CancelCommand, 'sig' | 't'>) => `cancel|${m}|${c.order}|${c.nonce}`,
  event: (e: Omit<MachineEvent, 'sig'>) => `event|${e.m}|${e.t}|${e.order ?? ''}|${e.note ?? ''}|${e.seq}`,
  /** The machine signs each poll: its id, the unix time in seconds, and the raw JSON body. */
  poll: (m: string, ts: number, body: string) => `poll|${m}|${ts}|${body}`,
};

/** HMAC-SHA256 of `text` keyed with `secret`, as lowercase hex. */
export type Hmac = (secret: string, text: string) => Promise<string>;

/** Builds signed commands. The server passes its HMAC; tests pass the same. */
export const sign = {
  show: async (hmac: Hmac, secret: string, m: string, c: Omit<ShowCommand, 'sig' | 't'>): Promise<ShowCommand> => ({ t: 'show', ...c, sig: await hmac(secret, canonical.show(m, c)) }),
  vend: async (hmac: Hmac, secret: string, m: string, c: Omit<VendCommand, 'sig' | 't'>): Promise<VendCommand> => ({ t: 'vend', ...c, sig: await hmac(secret, canonical.vend(m, c)) }),
  cancel: async (hmac: Hmac, secret: string, m: string, c: Omit<CancelCommand, 'sig' | 't'>): Promise<CancelCommand> => ({ t: 'cancel', ...c, sig: await hmac(secret, canonical.cancel(m, c)) }),
  event: async (hmac: Hmac, secret: string, e: Omit<MachineEvent, 'sig'>): Promise<MachineEvent> => ({ ...e, sig: await hmac(secret, canonical.event(e)) }),
};

/** Checks a command's signature, as the machine does. */
export async function commandSignedBy(hmac: Hmac, secret: string, m: string, c: Command): Promise<boolean> {
  const text = c.t === 'show' ? canonical.show(m, c) : c.t === 'vend' ? canonical.vend(m, c) : canonical.cancel(m, c);
  return sameHex(await hmac(secret, text), c.sig);
}

/** Checks an event's signature, as the server does. */
export async function eventSignedBy(hmac: Hmac, secret: string, e: MachineEvent): Promise<boolean> {
  return sameHex(await hmac(secret, canonical.event(e)), e.sig);
}

/** HMAC with Web Crypto: works on the server, in Node and in tests. */
export const webHmac: Hmac = async (secret, text) => {
  const enc = (t: string) => utf8(t) as Uint8Array<ArrayBuffer>;
  const key = await crypto.subtle.importKey('raw', enc(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc(text)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
};

/** Constant-time comparison of two hex strings. */
export function sameHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Development keys: derived from the machine id, the same in supabase/seed.sql and the firmware's dev build. */
export const devSecretInput = (machineId: string) => `lineup-dev:${machineId}`;

/* ---------- Framing over Bluetooth ---------- */

/**
 * A GATT write or notification carries at most MTU - 3 bytes (20 on the
 * oldest phones). Messages are split into frames: one header byte (bit 7 set
 * on the last frame, bits 0-6 a sequence number) then up to `size - 1` bytes
 * of UTF-8 JSON.
 */
export function toFrames(text: string, size = 180): Uint8Array[] {
  const body = utf8(text);
  const chunk = Math.max(1, size - 1);
  const count = Math.max(1, Math.ceil(body.length / chunk));
  if (count > 128) throw new Error('Message too long for one exchange');
  const out: Uint8Array[] = [];
  for (let i = 0; i < count; i++) {
    const part = body.subarray(i * chunk, (i + 1) * chunk);
    const f = new Uint8Array(part.length + 1);
    f[0] = (i === count - 1 ? 0x80 : 0) | i;
    f.set(part, 1);
    out.push(f);
  }
  return out;
}

/** Puts frames back together. Returns the whole message on the last frame, otherwise null. */
export class Reassembler {
  private parts: Uint8Array[] = [];
  push(frame: Uint8Array): string | null {
    if (!frame.length) return null;
    const seq = frame[0] & 0x7f;
    // A frame 0 always starts a new message, even if the last one was cut off.
    if (seq === 0) this.parts = [];
    if (seq !== this.parts.length) {
      this.parts = [];
      return null;
    }
    this.parts.push(frame.subarray(1));
    if (!(frame[0] & 0x80)) return null;
    const total = this.parts.reduce((n, p) => n + p.length, 0);
    const all = new Uint8Array(total);
    let at = 0;
    for (const p of this.parts) {
      all.set(p, at);
      at += p.length;
    }
    this.parts = [];
    return fromUtf8(all);
  }
}

/** UTF-8 by hand: Hermes on older phones has no TextDecoder. */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function fromUtf8(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i];
    const n = b < 0x80 ? 1 : b < 0xe0 ? 2 : b < 0xf0 ? 3 : 4;
    let c = n === 1 ? b : b & (0xff >> (n + 1));
    for (let k = 1; k < n; k++) c = (c << 6) | ((bytes[i + k] ?? 0) & 63);
    out += String.fromCodePoint(c);
    i += n;
  }
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Bluetooth libraries hand values over as base64. */
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of text) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = ((buf << 6) | v) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 255);
    }
  }
  return Uint8Array.from(out);
}

/* ---------- Distance ---------- */

/**
 * Rough distance from signal strength, for "Within 5 m". `tx` is the RSSI the
 * machine measures at one metre (it advertises it; -59 is typical for an
 * ESP32-S3 at 0 dBm). Indoors with people around, treat it as a hint.
 */
export function metresFromRssi(rssi: number, tx = -59): number {
  if (!Number.isFinite(rssi) || rssi >= 0) return 99;
  const ratio = (tx - rssi) / 25;
  return Math.max(0.5, Math.round(Math.pow(10, ratio) * 2) / 2);
}

/** Where to find a machine without Bluetooth: its QR sticker and NFC tag open this. */
export const machineLink = (machineId: string) => `https://lineup.app/m/${machineId}`;
export const MACHINE_LINK = /(?:lineup:\/\/|https:\/\/lineup\.app\/)m\/(vm-[a-z0-9-]{2,24})/;
