import { addDays, type Granularity } from '@expense-tracker/shared';
import { ArrowDownRight, ArrowUpRight, BarChart3, PiggyBank, TrendingDown, TrendingUp } from 'lucide-react';
import { useMemo, useState } from 'react';

import { CategoryDonut } from '@/components/charts/CategoryDonut';
import { IncomeExpenseChart } from '@/components/charts/IncomeExpenseChart';
import { SavingsTrendChart } from '@/components/charts/TrendChart';
import { CategoryIcon } from '@/components/common/CategoryIcon';
import { Money } from '@/components/common/Money';
import { StatCard } from '@/components/common/StatCard';
import { EmptyState, ErrorState, PageHeader } from '@/components/common/states';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Segmented } from '@/components/ui/tabs-lite';
import { Skeleton } from '@/components/ui/skeleton';
import { useCategories } from '@/hooks/useCategories';
import { currentMonth, today } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { useCategoryComparison, useSavingsTrend, useSeries } from './api';

type RangeKey = '7d' | '30d' | 'month' | '3m' | '6m' | '12m' | 'year';
const RANGES: { value: RangeKey; label: string; granularity: Granularity }[] = [
  { value: '7d', label: 'Last 7 days', granularity: 'day' },
  { value: '30d', label: 'Last 30 days', granularity: 'day' },
  { value: 'month', label: 'This month', granularity: 'day' },
  { value: '3m', label: 'Last 3 months', granularity: 'week' },
  { value: '6m', label: 'Last 6 months', granularity: 'month' },
  { value: '12m', label: 'Last 12 months', granularity: 'month' },
  { value: 'year', label: 'This year', granularity: 'month' },
];

export function rangeFor(key: RangeKey, now = today()): { from: string; to: string } {
  const month = now.slice(0, 7);
  switch (key) {
    case '7d': return { from: addDays(now, -6), to: now };
    case '30d': return { from: addDays(now, -29), to: now };
    case 'month': return { from: `${month}-01`, to: now };
    case '3m': return { from: addDays(now, -90), to: now };
    case '6m': return { from: addDays(now, -182), to: now };
    case '12m': return { from: addDays(now, -364), to: now };
    case 'year': return { from: `${now.slice(0, 4)}-01-01`, to: now };
  }
}

