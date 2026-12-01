import { bootstrap } from './bootstrap';
import { disconnectDatabase, rawPool } from './lib/db';
import { migrate } from './lib/migrate';

async function main() {
  const { app, env, logger } = await bootstrap();

  if (env.AUTO_MIGRATE) {
    const applied = await migrate(rawPool());
    if (applied.length) logger.info({ applied }, 'Database migrations applied');
  }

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
