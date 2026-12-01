import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../../app';
import { silentLogger, testEnv } from '../../../test/helpers';
import { createSupabaseVerifier, createUnconfiguredVerifier, deleteSupabaseUser } from './tokenVerifier';

const USER = '5b1b1d5e-9c1b-4a52-8d3e-0f6f3a2b7c11';

/** A stand-in Supabase Auth server: serves the JWKS and records admin-API calls. */
let server: Server;
let baseUrl: string;
type SigningKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
let privateKey: SigningKey;
let jwks: { keys: JWK[] };
const adminCalls: { method?: string; url?: string; auth?: string | undefined }[] = [];
let adminStatus = 200;

beforeAll(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  const pub = await exportJWK(pair.publicKey);
  jwks = { keys: [{ ...pub, kid: 'k1', alg: 'ES256', use: 'sig' }] };
  server = createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') {
      res.setHeader('content-type', 'application/json').end(JSON.stringify(jwks));
    } else if (req.url?.startsWith('/auth/v1/admin/users/')) {
      adminCalls.push({ method: req.method, url: req.url, auth: req.headers.authorization });
      res.statusCode = adminStatus;
      res.end('{}');
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

const issuer = () => `${baseUrl}/auth/v1`;
type Claims = Record<string, unknown>;

async function sign(claims: Claims = {}, opts: { key?: SigningKey; alg?: string; expiresIn?: string; iss?: string; aud?: string } = {}) {
  return new SignJWT({ role: 'authenticated', email: 'Asha@Example.test', user_metadata: { full_name: 'Asha Rao', avatar_url: 'https://img.example/a.png' }, ...claims })
    .setProtectedHeader({ alg: opts.alg ?? 'ES256', kid: 'k1' })
    .setSubject(USER)
    .setIssuer(opts.iss ?? issuer())
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.expiresIn ?? '1h')
    .sign(opts.key ?? privateKey);
}

