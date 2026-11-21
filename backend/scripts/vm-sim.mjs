/**
 * A pretend LineUp drinks machine on your computer, for testing the backend
 * without hardware. It does what firmware/lineup-vend does over Wi-Fi: polls
 * the server every two seconds signed with its key, shows the QR it's told to
 * (printed here), and when an order is paid, "drops" it and reports back.
 *
 *   npm run machine:sim                     # vm-kala against http://localhost:8080
 *   npm run machine:sim -- vm-dhan          # another demo machine
 *   LINEUP_SERVER=https://your-api npm run machine:sim
 *
 * Talks to this backend's Express server (npm run dev, :8080). Demo machines
 * use development keys (sha256("lineup-dev:<id>"), as in supabase/seed.sql).
 * For a real machine, set LINEUP_MACHINE_KEY. Pair it with LINEUP_DEV_SETTLE=1
 * on the server to pretend the bank paid.
 */
import { createHash } from 'node:crypto';

const p = await import('../src/lib/iot/protocol.ts');

const id = process.argv[2] ?? 'vm-kala';
const server = (process.env.LINEUP_SERVER ?? 'http://localhost:8080').replace(/\/$/, '');
const key = process.env.LINEUP_MACHINE_KEY ?? createHash('sha256').update(p.devSecretInput(id)).digest('hex');
const rand = () => Math.random().toString(16).slice(2, 14).padEnd(12, '0');

let nonce = rand();
let seq = 0;
let showing = null;
let outbox = [];
const dropped = new Set();
const log = (...a) => console.log(new Date().toLocaleTimeString('en-GB'), ...a);

async function report(t, order, note) {
  outbox.push(await p.sign.event(p.webHmac, key, { t, m: id, order, note, seq: ++seq }));
}

async function obey(c) {
  if (!c || c.t === 'idle') return;
  if (c.nonce !== nonce || !(await p.commandSignedBy(p.webHmac, key, id, c))) {
    log(`refused a ${c.t}: bad signature or stale nonce`);
    return;
  }
  if (c.t === 'show' && showing !== c.order) {
    showing = c.order;
    log(`SHOWING QR for order ${c.order}: ৳${c.amount}, ${c.label}, slot ${c.slot}`);
    log(`  ${c.qr}`);
  } else if (c.t === 'cancel' && showing === c.order) {
    showing = null;
    log(`QR for ${c.order} cleared`);
  } else if (c.t === 'vend' && !dropped.has(c.order)) {
    dropped.add(c.order);
    showing = null;
    log(`PAID. Dropping from ${c.slot}…`);
    await report('vending', c.order);
    await new Promise((r) => setTimeout(r, 1500));
    nonce = rand();
    await report('dispensed', c.order);
    log(`Dropped ${c.order}. New nonce ${nonce}`);
  }
}

async function poll() {
  const body = JSON.stringify({ fw: 'sim-1.0.0', nonce, events: outbox });
  const sent = outbox.length;
  const ts = Math.floor(Date.now() / 1000);
  const sig = await p.webHmac(key, p.canonical.poll(id, ts, body));
  try {
    const res = await fetch(`${server}/api/iot/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-lineup-machine': id, 'x-lineup-ts': String(ts), 'x-lineup-sig': sig },
      body,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return log(`poll ${res.status}: ${json.error ?? res.statusText}`);
    outbox = outbox.slice(sent);
    await obey(json);
  } catch (e) {
    log(`can't reach ${server}: ${e.message}`);
  }
}

log(`${id} polling ${server} every 2s. Ctrl-C to stop.`);
for (;;) {
  await poll();
  await new Promise((r) => setTimeout(r, 2000));
}
