import pg from 'pg';
import type { Logger } from 'pino';

// bigint (int8) / numeric come back as strings by default. Money is integer paise < 1e13, which is far
// inside Number's safe range, so parse to numbers. DATE stays a plain 'YYYY-MM-DD' string (no timezone games).
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(1082, (v) => v);

export type Row = Record<string, unknown>;

/** Anything that can run a query: the pool or a transaction-bound client. */
export interface Db {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(text: string, params?: unknown[]): Promise<T | null>;
}

let pool: pg.Pool | null = null;

function wrap(executor: Pick<pg.Pool, 'query'>): Db {
  return {
    async query<T>(text: string, params?: unknown[]) {
      return (await executor.query(text, params as unknown[] | undefined)).rows as T[];
    },
    async one<T>(text: string, params?: unknown[]) {
      return ((await executor.query(text, params as unknown[] | undefined)).rows[0] as T | undefined) ?? null;
    },
  };
}

function getPool(): pg.Pool {
  if (!pool) throw new Error('Database is not initialised');
  return pool;
}

/** Default executor used by services. */
export const db: Db = {
  query: (text, params) => wrap(getPool()).query(text, params),
  one: (text, params) => wrap(getPool()).one(text, params),
};

/** Runs `fn` in a single transaction. Rolls back on any error. */
export async function withTx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    const result = await fn(wrap(client));
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export type PoolOptions = { max?: number; sslCa?: string | undefined };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'host.docker.internal']);

/**
 * Supabase requires TLS. Local databases don't. When the Supabase CA certificate is supplied
 * (DATABASE_SSL_CA) the server certificate is fully verified; otherwise the connection is encrypted but
 * the certificate is not verified (documented trade-off — set DATABASE_SSL_CA for strict verification).
 */
export function buildPoolConfig(connectionString: string, opts: PoolOptions = {}): pg.PoolConfig {
  const url = new URL(connectionString);
  const mode = url.searchParams.get('sslmode');
  url.searchParams.delete('sslmode'); // pg would otherwise override the ssl option below
  const local = LOCAL_HOSTS.has(url.hostname);
  const ssl = mode === 'disable' || (local && mode !== 'require') ? false : opts.sslCa ? { ca: opts.sslCa, rejectUnauthorized: true } : { rejectUnauthorized: false };
  return {
    connectionString: url.toString(),
    ssl,
    max: opts.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 20_000,
    application_name: 'expense-tracker-api',
  };
}

export async function connectDatabase(connectionString: string, logger: Logger, opts: PoolOptions = {}): Promise<void> {
  if (pool) await pool.end();
  pool = new pg.Pool(buildPoolConfig(connectionString, opts));
  pool.on('error', (err) => logger.error({ err }, 'Idle database client error'));
  await pool.query('select 1');
  logger.info('PostgreSQL connected');
}

export async function isDatabaseReady(): Promise<boolean> {
  if (!pool) return false;
  try {
    await Promise.race([pool.query('select 1'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000))]);
    return true;
  } catch {
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  const p = pool;
  pool = null;
  await p?.end();
}

/** Exposed for the migration runner and tests. */
export const rawPool = getPool;

export const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/** Inserts rows in chunks so one statement never approaches Postgres' 65,535 bind-parameter limit. */
export async function insertRows(tx: Db, table: string, columns: string[], rows: unknown[][], chunk = 400): Promise<void> {
  for (let i = 0; i < rows.length; i += chunk) {
    const params: unknown[] = [];
    const tuples = rows.slice(i, i + chunk).map((r) => {
      const start = params.length;
      params.push(...r);
      return `(${columns.map((_, j) => `$${start + j + 1}`).join(',')})`;
    });
    await tx.query(`insert into ${table} (${columns.join(',')}) values ${tuples.join(',')}`, params);
  }
}
