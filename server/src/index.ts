import { createApp } from './app';
import { loadEnv } from './config/env';
import { connectDatabase, disconnectDatabase } from './lib/db';
import { createLogger } from './lib/logger';

async function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  await connectDatabase(env.MONGODB_URI, logger);
  const app = createApp({ env, logger });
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
