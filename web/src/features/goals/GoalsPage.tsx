import { type GoalDTO, parseUserAmount, daysBetween } from '@expense-tracker/shared';
import { Archive, ChevronDown, PartyPopper, PiggyBank, Plus, Trash2, Undo2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Money } from '@/components/common/Money';
import { EmptyState, ErrorState, errorMessage, FieldError, fieldErrors, PageHeader } from '@/components/common/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Input, Label } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { useMoney } from '@/hooks/useMoney';
import { formatDayWithYear, today } from '@/lib/dates';
import { getIcon, ICON_NAMES } from '@/lib/icons';
import { cn } from '@/lib/utils';

import { useAddContribution, useArchiveGoal, useDeleteGoal, useGoals, useRemoveContribution, useSaveGoal } from './api';

const COLORS = ['#FACC15', '#F59E0B', '#22C55E', '#06B6D4', '#3B82F6', '#A855F7', '#EC4899', '#EF4444'];
const GOAL_ICONS = ['PiggyBank', 'Plane', 'Home', 'Car', 'Laptop', 'Smartphone', 'GraduationCap', 'ShieldCheck', 'Gift', 'HeartPulse', 'Bike', 'Wallet'].filter((n) => ICON_NAMES.includes(n));

function GoalDialog({ open, onOpenChange, goal }: { open: boolean; onOpenChange: (o: boolean) => void; goal: GoalDTO | null }) {
  const save = useSaveGoal();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState('');
  const [icon, setIcon] = useState('PiggyBank');
  const [color, setColor] = useState(COLORS[0]!);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastKey, setLastKey] = useState('');
  const key = `${open}|${goal?.id ?? 'new'}`;
  if (key !== lastKey) {
    setLastKey(key);
    if (open) {
      setErrors({});
      setName(goal?.name ?? '');
      setTarget(goal ? (goal.targetMinor / 100).toFixed(2) : '');
      setDate(goal?.targetDate ?? '');
      setIcon(goal?.icon ?? 'PiggyBank');
      setColor(goal?.color ?? COLORS[0]!);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const targetMinor = parseUserAmount(target);
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Give your goal a name.';
    if (targetMinor === null) next.targetMinor = 'Enter a target amount greater than 0.';
    if (date && date < today() && !goal) next.targetDate = 'Pick a date in the future.';
    setErrors(next);
    if (Object.keys(next).length) return;
    try {
      await save.mutateAsync({ ...(goal ? { id: goal.id } : {}), name: name.trim(), targetMinor: targetMinor!, targetDate: date || null, icon, color });
      toast.success(goal ? 'Goal updated' : 'Goal created');
      onOpenChange(false);
    } catch (err) {
      const fe = fieldErrors(err);
      if (Object.keys(fe).length) setErrors(fe); else toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={goal ? 'Edit goal' : 'New savings goal'} description="Set a target, then add money whenever you save.">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5"><Label htmlFor="g-name">Name</Label><Input id="g-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Goa trip" aria-invalid={!!errors.name} autoFocus /><FieldError>{errors.name}</FieldError></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="g-target">Target (₹)</Label><Input id="g-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="60000" aria-invalid={!!errors.targetMinor} /><FieldError>{errors.targetMinor}</FieldError></div>
            <div className="space-y-1.5"><Label htmlFor="g-date">Target date <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="g-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.targetDate} /><FieldError>{errors.targetDate}</FieldError></div>
          </div>
          {!goal ? (
            <>
              <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Icon</legend>
                <div className="flex flex-wrap gap-2">{GOAL_ICONS.map((n) => { const I = getIcon(n); return <button key={n} type="button" aria-label={n} aria-pressed={icon === n} onClick={() => setIcon(n)} className={cn('flex size-9 items-center justify-center rounded-lg border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', icon === n ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}><I className="size-4" /></button>; })}</div>
              </fieldset>
              <fieldset className="space-y-1.5"><legend className="text-sm font-medium">Colour</legend>
                <div className="flex flex-wrap gap-2">{COLORS.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} className={cn('size-7 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', color === c && 'ring-2 ring-foreground ring-offset-2 ring-offset-card')} style={{ background: c }} />)}</div>
              </fieldset>
            </>
          ) : null}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save goal'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ContributionDialog({ goal, onClose }: { goal: GoalDTO | null; onClose: () => void }) {
  const add = useAddContribution();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [lastId, setLastId] = useState<string | null>(null);
  if ((goal?.id ?? null) !== lastId) { setLastId(goal?.id ?? null); setAmount(''); setNote(''); setDate(today()); setError(''); }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const minor = parseUserAmount(amount);
    if (minor === null) return setError('Enter an amount greater than 0.');
    if (!date) return setError('Choose a date.');
    try {
      await add.mutateAsync({ id: goal!.id, amountMinor: minor, date, ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success('Money added to your goal');
      onClose();
    } catch (err) { setError(errorMessage(err)); }
  }

  return (
    <Dialog open={!!goal} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Add to “${goal?.name ?? ''}”`} description="Record money you've set aside for this goal.">
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="c-amt">Amount (₹)</Label><Input id="c-amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="2000" autoFocus /></div>
            <div className="space-y-1.5"><Label htmlFor="c-date">Date</Label><Input id="c-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="c-note">Note <span className="font-normal text-muted-foreground">(optional)</span></Label><Input id="c-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></div>
          <FieldError>{error}</FieldError>
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={add.isPending}>{add.isPending ? 'Adding…' : 'Add money'}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GoalCard({ goal, onEdit, onAdd, onDelete }: { goal: GoalDTO; onEdit: () => void; onAdd: () => void; onDelete: () => void }) {
  const fmt = useMoney();
  const archive = useArchiveGoal();
  const removeC = useRemoveContribution();
  const [open, setOpen] = useState(false);
  const Icon = getIcon(goal.icon);
  const done = goal.status === 'completed';
  const daysLeft = goal.targetDate ? daysBetween(today(), goal.targetDate) : null;
  const left = goal.targetMinor - goal.savedMinor;

  return (
    <Card className="gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-full" style={{ background: `${goal.color}30`, color: goal.color }}><Icon className="size-5" /></span>
          <div>
            <h3 className="flex flex-wrap items-center gap-2 font-semibold">{goal.name}{goal.isDemo ? <Badge variant="demo">Demo</Badge> : null}{done ? <Badge><PartyPopper /> Reached</Badge> : null}</h3>
            <p className="text-xs text-muted-foreground">{goal.targetDate ? (daysLeft! >= 0 ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left · by ${formatDayWithYear(goal.targetDate)}` : `Target date passed (${formatDayWithYear(goal.targetDate)})`) : 'No target date'}</p>
          </div>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label={`Archive ${goal.name}`} disabled={archive.isPending} onClick={() => archive.mutate(goal.id, { onSuccess: () => toast.success('Goal archived'), onError: (e) => toast.error(errorMessage(e)) })}><Archive /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${goal.name}`} onClick={onDelete}><Trash2 className="text-destructive" /></Button>
        </div>
      </div>

      <div>
        <div className="mb-2 flex items-end justify-between">
          <p className="text-2xl font-semibold"><Money minor={goal.savedMinor} /><span className="text-sm font-normal text-muted-foreground"> of {fmt(goal.targetMinor)}</span></p>
          <span className="text-sm font-semibold">{goal.percentComplete}%</span>
        </div>
        <Progress value={goal.percentComplete} color={goal.color} className="h-2.5" label={`${goal.name}: ${goal.percentComplete}% saved`} />
        <p className="mt-2 text-sm text-muted-foreground">{done ? 'You did it! 🎉' : <><Money minor={left} /> to go</>}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={onAdd}><Plus /> Add money</Button>
        <Button size="sm" variant="outline" onClick={onEdit}>Edit</Button>
        <Button size="sm" variant="ghost" className="ml-auto" aria-expanded={open} onClick={() => setOpen((o) => !o)}>History ({goal.contributions.length}) <ChevronDown className={cn('transition-transform', open && 'rotate-180')} /></Button>
      </div>

      {open ? (
        goal.contributions.length === 0 ? <p className="text-sm text-muted-foreground">No contributions yet.</p> : (
          <ul className="divide-y rounded-lg border">
            {goal.contributions.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1"><p className="font-medium"><Money minor={c.amountMinor} tone="income" signed /></p><p className="truncate text-xs text-muted-foreground">{formatDayWithYear(c.date)}{c.note ? ` · ${c.note}` : ''}</p></div>
                <Button variant="ghost" size="icon-sm" aria-label="Remove contribution" disabled={removeC.isPending} onClick={() => removeC.mutate({ id: goal.id, cid: c.id }, { onSuccess: () => toast.success('Contribution removed'), onError: (e) => toast.error(errorMessage(e)) })}><Undo2 /></Button>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </Card>
  );
}

export function GoalsPage() {
  const { data, isPending, isError, error, refetch } = useGoals();
  const [editing, setEditing] = useState<{ open: boolean; goal: GoalDTO | null }>({ open: false, goal: null });
  const [adding, setAdding] = useState<GoalDTO | null>(null);
  const [deleting, setDeleting] = useState<GoalDTO | null>(null);
  const del = useDeleteGoal();
  const goals = data?.items ?? [];

  return (
    <div className="space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader title="Savings goals" description="Save with purpose." actions={<Button onClick={() => setEditing({ open: true, goal: null })}><Plus /> New goal</Button>} />
      {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? (
        <div className="grid gap-4 lg:grid-cols-2">{Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-56" />)}</div>
      ) : goals.length === 0 ? (
        <Card><EmptyState icon={PiggyBank} title="No savings goals yet" description="Create a goal for a trip, a gadget or an emergency fund, then track your progress." action={<Button onClick={() => setEditing({ open: true, goal: null })}><Plus /> Create your first goal</Button>} /></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {goals.map((g) => <GoalCard key={g.id} goal={g} onEdit={() => setEditing({ open: true, goal: g })} onAdd={() => setAdding(g)} onDelete={() => setDeleting(g)} />)}
        </div>
      )}
      <GoalDialog open={editing.open} onOpenChange={(o) => setEditing((s) => ({ ...s, open: o }))} goal={editing.goal} />
      <ContributionDialog goal={adding} onClose={() => setAdding(null)} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="Delete this goal?" description={deleting ? `“${deleting.name}” and its ${deleting.contributions.length} contribution${deleting.contributions.length === 1 ? '' : 's'} will be removed. Money saved here returns to your available balance.` : ''} pending={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { toast.success('Goal deleted'); setDeleting(null); }, onError: (e) => toast.error(errorMessage(e)) })} />
    </div>
  );
}
