import { beforeAll, describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { stateOf } from './service';

const app = testApp();
const u = asUser(app, 'bud-user');
const other = asUser(app, 'bud-other');
let food = '';
let transport = '';
let otherFood = '';

const spend = (categoryId: string, rupees: number, date = '2026-11-10') =>
  u.post('/api/v1/transactions').send({ type: 'expense', amountMinor: rupees * 100, date, description: 'x', categoryId });

beforeAll(async () => {
  const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
  food = cats.find((c) => c.slug === 'food-dining')!.id;
  transport = cats.find((c) => c.slug === 'transport')!.id;
  otherFood = ((await other.get('/api/v1/categories')).body.items as { id: string; slug: string }[]).find((c) => c.slug === 'food-dining')!.id;
});

describe('stateOf', () => {
  it('classifies spending against limit and threshold', () => {
    expect(stateOf(7999, 10000, 80)).toBe('ok');
    expect(stateOf(8000, 10000, 80)).toBe('warning');
    expect(stateOf(10000, 10000, 80)).toBe('warning'); // exactly at limit is not yet exceeded
    expect(stateOf(10001, 10000, 80)).toBe('exceeded');
  });
});

describe('budgets', () => {
  it('tracks spend, remaining and state per category and overall', async () => {
    const overall = await u.post('/api/v1/budgets').send({ month: '2026-11', limitMinor: 1000000 });
    expect(overall.status).toBe(201);
    expect(overall.body).toMatchObject({ categoryId: null, spentMinor: 0, remainingMinor: 1000000, state: 'ok' });
    await u.post('/api/v1/budgets').send({ month: '2026-11', categoryId: food, limitMinor: 100000, alertThresholdPct: 50 });

    await spend(food, 600);
    await spend(transport, 2000);
    await spend(food, 100, '2026-10-30'); // other month — must not count

    const res = await u.get('/api/v1/budgets?month=2026-11');
    const items = res.body.items as { categoryId: string | null; spentMinor: number; remainingMinor: number; state: string; percentUsed: number }[];
    expect(items[0]!.categoryId).toBeNull(); // overall first
    expect(items[0]).toMatchObject({ spentMinor: 260000, remainingMinor: 740000, state: 'ok' });
    const f = items.find((i) => i.categoryId === food)!;
    expect(f).toMatchObject({ spentMinor: 60000, remainingMinor: 40000, state: 'warning', percentUsed: 60 });

    await spend(food, 500);
    const after = (await u.get('/api/v1/budgets?month=2026-11')).body.items.find((i: { categoryId: string }) => i.categoryId === food);
    expect(after).toMatchObject({ spentMinor: 110000, remainingMinor: -10000, state: 'exceeded' });
  });

  it('rejects duplicates, bad input and income categories', async () => {
    expect((await u.post('/api/v1/budgets').send({ month: '2026-11', categoryId: food, limitMinor: 5 })).status).toBe(409);
    expect((await u.post('/api/v1/budgets').send({ month: '2026-13', limitMinor: 5 })).status).toBe(422);
    expect((await u.post('/api/v1/budgets').send({ month: '2026-11', limitMinor: 0 })).status).toBe(422);
    const salary = ((await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[]).find((c) => c.slug === 'salary')!.id;
    expect((await u.post('/api/v1/budgets').send({ month: '2026-12', categoryId: salary, limitMinor: 100 })).status).toBe(422);
  });

  it('updates, deletes and keeps users apart', async () => {
    const b = (await u.post('/api/v1/budgets').send({ month: '2027-01', categoryId: transport, limitMinor: 50000 })).body;
    expect((await other.patch(`/api/v1/budgets/${b.id}`).send({ limitMinor: 1 })).status).toBe(404);
    expect((await other.delete(`/api/v1/budgets/${b.id}`)).status).toBe(404);
    expect((await other.post('/api/v1/budgets').send({ month: '2027-01', categoryId: food, limitMinor: 100 })).status).toBe(422); // u's category
    expect((await other.post('/api/v1/budgets').send({ month: '2027-01', categoryId: otherFood, limitMinor: 100 })).status).toBe(201);

    const upd = await u.patch(`/api/v1/budgets/${b.id}`).send({ limitMinor: 75000 });
    expect(upd.body.limitMinor).toBe(75000);
    expect((await u.delete(`/api/v1/budgets/${b.id}`)).status).toBe(204);
    expect((await u.get('/api/v1/budgets?month=2027-01')).body.items).toHaveLength(0);
  });

  it('copies budgets between months without overwriting', async () => {
    const r1 = await u.post('/api/v1/budgets/copy').send({ fromMonth: '2026-11', toMonth: '2026-12' });
    expect(r1.body).toEqual({ created: 2, skipped: 0 });
    const r2 = await u.post('/api/v1/budgets/copy').send({ fromMonth: '2026-11', toMonth: '2026-12' });
    expect(r2.body).toEqual({ created: 0, skipped: 2 });
    expect((await u.post('/api/v1/budgets/copy').send({ fromMonth: '2026-11', toMonth: '2026-11' })).status).toBe(400);
  });
});

describe('budget alerts', () => {
  it('raises one threshold and one exceeded notification, not one per expense', async () => {
    const n = asUser(app, 'bud-alert');
    const cats = (await n.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const shop = cats.find((c) => c.slug === 'shopping')!.id;
    await n.post('/api/v1/budgets').send({ month: '2026-09', categoryId: shop, limitMinor: 100000 });
    const add = (r: number) => n.post('/api/v1/transactions').send({ type: 'expense', amountMinor: r * 100, date: '2026-09-05', description: 's', categoryId: shop });

    await add(500);
    expect((await n.get('/api/v1/notifications')).body.items).toHaveLength(0);
    await add(400); // 90% → threshold
    await add(10); // still threshold: no duplicate
    let list = (await n.get('/api/v1/notifications')).body;
    expect(list.items.map((x: { type: string }) => x.type)).toEqual(['budget_threshold']);
    await add(200); // exceeded
    await add(200);
    list = (await n.get('/api/v1/notifications')).body;
    expect(list.items.map((x: { type: string }) => x.type).sort()).toEqual(['budget_exceeded', 'budget_threshold']);
    expect(list.unread).toBe(2);
    expect(list.items.find((x: { type: string }) => x.type === 'budget_exceeded').title).toContain('Shopping');
  });

  it('respects the user’s notification preferences', async () => {
    const n = asUser(app, 'bud-quiet');
    await n.patch('/api/v1/me').send({ preferences: { notifications: { budgetAlerts: false } } });
    const shop = ((await n.get('/api/v1/categories')).body.items as { id: string; slug: string }[]).find((c) => c.slug === 'shopping')!.id;
    await n.post('/api/v1/budgets').send({ month: '2026-09', categoryId: shop, limitMinor: 1000 });
    await n.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 5000, date: '2026-09-02', description: 's', categoryId: shop });
    expect((await n.get('/api/v1/notifications')).body.items).toHaveLength(0);
  });

  it('marks notifications read, only for the owner', async () => {
    const n = asUser(app, 'bud-alert');
    const first = (await n.get('/api/v1/notifications')).body.items[0];
    expect((await other.patch(`/api/v1/notifications/${first.id}`).send({})).status).toBe(404);
    expect((await n.patch(`/api/v1/notifications/${first.id}`).send({})).body.readAt).toBeTruthy();
    expect((await n.get('/api/v1/notifications')).body.unread).toBe(1);
    expect((await n.post('/api/v1/notifications/read-all').send({})).status).toBe(204);
    expect((await n.get('/api/v1/notifications?unread=true')).body.items).toHaveLength(0);
  });
});
