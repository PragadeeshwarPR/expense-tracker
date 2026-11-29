import { pino } from 'pino';

import { createApp } from '../src/app';
import { type Env, loadEnv } from '../src/config/env';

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

export function testApp(overrides: Record<string, string> = {}) {
  return createApp({ env: testEnv(overrides), logger: silentLogger });
}
