/**
 * Proves the LineUp Vend Protocol end to end without hardware: the server's
 * real signing code (src/modules/iot/iot.commands.ts) talking to a machine
 * that follows the firmware's rules (firmware/lineup-vend/src/main.cpp), over
 * Bluetooth-sized frames. The vectors match the firmware's own boot-time
 * self-test.
 *
 * The spec is apps/mobile/src/iot/protocol.ts (the app, the firmware and this
 * server all follow it). The server keeps its own copy in src/lib/iot/ — no
 * shared packages — and the first check here fails if the two drift apart.
 *
 *   npm run test:iot
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const p = await import('../src/lib/iot/protocol.ts');
const server = await import('../src/modules/iot/iot.commands.ts');
const { parseBanglaQR } = await import('../src/lib/banglaqr.ts');

let passed = 0;
let failed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? '✓' : '✗'} ${name}${extra ? `  (${extra})` : ''}`);
};

/* The server's copy of the spec is the app's, byte for byte (line endings aside). */
const text = (u) => readFileSync(new URL(u, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
ok(
  'server protocol copy matches the spec (apps/mobile/src/iot/protocol.ts)',
  text('../src/lib/iot/protocol.ts') === text('../../apps/mobile/src/iot/protocol.ts'),
);
// A spec change lands in the app first; then: cp apps/mobile/src/iot/protocol.ts backend/src/lib/iot/

const devKey = (id) => createHash('sha256').update(p.devSecretInput(id)).digest('hex');

/* Vectors shared with firmware/lineup-vend/src/protocol.cpp selfTest() */
const id = 'vm-kala';
const key = devKey(id);
ok('dev key matches supabase/seed.sql and the firmware', key === '82fa9bc4aff37c0c7b4d35841eaec2eab5c2c724409f7a09a59d83812bc3f15d');
const v = { order: 'ord-1', qr: '000201010212', amount: 310, label: 'Energy drink', slot: 'A1', nonce: 'a1b2c3d4e5f6' };
ok('show vector', (await p.sign.show(server.hmac, key, id, v)).sig === 'e5d1b7409e85b9a969a2770106467a89e5e2c765ad58a50a417d53621cb6ece0');
ok('vend vector', (await p.sign.vend(server.hmac, key, id, { order: 'ord-1', slot: 'A1', nonce: 'a1b2c3d4e5f6' })).sig === 'a3417c14905879a6c51765a91e51d2e1e3f352995ff65b777ec96a6628128584');
ok('event vector', (await p.sign.event(server.hmac, key, { t: 'dispensed', m: id, order: 'ord-1', seq: 7 })).sig === '0b6d6310f3d57fa5ade0232aec5e8b3feefb07af13e379fa12d6d463f71e9039');
ok('poll vector', (await server.hmac(key, p.canonical.poll(id, 1763280000, '{"fw":"1.0.0","nonce":"a1b2c3d4e5f6"}'))) === '22272f350f3e87fe32c9b428fc9bc2683bfceb427ce022518817c02f2251a72f');

/* A machine that follows the firmware's rules */
class Machine {
  constructor(machineId, secret) {
    this.id = machineId;
    this.key = secret;
    this.nonce = Math.random().toString(16).slice(2, 14);
    this.state = 'idle';
    this.order = null;
    this.recent = [];
    this.seq = 0;
    this.events = [];
    this.inbox = new p.Reassembler();
  }
  /** A GATT write from the phone. */
  async write(frame) {
    const text = this.inbox.push(frame);
    if (text) await this.obey(JSON.parse(text));
  }
  async obey(c) {
    if (c.t === 'idle') return 'idle';
    if (c.nonce !== this.nonce || !(await p.commandSignedBy(server.hmac, this.key, this.id, c))) return 'refused';
    if (c.t === 'show') {
      this.state = 'showing';
      this.order = c.order;
      this.screen = c.qr;
    } else if (c.t === 'cancel') {
      if (this.order === c.order) this.state = 'idle';
    } else if (c.t === 'vend') {
      if (this.recent.includes(c.order)) return 'already';
      await this.report('vending', c.order);
      this.recent.push(c.order);
      this.nonce = Math.random().toString(16).slice(2, 14);
      await this.report('dispensed', c.order);
      this.state = 'idle';
    }
    return 'ok';
  }
  async report(t, order) {
    this.events.push(await p.sign.event(server.hmac, this.key, { t, m: this.id, order, seq: ++this.seq }));
  }
}

const m = new Machine(id, key);
const txn = '2611161930001234567';
const row = { cmd: 'show', order_id: 'o-42', slot: 'A1', amount: 310, txn, label: 'Energy drink', code: '4821', turf_name: 'Kalabagan Cage' };

const show = await server.commandFor(id, key, m.nonce, row);
ok('the server makes a show command for the machine’s nonce', show.t === 'show' && show.nonce === m.nonce && show.amount === 310);
const qr = parseBanglaQR(show.qr);
ok('its QR is a valid Bangla QR for the exact amount', !!qr && qr.amount === 310 && qr.taka && qr.reference === txn, JSON.stringify(qr));
ok('the merchant name says LineUp and the turf', qr?.merchantName.startsWith('LineUp Kalabagan'));

// Carried by a phone over Bluetooth in 20-byte frames, as base64 like ble-plx does.
const frames = p.toFrames(JSON.stringify(show), 20);
for (const f of frames) await m.write(p.fromBase64(p.toBase64(f)));
ok('the machine reassembles it from small frames and shows the QR', m.state === 'showing' && m.screen === show.qr, `${frames.length} frames`);

const forged = { ...show, qr: show.qr.replace('LineUp', 'Thief!'), sig: show.sig };
const m2 = new Machine(id, key);
ok('a QR swapped for someone else’s is refused', (await m2.obey({ ...forged, nonce: m2.nonce })) === 'refused');
ok('a changed amount is refused', (await m.obey({ ...show, amount: 1 })) === 'refused');
const otherKey = devKey('vm-dhan');
ok('a command signed for another machine is refused', (await m.obey(await server.commandFor(id, otherKey, m.nonce, row))) === 'refused');

const ticket = await server.commandFor(id, key, m.nonce, { ...row, cmd: 'vend' });
ok('paid: the vend ticket is accepted', (await m.obey(ticket)) === 'ok' && m.state === 'idle');
ok('the machine rotates its nonce after the drop', ticket.nonce !== m.nonce);
ok('the same ticket replayed later is refused', (await m.obey(ticket)) === 'refused');

const [vending, dispensed] = m.events;
ok('the machine reports vending then dispensed', vending.t === 'vending' && dispensed.t === 'dispensed' && dispensed.order === 'o-42');
ok('the server accepts the machine’s signed report', await p.eventSignedBy(server.hmac, key, dispensed));
ok('a phone can’t turn “failed” into “dispensed”', !(await p.eventSignedBy(server.hmac, key, { ...dispensed, t: 'failed' })));
ok('or claim it for another order', !(await p.eventSignedBy(server.hmac, key, { ...dispensed, order: 'o-43' })));

const cancel = await server.cancelFor(id, key, m.nonce, 'o-44');
await m.obey(await server.commandFor(id, key, m.nonce, { ...row, order_id: 'o-44' }));
ok('a signed cancel clears the screen', (await m.obey(cancel)) === 'ok' && m.state === 'idle');
ok('idle needs no signature and changes nothing', (await m.obey({ t: 'idle' })) === 'idle');

/* Framing and text */
const bangla = 'বাংলা কিউআর স্ক্যান করে পেমেন্ট করুন';
const r = new p.Reassembler();
let out = null;
for (const f of p.toFrames(bangla, 20)) out = r.push(f) ?? out;
ok('Bangla text survives framing', out === bangla);
ok('a cut-off message is dropped, the next one still arrives', (() => {
  const rr = new p.Reassembler();
  const a = p.toFrames('x'.repeat(60), 20);
  rr.push(a[0]);
  let got = null;
  for (const f of p.toFrames('{"t":"idle"}', 20)) got = rr.push(f) ?? got;
  return got === '{"t":"idle"}';
})());
ok('base64 round-trips every byte', (() => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i);
  return p.fromBase64(p.toBase64(all)).every((b, i) => b === all[i]);
})());
ok('signal strength becomes a rough distance', p.metresFromRssi(-59) === 1 && p.metresFromRssi(-72) > 2 && p.metresFromRssi(-72) < 5);
ok('sticker links open the machine', p.MACHINE_LINK.exec(p.machineLink('vm-kala'))?.[1] === 'vm-kala' && p.MACHINE_LINK.exec('lineup://m/vm-kala')?.[1] === 'vm-kala');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
