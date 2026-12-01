import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { asUser, testApp } from '../../../test/helpers';
import { Category } from '../categories/model';
import { Transaction } from '../transactions/model';
import { User } from './model';

const app = testApp();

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

  it('creates the user on first sign-in and seeds default categories exactly once', async () => {
    const u = asUser(app, 'alice');
    const [a, b] = await Promise.all([u.get('/api/v1/me'), u.get('/api/v1/me')]); // concurrent first requests
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.body.email).toBe('alice@example.test');
    expect(a.body.preferences).toMatchObject({ theme: 'system', currency: 'INR' });
    expect(await User.countDocuments({ firebaseUid: 'alice' })).toBe(1);

    const cats = await u.get('/api/v1/categories');
    const slugs = cats.body.items.map((c: { slug: string }) => c.slug);
    expect(slugs).toContain('food-dining');
    expect(slugs).toContain('salary');
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(await Category.countDocuments({ userId: a.body.id })).toBe(cats.body.items.length);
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
    const before = await u.get('/api/v1/me');
    await u.patch('/api/v1/me').send({ displayName: 'x', firebaseUid: 'hacker', email: 'evil@x.test', hasDemoData: true });
    const after = await User.findById(before.body.id);
    expect(after?.firebaseUid).toBe('bob');
    expect(after?.email).toBe('bob@example.test');
    expect(after?.hasDemoData).toBe(false);
  });
});

describe('account deletion', () => {
  it('removes the user and every document they own, and nobody else’s', async () => {
    const carol = asUser(app, 'carol');
    const dave = asUser(app, 'dave');
    const carolMe = (await carol.get('/api/v1/me')).body;
    const daveMe = (await dave.get('/api/v1/me')).body;
    for (const [client, label] of [[carol, 'c'], [dave, 'd']] as const) {
      const cats = (await client.get('/api/v1/categories')).body.items;
      const food = cats.find((c: { slug: string }) => c.slug === 'food-dining');
      await client.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 10000, date: '2026-11-01', description: label, categoryId: food.id });
      await client.post('/api/v1/goals').send({ name: label, targetMinor: 100000 });
    }
    const res = await carol.delete('/api/v1/me');
    expect(res.status).toBe(204);
    const owner = new mongoose.Types.ObjectId(carolMe.id);
    expect(await User.countDocuments({ _id: owner })).toBe(0);
    expect(await Transaction.countDocuments({ userId: owner })).toBe(0);
    expect(await Category.countDocuments({ userId: owner })).toBe(0);
    expect(await Transaction.countDocuments({ userId: daveMe.id })).toBe(1);
    expect(await Category.countDocuments({ userId: daveMe.id })).toBeGreaterThan(10);
  });
});
