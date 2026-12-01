import { type BudgetStatusDTO, parseUserAmount } from '@expense-tracker/shared';
import { AlertTriangle, CopyPlus, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { CategoryIcon } from '@/components/common/CategoryIcon';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { MonthSwitcher } from '@/components/common/MonthSwitcher';
import { Money } from '@/components/common/Money';
import { EmptyState, ErrorState, errorMessage, FieldError, fieldErrors, PageHeader } from '@/components/common/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Input, Label, Select } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { useCategories } from '@/hooks/useCategories';
import { useMoney } from '@/hooks/useMoney';
import { addMonths, currentMonth, formatMonthLong } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { useBudgets, useCopyBudgets, useDeleteBudget, useSaveBudget } from './api';

const COLOR = { ok: 'var(--positive)', warning: 'var(--primary)', exceeded: 'var(--negative)' } as const;
const LABEL = { ok: 'On track', warning: 'Nearing limit', exceeded: 'Over budget' } as const;

function BudgetDialog({ open, onOpenChange, month, editing, usedCategoryIds }: { open: boolean; onOpenChange: (o: boolean) => void; month: string; editing: BudgetStatusDTO | null; usedCategoryIds: Set<string | null> }) {
  const { categories } = useCategories();
  const save = useSaveBudget();
  const expenseCats = categories.filter((c) => c.kind === 'expense');
  const [categoryId, setCategoryId] = useState<string>('');
  const [limit, setLimit] = useState('');
  const [threshold, setThreshold] = useState('80');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastKey, setLastKey] = useState('');

  const key = `${open}|${editing?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) {
      setErrors({});
      setCategoryId(editing ? (editing.categoryId ?? '') : '');
      setLimit(editing ? (editing.limitMinor / 100).toFixed(2) : '');
      setThreshold(String(editing?.alertThresholdPct ?? 80));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const limitMinor = parseUserAmount(limit);
    const pct = Number(threshold);
    const next: Record<string, string> = {};
    if (limitMinor === null) next.limitMinor = 'Enter a limit greater than 0.';
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) next.alertThresholdPct = 'Enter a whole number from 1 to 100.';
    if (!editing && usedCategoryIds.has(categoryId || null)) next.categoryId = 'You already have a budget for this.';
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await save.mutateAsync({ ...(editing ? { id: editing.id } : { month, categoryId: categoryId || null }), limitMinor: limitMinor!, alertThresholdPct: pct });
      toast.success(editing ? 'Budget updated' : 'Budget created');
      onOpenChange(false);
    } catch (err) {
      const fe = fieldErrors(err);
      if (Object.keys(fe).length) setErrors(fe); else toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={editing ? 'Edit budget' : 'New budget'} description={`For ${formatMonthLong(month)}.`}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="b-cat">Applies to</Label>
            <Select id="b-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} disabled={!!editing} aria-invalid={!!errors.categoryId}>
              <option value="">Overall monthly budget (all expenses)</option>
              {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <FieldError>{errors.categoryId}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-limit">Monthly limit (₹)</Label>
            <Input id="b-limit" inputMode="decimal" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="e.g. 8000" aria-invalid={!!errors.limitMinor} autoFocus />
            <FieldError>{errors.limitMinor}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-th">Warn me at (% of limit)</Label>
            <Input id="b-th" inputMode="numeric" value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-invalid={!!errors.alertThresholdPct} />
            <FieldError>{errors.alertThresholdPct}</FieldError>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save budget'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BudgetsPage() {
  const [month, setMonth] = useState(currentMonth());
  const { data, isPending, isError, error, refetch } = useBudgets(month);
  const { byId } = useCategories();
  const fmt = useMoney();
  const [dialog, setDialog] = useState<{ open: boolean; editing: BudgetStatusDTO | null }>({ open: false, editing: null });
  const [deleting, setDeleting] = useState<BudgetStatusDTO | null>(null);
  const del = useDeleteBudget();
  const copy = useCopyBudgets();

  const items = data?.items ?? [];
  const over = items.filter((b) => b.state === 'exceeded');
  const label = (b: BudgetStatusDTO) => (b.categoryId ? (byId.get(b.categoryId)?.name ?? 'Category') : 'Overall budget');

  async function copyFromPrevious() {
    try {
      const r = await copy.mutateAsync({ fromMonth: addMonths(month, -1), toMonth: month });
      toast.success(r.created ? `Copied ${r.created} budget${r.created === 1 ? '' : 's'} from last month` : 'Nothing new to copy');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <div className="space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader
        title="Budgets"
        description="Plan the month, stay on track."
        actions={
          <>
            <MonthSwitcher month={month} onChange={setMonth} allowFuture />
            <Button variant="outline" disabled={copy.isPending} onClick={() => void copyFromPrevious()}><CopyPlus /> Copy last month</Button>
            <Button onClick={() => setDialog({ open: true, editing: null })}><Plus /> New budget</Button>
          </>
        }
      />

      {over.length > 0 ? (
        <Alert variant="destructive"><AlertTriangle /><span><strong>{over.length} budget{over.length > 1 ? 's are' : ' is'} over the limit:</strong> {over.map(label).join(', ')}.</span></Alert>
      ) : null}

      {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? (
        <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-36" />)}</div>
      ) : items.length === 0 ? (
        <Card><EmptyState icon={Target} title={`No budgets for ${formatMonthLong(month)}`} description="Set an overall limit and category limits. You'll get a warning as you approach each one." action={<div className="flex gap-2"><Button onClick={() => setDialog({ open: true, editing: null })}><Plus /> Create a budget</Button><Button variant="outline" onClick={() => void copyFromPrevious()}>Copy last month</Button></div>} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((b) => {
            const cat = b.categoryId ? byId.get(b.categoryId) : undefined;
            return (
              <Card key={b.id} className={cn('gap-4 p-5', b.state === 'exceeded' && 'border-negative/50')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {cat ? <CategoryIcon category={cat} size="lg" /> : <span className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Target className="size-5" /></span>}
                    <div>
                      <h3 className="flex items-center gap-2 font-semibold">{label(b)}{b.isDemo ? <Badge variant="demo">Demo</Badge> : null}</h3>
                      <p className="text-xs" style={{ color: b.state === 'ok' ? undefined : COLOR[b.state] }}>{LABEL[b.state]} · warns at {b.alertThresholdPct}%</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label={`Edit ${label(b)} budget`} onClick={() => setDialog({ open: true, editing: b })}><Pencil /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete ${label(b)} budget`} onClick={() => setDeleting(b)}><Trash2 className="text-destructive" /></Button>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex items-end justify-between">
                    <p className="text-2xl font-semibold"><Money minor={b.spentMinor} /> <span className="text-sm font-normal text-muted-foreground">of {fmt(b.limitMinor)}</span></p>
                    <span className="text-sm font-medium">{Math.round(b.percentUsed)}%</span>
                  </div>
                  <Progress value={b.percentUsed} color={COLOR[b.state]} className="h-2.5" label={`${label(b)}: ${b.percentUsed}% used`} />
                  <p className={cn('mt-2 text-sm', b.remainingMinor < 0 ? 'text-negative' : 'text-muted-foreground')}>
                    {b.remainingMinor >= 0 ? <><Money minor={b.remainingMinor} /> remaining</> : <><Money minor={-b.remainingMinor} /> over the limit</>}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <BudgetDialog open={dialog.open} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} month={month} editing={dialog.editing} usedCategoryIds={new Set(items.map((b) => b.categoryId))} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this budget?" description={deleting ? `The ${label(deleting)} budget for ${formatMonthLong(deleting.month)} will be removed. Your transactions are not affected.` : ''} pending={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { toast.success('Budget deleted'); setDeleting(null); }, onError: (e) => toast.error(errorMessage(e)) })} />
    </div>
  );
}
