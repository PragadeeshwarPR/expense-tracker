import { createHash } from 'node:crypto';

import { pino } from 'pino';
import request from 'supertest';

import { createApp } from '../src/app';
import { type Env, loadEnv } from '../src/config/env';
import { AppError } from '../src/lib/errors';
import type { TokenVerifier } from '../src/lib/auth/tokenVerifier';
import type { ChatEngine } from '../src/modules/assistant/engine';

export const silentLogger = pino({ level: 'silent' });

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: process.env.DATABASE_URL,
    CORS_ORIGINS: 'http://localhost:5173',
    LOG_LEVEL: 'silent',
    ...overrides,
  });
}

/** Deterministic UUID for a test user name, so tests can say "alice" and the app sees a real Supabase-style id. */
export function uuidFor(name: string): string {
  const h = createHash('sha1').update(`et-test:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Accepts tokens of the form `test:<name>[:<email>]` — only ever used in tests. */
export const fakeVerifier: TokenVerifier = {
  async verify(token) {
    const m = /^test:([a-z0-9_-]+)(?::(.+))?$/i.exec(token);
    if (!m) throw AppError.unauthorized('Invalid or expired session. Please sign in again.');
    return { uid: uuidFor(m[1]!), email: m[2] ?? `${m[1]}@example.test`, name: m[1]! };
  },
};

export function testApp(overrides: Record<string, string> = {}, chatEngine?: ChatEngine) {
  return createApp({ env: testEnv(overrides), logger: silentLogger, verifier: fakeVerifier, chatEngine });
}

/** A supertest agent bound to one test user. */
export function asUser(app: ReturnType<typeof testApp>, name: string) {
  const auth = { Authorization: `Bearer test:${name}` };
  return {
    id: uuidFor(name),
    get: (url: string) => request(app).get(url).set(auth),
    post: (url: string) => request(app).post(url).set(auth),
    patch: (url: string) => request(app).patch(url).set(auth),
    delete: (url: string) => request(app).delete(url).set(auth),
  };
}
