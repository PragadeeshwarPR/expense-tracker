import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';

const app = testApp();
const u = asUser(app, 'goal-user');
const other = asUser(app, 'goal-other');

describe('savings goals', () => {
  it('creates a goal and tracks contributions and completion', async () => {
    const g = await u.post('/api/v1/goals').send({ name: 'Laptop', targetMinor: 100000, targetDate: '2027-03-01' });
    expect(g.status).toBe(201);
    expect(g.body).toMatchObject({ name: 'Laptop', savedMinor: 0, percentComplete: 0, status: 'active', targetDate: '2027-03-01' });

    const c1 = await u.post(`/api/v1/goals/${g.body.id}/contributions`).send({ amountMinor: 30000, date: '2026-11-01', note: 'first' });
    expect(c1.status).toBe(201);
    expect(c1.body).toMatchObject({ savedMinor: 30000, percentComplete: 30 });
    expect(c1.body.contributions[0]).toMatchObject({ amountMinor: 30000, note: 'first' });

    const c2 = await u.post(`/api/v1/goals/${g.body.id}/contributions`).send({ amountMinor: 70000, date: '2026-11-15' });
    expect(c2.body).toMatchObject({ savedMinor: 100000, percentComplete: 100, status: 'completed' });

    // Removing a contribution reopens the goal and fixes the total.
    const removed = await u.delete(`/api/v1/goals/${g.body.id}/contributions/${c2.body.contributions[0].id}`);
    expect(removed.body).toMatchObject({ savedMinor: 30000, status: 'active', percentComplete: 30 });
    expect((await u.delete(`/api/v1/goals/${g.body.id}/contributions/${c2.body.contributions[0].id}`)).status).toBe(404);
  });

  it('keeps the running total correct under concurrent contributions', async () => {
    const g = (await u.post('/api/v1/goals').send({ name: 'Trip', targetMinor: 10_000_000 })).body;
    await Promise.all(Array.from({ length: 10 }, () => u.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 1000, date: '2026-11-02' })));
    const list = (await u.get('/api/v1/goals')).body.items.find((x: { id: string }) => x.id === g.id);
    expect(list.savedMinor).toBe(10_000);
    expect(list.contributions).toHaveLength(10);
  });

  it('sends milestone notifications once each', async () => {
    const n = asUser(app, 'goal-notify');
    const g = (await n.post('/api/v1/goals').send({ name: 'Bike', targetMinor: 100000 })).body;
    await n.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 60000, date: '2026-11-01' }); // crosses 25 & 50
    await n.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 1000, date: '2026-11-02' }); // none
    await n.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 39000, date: '2026-11-03' }); // 75 & 100
    const titles = (await n.get('/api/v1/notifications')).body.items.map((x: { title: string }) => x.title);
    expect(titles).toHaveLength(4);
    expect(titles.some((t: string) => t.includes('Goal reached'))).toBe(true);
  });

  it('validates input', async () => {
    expect((await u.post('/api/v1/goals').send({ name: '', targetMinor: 100 })).status).toBe(422);
    expect((await u.post('/api/v1/goals').send({ name: 'x', targetMinor: -1 })).status).toBe(422);
    const g = (await u.post('/api/v1/goals').send({ name: 'v', targetMinor: 100 })).body;
    expect((await u.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 0, date: '2026-11-01' })).status).toBe(422);
    expect((await u.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 5, date: 'soon' })).status).toBe(422);
  });

  it('edits, archives and deletes; other users get 404', async () => {
    const g = (await u.post('/api/v1/goals').send({ name: 'Old', targetMinor: 5000 })).body;
    expect((await other.patch(`/api/v1/goals/${g.id}`).send({ name: 'x' })).status).toBe(404);
    expect((await other.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 1, date: '2026-11-01' })).status).toBe(404);
    expect((await other.delete(`/api/v1/goals/${g.id}`)).status).toBe(404);
    expect((await u.patch(`/api/v1/goals/${g.id}`).send({ name: 'Renamed', targetMinor: 9000 })).body).toMatchObject({ name: 'Renamed', targetMinor: 9000 });
    await u.patch(`/api/v1/goals/${g.id}`).send({ status: 'archived' });
    expect((await u.get('/api/v1/goals')).body.items.some((x: { id: string }) => x.id === g.id)).toBe(false);
    expect((await u.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 1, date: '2026-11-01' })).status).toBe(400);
    expect((await u.delete(`/api/v1/goals/${g.id}`)).status).toBe(204);
  });
});
