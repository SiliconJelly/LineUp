import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../../app.js';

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

test('GET /api/public/turfs returns an array (no auth required)', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/public/turfs`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body));
  });
});

test('GET /api/public/turfs/slots?night=2026-12-03 returns an array (no auth required)', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/public/turfs/slots?night=2026-12-03`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(Array.isArray(body));
  });
});

test('GET /api/public/turfs/slots without night param is rejected', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/public/turfs/slots`);
    assert.ok(res.status >= 400 && res.status < 500);
  });
});
