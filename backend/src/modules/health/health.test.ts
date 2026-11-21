import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../../app';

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

test('GET /health reports ok', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { ok: boolean; service: string; database: unknown };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'lineup-api');
    assert.equal(typeof body.database, 'boolean');
  });
});

test('an unknown route is a JSON 404', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, 'Not found.');
  });
});

test('payment initiate with no body is rejected, not crashed', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/payments/eps/initiate`, { method: 'POST' });
    // 400 (bad body) in demo mode; never a 500.
    assert.ok(res.status === 400 || res.status === 401, `got ${res.status}`);
  });
});
