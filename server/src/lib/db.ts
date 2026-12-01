import mongoose from 'mongoose';
import type { Logger } from 'pino';

// Reject query filters on fields that aren't in the schema (defends against operator/field injection).
mongoose.set('strictQuery', true);
// NOTE: we deliberately do not enable `sanitizeFilter` — it rewrites our own $gte/$in operators.
// Injection is prevented instead by zod-validating every input (strings/enums only), the 'simple'
// query parser (no ?a[$ne]=b objects), and never passing raw req.body/query into a filter.

export async function connectDatabase(uri: string, logger: Logger): Promise<typeof mongoose> {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: true });
  logger.info({ db: mongoose.connection.name }, 'MongoDB connected');
  return mongoose;
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
