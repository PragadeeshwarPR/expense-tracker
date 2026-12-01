import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { buildDemoDrafts } from './service';

const app = testApp();

describe('demo data', () => {
  it('generates varied, deterministic, well-formed drafts', () => {
    const a = buildDemoDrafts('2026-11-30');
    expect(buildDemoDrafts('2026-11-30')).toEqual(a);
    expect(a.length).toBeGreaterThan(100);
    expect(a.every((d) => d.rupees > 0 && d.day <= '2026-11-30')).toBe(true);
    expect(new Set(a.map((d) => d.slug)).size).toBeGreaterThan(8);
  });

  it('loads flagged demo data, refuses to double-load, and removes only demo rows', async () => {
    const u = asUser(app, 'demo-user');
    const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const mine = await u.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 12345, date: '2026-11-05', description: 'my real expense', categoryId: cats.find((c) => c.slug === 'food-dining')!.id });

    const seeded = await u.post('/api/v1/me/demo-data').send({});
    expect(seeded.status).toBe(201);
    expect(seeded.body.transactions).toBeGreaterThan(100);
    expect((await u.post('/api/v1/me/demo-data').send({})).status).toBe(409);
    expect((await u.get('/api/v1/me')).body.hasDemoData).toBe(true);

    const list = (await u.get('/api/v1/transactions?limit=100')).body.items as { isDemo: boolean }[];
    expect(list.some((t) => t.isDemo)).toBe(true);
    expect((await u.get('/api/v1/goals')).body.items.every((g: { isDemo: boolean }) => g.isDemo)).toBe(true);

    const removed = await u.delete('/api/v1/me/demo-data');
    expect(removed.body.transactions).toBe(seeded.body.transactions);
    expect((await u.get('/api/v1/me')).body.hasDemoData).toBe(false);
    const left = await u.get('/api/v1/transactions');
    expect(left.body.total).toBe(1);
    expect(left.body.items[0].id).toBe(mine.body.id);
  });

  it('editing a demo transaction turns it into real data', async () => {
    const u = asUser(app, 'demo-edit');
    await u.post('/api/v1/me/demo-data').send({});
    const t = (await u.get('/api/v1/transactions?limit=1')).body.items[0];
    expect(t.isDemo).toBe(true);
    const edited = await u.patch(`/api/v1/transactions/${t.id}`).send({ notes: 'keep this' });
    expect(edited.body.isDemo).toBe(false);
    await u.delete('/api/v1/me/demo-data');
    expect((await u.get(`/api/v1/transactions/${t.id}`)).status).toBe(200);
  });
});
