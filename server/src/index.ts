import { createApp } from './app';
import { loadEnv } from './config/env';
import { createFirebaseVerifier, createUnconfiguredVerifier } from './lib/auth/tokenVerifier';
import { connectDatabase, disconnectDatabase } from './lib/db';
import { createLogger } from './lib/logger';
import { createGeminiEngine } from './modules/assistant/engine';

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  const verifier = env.FIREBASE_PROJECT_ID ? createFirebaseVerifier(env.FIREBASE_PROJECT_ID) : createUnconfiguredVerifier();
  if (!env.FIREBASE_PROJECT_ID) logger.warn('FIREBASE_PROJECT_ID is not set — all authenticated endpoints will respond 503');
  const chatEngine = env.GEMINI_API_KEY ? createGeminiEngine({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL }) : undefined;
  if (!chatEngine) logger.warn('GEMINI_API_KEY is not set — the AI assistant is disabled');

  await connectDatabase(env.MONGODB_URI, logger);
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
