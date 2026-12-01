import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type TransactionDTO } from '@expense-tracker/shared';
import { ArrowLeftRight, ChevronLeft, ChevronRight, FileUp, Pencil, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { CategoryIcon } from '@/components/common/CategoryIcon';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Money } from '@/components/common/Money';
import { EmptyState, ErrorState, errorMessage, PageHeader } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useCategories } from '@/hooks/useCategories';
import { useDebounced } from '@/hooks/useDebounced';
import { formatDayWithYear } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { useDeleteTransaction, useTransactions, type TransactionFilters } from './api';
import { TransactionFormDialog } from './TransactionFormDialog';

const PAGE_SIZE = 20;

export function TransactionsPage() {
  const { categories, byId } = useCategories();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [type, setType] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<NonNullable<TransactionFilters['sort']>>('date_desc');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false); // phones only; always visible from md up

  const [editing, setEditing] = useState<TransactionDTO | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<TransactionDTO | null>(null);
  const del = useDeleteTransaction();

  const filters: TransactionFilters = {
    ...(q ? { q } : {}), ...(type ? { type: type as 'expense' | 'income' } : {}), ...(categoryId ? { categoryId } : {}),
    ...(paymentMethod ? { paymentMethod: paymentMethod as TransactionFilters['paymentMethod'] } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}),
    sort, page, limit: PAGE_SIZE,
  };
  const { data, isPending, isError, error, refetch, isFetching } = useTransactions(filters);

  // Any filter change returns to the first page.
  useEffect(() => setPage(1), [q, type, categoryId, paymentMethod, from, to, sort]);

  const hasFilters = !!(q || type || categoryId || paymentMethod || from || to);
  const activeCount = [type, categoryId, paymentMethod, from, to].filter(Boolean).length;
  const clear = () => { setSearch(''); setType(''); setCategoryId(''); setPaymentMethod(''); setFrom(''); setTo(''); };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const dateInvalid = !!from && !!to && from > to;

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await del.mutateAsync(deleting.id);
      toast.success('Transaction deleted');
      setDeleting(null);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const rowActions = (t: TransactionDTO) => (
    <div className="flex justify-end gap-1">
      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${t.description}`} onClick={() => setEditing(t)}><Pencil /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${t.description}`} onClick={() => setDeleting(t)}><Trash2 className="text-destructive" /></Button>
    </div>
  );
  const badges = (t: TransactionDTO) => (
    <>
      {t.isDemo ? <Badge variant="demo">Demo</Badge> : null}
      {t.source.adapter !== 'manual' ? <Badge variant="secondary" className="uppercase">{t.source.adapter}</Badge> : null}
    </>
  );

  return (
    <div className="space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader
        title="Transactions"
        description="Every rupee in and out."
        actions={
          <>
            <Button variant="outline" asChild><Link to="/import"><FileUp /> Import</Link></Button>
            <Button onClick={() => setAdding(true)}><Plus /> Add transaction</Button>
          </>
        }
      />

      <Card className="gap-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {/* One search box for every screen size; on phones the other filters fold behind a button. */}
          <div className="flex gap-2 sm:col-span-2 lg:col-span-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search transactions" placeholder="Search description, merchant, notes…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Button variant="outline" className="md:hidden" aria-expanded={showFilters} aria-controls="tx-filters" onClick={() => setShowFilters((v) => !v)}>
              <SlidersHorizontal /> Filters{activeCount ? ` (${activeCount})` : ''}
            </Button>
          </div>
          <div id="tx-filters" className={cn('contents', !showFilters && 'max-md:hidden')}>
            <Select aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option><option value="expense">Expenses</option><option value="income">Income</option>
            </Select>
            <Select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {categories.filter((c) => !type || c.kind === type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select aria-label="Payment method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="">All methods</option>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
            </Select>
            <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="date_desc">Newest first</option><option value="date_asc">Oldest first</option><option value="amount_desc">Highest amount</option><option value="amount_asc">Lowest amount</option>
            </Select>
          </div>
        </div>
        <div className={cn('flex-wrap items-end gap-3 md:flex', showFilters ? 'flex' : 'hidden')}>
          <label className="text-xs text-muted-foreground">From<Input type="date" className="mt-1 w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-invalid={dateInvalid} /></label>
          <label className="text-xs text-muted-foreground">To<Input type="date" className="mt-1 w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={dateInvalid} /></label>
          {hasFilters ? <Button variant="ghost" size="sm" onClick={clear}><X /> Clear filters</Button> : null}
          {dateInvalid ? <p role="alert" className="text-xs text-destructive">“From” must be before “To”.</p> : null}
        </div>
        {data ? (
          <p className="text-sm text-muted-foreground md:text-right" aria-live="polite">
            {data.total} result{data.total === 1 ? '' : 's'} · <Money minor={data.totals.incomeMinor} tone="income" /> in · <Money minor={data.totals.expenseMinor} tone="expense" /> out
          </p>
        ) : null}
      </Card>

      {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? (
        <Card className="gap-3 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</Card>
      ) : data.items.length === 0 ? (
        <Card>
          {hasFilters ? (
            <EmptyState icon={Search} title="No matching transactions" description="Try different filters or a broader date range." action={<Button variant="outline" onClick={clear}>Clear filters</Button>} />
          ) : (
            <EmptyState icon={ArrowLeftRight} title="No transactions yet" description="Add your first one, or import a bank statement to fill this in automatically." action={<div className="flex gap-2"><Button onClick={() => setAdding(true)}><Plus /> Add transaction</Button><Button variant="outline" asChild><Link to="/import">Import statement</Link></Button></div>} />
          )}
        </Card>
      ) : (
        <Card className={`gap-0 overflow-hidden py-0 transition-opacity ${isFetching ? 'opacity-70' : ''}`}>
          {/* Desktop table */}
          <table className="hidden w-full text-sm md:table">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="px-4 py-3 font-medium">Date</th><th className="px-4 py-3 font-medium">Description</th><th className="px-4 py-3 font-medium">Category</th><th className="px-4 py-3 font-medium">Method</th><th className="px-4 py-3 text-right font-medium">Amount</th><th className="w-24 px-4 py-3"><span className="sr-only">Actions</span></th></tr>
            </thead>
            <tbody className="divide-y">
              {data.items.map((t) => {
                const c = byId.get(t.categoryId);
                return (
                  <tr key={t.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">{formatDayWithYear(t.date)}</td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><span className="font-medium">{t.description}</span>{badges(t)}</div>{t.merchantName && t.merchantName !== t.description ? <p className="text-xs text-muted-foreground">{t.merchantName}</p> : null}</td>
                    <td className="px-4 py-3"><span className="flex items-center gap-2"><CategoryIcon category={c} size="sm" />{c?.name ?? '—'}</span></td>
                    <td className="px-4 py-3 text-muted-foreground">{PAYMENT_METHOD_LABELS[t.paymentMethod]}</td>
                    <td className="px-4 py-3 text-right font-medium"><Money minor={t.amountMinor} tone={t.type === 'income' ? 'income' : undefined} signed={t.type === 'income'} /></td>
                    <td className="px-4 py-3">{rowActions(t)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {/* Mobile list */}
          <ul className="divide-y md:hidden">
            {data.items.map((t) => {
              const c = byId.get(t.categoryId);
              return (
                <li key={t.id} className="flex items-center gap-3 p-4">
                  <CategoryIcon category={c} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium"><span className="truncate">{t.description}</span>{badges(t)}</p>
                    <p className="text-xs text-muted-foreground">{c?.name ?? '—'} · {formatDayWithYear(t.date)}</p>
                  </div>
                  <div className="text-right"><Money minor={t.amountMinor} tone={t.type === 'income' ? 'income' : undefined} signed={t.type === 'income'} className="text-sm font-medium" />{rowActions(t)}</div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {data && data.total > PAGE_SIZE ? (
        <nav aria-label="Pagination" className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">Page {page} of {pages}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /> Previous</Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight /></Button>
          </div>
        </nav>
      ) : null}

      <TransactionFormDialog open={adding || !!editing} onOpenChange={(o) => { if (!o) { setAdding(false); setEditing(null); } }} transaction={editing} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this transaction?" description={deleting ? `“${deleting.description}” will be permanently removed. This can't be undone.` : ''} pending={del.isPending} onConfirm={() => void confirmDelete()} />
    </div>
  );
}
