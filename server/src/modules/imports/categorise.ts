import { FALLBACK_CATEGORY_SLUG, type CategorisationMethod, type TransactionType } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { Category } from '../categories/model';
import { Transaction } from '../transactions/model';

export type CategoryChoice = { categoryId: Types.ObjectId; method: CategorisationMethod; confidence: number };

type Cat = { _id: Types.ObjectId; slug: string; kind: string; keywords: string[] };

export type CategoriserContext = {
  cats: Cat[];
  fallback: Record<TransactionType, Types.ObjectId>;
  /** `${type}|${merchant lowercase}` → { categoryId, count } built from the user's own history. */
  history: Map<string, { categoryId: Types.ObjectId; count: number }>;
};

export async function buildCategoriserContext(userId: Types.ObjectId): Promise<CategoriserContext> {
  const [cats, hist] = await Promise.all([
    Category.find({ userId, archived: false }, { slug: 1, kind: 1, keywords: 1 }).lean<Cat[]>(),
    Transaction.aggregate<{ _id: { type: string; m: string; c: Types.ObjectId }; n: number }>([
      { $match: { userId, 'merchant.name': { $exists: true, $ne: null }, isDemo: { $ne: true } } },
      { $group: { _id: { type: '$type', m: { $toLower: '$merchant.name' }, c: '$categoryId' }, n: { $sum: 1 } } },
    ]),
  ]);

  const history = new Map<string, { categoryId: Types.ObjectId; count: number }>();
  for (const h of hist) {
    const key = `${h._id.type}|${h._id.m}`;
    const cur = history.get(key);
    if (!cur || h.n > cur.count) history.set(key, { categoryId: h._id.c, count: h.n });
  }

  const find = (slug: string) => cats.find((c) => c.slug === slug)?._id;
  const expense = find(FALLBACK_CATEGORY_SLUG.expense);
  const income = find(FALLBACK_CATEGORY_SLUG.income);
  if (!expense || !income) throw new Error('Fallback categories are missing for this user');
  return { cats, fallback: { expense, income }, history };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function keywordHit(haystack: string, keyword: string): boolean {
  const k = keyword.toLowerCase().trim();
  if (!k) return false;
  // Short keywords must match whole words ("ola", "vi", "emi") to avoid matching inside other words.
  return k.length <= 4 ? new RegExp(`(^|[^a-z0-9])${escape(k)}([^a-z0-9]|$)`).test(haystack) : haystack.includes(k);
}

/**
 * Order of trust: (1) what this user already chose for the same merchant, (2) keyword rules
 * (default and custom categories, longest keyword wins), (3) the "Other" fallback with confidence 0.
 */
export function categorise(ctx: CategoriserContext, row: { type: TransactionType; merchantName?: string | undefined; narration: string }): CategoryChoice {
  if (row.merchantName) {
    const h = ctx.history.get(`${row.type}|${row.merchantName.toLowerCase()}`);
    if (h) return { categoryId: h.categoryId, method: 'history', confidence: h.count >= 2 ? 0.95 : 0.85 };
  }

  const haystack = `${row.merchantName ?? ''} ${row.narration}`.toLowerCase();
  let best: { id: Types.ObjectId; len: number } | undefined;
  for (const c of ctx.cats) {
    if (c.kind !== row.type) continue;
    for (const k of c.keywords) {
      if (keywordHit(haystack, k) && (!best || k.length > best.len)) best = { id: c._id, len: k.length };
    }
  }
  if (best) return { categoryId: best.id, method: 'rule', confidence: 0.8 };

  return { categoryId: ctx.fallback[row.type], method: 'none', confidence: 0 };
}
