import { loadEnv } from './config/env';
import { connectDatabase, disconnectDatabase, rawPool } from './lib/db';
import { createLogger } from './lib/logger';
import { migrate } from './lib/migrate';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
await connectDatabase(env.DATABASE_URL, logger, { max: 2, sslCa: env.DATABASE_SSL_CA });
const applied = await migrate(rawPool());
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
await disconnectDatabase();