describe('createSupabaseVerifier (asymmetric keys via JWKS)', () => {
  const verifier = () => createSupabaseVerifier({ url: baseUrl });

  it('accepts a valid token and extracts the identity', async () => {
    const id = await verifier().verify(await sign());
    expect(id).toEqual({ uid: USER, email: 'Asha@Example.test', name: 'Asha Rao', picture: 'https://img.example/a.png' });
  });

  it('rejects expired tokens, wrong issuer/audience, wrong signing key and non-user roles — all with the same generic 401', async () => {
    const other = await generateKeyPair('ES256');
    const bad = [
      await sign({}, { expiresIn: '-1m' }),
      await sign({}, { iss: 'https://evil.example/auth/v1' }),
      await sign({}, { aud: 'anon' }),
      await sign({}, { key: other.privateKey }), // signed by a key not in the JWKS
      await sign({ role: 'service_role' }),
      await sign({ role: 'anon' }),
      await sign({ is_anonymous: true }),
    ];
    for (const token of bad) {
      await expect(verifier().verify(token)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED', message: 'Invalid or expired session. Please sign in again.' });
    }
  });

  it('rejects malformed tokens, unsigned (alg none) tokens and non-UUID subjects', async () => {
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: USER, role: 'authenticated', aud: 'authenticated', iss: issuer() })).toString('base64url')}.`;
    for (const token of ['', 'garbage', 'a.b.c', none]) {
      await expect(verifier().verify(token)).rejects.toMatchObject({ status: 401 });
    }
    const notUuid = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject('admin').setIssuer(issuer()).setAudience('authenticated').setExpirationTime('1h').sign(privateKey);
    await expect(verifier().verify(notUuid)).rejects.toMatchObject({ status: 401 });
  });

  it('does not accept HS256 tokens unless a legacy secret is configured (no algorithm confusion)', async () => {
    const secret = new TextEncoder().encode('legacy-shared-secret-legacy-shared-secret');
    const hs = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(USER).setIssuer(issuer()).setAudience('authenticated').setExpirationTime('1h').sign(secret);
    await expect(verifier().verify(hs)).rejects.toMatchObject({ status: 401 });
    const legacy = createSupabaseVerifier({ url: baseUrl, jwtSecret: 'legacy-shared-secret-legacy-shared-secret' });
    expect((await legacy.verify(hs)).uid).toBe(USER);
    // …and a token signed with the wrong secret is still rejected.
    const forged = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(USER).setIssuer(issuer()).setAudience('authenticated').setExpirationTime('1h').sign(new TextEncoder().encode('some-other-secret-some-other-secret!!'));
    await expect(legacy.verify(forged)).rejects.toMatchObject({ status: 401 });
    // The public key must never work as an HMAC secret.
    const asSecret = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(USER).setIssuer(issuer()).setAudience('authenticated').setExpirationTime('1h').sign(new TextEncoder().encode(JSON.stringify(jwks.keys[0])));
    await expect(legacy.verify(asSecret)).rejects.toMatchObject({ status: 401 });
  });

  it('fails closed (401) when the JWKS endpoint is unreachable', async () => {
    const dead = createSupabaseVerifier({ url: 'http://127.0.0.1:1' });
    await expect(dead.verify(await sign())).rejects.toMatchObject({ status: 401 });
  });
});

describe('status() — readiness reported by /health', () => {
  it('reports ok when the project publishes signing keys', async () => {
    expect(await createSupabaseVerifier({ url: baseUrl }).status!()).toBe('ok');
  });

  it('reports no-signing-keys for legacy-secret projects, unless the secret is configured', async () => {
    const saved = jwks;
    jwks = { keys: [] };
    try {
      expect(await createSupabaseVerifier({ url: baseUrl }).status!()).toBe('no-signing-keys');
      expect(await createSupabaseVerifier({ url: baseUrl, jwtSecret: 'legacy-shared-secret-legacy-shared-secret' }).status!()).toBe('ok');
    } finally {
      jwks = saved;
    }
  });

  it('reports unreachable when Supabase Auth does not answer', async () => {
    expect(await createSupabaseVerifier({ url: 'http://127.0.0.1:1' }).status!()).toBe('unreachable');
  });

  it('is surfaced on the public health endpoint, which degrades when sign-in cannot work', async () => {
    const ok = createApp({ env: testEnv(), logger: silentLogger, verifier: createSupabaseVerifier({ url: baseUrl }) });
    expect((await request(ok).get('/api/v1/health')).body).toMatchObject({ status: 'ok', db: 'up', auth: 'ok' });

    const down = createApp({ env: testEnv(), logger: silentLogger, verifier: createSupabaseVerifier({ url: 'http://127.0.0.1:1' }) });
    const res = await request(down).get('/api/v1/health');
    expect(res.body).toMatchObject({ status: 'degraded', db: 'up', auth: 'unreachable' });
    expect(res.status).toBe(200); // the database is fine, so the host keeps routing traffic
  });
});

describe('API integration with the real verifier', () => {
  it('serves a signed-in request end to end and rejects forged ones', async () => {
    const app = createApp({ env: testEnv(), logger: silentLogger, verifier: createSupabaseVerifier({ url: baseUrl }) });
    const good = await request(app).get('/api/v1/me').set('Authorization', `Bearer ${await sign()}`);
    expect(good.status).toBe(200);
    expect(good.body).toMatchObject({ id: USER, email: 'asha@example.test', displayName: 'Asha Rao' });

    const forged = await request(app).get('/api/v1/me').set('Authorization', 'Bearer test:alice');
    expect(forged.status).toBe(401);
  });
});

describe('server without Supabase configured', () => {
  it('refuses every authenticated route with 503 instead of letting anyone in', async () => {
    const app = createApp({ env: testEnv(), logger: silentLogger, verifier: createUnconfiguredVerifier() });
    const res = await request(app).get('/api/v1/transactions').set('Authorization', 'Bearer anything');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('AUTH_NOT_CONFIGURED');
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });
});

describe('deleteSupabaseUser (admin API)', () => {
  it('calls the admin endpoint with the service key and reports success', async () => {
    adminCalls.length = 0;
    adminStatus = 200;
    expect(await deleteSupabaseUser({ url: baseUrl, serviceRoleKey: 'srv-key', userId: USER })).toBe(true);
    expect(adminCalls[0]).toEqual({ method: 'DELETE', url: `/auth/v1/admin/users/${USER}`, auth: 'Bearer srv-key' });
  });
  it('treats "already gone" as success and failures as failure', async () => {
    adminStatus = 404;
    expect(await deleteSupabaseUser({ url: baseUrl, serviceRoleKey: 'k', userId: USER })).toBe(true);
    adminStatus = 500;
    expect(await deleteSupabaseUser({ url: baseUrl, serviceRoleKey: 'k', userId: USER })).toBe(false);
    expect(await deleteSupabaseUser({ url: 'http://127.0.0.1:1', serviceRoleKey: 'k', userId: USER })).toBe(false);
  });
});
