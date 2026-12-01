import { describe, expect, it } from 'vitest';

import { loadEnv } from './env';

const base = { DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/x' };

describe('loadEnv', () => {
  it('applies defaults and parses CSV origins', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test ,' });
    expect(env.PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.AUTO_MIGRATE).toBe(false);
    expect(env.CORS_ORIGINS).toEqual(['http://a.test', 'http://b.test']);
  });

  it('fails fast listing problems without echoing secret values', () => {
    const run = () => loadEnv({ DATABASE_URL: 'mongodb://user:hunter2@db', PORT: 'abc', SUPABASE_URL: 'not a url' });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).toThrow(/PORT/);
    expect(run).toThrow(/SUPABASE_URL/);
    expect(run).not.toThrow(/hunter2/);
  });

  it('requires an explicit CORS allowlist and a Supabase project in production', () => {
    expect(() => loadEnv({ ...base, NODE_ENV: 'production' })).toThrow(/CORS_ORIGINS/);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example' })).toThrow(/SUPABASE_URL/);
    expect(
      loadEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://app.example', SUPABASE_URL: 'https://abcd.supabase.co' }).CORS_ORIGINS,
    ).toEqual(['https://app.example']);
  });
});
