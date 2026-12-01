import { monthBounds, type BudgetState, type BudgetStatusDTO } from '@expense-tracker/shared';

import { db } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';

export type BudgetRow = {
  id: string;
  month: string;
  category_id: string | null;
  limit_minor: number;
  alert_threshold_pct: number;
  is_demo: boolean;
};

export async function spentByCategory(userId: string, month: string) {
  const { from, to } = monthBounds(month);
  const rows = await db.query<{ category_id: string; total: number }>(
    `select category_id, sum(amount_minor) as total from transactions
      where user_id = $1 and type = 'expense' and date between $2 and $3 group by category_id`,
    [userId, from, to],
  );
  const byCat = new Map(rows.map((r) => [r.category_id, Number(r.total)]));
  const overall = rows.reduce((s, r) => s + Number(r.total), 0);
  return { byCat, overall };
}

export function stateOf(spent: number, limit: number, thresholdPct: number): BudgetState {
  if (spent > limit) return 'exceeded';
  if (spent * 100 >= limit * thresholdPct) return 'warning';
  return 'ok';
}

export function toStatus(b: BudgetRow, spentMinor: number): BudgetStatusDTO {
  const pct = (spentMinor / b.limit_minor) * 100;
  return {
    id: b.id,
    month: b.month,
    categoryId: b.category_id,
    limitMinor: b.limit_minor,
    alertThresholdPct: b.alert_threshold_pct,
    spentMinor,
    remainingMinor: b.limit_minor - spentMinor,
    percentUsed: Math.round(pct * 10) / 10,
    state: stateOf(spentMinor, b.limit_minor, b.alert_threshold_pct),
    isDemo: b.is_demo,
  };
}

export async function statusFor(userId: string, b: BudgetRow): Promise<BudgetStatusDTO> {
  const spent = await spentByCategory(userId, b.month);
  return toStatus(b, b.category_id ? (spent.byCat.get(b.category_id) ?? 0) : spent.overall);
}

export async function budgetStatuses(userId: string, month: string): Promise<BudgetStatusDTO[]> {
  const [budgets, spent] = await Promise.all([db.query<BudgetRow>('select * from budgets where user_id = $1 and month = $2', [userId, month]), spentByCategory(userId, month)]);
  return budgets
    .map((b) => toStatus(b, b.category_id ? (spent.byCat.get(b.category_id) ?? 0) : spent.overall))
    // Overall budget first, then biggest consumers.
    .sort((a, b) => Number(b.categoryId === null) - Number(a.categoryId === null) || b.percentUsed - a.percentUsed);
}

export async function createBudget(userId: string, input: { month: string; categoryId?: string | null | undefined; limitMinor: number; alertThresholdPct: number }): Promise<BudgetRow> {
  if (input.categoryId) await requireCategory(userId, input.categoryId, 'expense');
  try {
    const row = await db.one<BudgetRow>(
      'insert into budgets (user_id, month, category_id, limit_minor, alert_threshold_pct) values ($1, $2, $3, $4, $5) returning *',
      [userId, input.month, input.categoryId ?? null, input.limitMinor, input.alertThresholdPct],
    );
    return row!;
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw AppError.conflict('A budget for this category and month already exists');
    throw err;
  }
}

export async function updateBudget(userId: string, id: string, input: { limitMinor?: number | undefined; alertThresholdPct?: number | undefined }): Promise<BudgetRow> {
  const b = await db.one<BudgetRow>(
    `update budgets set limit_minor = coalesce($3, limit_minor), alert_threshold_pct = coalesce($4, alert_threshold_pct), is_demo = false
      where id = $1 and user_id = $2 returning *`,
    [id, userId, input.limitMinor ?? null, input.alertThresholdPct ?? null],
  );
  if (!b) throw AppError.notFound('Budget');
  return b;
}

export async function deleteBudget(userId: string, id: string): Promise<void> {
  const r = await db.query<{ id: string }>('delete from budgets where id = $1 and user_id = $2 returning id', [id, userId]);
  if (r.length === 0) throw AppError.notFound('Budget');
}

/** Copies every budget from one month to another, skipping ones that already exist. */
export async function copyBudgets(userId: string, fromMonth: string, toMonth: string) {
  if (fromMonth === toMonth) throw AppError.badRequest('Choose two different months');
  const total = (await db.one<{ n: number }>('select count(*)::int as n from budgets where user_id = $1 and month = $2', [userId, fromMonth]))?.n ?? 0;
  const created = await db.query<{ id: string }>(
    `insert into budgets (user_id, month, category_id, limit_minor, alert_threshold_pct)
     select user_id, $3, category_id, limit_minor, alert_threshold_pct from budgets where user_id = $1 and month = $2
     on conflict do nothing returning id`,
    [userId, fromMonth, toMonth],
  );
  return { created: created.length, skipped: total - created.length };
}
