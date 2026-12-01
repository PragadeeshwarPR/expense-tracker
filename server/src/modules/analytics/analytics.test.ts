import { beforeAll, describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { bucketRange, bucketStart, nextBucket } from './service';

const app = testApp();
const u = asUser(app, 'an-user');
const other = asUser(app, 'an-other');
let ids: Record<string, string> = {};

const tx = (type: string, rupees: number, date: string, slug: string) =>
  u.post('/api/v1/transactions').send({ type, amountMinor: rupees * 100, date, description: slug, categoryId: ids[slug] });

beforeAll(async () => {
  const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
  ids = Object.fromEntries(cats.map((c) => [c.slug, c.id]));
  // 2026-11-02 is a Monday.
  await tx('income', 50000, '2026-10-01', 'salary');
  await tx('expense', 1000, '2026-10-15', 'food-dining');
  await tx('income', 60000, '2026-11-01', 'salary');
  await tx('expense', 500, '2026-11-02', 'food-dining');
  await tx('expense', 300, '2026-11-04', 'transport');
  await tx('expense', 200, '2026-11-09', 'food-dining');
});

describe('bucket helpers', () => {
  it('starts weeks on Monday and handles month/year edges', () => {
    expect(bucketStart('2026-11-08', 'week')).toBe('2026-11-02'); // Sunday → previous Monday
    expect(bucketStart('2026-11-02', 'week')).toBe('2026-11-02');
    expect(bucketStart('2026-11-18', 'month')).toBe('2026-11-01');
    expect(bucketStart('2026-11-18', 'year')).toBe('2026-01-01');
    expect(nextBucket('2026-12-01', 'month')).toBe('2027-01-01');
    expect(nextBucket('2026-01-01', 'year')).toBe('2027-01-01');
    expect(bucketRange('2026-10-15', '2026-12-10', 'month')).toEqual(['2026-10-01', '2026-11-01', '2026-12-01']);
  });
  it('refuses absurdly large ranges', () => {
    expect(() => bucketRange('2000-01-01', '2026-01-01', 'day')).toThrow(/too large/i);
  });
});

describe('GET /analytics/series', () => {
  it('groups by day and fills empty days with zeros', async () => {
    const r = await u.get('/api/v1/analytics/series?from=2026-11-01&to=2026-11-05&granularity=day');
    expect(r.body.points).toHaveLength(5);
    expect(r.body.points[0]).toEqual({ bucket: '2026-11-01', incomeMinor: 6000000, expenseMinor: 0 });
    expect(r.body.points[1]).toMatchObject({ bucket: '2026-11-02', expenseMinor: 50000 });
    expect(r.body.points[2]).toMatchObject({ bucket: '2026-11-03', expenseMinor: 0 });
  });

  it('groups by ISO week (Mon–Sun)', async () => {
    const r = await u.get('/api/v1/analytics/series?from=2026-11-02&to=2026-11-15&granularity=week');
    expect(r.body.points).toEqual([
      { bucket: '2026-11-02', incomeMinor: 0, expenseMinor: 80000 },
      { bucket: '2026-11-09', incomeMinor: 0, expenseMinor: 20000 },
    ]);
  });

  it('groups by month and year', async () => {
    const m = await u.get('/api/v1/analytics/series?from=2026-10-01&to=2026-11-30&granularity=month');
    expect(m.body.points).toEqual([
      { bucket: '2026-10-01', incomeMinor: 5000000, expenseMinor: 100000 },
      { bucket: '2026-11-01', incomeMinor: 6000000, expenseMinor: 100000 },
    ]);
    const y = await u.get('/api/v1/analytics/series?from=2026-01-01&to=2026-12-31&granularity=year');
    expect(y.body.points).toEqual([{ bucket: '2026-01-01', incomeMinor: 11000000, expenseMinor: 200000 }]);
  });

  it('validates the range and is private to the user', async () => {
    expect((await u.get('/api/v1/analytics/series?from=2026-11-05&to=2026-11-01')).status).toBe(400);
    expect((await u.get('/api/v1/analytics/series?from=2026-11-05')).status).toBe(422);
    const mine = await other.get('/api/v1/analytics/series?from=2026-10-01&to=2026-11-30&granularity=month');
    expect(mine.body.points.every((p: { incomeMinor: number; expenseMinor: number }) => p.incomeMinor === 0 && p.expenseMinor === 0)).toBe(true);
  });
});

describe('GET /analytics/categories', () => {
  it('compares each category with the previous equal-length period', async () => {
    const r = await u.get('/api/v1/analytics/categories?from=2026-11-01&to=2026-11-30');
    const byId = (slug: string) => r.body.items.find((i: { categoryId: string }) => i.categoryId === ids[slug]);
    expect(byId('food-dining')).toMatchObject({ totalMinor: 70000, count: 2, previousMinor: 100000 });
    expect(byId('transport')).toMatchObject({ totalMinor: 30000, previousMinor: 0 });
    expect(r.body.items[0].categoryId).toBe(ids['food-dining']); // biggest first
  });
});

describe('GET /analytics/savings-trend', () => {
  it('returns net savings, rate and running total per month', async () => {
    const r = await u.get('/api/v1/analytics/savings-trend?month=2026-11&months=2');
    expect(r.body.points).toEqual([
      { month: '2026-10', incomeMinor: 5000000, expenseMinor: 100000, savedMinor: 4900000, savingsRatePct: 98, cumulativeMinor: 4900000 },
      { month: '2026-11', incomeMinor: 6000000, expenseMinor: 100000, savedMinor: 5900000, savingsRatePct: 98.3, cumulativeMinor: 10800000 },
    ]);
  });
});

describe('GET /dashboard', () => {
  it('summarises the month, balance, categories, recent items, budgets and goals', async () => {
    await u.post('/api/v1/budgets').send({ month: '2026-11', limitMinor: 200000 });
    const g = (await u.post('/api/v1/goals').send({ name: 'G', targetMinor: 1000000 })).body;
    await u.post(`/api/v1/goals/${g.id}/contributions`).send({ amountMinor: 200000, date: '2026-11-03' });

    const d = (await u.get('/api/v1/dashboard?month=2026-11')).body;
    expect(d.totals).toEqual({ incomeMinor: 6000000, expenseMinor: 100000, netMinor: 5900000 });
    // all-time: income 11,000,000 − expenses 200,000 − saved in goals 200,000
    expect(d.allTime).toMatchObject({ incomeMinor: 11000000, expenseMinor: 200000, savedInGoalsMinor: 200000, balanceMinor: 10600000 });
    expect(d.monthlySeries).toHaveLength(6);
    expect(d.categories[0]).toMatchObject({ categoryId: ids['food-dining'], totalMinor: 70000 });
    expect(d.recent[0].date).toBe('2026-11-09');
    expect(d.budgets[0]).toMatchObject({ spentMinor: 100000, state: 'ok' });
    expect(d.goals[0]).toMatchObject({ savedMinor: 200000, percentComplete: 20 });
    expect(d.transactionCount).toBe(6);
    expect(d.hasDemoData).toBe(false);
  });

  it('is empty (not an error) for a brand-new user', async () => {
    const d = (await asUser(app, 'an-brandnew').get('/api/v1/dashboard?month=2026-11')).body;
    expect(d).toMatchObject({ totals: { incomeMinor: 0, expenseMinor: 0 }, transactionCount: 0, recent: [], budgets: [], goals: [], categories: [] });
  });
});
