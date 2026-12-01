import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../test/helpers';
import { buildPoolConfig, db, rawPool, withTx } from './db';
import { loadMigrations, migrate } from './migrate';

describe('migrations', () => {
  it('are named like Supabase CLI migrations and recorded in the same table', async () => {
    const files = loadMigrations();
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(f.version).toMatch(/^\d{14}$/);
    const rows = await db.query<{ version: string; name: string }>('select version, name from supabase_migrations.schema_migrations order by version');
    expect(rows.map((r) => r.version)).toEqual(files.map((f) => f.version));
  });

  it('are idempotent: a second run applies nothing, and concurrent runs cannot double-apply', async () => {
    expect(await migrate(rawPool())).toEqual([]);
    const results = await Promise.all([migrate(rawPool()), migrate(rawPool()), migrate(rawPool())]);
    expect(results.flat()).toEqual([]);
  });

  it('roll back completely when a migration fails', async () => {
    await expect(migrate(rawPool(), [{ version: '29990101000000', name: 'broken', sql: 'create table should_not_exist (id int); select 1/0;' }])).rejects.toThrow(/broken failed/);
    expect(await db.one("select to_regclass('public.should_not_exist') as t")).toEqual({ t: null });
    expect(await db.one("select 1 from supabase_migrations.schema_migrations where version = '29990101000000'")).toBeNull();
  });
});

describe('row level security (defence in depth)', () => {
  it('is enabled on every table in the public schema — add a table without it and this fails', async () => {
    const tables = await db.query<{ tablename: string; rowsecurity: boolean }>("select tablename, rowsecurity from pg_tables where schemaname = 'public'");
    expect(tables.length).toBeGreaterThanOrEqual(11);
    expect(tables.filter((t) => !t.rowsecurity).map((t) => t.tablename)).toEqual([]);
  });

  it('hides every row from a non-privileged role even if it was granted SELECT (like Supabase’s public anon/authenticated roles)', async () => {
    const u = asUser(testApp(), 'rls-user');
    const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    await u.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 100, date: '2026-11-01', description: 'secret', categoryId: cats[0]!.id });

    await db.query('drop role if exists rls_probe');
    await db.query('create role rls_probe nologin');
    await db.query('grant usage on schema public to rls_probe');
    await db.query('grant select, insert, update, delete on all tables in schema public to rls_probe');

    const seen = await withTx(async (tx) => {
      await tx.query('set local role rls_probe');
      const rows = await tx.query<{ n: number }>('select count(*)::int as n from transactions');
      const profiles = await tx.query<{ n: number }>('select count(*)::int as n from profiles');
      return { tx: rows[0]!.n, profiles: profiles[0]!.n };
    });
    expect(seen).toEqual({ tx: 0, profiles: 0 });

    // …and cannot write either.
    await expect(
      withTx(async (tx) => {
        await tx.query('set local role rls_probe');
        await tx.query("insert into profiles (id, email) values ('11111111-1111-4111-8111-111111111111', 'x@y.z')");
      }),
    ).rejects.toMatchObject({ code: '42501' });

    // The API's own (privileged) connection still sees the data.
    expect((await db.one<{ n: number }>('select count(*)::int as n from transactions where user_id = $1', [u.id]))!.n).toBe(1);
  });
});

describe('schema constraints (a second line of defence behind API validation)', () => {
  it('rejects bad money, bad enums and cross-user category use at the database level', async () => {
    const u = asUser(testApp(), 'constraint-user');
    const cats = (await u.get('/api/v1/categories')).body.items as { id: string }[];
    const insert = (over: Record<string, unknown>) =>
      db.query(
        `insert into transactions (user_id, type, amount_minor, date, description, category_id, payment_method)
         values ($1, $2, $3, '2026-11-01', 'x', $4, $5)`,
        [over.user ?? u.id, over.type ?? 'expense', over.amount ?? 100, over.category ?? cats[0]!.id, over.method ?? 'upi'],
      );
    await expect(insert({ amount: 0 })).rejects.toMatchObject({ code: '23514' });
    await expect(insert({ amount: -5 })).rejects.toMatchObject({ code: '23514' });
    await expect(insert({ amount: 10_000_000_000_001 })).rejects.toMatchObject({ code: '23514' });
    await expect(insert({ type: 'transfer' })).rejects.toMatchObject({ code: '23514' });
    await expect(insert({ method: 'bitcoin' })).rejects.toMatchObject({ code: '23514' });
    await expect(insert({ user: '22222222-2222-4222-8222-222222222222' })).rejects.toMatchObject({ code: '23503' }); // no such profile
    await expect(insert({ category: '33333333-3333-4333-8333-333333333333' })).rejects.toMatchObject({ code: '23503' });
    await expect(db.query("insert into budgets (user_id, month, limit_minor) values ($1, '2026-13', 100)", [u.id])).rejects.toMatchObject({ code: '23514' });
  });

  it('keeps one overall budget per month even though its category is NULL', async () => {
    const u = asUser(testApp(), 'budget-null-user');
    await u.get('/api/v1/me');
    await db.query("insert into budgets (user_id, month, limit_minor) values ($1, '2026-11', 100)", [u.id]);
    await expect(db.query("insert into budgets (user_id, month, limit_minor) values ($1, '2026-11', 200)", [u.id])).rejects.toMatchObject({ code: '23505' });
  });
});

describe('buildPoolConfig', () => {
  it('uses plain connections locally and TLS for remote hosts', () => {
    expect(buildPoolConfig('postgresql://u:p@127.0.0.1:5432/db').ssl).toBe(false);
    expect(buildPoolConfig('postgresql://u:p@localhost/db').ssl).toBe(false);
    expect(buildPoolConfig('postgresql://u:p@db.abcd.supabase.co:5432/postgres').ssl).toEqual({ rejectUnauthorized: false });
  });

  it('verifies the server certificate when a CA is supplied, and honours sslmode', () => {
    expect(buildPoolConfig('postgresql://u:p@db.abcd.supabase.co:5432/postgres', { sslCa: 'PEM' }).ssl).toEqual({ ca: 'PEM', rejectUnauthorized: true });
    expect(buildPoolConfig('postgresql://u:p@127.0.0.1/db?sslmode=require').ssl).toEqual({ rejectUnauthorized: false });
    expect(buildPoolConfig('postgresql://u:p@db.x.co/db?sslmode=disable').ssl).toBe(false);
    expect(buildPoolConfig('postgresql://u:p@db.x.co/db?sslmode=require').connectionString).not.toContain('sslmode');
  });
});
