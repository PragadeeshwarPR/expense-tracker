import type { Express } from 'express';
import type { Logger } from 'pino';

import { createApp } from './app';
import { type Env, loadEnv } from './config/env';
import { createSupabaseVerifier, createUnconfiguredVerifier } from './lib/auth/tokenVerifier';
import { connectDatabase } from './lib/db';
import { createLogger } from './lib/logger';
import { createGeminiEngine } from './modules/assistant/engine';

/** Reads configuration, connects to Postgres and builds the Express app. Shared by the long-running server and the Vercel function. */
export async function bootstrap(): Promise<{ app: Express; env: Env; logger: Logger }> {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const verifier = env.SUPABASE_URL ? createSupabaseVerifier({ url: env.SUPABASE_URL, jwtSecret: env.SUPABASE_JWT_SECRET }) : createUnconfiguredVerifier();
  if (!env.SUPABASE_URL) logger.warn('SUPABASE_URL is not set — all authenticated endpoints will respond 503');
  const chatEngine = env.GEMINI_API_KEY ? createGeminiEngine({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }) : undefined;
  if (!chatEngine) logger.warn('GEMINI_API_KEY is not set — the AI assistant is disabled');

  await connectDatabase(env.DATABASE_URL, logger, { max: env.DATABASE_POOL_MAX, sslCa: env.DATABASE_SSL_CA });
  return { app: createApp({ env, logger, verifier, chatEngine }), env, logger };
}
