import { dateToDay, dayToDate, formatMoney, type GoalDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { notify } from '../notifications/service';
import { Goal, type GoalDoc } from './model';

const MILESTONES = [25, 50, 75, 100] as const;

export function toGoalDTO(g: GoalDoc): GoalDTO {
  return {
    id: String(g._id),
    name: g.name,
    targetMinor: g.targetMinor,
    savedMinor: g.savedMinor ?? 0,
    percentComplete: Math.min(100, Math.floor(((g.savedMinor ?? 0) / g.targetMinor) * 1000) / 10),
    ...(g.targetDate ? { targetDate: dateToDay(g.targetDate) } : {}),
    icon: g.icon ?? 'PiggyBank',
    color: g.color ?? '#FACC15',
    status: g.status as GoalDTO['status'],
    isDemo: !!g.isDemo,
    contributions: [...g.contributions]
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .map((c) => ({ id: String(c._id), amountMinor: c.amountMinor, date: dateToDay(c.date), ...(c.note ? { note: c.note } : {}) })),
  };
}

export const listGoals = (userId: Types.ObjectId) => Goal.find({ userId, status: { $ne: 'archived' } }).sort({ status: 1, createdAt: -1 });

export function createGoal(userId: Types.ObjectId, input: { name: string; targetMinor: number; targetDate?: string | undefined; icon: string; color: string }) {
  return Goal.create({ userId, ...input, targetDate: input.targetDate ? dayToDate(input.targetDate) : undefined });
}

export async function updateGoal(
  userId: Types.ObjectId,
  id: string,
  input: { name?: string | undefined; targetMinor?: number | undefined; targetDate?: string | null | undefined; status?: 'active' | 'archived' | undefined },
) {
  const g = await Goal.findOne({ _id: id, userId });
  if (!g) throw AppError.notFound('Goal');
  if (input.name !== undefined) g.name = input.name;
  if (input.targetMinor !== undefined) g.targetMinor = input.targetMinor;
  if (input.targetDate !== undefined) g.targetDate = input.targetDate ? dayToDate(input.targetDate) : undefined;
  if (input.status !== undefined) g.status = input.status;
  if (g.status !== 'archived') g.status = g.savedMinor >= g.targetMinor ? 'completed' : 'active';
  g.isDemo = false;
  await g.save();
  return g;
}

export async function deleteGoal(userId: Types.ObjectId, id: string) {
  const r = await Goal.deleteOne({ _id: id, userId });
  if (r.deletedCount === 0) throw AppError.notFound('Goal');
}

export async function addContribution(userId: Types.ObjectId, id: string, input: { amountMinor: number; date: string; note?: string | undefined }) {
  const before = await Goal.findOne({ _id: id, userId });
  if (!before) throw AppError.notFound('Goal');
  if (before.status === 'archived') throw AppError.badRequest('This goal is archived');

  // Atomic: push the contribution and bump the running total in one write.
  const after = await Goal.findOneAndUpdate(
    { _id: id, userId },
    {
      $push: { contributions: { amountMinor: input.amountMinor, date: dayToDate(input.date), ...(input.note ? { note: input.note } : {}) } },
      $inc: { savedMinor: input.amountMinor },
    },
    { returnDocument: 'after' },
  );
  if (!after) throw AppError.notFound('Goal');

  if (after.savedMinor >= after.targetMinor && after.status !== 'completed') {
    after.status = 'completed';
    await after.save();
  }

  const pctBefore = (before.savedMinor / before.targetMinor) * 100;
  const pctAfter = (after.savedMinor / after.targetMinor) * 100;
  for (const m of MILESTONES) {
    if (pctBefore < m && pctAfter >= m) {
      await notify(userId, 'goalMilestones', {
        type: 'goal_milestone',
        title: m === 100 ? `Goal reached: ${after.name} 🎉` : `${after.name} is ${m}% funded`,
        body: `You've saved ${formatMoney(after.savedMinor)} of ${formatMoney(after.targetMinor)}.`,
        dedupeKey: `goal:${after._id}:${m}`,
      });
    }
  }
  return after;
}

export async function removeContribution(userId: Types.ObjectId, id: string, contributionId: string) {
  const g = await Goal.findOne({ _id: id, userId });
  const c = g?.contributions.find((x) => String(x._id) === contributionId);
  if (!g || !c) throw AppError.notFound('Contribution');
  const res = await Goal.updateOne(
    { _id: id, userId, 'contributions._id': contributionId },
    { $pull: { contributions: { _id: contributionId } }, $inc: { savedMinor: -c.amountMinor } },
  );
  if (res.matchedCount === 0) throw AppError.notFound('Contribution');
  const fresh = await Goal.findOne({ _id: id, userId });
  if (fresh && fresh.status === 'completed' && fresh.savedMinor < fresh.targetMinor) {
    fresh.status = 'active';
    await fresh.save();
  }
  return fresh!;
}