export function AnalyticsPage() {
  const [range, setRange] = useState<RangeKey>('6m');
  const [granularity, setGranularity] = useState<Granularity>('month');
  const { from, to } = useMemo(() => rangeFor(range), [range]);
  const series = useSeries(from, to, granularity);
  const cats = useCategoryComparison(from, to);
  const trend = useSavingsTrend(currentMonth(), 12);
  const { byId } = useCategories();

  const points = series.data?.points ?? [];
  const income = points.reduce((s, p) => s + p.incomeMinor, 0);
  const expense = points.reduce((s, p) => s + p.expenseMinor, 0);
  const net = income - expense;
  const rate = income > 0 ? Math.round((net / income) * 1000) / 10 : null;
  const slices = (cats.data?.items ?? []).filter((c) => c.totalMinor > 0).slice(0, 8).map((c) => ({ id: c.categoryId, name: byId.get(c.categoryId)?.name ?? 'Other', value: c.totalMinor, color: byId.get(c.categoryId)?.color ?? '#737373' }));
  const empty = series.data && income === 0 && expense === 0;

  return (
    <div className="space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader
        title="Analytics"
        description="Trends that explain your spending."
        actions={
          <>
            <Select aria-label="Date range" className="w-44" value={range} onChange={(e) => { const k = e.target.value as RangeKey; setRange(k); setGranularity(RANGES.find((r) => r.value === k)!.granularity); }}>
              {RANGES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </Select>
            <Segmented label="Group by" value={granularity} onChange={setGranularity} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} />
          </>
        }
      />

      {series.isError ? <ErrorState error={series.error} onRetry={() => void series.refetch()} /> : (
        <>
          <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Income" icon={ArrowDownRight} loading={series.isPending} value={<Money minor={income} />} />
            <StatCard label="Expenses" icon={ArrowUpRight} loading={series.isPending} value={<Money minor={expense} />} />
            <StatCard label="Net saved" icon={net >= 0 ? TrendingUp : TrendingDown} loading={series.isPending} value={<Money minor={net} tone="auto" signed />} />
            <StatCard label="Savings rate" icon={PiggyBank} loading={series.isPending} value={rate === null ? '—' : `${rate}%`} hint={rate === null ? 'No income in this period' : 'Share of income you kept'} />
          </section>

          <Card>
            <CardHeader><CardTitle>Income vs expenses</CardTitle><CardDescription>Grouped by {granularity} · weeks start on Monday</CardDescription></CardHeader>
            <CardContent>
              {series.isPending ? <Skeleton className="h-[300px]" /> : empty ? <EmptyState icon={BarChart3} title="No activity in this period" description="Pick a longer range, or add transactions to see trends." /> : <IncomeExpenseChart points={points} granularity={granularity} height={300} />}
            </CardContent>
          </Card>

          <section className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader><CardTitle>Category comparison</CardTitle><CardDescription>Compared with the previous period of equal length</CardDescription></CardHeader>
              <CardContent>
                {cats.isPending ? <Skeleton className="h-60" /> : cats.isError ? <ErrorState error={cats.error} onRetry={() => void cats.refetch()} /> : (cats.data?.items.length ?? 0) === 0 ? (
                  <EmptyState icon={BarChart3} title="No spending to compare" className="py-8" />
                ) : (
                  <ul className="space-y-4">
                    {cats.data!.items.slice(0, 8).map((c) => {
                      const cat = byId.get(c.categoryId);
                      const max = Math.max(...cats.data!.items.map((i) => Math.max(i.totalMinor, i.previousMinor)), 1);
                      const delta = c.previousMinor > 0 ? Math.round(((c.totalMinor - c.previousMinor) / c.previousMinor) * 100) : null;
                      return (
                        <li key={c.categoryId}>
                          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                            <span className="flex items-center gap-2 font-medium"><CategoryIcon category={cat} size="sm" />{cat?.name ?? 'Category'}</span>
                            <span className="flex items-center gap-2"><Money minor={c.totalMinor} className="font-medium" />
                              {delta === null ? <span className="text-xs text-muted-foreground">{c.totalMinor > 0 ? 'new' : ''}</span> : <span className={cn('text-xs font-medium', delta > 0 ? 'text-negative' : delta < 0 ? 'text-positive' : 'text-muted-foreground')}>{delta > 0 ? '▲' : delta < 0 ? '▼' : '='} {Math.abs(delta)}%</span>}
                            </span>
                          </div>
                          <div className="space-y-1" aria-hidden>
                            <div className="h-2 rounded-full bg-secondary"><div className="h-2 rounded-full" style={{ width: `${(c.totalMinor / max) * 100}%`, background: cat?.color ?? '#737373' }} /></div>
                            <div className="h-1 rounded-full bg-secondary"><div className="h-1 rounded-full bg-muted-foreground/50" style={{ width: `${(c.previousMinor / max) * 100}%` }} /></div>
                          </div>
                        </li>
                      );
                    })}
                    <li className="flex gap-4 text-xs text-muted-foreground"><span>▬ This period</span><span>▬ Previous period (thin)</span></li>
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>Spending mix</CardTitle><CardDescription>Share of expenses in this period</CardDescription></CardHeader>
              <CardContent>
                {cats.isPending ? <Skeleton className="h-60" /> : slices.length === 0 ? <EmptyState icon={BarChart3} title="No expenses" className="py-8" /> : <CategoryDonut data={slices} centerLabel="Expenses" height={240} />}
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader><CardTitle>Savings trend</CardTitle><CardDescription>Income minus expenses, last 12 months</CardDescription></CardHeader>
            <CardContent>
              {trend.isPending ? <Skeleton className="h-60" /> : trend.isError ? <ErrorState error={trend.error} onRetry={() => void trend.refetch()} /> : <SavingsTrendChart points={trend.data!.points} />}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
