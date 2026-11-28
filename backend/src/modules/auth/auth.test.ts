/**
 * The auth routes' edges, with no database or auth server configured (as in
 * CI). Real sign-ins need a Supabase project (docs/DEMO.md); these check that
 * input is normalised and refused in words a person can act on, that signed-in
 * routes need a token, and that texting codes is rate-limited.
 */
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createApp } from '../../app.js';
import { bdPhone, e164 } from './auth.schema.js';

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

const post = (base: string, path: string, body: unknown, token?: string) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
const error = async (res: Response) => String(((await res.json()) as { error?: unknown }).error ?? '');

test('phone numbers are normalised to +880, however they were typed', () => {
  for (const typed of ['01712345678', '01712 345678', '+880 1712-345678', '8801712345678']) {
    assert.equal(e164(typed), '+8801712345678', typed);
    assert.equal(bdPhone.safeParse(typed).success, true, typed);
  }
  for (const bad of ['0171234', '01212345678', 'call me']) assert.equal(bdPhone.safeParse(bad).success, false, bad);
});

test('a bad number or code is refused in words, before any SMS is sent', async () => {
  await withServer(async (base) => {
    let res = await post(base, '/api/auth/otp', { phone: '12345' });
    assert.equal(res.status, 400);
    assert.match(await error(res), /Bangladeshi mobile number/);

    res = await post(base, '/api/auth/otp/verify', { phone: '01712345678', code: '12345' });
    assert.equal(res.status, 400);
    assert.equal(await error(res), 'Enter the 6-digit code.');

    res = await post(base, '/api/auth/email/signup', { email: 'player@example.com', password: 'short' });
    assert.equal(res.status, 400);
    assert.match(await error(res), /at least 8 characters/);

    res = await post(base, '/api/auth/email/signin', { email: 'not-an-email', password: 'x' });
    assert.equal(res.status, 400);
    assert.equal(await error(res), 'Enter a valid email address.');

    res = await post(base, '/api/auth/idtoken', { provider: 'facebook', idToken: 'x'.repeat(40) });
    assert.equal(res.status, 400);
  });
});

test('a valid sign-in on a server with no auth configured is a 503, not a crash', async () => {
  await withServer(async (base) => {
    const res = await post(base, '/api/auth/email/signin', { email: 'player@example.com', password: 'correct horse' });
    assert.equal(res.status, 503);
    assert.match(await error(res), /isn't set up/);
  });
});

test('signed-in routes need a database and a token', async () => {
  await withServer(async (base) => {
    for (const [method, path] of [
      ['GET', '/api/auth/me'],
      ['POST', '/api/auth/signout'],
      ['POST', '/api/auth/onboarding'],
      ['POST', '/api/auth/identity/sync'],
      ['POST', '/api/auth/email/link'],
    ] as const) {
      const res = await fetch(`${base}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
      assert.ok(res.status === 503 || res.status === 401, `${method} ${path} got ${res.status}`);
      assert.ok((await error(res)).length > 0);
    }
  });
});

test('texting codes is rate-limited per number, not per network', async () => {
  await withServer(async (base) => {
    // However it's typed, it's the same number.
    const typed = ['01712 345670', '+8801712345670', '8801712-345670'];
    for (const phone of typed) assert.notEqual((await post(base, '/api/auth/otp', { phone })).status, 429);
    const fourth = await post(base, '/api/auth/otp', { phone: '01712345670' });
    assert.equal(fourth.status, 429);
    assert.match(await error(fourth), /sent that number a few codes/);
    // Someone else on the same carrier IP still gets their code.
    assert.notEqual((await post(base, '/api/auth/otp', { phone: '01812345671' })).status, 429);
  });
});

test("guessing one account's code is rate-limited per number", async () => {
  await withServer(async (base) => {
    let limited: Response | null = null;
    for (let i = 0; i < 12 && !limited; i++) {
      const res = await post(base, '/api/auth/otp/verify', { phone: '01912345672', code: String(100000 + i) });
      if (res.status === 429) limited = res;
    }
    assert.ok(limited, 'expected a 429 within 12 guesses');
    assert.match(await error(limited), /Too many sign-in attempts/);
    assert.notEqual((await post(base, '/api/auth/otp/verify', { phone: '01912345673', code: '123456' })).status, 429);
  });
});
