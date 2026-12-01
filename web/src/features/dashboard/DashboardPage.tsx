import { ArrowDownRight, ArrowUpRight, FileUp, FlaskConical, PiggyBank, Plus, Target, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { CategoryIcon } from '@/components/common/CategoryIcon';
import { MonthSwitcher } from '@/components/common/MonthSwitcher';
import { Money } from '@/components/common/Money';
import { StatCard } from '@/components/common/StatCard';
import { EmptyState, ErrorState, errorMessage, PageHeader } from '@/components/common/states';
import { CategoryDonut } from '@/components/charts/CategoryDonut';
import { IncomeExpenseChart } from '@/components/charts/IncomeExpenseChart';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { useCategories } from '@/hooks/useCategories';
import { useMoney } from '@/hooks/useMoney';
import { currentMonth, formatDayShort, formatMonthLong } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { useLoadDemoData } from '@/features/settings/api';
import { TransactionFormDialog } from '@/features/transactions/TransactionFormDialog';

import { useDashboard } from './api';

const STATE_COLOR = { ok: 'var(--positive)', warning: 'var(--primary)', exceeded: 'var(--negative)' } as const;

export function DashboardPage() {
  const [month, setMonth] = useState(currentMonth());
  const [adding, setAdding] = useState(false);
  const { data, isPending, isError, error, refetch } = useDashboard(month);
  const { byId } = useCategories();
  const fmt = useMoney();
  const demo = useLoadDemoData();

  const slices = (data?.categories ?? []).slice(0, 7).map((c) => ({ id: c.categoryId, name: byId.get(c.categoryId)?.name ?? 'Other', value: c.totalMinor, color: byId.get(c.categoryId)?.color ?? '#737373' }));
  const first = data && data.transactionCount === 0;

  return (
    <div className="space-y-6 animate-in fade-in-0 duration-300">
      <PageHeader
        title="Dashboard"
        description="Your money at a glance."
        actions={
          <>
            <MonthSwitcher month={month} onChange={setMonth} />
            <Button onClick={() => setAdding(true)}><Plus /> Add transaction</Button>
          </>
        }
      />

      {data?.hasDemoData ? (
        <Alert variant="info"><FlaskConical /><span><strong>Demo data is on.</strong> The transactions, budgets and goals marked “Demo” are sample data, not yours. Remove them any time in <Link to="/settings" className="font-medium underline">Settings</Link>.</span></Alert>
      ) : null}

      {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : null}

      {!data && isError ? null : first ? (
        <Card>
          <EmptyState
            icon={Wallet}
            title="Welcome! Let's get your first numbers in"
            description="Add a transaction, import a bank statement, or load clearly-labelled sample data to explore the app."
            action={
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <Button onClick={() => setAdding(true)}><Plus /> Add a transaction</Button>
                <Button variant="outline" asChild><Link to="/import"><FileUp /> Import a statement</Link></Button>
                <Button variant="secondary" disabled={demo.isPending} onClick={() => demo.mutate(undefined, { onSuccess: () => toast.success('Demo data loaded — it is labelled “Demo” everywhere'), onError: (e) => toast.error(errorMessage(e)) })}>
                  <FlaskConical /> {demo.isPending ? 'Loading…' : 'Load demo data'}
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label={`Income · ${formatMonthLong(month)}`} icon={ArrowDownRight} loading={isPending} value={<Money minor={data?.totals.incomeMinor ?? 0} />} hint="Money received this month" />
            <StatCard label={`Expenses · ${formatMonthLong(month)}`} icon={ArrowUpRight} loading={isPending} value={<Money minor={data?.totals.expenseMinor ?? 0} />} hint={data ? (<span className={cn(data.totals.netMinor >= 0 ? 'text-positive' : 'text-negative')}>{data.totals.netMinor >= 0 ? 'Net +' : 'Net −'}{fmt(Math.abs(data.totals.netMinor))} this month</span>) : null} />
            <StatCard label="Available balance" icon={Wallet} accent loading={isPending} value={<Money minor={data?.allTime.balanceMinor ?? 0} />} hint="All income − expenses − money in goals" />
            <StatCard label="Saved in goals" icon={PiggyBank} loading={isPending} value={<Money minor={data?.allTime.savedInGoalsMinor ?? 0} />} hint={`${data?.goals.length ?? 0} active goal${data?.goals.length === 1 ? '' : 's'}`} />
          </section>

          <section className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader><CardTitle>Income vs expenses</CardTitle><CardDescription>Last 6 months</CardDescription></CardHeader>
              <CardContent>{isPending ? <Skeleton className="h-[260px]" /> : <IncomeExpenseChart points={data!.monthlySeries} granularity="month" />}</CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>Where it went</CardTitle><CardDescription>{formatMonthLong(month)} spending by category</CardDescription></CardHeader>
              <CardContent>
                {isPending ? <Skeleton className="h-[260px]" /> : slices.length === 0 ? (
                  <EmptyState icon={Wallet} title="No spending yet" description="Expenses you add this month show up here." className="py-8" />
                ) : (
                  <>
                    <CategoryDonut data={slices} centerLabel="Spent" />
                    <ul className="mt-3 space-y-2">
                      {slices.slice(0, 5).map((s) => (
                        <li key={s.id} className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: s.color }} />{s.name}</span><Money minor={s.value} className="font-medium" /></li>
                      ))}
                    </ul>
                  </>
                )}
              </CardContent>
            </Card>
          </section>

          <section className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader className="flex-row items-center justify-between"><CardTitle>Budgets</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/budgets">Manage</Link></Button></CardHeader>
              <CardContent className="space-y-4">
                {isPending ? <Skeleton className="h-24" /> : data!.budgets.length === 0 ? (
                  <EmptyState icon={Target} title="No budgets for this month" description="Set limits to get warned before you overspend." className="py-6" action={<Button size="sm" variant="outline" asChild><Link to="/budgets">Create a budget</Link></Button>} />
                ) : data!.budgets.slice(0, 4).map((b) => (
                  <div key={b.id}>
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 font-medium">{b.categoryId ? (byId.get(b.categoryId)?.name ?? 'Category') : 'Overall'}{b.isDemo ? <Badge variant="demo">Demo</Badge> : null}</span>
                      <span className={cn('text-xs', b.state === 'exceeded' ? 'text-negative' : 'text-muted-foreground')}>{fmt(b.spentMinor, { compact: true })} / {fmt(b.limitMinor, { compact: true })}</span>
                    </div>
                    <Progress value={b.percentUsed} color={STATE_COLOR[b.state]} label={`Budget used: ${b.percentUsed}%`} />
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between"><CardTitle>Savings goals</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/goals">View all</Link></Button></CardHeader>
              <CardContent className="space-y-4">
                {isPending ? <Skeleton className="h-24" /> : data!.goals.length === 0 ? (
                  <EmptyState icon={PiggyBank} title="No goals yet" description="Save towards a trip, a laptop, an emergency fund…" className="py-6" action={<Button size="sm" variant="outline" asChild><Link to="/goals">Create a goal</Link></Button>} />
                ) : data!.goals.slice(0, 4).map((g) => (
                  <div key={g.id}>
                    <div className="mb-1.5 flex items-center justify-between text-sm"><span className="flex items-center gap-2 font-medium">{g.name}{g.isDemo ? <Badge variant="demo">Demo</Badge> : null}</span><span className="text-xs text-muted-foreground">{g.percentComplete}%</span></div>
                    <Progress value={g.percentComplete} color={g.color} label={`${g.name}: ${g.percentComplete}% saved`} />
                    <p className="mt-1 text-xs text-muted-foreground">{fmt(g.savedMinor, { compact: true })} of {fmt(g.targetMinor, { compact: true })}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between"><CardTitle>Recent transactions</CardTitle><Button variant="ghost" size="sm" asChild><Link to="/transactions">View all</Link></Button></CardHeader>
              <CardContent>
                {isPending ? <Skeleton className="h-40" /> : (
                  <ul className="divide-y">
                    {data!.recent.map((t) => {
                      const c = byId.get(t.categoryId);
                      return (
                        <li key={t.id} className="flex items-center gap-3 py-2.5">
                          <CategoryIcon category={c} />
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5 truncate text-sm font-medium">{t.description}{t.isDemo ? <Badge variant="demo" className="shrink-0">Demo</Badge> : null}</p>
                            <p className="text-xs text-muted-foreground">{c?.name ?? 'Category'} · {formatDayShort(t.date)}</p>
                          </div>
                          <Money minor={t.amountMinor} tone={t.type === 'income' ? 'income' : undefined} signed={t.type === 'income'} className="text-sm font-medium" />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      )}

      <TransactionFormDialog open={adding} onOpenChange={setAdding} />
    </div>
  );
}
