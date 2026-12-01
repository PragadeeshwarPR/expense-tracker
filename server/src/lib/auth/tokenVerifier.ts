import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type JWTPayload } from 'jose';

import { AppError } from '../errors';

export type VerifiedToken = { uid: string; email?: string | undefined; name?: string | undefined; picture?: string | undefined };

/** Anything that can turn a bearer token into an identity. Supabase in production, a fake in tests. */
export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID = () => AppError.unauthorized('Invalid or expired session. Please sign in again.');

export type SupabaseVerifierOptions = {
  /** Project URL, e.g. https://abcd1234.supabase.co (local: http://127.0.0.1:54321). */
  url: string;
  /** Only for projects still on the legacy shared-secret (HS256) JWT signing. Optional. */
  jwtSecret?: string | undefined;
};

/**
 * Verifies Supabase Auth access tokens:
 *  • asymmetric keys (ES256 / RS256) are checked against the project's public JWKS — no secret needed;
 *  • legacy HS256 tokens are checked only if SUPABASE_JWT_SECRET is configured.
 * The algorithm is pinned per path (no "alg confusion"), and issuer, audience and role are enforced.
 */
export function createSupabaseVerifier({ url, jwtSecret }: SupabaseVerifierOptions): TokenVerifier {
  const issuer = `${url.replace(/\/+$/, '')}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cooldownDuration: 30_000, timeoutDuration: 5_000, cacheMaxAge: 10 * 60_000 });
  const secret = jwtSecret ? new TextEncoder().encode(jwtSecret) : undefined;

  return {
    async verify(token) {
      let payload: JWTPayload;
      try {
        const { alg } = decodeProtectedHeader(token);
        if (alg === 'HS256') {
          if (!secret) throw new Error('HS256 not enabled');
          ({ payload } = await jwtVerify(token, secret, { issuer, audience: 'authenticated', algorithms: ['HS256'] }));
        } else {
          ({ payload } = await jwtVerify(token, jwks, { issuer, audience: 'authenticated', algorithms: ['ES256', 'RS256'] }));
        }
      } catch {
        // Never reveal why (expired, wrong issuer, bad signature, JWKS unreachable…).
        throw INVALID();
      }

      const sub = payload.sub;
      const meta = (payload.user_metadata ?? {}) as Record<string, unknown>;
      if (!sub || !UUID.test(sub) || payload.role !== 'authenticated' || payload.is_anonymous === true) throw INVALID();

      const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
      return {
        uid: sub.toLowerCase(),
        email: str(payload.email),
        name: str(meta.full_name) ?? str(meta.name),
        picture: str(meta.avatar_url) ?? str(meta.picture),
      };
    },
  };
}

/** Used when Supabase isn't configured: every authenticated route answers 503 instead of silently allowing access. */
export function createUnconfiguredVerifier(): TokenVerifier {
  return {
    async verify() {
      throw new AppError(503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured on the server (SUPABASE_URL).');
    },
  };
}

/** Deletes the Supabase login identity (needs the secret service-role key; optional). Returns whether it was removed. */
export async function deleteSupabaseUser(opts: { url: string; serviceRoleKey: string; userId: string }): Promise<boolean> {
  try {
    const res = await fetch(`${opts.url.replace(/\/+$/, '')}/auth/v1/admin/users/${opts.userId}`, {
      method: 'DELETE',
      headers: { apikey: opts.serviceRoleKey, Authorization: `Bearer ${opts.serviceRoleKey}` },
      signal: AbortSignal.timeout(8_000),
    });
    return res.ok || res.status === 404; // 404 = already gone
  } catch {
    return false;
  }
}
