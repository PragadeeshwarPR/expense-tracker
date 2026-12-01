import {
  addDays,
  addMonths,
  dateToDay,
  dayToDate,
  daysBetween,
  type CategoryTotalDTO,
  type Granularity,
  type SeriesPoint,
} from '@expense-tracker/shared';
import type { Types } from 'mongoose';

import { AppError } from '../../lib/errors';
import { Transaction } from '../transactions/model';

const MAX_BUCKETS = 400;

/** First day of the bucket containing `day` (weeks start on Monday). */
export function bucketStart(day: string, g: Granularity): string {
  switch (g) {
    case 'day':
      return day;
    case 'week': {
      const dow = (dayToDate(day).getUTCDay() + 6) % 7; // Mon=0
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
export async function incomeExpenseSeries(userId: Types.ObjectId, from: string, to: string, g: Granularity): Promise<SeriesPoint[]> {
  assertRange(from, to);
  const buckets = bucketRange(from, to, g);
  const rows = await Transaction.aggregate<{ _id: { b: Date; t: string }; total: number }>([
    { $match: { userId, date: { $gte: dayToDate(from), $lte: dayToDate(to) } } },
    {
      $group: {
        _id: { b: { $dateTrunc: { date: '$date', unit: g, timezone: 'UTC', startOfWeek: 'monday' } }, t: '$type' },
        total: { $sum: '$amountMinor' },
      },
    },
  ]);
  const map = new Map<string, SeriesPoint>(buckets.map((b) => [b, { bucket: b, incomeMinor: 0, expenseMinor: 0 }]));
  for (const r of rows) {
    const p = map.get(dateToDay(r._id.b));
    if (!p) continue;
    if (r._id.t === 'income') p.incomeMinor += r.total;
    else p.expenseMinor += r.total;
  }
  return buckets.map((b) => map.get(b)!);
}

/** Expense totals per category for [from,to], with the previous equal-length period for comparison. */
export async function categoryComparison(userId: Types.ObjectId, from: string, to: string): Promise<CategoryTotalDTO[]> {
  assertRange(from, to);
  const len = daysBetween(from, to) + 1;
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(from, -len);

  const totals = async (f: string, t: string) =>
    Transaction.aggregate<{ _id: Types.ObjectId; total: number; count: number }>([
      { $match: { userId, type: 'expense', date: { $gte: dayToDate(f), $lte: dayToDate(t) } } },
      { $group: { _id: '$categoryId', total: { $sum: '$amountMinor' }, count: { $sum: 1 } } },
    ]);
  const [current, previous] = await Promise.all([totals(from, to), totals(prevFrom, prevTo)]);
  const prevMap = new Map(previous.map((p) => [String(p._id), p.total]));
  const seen = new Set<string>();
  const out: CategoryTotalDTO[] = current.map((c) => {
    seen.add(String(c._id));
    return { categoryId: String(c._id), totalMinor: c.total, count: c.count, previousMinor: prevMap.get(String(c._id)) ?? 0 };
  });
  for (const p of previous) {
    if (!seen.has(String(p._id))) out.push({ categoryId: String(p._id), totalMinor: 0, count: 0, previousMinor: p.total });
  }
  return out.sort((a, b) => b.totalMinor - a.totalMinor || b.previousMinor - a.previousMinor);
}

export type SavingsPoint = { month: string; incomeMinor: number; expenseMinor: number; savedMinor: number; savingsRatePct: number | null; cumulativeMinor: number };

/** Net savings per month (income − expenses) with a running total. */
export async function savingsTrend(userId: Types.ObjectId, endMonth: string, months: number): Promise<SavingsPoint[]> {
  const startMonth = addMonths(endMonth, -(months - 1));
  const series = await incomeExpenseSeries(userId, `${startMonth}-01`, `${endMonth}-28`, 'month');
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
