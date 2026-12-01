import { describe, expect, it } from 'vitest';

import { DEFAULT_CATEGORIES } from '../categories';
import { isoDateSchema, monthSchema } from './common';
import { transactionCreateSchema, transactionListQuerySchema } from './transaction';

describe('isoDateSchema', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(isoDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(isoDateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(isoDateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(isoDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(isoDateSchema.safeParse('29/11/2026').success).toBe(false);
  });
});

describe('monthSchema', () => {
  it('validates YYYY-MM', () => {
    expect(monthSchema.safeParse('2026-11').success).toBe(true);
    expect(monthSchema.safeParse('2026-00').success).toBe(false);
    expect(monthSchema.safeParse('2026-1').success).toBe(false);
  });
});

describe('transactionCreateSchema', () => {
  const valid = {
    type: 'expense',
    amountMinor: 45000,
    date: '2026-11-20',
    description: '  Groceries  ',
    categoryId: '0b6f7d52-3c0e-4f43-9d1b-6a5f3e2c1b90',
  };

  it('accepts a valid payload, trims strings and defaults payment method', () => {
    const r = transactionCreateSchema.parse(valid);
    expect(r.description).toBe('Groceries');
    expect(r.paymentMethod).toBe('upi');
  });

  it('rejects fractional, zero or negative amounts', () => {
    for (const amountMinor of [0, -100, 12.5]) {
      expect(transactionCreateSchema.safeParse({ ...valid, amountMinor }).success).toBe(false);
    }
  });

  it('rejects unknown types and bad ids', () => {
    expect(transactionCreateSchema.safeParse({ ...valid, type: 'transfer' }).success).toBe(false);
    expect(transactionCreateSchema.safeParse({ ...valid, categoryId: 'abc' }).success).toBe(false);
  });
});

describe('transactionListQuerySchema', () => {
  it('coerces pagination from query strings and caps limit', () => {
    expect(transactionListQuerySchema.parse({ page: '2', limit: '10' })).toMatchObject({ page: 2, limit: 10 });
    expect(transactionListQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
  });
});

describe('DEFAULT_CATEGORIES', () => {
  it('has unique slugs and a fallback per kind', () => {
    const slugs = DEFAULT_CATEGORIES.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(slugs).toContain('other-expense');
    expect(slugs).toContain('other-income');
  });
});
