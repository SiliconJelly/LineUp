/**
 * The IoT routes' edges, with no database configured (as in CI). The signing
 * itself is proven end to end by test:iot; these check that bad or unsigned
 * requests are refused with the right status and a readable message, and
 * never crash the server.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createApp } from '../../app.js';
import { canonical, devSecretInput } from '../../lib/iot/protocol.js';
import { hmac } from './iot.commands.js';
import { authMachine } from './iot.service.js';

async function withServer(fn: (base: string) => Promise<void>): Promise<void> {
  const server = createApp().listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    const { port } = server.address() as AddressInfo;
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
  }
}

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;
const nowS = () => Math.floor(Date.now() / 1000);

test('a poll without machine headers is a 400', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/iot/poll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"nonce":"a1b2c3d4e5f6"}' });
    assert.equal(res.status, 400);
    assert.equal((await json(res)).error, 'Missing machine headers.');
  });
});

test('a poll with a clock far off is refused and told the server time', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/iot/poll`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-lineup-machine': 'vm-kala', 'x-lineup-ts': String(nowS() - 3600), 'x-lineup-sig': '00' },
      body: '{"nonce":"a1b2c3d4e5f6"}',
    });
    assert.equal(res.status, 401);
    const body = await json(res);
    assert.match(String(body.error), /clock/);
    assert.equal(typeof body.now, 'number');
  });
});

test('a well-formed poll on a server with no machine keys is a 503, not a crash', async () => {
  await withServer(async (base) => {
    for (const type of ['application/json', 'text/plain']) {
      const res = await fetch(`${base}/api/iot/poll`, {
        method: 'POST',
        headers: { 'Content-Type': type, 'x-lineup-machine': 'vm-kala', 'x-lineup-ts': String(nowS()), 'x-lineup-sig': '00' },
        body: '{"nonce":"a1b2c3d4e5f6"}',
      });
      assert.equal(res.status, 503, type);
      assert.match(String((await json(res)).error), /SUPABASE_SECRET_KEY/);
    }
  });
});

test('player routes need a database and a sign-in', async () => {
  await withServer(async (base) => {
    const calls: [string, string][] = [
      ['POST', '/api/iot/vend'],
      ['POST', '/api/iot/command'],
      ['POST', '/api/iot/relay'],
      ['GET', '/api/iot/orders/o-1'],
      ['POST', '/api/iot/orders/o-1/cancel'],
    ];
    for (const [method, path] of calls) {
      const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
      // No database here: 503. With one but no token: 401. Never a 500.
      assert.ok(res.status === 503 || res.status === 401, `${method} ${path} got ${res.status}`);
      assert.equal(typeof (await json(res)).error, 'string');
    }
  });
});

test('broken JSON is a readable 400', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/iot/vend`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
    assert.equal(res.status, 400);
    assert.equal((await json(res)).error, 'Body must be JSON.');
  });
});

test('dev-settle does not exist unless switched on', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/iot/dev-settle`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"txn":"1"}' });
    assert.equal(res.status, 404);
  });
});

test('a machine is known by its signature over the exact body it sent', async () => {
  const key = createHash('sha256').update(devSecretInput('vm-kala')).digest('hex');
  const lookup = async (id: string) => (id === 'vm-kala' ? key : null);
  const body = '{"fw":"1.0.0", "nonce":"a1b2c3d4e5f6"}'; // odd spacing on purpose: signed as sent
  const ts = nowS();
  const sig = await hmac(key, canonical.poll('vm-kala', ts, body));

  assert.deepEqual(await authMachine({ id: 'vm-kala', ts, sig, body }, lookup), { id: 'vm-kala', secret: key });
  const refused = async (h: { id: string; ts: number; sig: string; body: string }) =>
    authMachine(h, lookup).then(
      () => false,
      (e: { status?: number }) => e.status === 401,
    );
  assert.ok(await refused({ id: 'vm-kala', ts, sig, body: body.replace(' ', '') }), 're-serialised body');
  assert.ok(await refused({ id: 'vm-kala', ts: ts + 1, sig, body }), 'different time');
  assert.ok(await refused({ id: 'vm-dhan', ts, sig, body }), 'another machine');
  assert.ok(await refused({ id: 'vm-kala', ts, sig: sig.replace(/^./, (c) => (c === '0' ? '1' : '0')), body }), 'altered signature');
});
