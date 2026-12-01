import { createApp } from './app';
import { loadEnv } from './config/env';
import { createSupabaseVerifier, createUnconfiguredVerifier } from './lib/auth/tokenVerifier';
import { connectDatabase, disconnectDatabase, rawPool } from './lib/db';
import { createLogger } from './lib/logger';
import { migrate } from './lib/migrate';
import { createGeminiEngine } from './modules/assistant/engine';

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const verifier = env.SUPABASE_URL ? createSupabaseVerifier({ url: env.SUPABASE_URL, jwtSecret: env.SUPABASE_JWT_SECRET }) : createUnconfiguredVerifier();
  if (!env.SUPABASE_URL) logger.warn('SUPABASE_URL is not set — all authenticated endpoints will respond 503');
  const chatEngine = env.GEMINI_API_KEY ? createGeminiEngine({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }) : undefined;
  if (!chatEngine) logger.warn('GEMINI_API_KEY is not set — the AI assistant is disabled');

  await connectDatabase(env.DATABASE_URL, logger, { max: env.DATABASE_POOL_MAX, sslCa: env.DATABASE_SSL_CA });
  if (env.AUTO_MIGRATE) {
    const applied = await migrate(rawPool());
    if (applied.length) logger.info({ applied }, 'Database migrations applied');
  }

  const app = createApp({ env, logger, verifier, chatEngine });
  const server = app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'API listening'));

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  // Logger may not exist yet (e.g. invalid env) — print the message only, no secrets.
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
