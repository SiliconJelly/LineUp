/**
 * Local token checks (jwt.ts) with real keys: an ES256 key pair as Supabase
 * uses, signed the way Supabase signs, and a JWKS served from memory.
 */
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import test from 'node:test';
import { Jwks, verifyJwt } from './jwt.js';

const ISS = 'https://example.supabase.co/auth/v1';
const NOW = 1_800_000_000_000;
const now = () => NOW;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

function pair(kind: 'ec' | 'rsa', kid: string) {
  const { privateKey, publicKey } = kind === 'ec' ? generateKeyPairSync('ec', { namedCurve: 'P-256' }) : generateKeyPairSync('rsa', { modulusLength: 2048 });
  const alg = kind === 'ec' ? 'ES256' : 'RS256';
  return { privateKey, jwk: { ...publicKey.export({ format: 'jwk' }), kid, alg, use: 'sig' }, alg, kid };
}

function token(key: { privateKey: KeyObject; alg: string; kid: string }, claims: Record<string, unknown> = {}, header: Record<string, unknown> = {}) {
  const h = b64({ alg: key.alg, kid: key.kid, typ: 'JWT', ...header });
  const p = b64({ sub: 'user-1', role: 'authenticated', aud: 'authenticated', iss: ISS, exp: NOW / 1000 + 3600, ...claims });
  const data = Buffer.from(`${h}.${p}`);
  const sig = key.alg === 'ES256' ? sign('sha256', data, { key: key.privateKey, dsaEncoding: 'ieee-p1363' }) : sign('sha256', data, key.privateKey);
  return `${h}.${p}.${sig.toString('base64url')}`;
}

/** A JWKS endpoint in memory, counting how often it's asked. */
function served(...keys: object[]) {
  const state = { keys, calls: 0, down: false };
  const fetcher = (async () => {
    state.calls++;
    if (state.down) throw new Error('offline');
    return new Response(JSON.stringify({ keys: state.keys }), { status: 200 });
  }) as typeof fetch;
  return { state, jwks: (clock = now) => new Jwks('https://example/jwks', fetcher, 600_000, 30_000, clock) };
}

const opts = { issuer: ISS, now };

test('a token Supabase signed (ES256) is valid, and the keys are fetched once', async () => {
  const k = pair('ec', 'k1');
  const { state, jwks } = served(k.jwk);
  const keys = jwks();
  const v = await verifyJwt(token(k), keys, opts);
  assert.equal(v.status, 'valid');
  assert.equal(v.status === 'valid' && v.claims.sub, 'user-1');
  await verifyJwt(token(k), keys, opts);
  assert.equal(state.calls, 1);
});

test('RS256 keys work too', async () => {
  const k = pair('rsa', 'r1');
  assert.equal((await verifyJwt(token(k), served(k.jwk).jwks(), opts)).status, 'valid');
});

test('a changed payload, or a signature from another key, is refused', async () => {
  const k = pair('ec', 'k1');
  const other = pair('ec', 'k1');
  const keys = served(k.jwk).jwks();
  const [h, , s] = token(k).split('.');
  const forged = `${h}.${b64({ sub: 'someone-else', role: 'authenticated', aud: 'authenticated', iss: ISS, exp: NOW / 1000 + 3600 })}.${s}`;
  assert.deepEqual(await verifyJwt(forged, keys, opts), { status: 'invalid', reason: 'bad-signature' });
  assert.deepEqual(await verifyJwt(token(other), keys, opts), { status: 'invalid', reason: 'bad-signature' });
});

test('expired, not ours, or not a user: refused', async () => {
  const k = pair('ec', 'k1');
  const keys = served(k.jwk).jwks();
  const reason = async (claims: Record<string, unknown>) => {
    const v = await verifyJwt(token(k, claims), keys, opts);
    return v.status === 'invalid' ? v.reason : v.status;
  };
  assert.equal(await reason({ exp: NOW / 1000 - 120 }), 'expired');
  assert.equal(await reason({ exp: NOW / 1000 - 10 }), 'valid', 'a little clock skew is allowed');
  assert.equal(await reason({ aud: 'something-else' }), 'wrong-audience');
  assert.equal(await reason({ iss: 'https://other.supabase.co/auth/v1' }), 'wrong-issuer');
  assert.equal(await reason({ role: 'anon', sub: undefined }), 'not-a-user');
  assert.equal(await reason({ nbf: NOW / 1000 + 600 }), 'not-yet-valid');
  assert.deepEqual(await verifyJwt('not.a-token', keys, opts), { status: 'invalid', reason: 'malformed' });
});

test("a token can't choose a different algorithm than its key", async () => {
  const k = pair('ec', 'k1');
  const keys = served(k.jwk).jwks();
  const t = token(k, {}, { alg: 'RS256' });
  assert.deepEqual(await verifyJwt(t, keys, opts), { status: 'invalid', reason: 'bad-signature' });
});

test("a legacy HS256 token isn't decided here (Supabase Auth checks it)", async () => {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ sub: 'user-1', role: 'authenticated', aud: 'authenticated', iss: ISS, exp: NOW / 1000 + 3600 });
  const t = `${h}.${p}.${createHmac('sha256', 'secret').update(`${h}.${p}`).digest('base64url')}`;
  assert.deepEqual(await verifyJwt(t, served().jwks(), opts), { status: 'unknown', reason: 'unsupported-alg' });
});

test("a rotated key is fetched, but an unknown kid doesn't hammer the endpoint", async () => {
  const k1 = pair('ec', 'k1');
  const k2 = pair('ec', 'k2');
  const { state, jwks } = served(k1.jwk);
  let t = NOW;
  const keys = jwks(() => t);
  assert.equal((await verifyJwt(token(k1), keys, opts)).status, 'valid');
  state.keys = [k1.jwk, k2.jwk];
  // Within 30 s of the last fetch: not refetched yet, so not decided here.
  assert.deepEqual(await verifyJwt(token(k2), keys, opts), { status: 'unknown', reason: 'unknown-key' });
  assert.deepEqual(await verifyJwt(token(k2), keys, opts), { status: 'unknown', reason: 'unknown-key' });
  assert.equal(state.calls, 1);
  t += 31_000;
  assert.equal((await verifyJwt(token(k2), keys, opts)).status, 'valid');
  assert.equal(state.calls, 2);
});

test('with the keys unreachable, nothing is decided here', async () => {
  const k = pair('ec', 'k1');
  const { state, jwks } = served(k.jwk);
  state.down = true;
  assert.deepEqual(await verifyJwt(token(k), jwks(), opts), { status: 'unknown', reason: 'unknown-key' });
});
