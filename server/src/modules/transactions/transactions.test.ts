import { describe, expect, it, beforeAll } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';

const app = testApp();
const alice = asUser(app, 'tx-alice');
const mallory = asUser(app, 'tx-mallory');

let food = '';
let salary = '';
let transport = '';
let malloryFood = '';

const base = (over: Record<string, unknown> = {}) => ({ type: 'expense', amountMinor: 45000, date: '2026-11-10', description: 'Lunch', categoryId: food, paymentMethod: 'upi', ...over });

beforeAll(async () => {
  const cats = (await alice.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
  food = cats.find((c) => c.slug === 'food-dining')!.id;
  salary = cats.find((c) => c.slug === 'salary')!.id;
  transport = cats.find((c) => c.slug === 'transport')!.id;
  malloryFood = ((await mallory.get('/api/v1/categories')).body.items as { id: string; slug: string }[]).find((c) => c.slug === 'food-dining')!.id;
});

describe('transaction CRUD', () => {
  it('creates, reads, updates and deletes', async () => {
    const created = await alice.post('/api/v1/transactions').send(base({ merchantName: 'Cafe', notes: 'with team', tags: ['work'] }));
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ type: 'expense', amountMinor: 45000, date: '2026-11-10', description: 'Lunch', merchantName: 'Cafe', source: { adapter: 'manual' }, isDemo: false });

    const id = created.body.id;
    expect((await alice.get(`/api/v1/transactions/${id}`)).body.description).toBe('Lunch');

    const upd = await alice.patch(`/api/v1/transactions/${id}`).send({ amountMinor: 50000, description: 'Team lunch', date: '2026-11-11' });
    expect(upd.status).toBe(200);
    expect(upd.body).toMatchObject({ amountMinor: 50000, description: 'Team lunch', date: '2026-11-11' });

    expect((await alice.delete(`/api/v1/transactions/${id}`)).status).toBe(204);
    expect((await alice.get(`/api/v1/transactions/${id}`)).status).toBe(404);
    expect((await alice.delete(`/api/v1/transactions/${id}`)).status).toBe(404);
  });

  it('validates input', async () => {
    const bad: Record<string, unknown>[] = [
      base({ amountMinor: 0 }), base({ amountMinor: -5 }), base({ amountMinor: 10.5 }), base({ amountMinor: '100' }),
      base({ date: '2026-02-30' }), base({ date: '10/11/2026' }), base({ description: '   ' }),
      base({ type: 'transfer' }), base({ paymentMethod: 'bitcoin' }), base({ categoryId: 'nope' }),
    ];
    for (const payload of bad) {
      const res = await alice.post('/api/v1/transactions').send(payload);
      expect(res.status, JSON.stringify(payload)).toBe(422);
    }
  });

  it('requires the category kind to match the transaction type', async () => {
    const res = await alice.post('/api/v1/transactions').send(base({ categoryId: salary }));
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body.error.details)).toContain('categoryId');
  });

  it('ignores attempts to set server-controlled fields', async () => {
    const res = await alice.post('/api/v1/transactions').send(base({ userId: '0b6f7d52-3c0e-4f43-9d1b-6a5f3e2c1b90', isDemo: true, source: { adapter: 'csv' }, fingerprint: 'x' }));
    expect(res.status).toBe(201);
    expect(res.body.isDemo).toBe(false);
    expect(res.body.source.adapter).toBe('manual');
  });

  it('re-validates category kind when only the type changes', async () => {
    const t = (await alice.post('/api/v1/transactions').send(base())).body;
    expect((await alice.patch(`/api/v1/transactions/${t.id}`).send({ type: 'income' })).status).toBe(422);
    expect((await alice.patch(`/api/v1/transactions/${t.id}`).send({})).status).toBe(422);
  });
});

