import { FALLBACK_CATEGORY_SLUG, type CategorisationMethod, type TransactionType } from '@expense-tracker/shared';

import { db } from '../../lib/db';

export type CategoryChoice = { categoryId: string; method: CategorisationMethod; confidence: number };

type Cat = { id: string; slug: string; kind: string; keywords: string[] };

export type CategoriserContext = {
  cats: Cat[];
  fallback: Record<TransactionType, string>;
  /** `${type}|${merchant lowercase}` → { categoryId, count } built from the user's own history. */
  history: Map<string, { categoryId: string; count: number }>;
};

export async function buildCategoriserContext(userId: string): Promise<CategoriserContext> {
  const [cats, hist] = await Promise.all([
    db.query<Cat>('select id, slug, kind, keywords from categories where user_id = $1 and not archived', [userId]),
    db.query<{ type: string; m: string; category_id: string; n: number }>(
      `select type, lower(merchant_name) as m, category_id, count(*)::int as n
         from transactions where user_id = $1 and merchant_name is not null and not is_demo
        group by type, lower(merchant_name), category_id`,
      [userId],
    ),
  ]);

  const history = new Map<string, { categoryId: string; count: number }>();
  for (const h of hist) {
    const key = `${h.type}|${h.m}`;
    const cur = history.get(key);
    if (!cur || h.n > cur.count) history.set(key, { categoryId: h.category_id, count: h.n });
  }

  const find = (slug: string) => cats.find((c) => c.slug === slug)?.id;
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
  let best: { id: string; len: number } | undefined;
  for (const c of ctx.cats) {
    if (c.kind !== row.type) continue;
    for (const k of c.keywords) {
      if (keywordHit(haystack, k) && (!best || k.length > best.len)) best = { id: c.id, len: k.length };
    }
  }
  if (best) return { categoryId: best.id, method: 'rule', confidence: 0.8 };

  return { categoryId: ctx.fallback[row.type], method: 'none', confidence: 0 };
}
