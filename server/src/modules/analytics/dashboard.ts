import { addMonths, monthBounds, dayToDate, type DashboardDTO } from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { budgetStatuses } from '../budgets/service';
import { Goal } from '../goals/model';
import { toGoalDTO } from '../goals/service';
import { Transaction } from '../transactions/model';
import { toTransactionDTO } from '../transactions/service';
import { User } from '../users/model';
import { categoryComparison, incomeExpenseSeries } from './service';

export async function buildDashboard(userId: Types.ObjectId, month: string): Promise<DashboardDTO> {
  const { from, to } = monthBounds(month);
  const [series, categories, recent, budgets, goals, allTimeRows, txCount, user] = await Promise.all([
    incomeExpenseSeries(userId, `${addMonths(month, -5)}-01`, to, 'month'),
    categoryComparison(userId, from, to),
    Transaction.find({ userId, date: { $lte: dayToDate(to) } }).sort({ date: -1, _id: -1 }).limit(6),
    budgetStatuses(userId, month),
    Goal.find({ userId, status: { $ne: 'archived' } }).sort({ createdAt: -1 }),
    Transaction.aggregate<{ _id: string; total: number }>([{ $match: { userId } }, { $group: { _id: '$type', total: { $sum: '$amountMinor' } } }]),
    Transaction.countDocuments({ userId }),
    User.findById(userId, { hasDemoData: 1 }).lean(),
  ]);

  const current = series[series.length - 1] ?? { incomeMinor: 0, expenseMinor: 0 };
  const sum = (t: string) => allTimeRows.find((r) => r._id === t)?.total ?? 0;
  const savedInGoalsMinor = goals.reduce((s, g) => s + (g.savedMinor ?? 0), 0);
  const income = sum('income');
  const expense = sum('expense');

  return {
    month,
    totals: { incomeMinor: current.incomeMinor, expenseMinor: current.expenseMinor, netMinor: current.incomeMinor - current.expenseMinor },
    // Money set aside in goals is no longer "available".
    allTime: { incomeMinor: income, expenseMinor: expense, savedInGoalsMinor, balanceMinor: income - expense - savedInGoalsMinor },
    monthlySeries: series,
    categories: categories.filter((c) => c.totalMinor > 0),
    recent: recent.map(toTransactionDTO),
    budgets,
    goals: goals.map(toGoalDTO),
    hasDemoData: !!user?.hasDemoData,
    transactionCount: txCount,
  };
}