describe('listing, search and filters', () => {
  const user = asUser(app, 'tx-lister');
  beforeAll(async () => {
    const cats = (await user.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const id = (s: string) => cats.find((c) => c.slug === s)!.id;
    const rows = [
      { type: 'expense', amountMinor: 20000, date: '2026-10-05', description: 'Swiggy dinner', categoryId: id('food-dining'), paymentMethod: 'upi', merchantName: 'Swiggy' },
      { type: 'expense', amountMinor: 80000, date: '2026-10-20', description: 'Uber to airport', categoryId: id('transport'), paymentMethod: 'card' },
      { type: 'expense', amountMinor: 15000, date: '2026-11-02', description: 'Coffee (100% organic)', categoryId: id('food-dining'), paymentMethod: 'cash' },
      { type: 'income', amountMinor: 8500000, date: '2026-11-01', description: 'Salary', categoryId: id('salary'), paymentMethod: 'bank_transfer' },
    ];
    for (const r of rows) expect((await user.post('/api/v1/transactions').send(r)).status).toBe(201);
  });

  it('sorts newest first and paginates', async () => {
    const all = await user.get('/api/v1/transactions?limit=2&page=1');
    expect(all.body.total).toBe(4);
    expect(all.body.items.map((t: { date: string }) => t.date)).toEqual(['2026-11-02', '2026-11-01']);
    const p2 = await user.get('/api/v1/transactions?limit=2&page=2');
    expect(p2.body.items.map((t: { date: string }) => t.date)).toEqual(['2026-10-20', '2026-10-05']);
  });

  it('filters by date range, type, category and payment method', async () => {
    expect((await user.get('/api/v1/transactions?from=2026-11-01&to=2026-11-30')).body.total).toBe(2);
    expect((await user.get('/api/v1/transactions?type=income')).body.total).toBe(1);
    expect((await user.get('/api/v1/transactions?paymentMethod=card')).body.total).toBe(1);
    const cats = (await user.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const food = cats.find((c) => c.slug === 'food-dining')!.id;
    const byCat = (await user.get(`/api/v1/transactions?categoryId=${food}`)).body;
    expect(byCat.total).toBe(2);
    expect(byCat.totals).toEqual({ incomeMinor: 0, expenseMinor: 35000 }); // aggregation must honour the category filter too
  });

  it('searches description and merchant, case-insensitively, treating input literally', async () => {
    expect((await user.get('/api/v1/transactions?q=swiggy')).body.total).toBe(1);
    expect((await user.get('/api/v1/transactions?q=UBER')).body.total).toBe(1);
    expect((await user.get('/api/v1/transactions?q=' + encodeURIComponent('100% organic'))).body.total).toBe(1);
    expect((await user.get('/api/v1/transactions?q=' + encodeURIComponent('.*'))).body.total).toBe(0); // regex chars are escaped
  });

  it('returns totals for the filtered set', async () => {
    const r = await user.get('/api/v1/transactions?from=2026-10-01&to=2026-10-31');
    expect(r.body.totals).toEqual({ incomeMinor: 0, expenseMinor: 100000 });
  });

  it('rejects bad query parameters', async () => {
    for (const q of ['limit=1000', 'page=0', 'from=yesterday', 'type=x', 'sort=hack', 'categoryId=1']) {
      expect((await user.get(`/api/v1/transactions?${q}`)).status, q).toBe(422);
    }
  });
});

describe('data isolation between users', () => {
  it('never lets one user read, edit, delete or list another user’s transactions', async () => {
    const mine = (await alice.post('/api/v1/transactions').send(base({ description: 'alice-secret' }))).body;

    expect((await mallory.get(`/api/v1/transactions/${mine.id}`)).status).toBe(404);
    expect((await mallory.patch(`/api/v1/transactions/${mine.id}`).send({ description: 'pwned' })).status).toBe(404);
    expect((await mallory.delete(`/api/v1/transactions/${mine.id}`)).status).toBe(404);

    const list = await mallory.get('/api/v1/transactions?q=alice-secret');
    expect(list.body.total).toBe(0);
    expect(JSON.stringify((await mallory.get('/api/v1/transactions?limit=100')).body)).not.toContain('alice-secret');

    expect((await alice.get(`/api/v1/transactions/${mine.id}`)).body.description).toBe('alice-secret');
  });

  it('refuses another user’s category id', async () => {
    const res = await alice.post('/api/v1/transactions').send(base({ categoryId: malloryFood }));
    expect(res.status).toBe(422);
    expect((await mallory.patch(`/api/v1/categories/${food}`).send({ name: 'hijack' })).status).toBe(404);
  });

  it('is not vulnerable to NoSQL operator injection through query strings', async () => {
    for (const q of ['categoryId[$ne]=x', 'type[$ne]=expense', 'q[$regex]=.*', 'userId[$ne]=1', 'from[$gt]=0']) {
      const res = await alice.get(`/api/v1/transactions?${q}`);
      expect([200, 422], q).toContain(res.status);
      if (res.status === 200) expect(JSON.stringify(res.body)).not.toContain('mallory');
    }
    // The simple query parser keeps "q[$ne]" as a plain unknown key, which validation strips — no operator reaches Mongo.
    const res = await alice.get('/api/v1/transactions?q[$ne]=zzz');
    expect(res.status).toBe(200);
    const filtered = await alice.get('/api/v1/transactions?q=zzz-not-present');
    expect(filtered.body.total).toBe(0);
  });

  it('rejects malformed ids with a clean 422/404', async () => {
    expect((await alice.get('/api/v1/transactions/not-an-id')).status).toBe(422);
    expect((await alice.get('/api/v1/transactions/0b6f7d52-3c0e-4f43-9d1b-6a5f3e2c1b90')).status).toBe(404);
  });
});

describe('categories', () => {
  const user = asUser(app, 'cat-user');
  it('creates custom categories, rejects duplicates, archives when in use', async () => {
    const c = await user.post('/api/v1/categories').send({ name: 'Pets', kind: 'expense', icon: 'PawPrint', color: '#112233', keywords: ['vet'] });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ slug: 'pets', isDefault: false, keywords: ['vet'] });
    expect((await user.post('/api/v1/categories').send({ name: 'pets', kind: 'expense' })).status).toBe(409);
    expect((await user.post('/api/v1/categories').send({ name: 'X', kind: 'expense', color: 'red' })).status).toBe(422);

    await user.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 1000, date: '2026-11-01', description: 'Vet', categoryId: c.body.id });
    expect((await user.delete(`/api/v1/categories/${c.body.id}`)).status).toBe(204);
    const slugs = (await user.get('/api/v1/categories')).body.items.map((x: { slug: string }) => x.slug);
    expect(slugs).not.toContain('pets');
    expect((await user.get('/api/v1/transactions?q=Vet')).body.total).toBe(1); // history intact
  });

  it('protects the fallback "Other" categories', async () => {
    const cats = (await user.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const other = cats.find((c) => c.slug === 'other-expense')!;
    expect((await user.delete(`/api/v1/categories/${other.id}`)).status).toBe(400);
  });
});
