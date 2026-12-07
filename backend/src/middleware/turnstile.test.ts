/**
 * Turnstile is asked of browsers only: the native app sends no Origin header
 * and can't show the widget, so it must get through to the handler.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';

// env.ts reads process.env once, when it's first imported: set the secret first.
process.env.TURNSTILE_SECRET_KEY = 'test-secret';
const { errorHandler } = await import('./error.js');
const { requireTurnstile } = await import('./turnstile.js');

async function post(headers: Record<string, string>) {
  const a = express();
  a.use(express.json());
  a.post('/signin', requireTurnstile, (_req, res) => {
    res.json({ ok: true });
  });
  a.use(errorHandler);
  const server = a.listen(0);
  try {
    await new Promise((r) => server.once('listening', r));
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/signin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ email: 'a@b.co' }),
    });
    return { status: res.status, body: (await res.json()) as { ok?: boolean; error?: string } };
  } finally {
    server.close();
  }
}

test('with a secret set, the app (no Origin) is not asked for the check', async () => {
  const r = await post({});
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
});

test('with a secret set, a browser without a token is asked for the check', async () => {
  const r = await post({ Origin: 'https://lineup.example' });
  assert.equal(r.status, 400);
  assert.equal(r.body.error, 'Complete the security check and try again.');
});
