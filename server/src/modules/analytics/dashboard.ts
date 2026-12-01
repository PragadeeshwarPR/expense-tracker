import { addMonths, monthBounds, type DashboardDTO } from '@expense-tracker/shared';

import { db } from '../../lib/db';
import { budgetStatuses } from '../budgets/service';
import { listGoals } from '../goals/service';
import { toTransactionDTO, type TransactionRow } from '../transactions/service';
import { categoryComparison, incomeExpenseSeries } from './service';

export async function buildDashboard(userId: string, month: string): Promise<DashboardDTO> {
  const { from, to } = monthBounds(month);
  const [series, categories, recent, budgets, goals, totals, profile] = await Promise.all([
    incomeExpenseSeries(userId, `${addMonths(month, -5)}-01`, to, 'month'),
    categoryComparison(userId, from, to),
    db.query<TransactionRow>('select * from transactions where user_id = $1 and date <= $2 order by date desc, created_at desc, id desc limit 6', [userId, to]),
    budgetStatuses(userId, month),
    listGoals(userId),
    db.one<{ income: number; expense: number; n: number }>(
      `select coalesce(sum(amount_minor) filter (where type = 'income'), 0) as income,
              coalesce(sum(amount_minor) filter (where type = 'expense'), 0) as expense,
              count(*)::int as n
         from transactions where user_id = $1`,
      [userId],
    ),
    db.one<{ has_demo_data: boolean }>('select has_demo_data from profiles where id = $1', [userId]),
  ]);

  const current = series[series.length - 1] ?? { incomeMinor: 0, expenseMinor: 0 };
  const savedInGoalsMinor = goals.reduce((s, g) => s + g.savedMinor, 0);
  const income = Number(totals?.income ?? 0);
  const expense = Number(totals?.expense ?? 0);

  return {
    month,
    totals: { incomeMinor: current.incomeMinor, expenseMinor: current.expenseMinor, netMinor: current.incomeMinor - current.expenseMinor },
    // Money set aside in goals is no longer "available".
    allTime: { incomeMinor: income, expenseMinor: expense, savedInGoalsMinor, balanceMinor: income - expense - savedInGoalsMinor },
    monthlySeries: series,
    categories: categories.filter((c) => c.totalMinor > 0),
    recent: recent.map(toTransactionDTO),
    budgets,
    goals,
    hasDemoData: !!profile?.has_demo_data,
    transactionCount: totals?.n ?? 0,
  };
}
