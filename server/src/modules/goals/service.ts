import { formatMoney, type GoalDTO } from '@expense-tracker/shared';

import { db, withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { notify } from '../notifications/service';

const MILESTONES = [25, 50, 75, 100] as const;

export type GoalRow = {
  id: string;
  name: string;
  target_minor: number;
  saved_minor: number;
  target_date: string | null;
  icon: string;
  color: string;
  status: GoalDTO['status'];
  is_demo: boolean;
};
type ContributionRow = { id: string; goal_id: string; amount_minor: number; date: string; note: string | null };

export function toGoalDTO(g: GoalRow, contributions: ContributionRow[]): GoalDTO {
  return {
    id: g.id,
    name: g.name,
    targetMinor: g.target_minor,
    savedMinor: g.saved_minor,
    percentComplete: Math.min(100, Math.floor((g.saved_minor / g.target_minor) * 1000) / 10),
    ...(g.target_date ? { targetDate: g.target_date } : {}),
    icon: g.icon,
    color: g.color,
    status: g.status,
    isDemo: g.is_demo,
    contributions: contributions.map((c) => ({ id: c.id, amountMinor: c.amount_minor, date: c.date, ...(c.note ? { note: c.note } : {}) })),
  };
}

async function withContributions(userId: string, goals: GoalRow[]): Promise<GoalDTO[]> {
  if (goals.length === 0) return [];
  const rows = await db.query<ContributionRow>(
    'select id, goal_id, amount_minor, date, note from goal_contributions where user_id = $1 and goal_id = any($2) order by date desc, created_at desc, id desc',
    [userId, goals.map((g) => g.id)],
  );
  return goals.map((g) => toGoalDTO(g, rows.filter((r) => r.goal_id === g.id)));
}

export async function listGoals(userId: string): Promise<GoalDTO[]> {
  const goals = await db.query<GoalRow>("select * from savings_goals where user_id = $1 and status <> 'archived' order by status, created_at desc, id", [userId]);
  return withContributions(userId, goals);
}

export async function getGoalDTO(userId: string, id: string): Promise<GoalDTO> {
  const g = await db.one<GoalRow>('select * from savings_goals where id = $1 and user_id = $2', [id, userId]);
  if (!g) throw AppError.notFound('Goal');
  return (await withContributions(userId, [g]))[0]!;
}

export async function createGoal(userId: string, input: { name: string; targetMinor: number; targetDate?: string | undefined; icon: string; color: string }): Promise<GoalDTO> {
  const g = await db.one<GoalRow>(
    'insert into savings_goals (user_id, name, target_minor, target_date, icon, color) values ($1, $2, $3, $4, $5, $6) returning *',
    [userId, input.name, input.targetMinor, input.targetDate ?? null, input.icon, input.color],
  );
  return toGoalDTO(g!, []);
}

export async function updateGoal(
  userId: string,
  id: string,
  input: { name?: string | undefined; targetMinor?: number | undefined; targetDate?: string | null | undefined; status?: 'active' | 'archived' | undefined },
): Promise<GoalDTO> {
  const g = await db.one<GoalRow>('select * from savings_goals where id = $1 and user_id = $2', [id, userId]);
  if (!g) throw AppError.notFound('Goal');
  const target = input.targetMinor ?? g.target_minor;
  const requested = input.status ?? g.status;
  const status = requested === 'archived' ? 'archived' : g.saved_minor >= target ? 'completed' : 'active';
  await db.query(
    `update savings_goals set name = $3, target_minor = $4, target_date = $5, status = $6, is_demo = false where id = $1 and user_id = $2`,
    [id, userId, input.name ?? g.name, target, input.targetDate === undefined ? g.target_date : input.targetDate, status],
  );
  return getGoalDTO(userId, id);
}

export async function deleteGoal(userId: string, id: string): Promise<void> {
  const r = await db.query<{ id: string }>('delete from savings_goals where id = $1 and user_id = $2 returning id', [id, userId]);
  if (r.length === 0) throw AppError.notFound('Goal');
}

export async function addContribution(userId: string, id: string, input: { amountMinor: number; date: string; note?: string | undefined }): Promise<GoalDTO> {
  const { before, after } = await withTx(async (tx) => {
    // Row lock: concurrent contributions to one goal are applied one after another, never lost.
    const before = await tx.one<GoalRow>('select * from savings_goals where id = $1 and user_id = $2 for update', [id, userId]);
    if (!before) throw AppError.notFound('Goal');
    if (before.status === 'archived') throw AppError.badRequest('This goal is archived');
    await tx.query('insert into goal_contributions (goal_id, user_id, amount_minor, date, note) values ($1, $2, $3, $4, $5)', [id, userId, input.amountMinor, input.date, input.note ?? null]);
    const after = await tx.one<GoalRow>(
      `update savings_goals set saved_minor = saved_minor + $3,
              status = case when saved_minor + $3 >= target_minor then 'completed' else status end
        where id = $1 and user_id = $2 returning *`,
      [id, userId, input.amountMinor],
    );
    return { before, after: after! };
  });

  const pctBefore = (before.saved_minor / before.target_minor) * 100;
  const pctAfter = (after.saved_minor / after.target_minor) * 100;
  for (const m of MILESTONES) {
    if (pctBefore < m && pctAfter >= m) {
      await notify(userId, 'goalMilestones', {
        type: 'goal_milestone',
        title: m === 100 ? `Goal reached: ${after.name} 🎉` : `${after.name} is ${m}% funded`,
        body: `You've saved ${formatMoney(after.saved_minor)} of ${formatMoney(after.target_minor)}.`,
        dedupeKey: `goal:${after.id}:${m}`,
      });
    }
  }
  return getGoalDTO(userId, id);
}

export async function removeContribution(userId: string, id: string, contributionId: string): Promise<GoalDTO> {
  await withTx(async (tx) => {
    const goal = await tx.one<GoalRow>('select * from savings_goals where id = $1 and user_id = $2 for update', [id, userId]);
    if (!goal) throw AppError.notFound('Contribution');
    const removed = await tx.one<{ amount_minor: number }>('delete from goal_contributions where id = $1 and goal_id = $2 and user_id = $3 returning amount_minor', [contributionId, id, userId]);
    if (!removed) throw AppError.notFound('Contribution');
    await tx.query(
      `update savings_goals set saved_minor = greatest(saved_minor - $3, 0),
              status = case when status = 'completed' and saved_minor - $3 < target_minor then 'active' else status end
        where id = $1 and user_id = $2`,
      [id, userId, removed.amount_minor],
    );
  });
  return getGoalDTO(userId, id);
}
