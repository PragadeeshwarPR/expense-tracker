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
    MONGODB_URI: process.env.MONGODB_URI,
    CORS_ORIGINS: 'http://localhost:5173',
    LOG_LEVEL: 'silent',
    ...overrides,
  });
}

/** Accepts tokens of the form `test:<uid>[:<email>]` — only ever used in tests. */
export const fakeVerifier: TokenVerifier = {
  async verify(token) {
    const m = /^test:([a-z0-9_-]+)(?::(.+))?$/i.exec(token);
    if (!m) throw AppError.unauthorized('Invalid or expired session. Please sign in again.');
    return { uid: m[1]!, email: m[2] ?? `${m[1]}@example.test`, name: m[1]! };
  },
};

export function testApp(overrides: Record<string, string> = {}, chatEngine?: ChatEngine) {
  return createApp({ env: testEnv(overrides), logger: silentLogger, verifier: fakeVerifier, chatEngine });
}

/** A supertest agent bound to one test user. */
export function asUser(app: ReturnType<typeof testApp>, uid: string) {
  const auth = { Authorization: `Bearer test:${uid}` };
  return {
    get: (url: string) => request(app).get(url).set(auth),
    post: (url: string) => request(app).post(url).set(auth),
    patch: (url: string) => request(app).patch(url).set(auth),
    delete: (url: string) => request(app).delete(url).set(auth),
  };
}
