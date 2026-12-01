import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { pino } from 'pino';
import { afterAll, beforeAll } from 'vitest';

import { connectDatabase, disconnectDatabase, rawPool } from '../src/lib/db';
import { migrate } from '../src/lib/migrate';

/**
 * Integration tests run against a real PostgreSQL (local container or CI service). Each test file gets its
 * own throw-away database with the real migrations applied, dropped afterwards.
 */
const adminUrl = process.env.TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const dbName = `et_test_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
const testUrl = new URL(adminUrl);
testUrl.pathname = `/${dbName}`;
process.env.DATABASE_URL = testUrl.toString();

async function withAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

beforeAll(async () => {
  await withAdmin((c) => c.query(`create database "${dbName}"`));
  await connectDatabase(process.env.DATABASE_URL!, pino({ level: 'silent' }), { max: 5 });
  await migrate(rawPool());
});

afterAll(async () => {
  await disconnectDatabase();
  await withAdmin((c) => c.query(`drop database if exists "${dbName}" with (force)`));
});
