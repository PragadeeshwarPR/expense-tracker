import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type pg from 'pg';

/** Finds `supabase/migrations` by walking up from this file (works from src/, dist/ and Docker). */
export function findMigrationsDir(start: string = import.meta.dirname): string {
  for (let dir = start; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'supabase', 'migrations');
    if (existsSync(candidate)) return candidate;
    if (path.dirname(dir) === dir) throw new Error('Could not find supabase/migrations');
  }
}

export type Migration = { version: string; name: string; sql: string };

export function loadMigrations(dir: string = findMigrationsDir()): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: f.slice(0, 14), name: f.slice(15, -4), sql: readFileSync(path.join(dir, f), 'utf8') }));
}

const LOCK_KEY = 727_274_001; // arbitrary, shared by every instance so concurrent deploys don't race

/**
 * Applies pending migrations in order, each in its own transaction.
 * Progress is recorded in `supabase_migrations.schema_migrations` — the same table the Supabase CLI uses —
 * so `supabase db push` and this runner can be mixed safely.
 */
export async function migrate(pool: pg.Pool, migrations: Migration[] = loadMigrations()): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`
      create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (
        version text not null primary key,
        statements text[],
        name text
      );`);
    const done = new Set((await client.query<{ version: string }>('select version from supabase_migrations.schema_migrations')).rows.map((r) => r.version));
    for (const m of migrations) {
      if (done.has(m.version)) continue;
      try {
        await client.query('begin');
        await client.query(m.sql);
        await client.query('insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)', [m.version, m.name, [m.sql]]);
        await client.query('commit');
        applied.push(`${m.version}_${m.name}`);
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw new Error(`Migration ${m.version}_${m.name} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return applied;
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
}
