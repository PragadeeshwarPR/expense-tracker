import { describe, expect, it } from 'vitest';

import { loadEnv } from './env';

const base = { MONGODB_URI: 'mongodb://127.0.0.1:27017/x' };

describe('loadEnv', () => {
  it('applies defaults and parses CSV origins', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test ,' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('fails fast listing problems without echoing secret values', () => {
    const run = () => loadEnv({ MONGODB_URI: 'postgres://user:hunter2@db', PORT: 'abc' });
    expect(run).toThrow(/MONGODB_URI/);
    expect(run).toThrow(/PORT/);
    expect(run).not.toThrow(/hunter2/);
  });

  it('requires an explicit CORS allowlist in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example' })).toThrow(/FIREBASE_PROJECT_ID/);
    expect(
      loadEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example', FIREBASE_PROJECT_ID: 'demo' }).CORS_ORIGINS,
    ).toEqual(['https://app.example']);
  });
});
