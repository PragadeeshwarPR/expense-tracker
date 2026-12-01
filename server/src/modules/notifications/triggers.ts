import { formatMoney, monthOf } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { budgetStatuses } from '../budgets/service';
import { Category } from '../categories/model';
import { notify } from './service';

/**
 * Re-evaluates budgets for the months touched by a change and raises (de-duplicated) alerts.
 * Called after transactions are created/edited/imported and after budgets change.
 */
export async function onTransactionChanged(userId: Types.ObjectId, days: string[]): Promise<void> {
  const months = [...new Set(days.map(monthOf))];
  for (const month of months) {
    const statuses = await budgetStatuses(userId, month);
    for (const s of statuses) {
      if (s.state === 'ok') continue;
      const cat = s.categoryId ? await Category.findOne({ _id: s.categoryId, userId }, { name: 1 }).lean() : null;
      const label = cat?.name ?? 'Overall budget';
      const exceeded = s.state === 'exceeded';
      await notify(userId, 'budgetAlerts', {
        type: exceeded ? 'budget_exceeded' : 'budget_threshold',
        title: exceeded ? `${label} budget exceeded` : `${label} budget at ${Math.floor(s.percentUsed)}%`,
        body: exceeded
          ? `You've spent ${formatMoney(s.spentMinor)} against a limit of ${formatMoney(s.limitMinor)} for ${month}.`
          : `You've used ${formatMoney(s.spentMinor)} of ${formatMoney(s.limitMinor)} for ${month}. ${formatMoney(s.remainingMinor)} left.`,
        dedupeKey: `budget:${month}:${s.categoryId ?? 'all'}:${exceeded ? 'exceeded' : 'threshold'}`,
      });
    }
  }
}
