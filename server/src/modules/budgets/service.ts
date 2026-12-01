import { addMonths, dateToDay, dayToDate, monthBounds, type BudgetState, type BudgetStatusDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { requireCategory } from '../categories/service';
import { Transaction } from '../transactions/model';
import { Budget, type BudgetDoc } from './model';

export async function spentByCategory(userId: Types.ObjectId, month: string) {
  const { from, to } = monthBounds(month);
  const rows = await Transaction.aggregate<{ _id: Types.ObjectId; total: number }>([
    { $match: { userId, type: 'expense', date: { $gte: dayToDate(from), $lte: dayToDate(to) } } },
    { $group: { _id: '$categoryId', total: { $sum: '$amountMinor' } } },
  ]);
  const byCat = new Map(rows.map((r) => [String(r._id), r.total]));
  const overall = rows.reduce((s, r) => s + r.total, 0);
  return { byCat, overall };
}

export function stateOf(spent: number, limit: number, thresholdPct: number): BudgetState {
  if (spent > limit) return 'exceeded';
  if (spent * 100 >= limit * thresholdPct) return 'warning';
  return 'ok';
}

export function toStatus(b: BudgetDoc, spentMinor: number): BudgetStatusDTO {
  const pct = (spentMinor / b.limitMinor) * 100;
  return {
    id: String(b._id),
    month: b.month,
    categoryId: b.categoryId ? String(b.categoryId) : null,
    limitMinor: b.limitMinor,
    alertThresholdPct: b.alertThresholdPct ?? 80,
    spentMinor,
    remainingMinor: b.limitMinor - spentMinor,
    percentUsed: Math.round(pct * 10) / 10,
    state: stateOf(spentMinor, b.limitMinor, b.alertThresholdPct ?? 80),
    isDemo: !!b.isDemo,
  };
}

export async function budgetStatuses(userId: Types.ObjectId, month: string): Promise<BudgetStatusDTO[]> {
  const [budgets, spent] = await Promise.all([Budget.find({ userId, month }).sort({ categoryId: 1 }), spentByCategory(userId, month)]);
  return budgets
    .map((b) => toStatus(b, b.categoryId ? (spent.byCat.get(String(b.categoryId)) ?? 0) : spent.overall))
    // Overall budget first, then biggest consumers.
    .sort((a, b) => Number(b.categoryId === null) - Number(a.categoryId === null) || b.percentUsed - a.percentUsed);
}

export async function createBudget(userId: Types.ObjectId, input: { month: string; categoryId?: string | null | undefined; limitMinor: number; alertThresholdPct: number }) {
  if (input.categoryId) await requireCategory(userId, input.categoryId, 'expense');
  try {
    return await Budget.create({ userId, month: input.month, categoryId: input.categoryId ?? null, limitMinor: input.limitMinor, alertThresholdPct: input.alertThresholdPct });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw AppError.conflict('A budget for this category and month already exists');
    throw err;
  }
}

export async function updateBudget(userId: Types.ObjectId, id: string, input: { limitMinor?: number | undefined; alertThresholdPct?: number | undefined }) {
  const b = await Budget.findOneAndUpdate({ _id: id, userId }, { $set: { ...input, isDemo: false } }, { returnDocument: 'after', runValidators: true });
  if (!b) throw AppError.notFound('Budget');
  return b;
}

export async function deleteBudget(userId: Types.ObjectId, id: string) {
  const r = await Budget.deleteOne({ _id: id, userId });
  if (r.deletedCount === 0) throw AppError.notFound('Budget');
}

/** Copies every budget from one month to another, skipping ones that already exist. */
export async function copyBudgets(userId: Types.ObjectId, fromMonth: string, toMonth: string) {
  if (fromMonth === toMonth) throw AppError.badRequest('Choose two different months');
  const source = await Budget.find({ userId, month: fromMonth });
  let created = 0;
  for (const b of source) {
    const res = await Budget.updateOne(
      { userId, month: toMonth, categoryId: b.categoryId },
      { $setOnInsert: { limitMinor: b.limitMinor, alertThresholdPct: b.alertThresholdPct, isDemo: false } },
      { upsert: true },
    );
    if (res.upsertedCount) created++;
  }
  return { created, skipped: source.length - created };
}

export const previousMonth = (m: string) => addMonths(m, -1);
export { dateToDay };
