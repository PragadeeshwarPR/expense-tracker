import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { db } from '../../lib/db';

const app = testApp();

const count = async (table: string, userId: string, column = 'user_id') => (await db.one<{ n: number }>(`select count(*)::int as n from ${table} where ${column} = $1`, [userId]))!.n;

describe('authentication', () => {
  it('rejects requests without a token', async () => {
    const res = await request(app).get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects malformed or invalid tokens without leaking why', async () => {
    for (const header of ['Bearer', 'Bearer garbage', 'Basic abc', 'bearer  ']) {
      const res = await request(app).get('/api/v1/me').set('Authorization', header);
      expect(res.status).toBe(401);
    }
    const res = await request(app).get('/api/v1/transactions').set('Authorization', 'Bearer garbage');
    expect(res.body.error.message).toMatch(/Invalid or expired|Authentication required/);
  });

  it('keeps health public', async () => {
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
  });

  it('creates the profile (id = verified user id) on first sign-in and seeds default categories exactly once', async () => {
    const u = asUser(app, 'alice');
    const [a, b] = await Promise.all([u.get('/api/v1/me'), u.get('/api/v1/me'), u.get('/api/v1/categories')]); // concurrent first requests
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.id).toBe(u.id);
    expect(a.body.email).toBe('alice@example.test');
    expect(a.body.preferences).toMatchObject({ theme: 'system', currency: 'INR' });
    expect(await count('profiles', u.id, 'id')).toBe(1);

    const cats = await u.get('/api/v1/categories');
    const slugs = cats.body.items.map((c: { slug: string }) => c.slug);
    expect(slugs).toContain('food-dining');
    expect(slugs).toContain('salary');
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(await count('categories', u.id)).toBe(cats.body.items.length);
  });
});

describe('profile', () => {
  it('updates name, theme, currency and notification preferences', async () => {
    const u = asUser(app, 'bob');
    const res = await u.patch('/api/v1/me').send({ displayName: '  Bob  ', preferences: { theme: 'dark', currency: 'USD', notifications: { weeklySummary: true } } });
    expect(res.status).toBe(200);
    expect(res.body.displayName).toBe('Bob');
    expect(res.body.preferences).toMatchObject({ theme: 'dark', currency: 'USD', notifications: { weeklySummary: true, budgetAlerts: true } });
  });

  it('validates input', async () => {
    const u = asUser(app, 'bob');
    expect((await u.patch('/api/v1/me').send({})).status).toBe(422);
    expect((await u.patch('/api/v1/me').send({ preferences: { theme: 'neon' } })).status).toBe(422);
    expect((await u.patch('/api/v1/me').send({ preferences: { currency: 'XXX' } })).status).toBe(422);
  });

  it('cannot change protected fields through the profile endpoint', async () => {
    const u = asUser(app, 'bob');
    await u.get('/api/v1/me');
    await u.patch('/api/v1/me').send({ displayName: 'x', id: '00000000-0000-4000-8000-000000000000', email: 'evil@x.test', hasDemoData: true });
    const after = await db.one<{ id: string; email: string; has_demo_data: boolean }>('select id, email, has_demo_data from profiles where id = $1', [u.id]);
    expect(after).toEqual({ id: u.id, email: 'bob@example.test', has_demo_data: false });
  });
});

describe('account deletion', () => {
  it('removes the profile and every row the user owns in every table — and nobody else’s', async () => {
    const carol = asUser(app, 'carol');
    const dave = asUser(app, 'dave');
    await carol.get('/api/v1/me');
    await dave.get('/api/v1/me');
    for (const [client, label] of [[carol, 'c'], [dave, 'd']] as const) {
      const cats = (await client.get('/api/v1/categories')).body.items;
      const food = cats.find((c: { slug: string }) => c.slug === 'food-dining');
      await client.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 10000, date: '2026-11-01', description: label, categoryId: food.id });
      await client.post('/api/v1/budgets').send({ month: '2026-11', categoryId: food.id, limitMinor: 5000 });
      const goal = (await client.post('/api/v1/goals').send({ name: label, targetMinor: 100000 })).body;
      await client.post(`/api/v1/goals/${goal.id}/contributions`).send({ amountMinor: 500, date: '2026-11-02' });
      const convo = (await client.post('/api/v1/assistant/conversations').send({})).body;
      await db.query("insert into assistant_messages (conversation_id, user_id, role, content) values ($1, $2, 'user', 'hi')", [convo.id, client.id]);
      await client.patch('/api/v1/me').send({ displayName: label });
    }
    await carol.post('/api/v1/me/demo-data').send({});

    const res = await carol.delete('/api/v1/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deleted: true, identityDeleted: false }); // no service-role key configured here

    const tables = ['categories', 'transactions', 'budgets', 'savings_goals', 'goal_contributions', 'notifications', 'assistant_conversations', 'assistant_messages', 'imports', 'import_rows'];
    for (const t of tables) expect(await count(t, carol.id), `${t} should be empty for the deleted user`).toBe(0);
    expect(await count('profiles', carol.id, 'id')).toBe(0);

    expect(await count('transactions', dave.id)).toBe(1);
    expect(await count('goal_contributions', dave.id)).toBe(1);
    expect(await count('assistant_messages', dave.id)).toBe(1);
    expect(await count('categories', dave.id)).toBeGreaterThan(10);
    expect(await count('profiles', dave.id, 'id')).toBe(1);
  });
});
