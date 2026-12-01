import { addDays, addMonths, daysBetween, monthBounds, type CategoryTotalDTO, type Granularity, type SeriesPoint } from '@expense-tracker/shared';

import { db } from '../../lib/db';
import { AppError } from '../../lib/errors';

const MAX_BUCKETS = 400;

/** First day of the bucket containing `day` (weeks start on Monday). */
export function bucketStart(day: string, g: Granularity): string {
  switch (g) {
    case 'day':
      return day;
    case 'week': {
      const dow = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Mon=0
      return addDays(day, -dow);
    }
    case 'month':
      return `${day.slice(0, 7)}-01`;
    case 'year':
      return `${day.slice(0, 4)}-01-01`;
  }
}

export function nextBucket(start: string, g: Granularity): string {
  switch (g) {
    case 'day':
      return addDays(start, 1);
    case 'week':
      return addDays(start, 7);
    case 'month':
      return `${addMonths(start.slice(0, 7), 1)}-01`;
    case 'year':
      return `${Number(start.slice(0, 4)) + 1}-01-01`;
  }
}

export function bucketRange(from: string, to: string, g: Granularity): string[] {
  const out: string[] = [];
  for (let b = bucketStart(from, g); b <= to; b = nextBucket(b, g)) {
    out.push(b);
    if (out.length > MAX_BUCKETS) throw AppError.badRequest('Range too large for this granularity. Choose a coarser granularity or a shorter range.');
  }
  return out;
}

function assertRange(from: string, to: string) {
  if (from > to) throw AppError.badRequest('"from" must not be after "to"');
}

/** Income and expense per bucket. Empty periods are included as zeros so charts have no gaps. */
export async function incomeExpenseSeries(userId: string, from: string, to: string, g: Granularity): Promise<SeriesPoint[]> {
  assertRange(from, to);
  const buckets = bucketRange(from, to, g);
  // `g` is a zod-validated enum; it is still bound as a parameter rather than interpolated.
  const rows = await db.query<{ bucket: string; type: string; total: number }>(
    `select to_char(date_trunc($4, date::timestamp), 'YYYY-MM-DD') as bucket, type, sum(amount_minor) as total
       from transactions where user_id = $1 and date between $2 and $3
      group by 1, 2`,
    [userId, from, to, g],
  );
  const map = new Map<string, SeriesPoint>(buckets.map((b) => [b, { bucket: b, incomeMinor: 0, expenseMinor: 0 }]));
  for (const r of rows) {
    const p = map.get(r.bucket);
    if (!p) continue;
    if (r.type === 'income') p.incomeMinor += Number(r.total);
    else p.expenseMinor += Number(r.total);
  }
  return buckets.map((b) => map.get(b)!);
}

/** Expense totals per category for [from,to], with the previous equal-length period for comparison. */
export async function categoryComparison(userId: string, from: string, to: string): Promise<CategoryTotalDTO[]> {
  assertRange(from, to);
  const len = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(from, -len);

  const totals = (f: string, t: string) =>
    db.query<{ category_id: string; total: number; n: number }>(
      `select category_id, sum(amount_minor) as total, count(*)::int as n from transactions
        where user_id = $1 and type = 'expense' and date between $2 and $3 group by category_id`,
      [userId, f, t],
    );
  const [current, previous] = await Promise.all([totals(from, to), totals(prevFrom, prevTo)]);
  const prevMap = new Map(previous.map((p) => [p.category_id, Number(p.total)]));
  const seen = new Set<string>();
  const out: CategoryTotalDTO[] = current.map((c) => {
    seen.add(c.category_id);
    return { categoryId: c.category_id, totalMinor: Number(c.total), count: c.n, previousMinor: prevMap.get(c.category_id) ?? 0 };
  });
  for (const p of previous) {
    if (!seen.has(p.category_id)) out.push({ categoryId: p.category_id, totalMinor: 0, count: 0, previousMinor: Number(p.total) });
  }
  return out.sort((a, b) => b.totalMinor - a.totalMinor || b.previousMinor - a.previousMinor);
}

export type SavingsPoint = { month: string; incomeMinor: number; expenseMinor: number; savedMinor: number; savingsRatePct: number | null; cumulativeMinor: number };

/** Net savings per month (income − expenses) with a running total. */
export async function savingsTrend(userId: string, endMonth: string, months: number): Promise<SavingsPoint[]> {
  const startMonth = addMonths(endMonth, -(months - 1));
  const series = await incomeExpenseSeries(userId, `${startMonth}-01`, monthBounds(endMonth).to, 'month');
  let running = 0;
  return series.map((p) => {
    const saved = p.incomeMinor - p.expenseMinor;
    running += saved;
    return {
      month: p.bucket.slice(0, 7),
      incomeMinor: p.incomeMinor,
      expenseMinor: p.expenseMinor,
      savedMinor: saved,
      savingsRatePct: p.incomeMinor > 0 ? Math.round((saved / p.incomeMinor) * 1000) / 10 : null,
      cumulativeMinor: running,
    };
  });
}
