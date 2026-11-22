/**
 * Verifies a Supabase access token here, against the project's published
 * signing keys (its JWKS), instead of asking Supabase Auth on every request.
 *
 * Supabase signs access tokens with an asymmetric key (ES256 on this
 * project; RS256 is also accepted) and publishes the public half at
 * <SUPABASE_URL>/auth/v1/.well-known/jwks.json. Checking the signature,
 * expiry, audience and issuer here is what PostgREST itself does with the
 * same token on every query, so it is no weaker than the database's own
 * check, and it saves a round trip to Supabase Auth before every API call.
 *
 * What it can't see is a session revoked before its token expires (sign-out
 * elsewhere). Routes where that matters (the auth module, deleting an
 * account) ask Supabase Auth instead: requireUserStrict.
 *
 * Three answers: valid; invalid (bad signature, expired, not ours: refuse);
 * or unknown (a key it doesn't have and can't fetch, or a legacy HS256
 * token): the caller falls back to asking Supabase Auth.
 */
import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto';

type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };

export type Claims = { sub: string; exp: number; role?: string; aud?: string | string[]; iss?: string; session_id?: string };

export type Verdict =
  | { status: 'valid'; claims: Claims }
  | { status: 'invalid'; reason: 'malformed' | 'bad-signature' | 'expired' | 'not-yet-valid' | 'wrong-audience' | 'wrong-issuer' | 'not-a-user' }
  | { status: 'unknown'; reason: 'unsupported-alg' | 'unknown-key' | 'no-keys' };

const ALGS: Record<string, { hash: string; ec: boolean }> = {
  ES256: { hash: 'sha256', ec: true },
  RS256: { hash: 'sha256', ec: false },
};

/** The project's signing keys, fetched once and kept for a while. */
export class Jwks {
  private keys = new Map<string, { key: KeyObject; alg?: string }>();
  private fetchedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly url: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly ttlMs = 10 * 60_000,
    /** An unknown kid refetches (Supabase rotated its key), but not more often than this. */
    private readonly retryMs = 30_000,
    private readonly now: () => number = Date.now,
  ) {}

  async get(kid: string): Promise<{ key: KeyObject; alg?: string } | null> {
    const age = this.now() - this.fetchedAt;
    if (age > this.ttlMs || (!this.keys.has(kid) && age > this.retryMs)) await this.refresh();
    return this.keys.get(kid) ?? null;
  }

  private refresh(): Promise<void> {
    this.inflight ??= (async () => {
      try {
        const res = await this.fetcher(this.url);
        if (!res.ok) return;
        const body = (await res.json()) as { keys?: Jwk[] };
        const next = new Map<string, { key: KeyObject; alg?: string }>();
        for (const k of body.keys ?? []) {
          if (!k.kid || (k.use && k.use !== 'sig')) continue;
          try {
            next.set(k.kid, { key: createPublicKey({ key: k, format: 'jwk' }), alg: k.alg });
          } catch {
            // A key type this Node can't read: skip it, keep the rest.
          }
        }
        this.keys = next;
      } catch {
        // Unreachable: keep what we had; the caller falls back to Supabase Auth.
      } finally {
        this.fetchedAt = this.now();
        this.inflight = null;
      }
    })();
    return this.inflight;
  }
}

function part<T>(b64: string): T | null {
  try {
    return JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

export type VerifyOptions = { issuer: string; audience?: string; now?: () => number; leewaySec?: number };

export async function verifyJwt(token: string, jwks: Jwks, opts: VerifyOptions): Promise<Verdict> {
  const pieces = token.split('.');
  if (pieces.length !== 3) return { status: 'invalid', reason: 'malformed' };
  const [h, p, s] = pieces;
  const header = part<{ alg?: string; kid?: string; typ?: string }>(h);
  const claims = part<Partial<Claims> & { nbf?: number }>(p);
  if (!header || !claims) return { status: 'invalid', reason: 'malformed' };

  const alg = header.alg && ALGS[header.alg];
  // HS256 (a legacy shared-secret project) and anything else: Supabase Auth decides.
  if (!alg || !header.kid) return { status: 'unknown', reason: 'unsupported-alg' };
  const found = await jwks.get(header.kid);
  if (!found) return { status: 'unknown', reason: 'unknown-key' };
  // The key says which algorithm it is for; a token can't pick another.
  if (found.alg && found.alg !== header.alg) return { status: 'invalid', reason: 'bad-signature' };

  const signed = Buffer.from(`${h}.${p}`);
  const sig = Buffer.from(s, 'base64url');
  let good = false;
  try {
    good = verify(alg.hash, signed, alg.ec ? { key: found.key, dsaEncoding: 'ieee-p1363' } : found.key, sig);
  } catch {
    good = false;
  }
  if (!good) return { status: 'invalid', reason: 'bad-signature' };

  const now = Math.floor((opts.now ?? Date.now)() / 1000);
  const leeway = opts.leewaySec ?? 30;
  if (typeof claims.exp !== 'number' || claims.exp + leeway < now) return { status: 'invalid', reason: 'expired' };
  if (typeof claims.nbf === 'number' && claims.nbf - leeway > now) return { status: 'invalid', reason: 'not-yet-valid' };
  const audience = opts.audience ?? 'authenticated';
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(audience)) return { status: 'invalid', reason: 'wrong-audience' };
  if (claims.iss !== opts.issuer) return { status: 'invalid', reason: 'wrong-issuer' };
  // The publishable key's own token is role anon and has no user.
  if (claims.role !== 'authenticated' || typeof claims.sub !== 'string' || !claims.sub) return { status: 'invalid', reason: 'not-a-user' };
  return { status: 'valid', claims: claims as Claims };
}
