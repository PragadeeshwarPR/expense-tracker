import type { ImportDTO, ImportRowDTO } from '@expense-tracker/shared';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, FileText, FileUp, History as HistoryIcon, Lock, ShieldCheck, Undo2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';

import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Money } from '@/components/common/Money';
import { EmptyState, ErrorState, errorMessage, PageHeader } from '@/components/common/states';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Segmented } from '@/components/ui/tabs-lite';
import { useCategories } from '@/hooks/useCategories';
import { ApiError } from '@/lib/api';
import { formatDayWithYear, formatDayShort, relativeTime } from '@/lib/dates';
import { cn } from '@/lib/utils';

import { useBulkInclude, useCommitImport, useDiscardImport, useImport, useImportRows, useImports, useUpdateRow, useUploadStatement, type RowFilter, type UploadResult } from './api';

/** Must not exceed the API's MAX_UPLOAD_MB (on Vercel, functions accept at most 4.5 MB per request → use 4). */
const MAX_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB) || 10;

function validateFile(file: File): string | null {
  if (!/\.(csv|txt|pdf)$/i.test(file.name)) return 'Choose a CSV or PDF statement.';
  if (file.size === 0) return 'That file is empty.';
  if (file.size > MAX_MB * 1024 * 1024) return `That file is larger than ${MAX_MB} MB.`;
  return null;
}

function Uploader({ onStaged }: { onStaged: (r: UploadResult) => void }) {
  const upload = useUploadStatement();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [needPassword, setNeedPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const choose = (f: File | undefined) => {
    if (!f) return;
    const problem = validateFile(f);
    setError(problem);
    setFile(problem ? null : f);
    setNeedPassword(/\.pdf$/i.test(f.name));
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files[0]); };

  async function submit() {
    if (!file) return;
    setError(null);
    try {
      const r = await upload.mutateAsync({ file, ...(password ? { pdfPassword: password } : {}) });
      setFile(null); setPassword(''); setNeedPassword(false);
      if (input.current) input.current.value = '';
      onStaged(r);
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'PDF_PASSWORD_REQUIRED' || e.code === 'PDF_PASSWORD_INCORRECT')) setNeedPassword(true);
      setError(errorMessage(e));
    }
  }

  return (
    <Card className="gap-4 p-5">
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn('flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors', dragging ? 'border-primary bg-accent/50' : 'border-border')}
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground"><Upload className="size-5" /></span>
        {file ? (
          <div className="flex items-center gap-2 text-sm"><FileText className="size-4" /><span className="font-medium">{file.name}</span><span className="text-muted-foreground">({(file.size / 1024).toFixed(0)} KB)</span>
            <Button variant="ghost" size="icon-sm" aria-label="Remove file" onClick={() => { setFile(null); setNeedPassword(false); setPassword(''); if (input.current) input.current.value = ''; }}><X /></Button></div>
        ) : (
          <>
            <p className="font-medium">Drag a bank statement here</p>
            <p className="text-sm text-muted-foreground">CSV or text-based PDF · up to {MAX_MB} MB</p>
          </>
        )}
        <input ref={input} id="statement-file" type="file" accept=".csv,.txt,.pdf,text/csv,application/pdf" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
        <Button variant="outline" onClick={() => input.current?.click()}><FileUp /> {file ? 'Choose a different file' : 'Browse files'}</Button>
      </div>

      {needPassword ? (
        <div className="space-y-1.5">
          <Label htmlFor="pdf-pass" className="flex items-center gap-1.5"><Lock className="size-3.5" /> PDF password <span className="font-normal text-muted-foreground">(only if your statement is protected)</span></Label>
          <Input id="pdf-pass" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Often your date of birth or customer ID" />
          <p className="text-xs text-muted-foreground">This is the PDF file's password, not your bank login. It is used once in memory to open the file and is never stored.</p>
        </div>
      ) : null}

      {error ? <Alert variant="destructive"><AlertTriangle /><span>{error}</span></Alert> : null}
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-3.5" /> Nothing is saved until you review and approve it.</p>
        <Button disabled={!file || upload.isPending} onClick={() => void submit()}>{upload.isPending ? 'Reading statement…' : 'Read statement'}</Button>
      </div>
    </Card>
  );
}

function RowItem({ row, importId }: { row: ImportRowDTO; importId: string }) {
  const { categories } = useCategories();
  const update = useUpdateRow(importId);
  const [desc, setDesc] = useState(row.description);
  // Local copies make checkbox/select feel instant; they re-sync from the server and roll back on failure.
  const [include, setInclude] = useState(row.include);
  const [categoryId, setCategoryId] = useState(row.categoryId);
  useEffect(() => setInclude(row.include), [row.include]);
  useEffect(() => setCategoryId(row.categoryId), [row.categoryId]);
  const options = categories.filter((c) => c.kind === row.type);
  const patch = (body: { include?: boolean; categoryId?: string; description?: string }) =>
    update.mutate({ rowId: row.id, ...body }, {
      onError: (e) => {
        setInclude(row.include);
        setCategoryId(row.categoryId);
        setDesc(row.description);
        toast.error(errorMessage(e));
      },
    });

  return (
    <li className={cn('grid gap-2 border-b px-4 py-3 last:border-0 md:grid-cols-[auto_5.5rem_minmax(0,1fr)_12rem_8rem] md:items-center md:gap-3', !include && 'bg-muted/40')}>
      <div className="flex items-center gap-3 md:contents">
        <input type="checkbox" className="size-4 accent-[#FACC15]" checked={include} aria-label={`Import row ${row.rowIndex + 1}: ${row.description}`} onChange={(e) => { setInclude(e.target.checked); patch({ include: e.target.checked }); }} />
        <span className="text-xs whitespace-nowrap text-muted-foreground md:text-sm">{formatDayShort(row.date)}</span>
        <div className="ml-auto md:hidden"><Money minor={row.amountMinor} tone={row.type === 'income' ? 'income' : undefined} signed={row.type === 'income'} className="text-sm font-medium" /></div>
      </div>
      <div className="min-w-0">
        <Input aria-label="Description" className="h-9" value={desc} maxLength={200} onChange={(e) => setDesc(e.target.value)} onBlur={() => { const d = desc.trim(); if (d && d !== row.description) patch({ description: d }); else setDesc(row.description); }} />
        <div className="mt-1 flex flex-wrap gap-1">
          {row.duplicate ? <Badge variant="outline" className="border-primary/60 text-accent-foreground"><AlertTriangle /> {row.duplicate.kind === 'exact' ? 'Already imported' : 'Possible duplicate'}</Badge> : null}
          {row.categorisation.method === 'none' ? <Badge variant="secondary">Needs a category</Badge> : <Badge variant="secondary" title={`Confidence ${Math.round(row.categorisation.confidence * 100)}%`}>Auto · {row.categorisation.method === 'history' ? 'from your history' : row.categorisation.method === 'user' ? 'your choice' : 'by keyword'}</Badge>}
          {row.issues.filter((i) => !i.startsWith('Already') && !i.startsWith('Looks like') && !i.startsWith('Could not categorise')).map((i) => <Badge key={i} variant="outline" className="text-destructive">{i}</Badge>)}
        </div>
      </div>
      <Select aria-label="Category" className="h-9" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); patch({ categoryId: e.target.value }); }}>
        {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </Select>
      <div className="hidden text-right md:block"><Money minor={row.amountMinor} tone={row.type === 'income' ? 'income' : undefined} signed={row.type === 'income'} className="font-medium" /></div>
    </li>
  );
}

function Review({ importId, bankHint, skipped, onDone }: { importId: string; bankHint?: string | null; skipped: UploadResult['skipped']; onDone: () => void }) {
  const imp = useImport(importId);
  const [filter, setFilter] = useState<RowFilter>('all');
  const [page, setPage] = useState(1);
  const rows = useImportRows(importId, filter, page);
  const bulk = useBulkInclude(importId);
  const commit = useCommitImport();
  const discard = useDiscardImport();
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);

  const i = imp.data;
  const pages = rows.data ? Math.max(1, Math.ceil(rows.data.total / rows.data.limit)) : 1;

  async function doCommit() {
    try {
      const r = await commit.mutateAsync(importId);
      toast.success(`${r.import.stats.committed} transaction${r.import.stats.committed === 1 ? '' : 's'} imported`);
      onDone();
    } catch (e) { toast.error(errorMessage(e)); }
  }

  if (imp.isError) return <ErrorState error={imp.error} onRetry={() => void imp.refetch()} />;
  if (!i) return <Skeleton className="h-64" />;

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <div className="space-y-4 border-b p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><FileText className="size-5" /> {i.fileName}</h2>
            <p className="text-sm text-muted-foreground">{i.period ? `${formatDayWithYear(i.period.from)} → ${formatDayWithYear(i.period.to)}` : ''}{bankHint ? ` · ${bankHint} layout` : ''} · parsed with {i.parserId}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setConfirmDiscard(true)}>Discard</Button>
            <Button disabled={i.stats.included === 0 || commit.isPending} onClick={() => void doCommit()}><CheckCircle2 /> {commit.isPending ? 'Importing…' : `Import ${i.stats.included} transaction${i.stats.included === 1 ? '' : 's'}`}</Button>
          </div>
        </div>

        {i.previouslyImported ? <Alert variant="info"><AlertTriangle /><span>This exact file was imported before. Rows you already have are marked “Already imported” and left out.</span></Alert> : null}

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[['Found', i.stats.total], ['Will import', i.stats.included], ['Duplicates', i.stats.duplicates], ['Unreadable lines', i.stats.invalid]].map(([k, v]) => (
            <div key={String(k)} className="rounded-lg bg-muted/60 px-3 py-2"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-xl font-semibold tabular">{v}</dd></div>
          ))}
        </dl>

        {skipped.length > 0 ? (
          <div className="text-sm">
            <button type="button" className="font-medium underline-offset-4 hover:underline" aria-expanded={showSkipped} onClick={() => setShowSkipped((s) => !s)}>{skipped.length}+ lines couldn&apos;t be read — {showSkipped ? 'hide' : 'show'}</button>
            {showSkipped ? <ul className="mt-2 space-y-1 rounded-lg border p-3 text-xs text-muted-foreground">{skipped.map((s, k) => <li key={k}><span className="font-medium text-foreground">{s.reason}:</span> {s.line.slice(0, 140)}</li>)}</ul> : null}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Show rows" value={filter} onChange={(f) => { setFilter(f); setPage(1); }} options={[{ value: 'all', label: 'All' }, { value: 'duplicates', label: 'Duplicates' }, { value: 'issues', label: 'Needs attention' }, { value: 'excluded', label: 'Left out' }]} />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" disabled={bulk.isPending} onClick={() => bulk.mutate({ include: true })}>Select all</Button>
            <Button size="sm" variant="ghost" disabled={bulk.isPending} onClick={() => bulk.mutate({ include: false })}>Select none</Button>
          </div>
        </div>
      </div>

      {rows.isError ? <div className="p-5"><ErrorState error={rows.error} onRetry={() => void rows.refetch()} /></div> : rows.isPending ? (
        <div className="space-y-2 p-5">{Array.from({ length: 5 }, (_, k) => <Skeleton key={k} className="h-14" />)}</div>
      ) : rows.data.items.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Nothing here" description="No rows match this filter." />
      ) : (
        <>
          <div className="hidden grid-cols-[auto_5.5rem_minmax(0,1fr)_12rem_8rem] gap-3 border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground md:grid"><span className="w-4" /><span>Date</span><span>Description</span><span>Category</span><span className="text-right">Amount</span></div>
          <ul className={cn(rows.isFetching && 'opacity-70')}>{rows.data.items.map((r) => <RowItem key={r.id} row={r} importId={importId} />)}</ul>
        </>
      )}

      {rows.data && rows.data.total > rows.data.limit ? (
        <div className="flex items-center justify-between border-t p-4"><span className="text-sm text-muted-foreground">Page {page} of {pages}</span>
          <div className="flex gap-2"><Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /> Previous</Button><Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next <ChevronRight /></Button></div></div>
      ) : null}

      <ConfirmDialog open={confirmDiscard} onOpenChange={setConfirmDiscard} title="Discard this import?" description="Nothing has been saved yet, so your transactions stay exactly as they are." confirmLabel="Discard" pending={discard.isPending} onConfirm={() => discard.mutate(importId, { onSuccess: () => { setConfirmDiscard(false); toast.success('Import discarded'); onDone(); }, onError: (e) => toast.error(errorMessage(e)) })} />
    </Card>
  );
}

function History({ onReview }: { onReview: (id: string) => void }) {
  const { data, isPending, isError, error, refetch } = useImports();
  const undo = useDiscardImport();
  const [target, setTarget] = useState<ImportDTO | null>(null);

  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><HistoryIcon className="size-4" /> Import history</CardTitle><CardDescription>Every statement you&apos;ve brought in.</CardDescription></CardHeader>
      <CardContent>
        {isError ? <ErrorState error={error} onRetry={() => void refetch()} /> : isPending ? <Skeleton className="h-24" /> : data.items.length === 0 ? (
          <EmptyState icon={FileUp} title="No imports yet" description="Your imported statements will be listed here." className="py-8" />
        ) : (
          <ul className="divide-y">
            {data.items.map((imp) => (
              <li key={imp.id} className="flex flex-wrap items-center gap-3 py-3">
                <FileText className="size-5 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{imp.fileName}</p>
                  <p className="text-xs text-muted-foreground">{imp.status === 'committed' ? `${imp.stats.committed} imported` : `${imp.stats.included} of ${imp.stats.total} selected`} · {imp.adapter.toUpperCase()} · {relativeTime(imp.createdAt)}</p>
                </div>
                <Badge variant={imp.status === 'committed' ? 'default' : 'outline'}>{imp.status === 'committed' ? 'Imported' : 'Awaiting review'}</Badge>
                {imp.status === 'staged' ? <Button size="sm" variant="outline" onClick={() => onReview(imp.id)}>Review</Button> : null}
                {imp.status === 'committed' ? <Button size="sm" variant="ghost" onClick={() => setTarget(imp)}><Undo2 /> Undo</Button> : <Button size="sm" variant="ghost" onClick={() => setTarget(imp)}>Discard</Button>}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <ConfirmDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} title={target?.status === 'committed' ? 'Undo this import?' : 'Discard this import?'} description={target?.status === 'committed' ? `The ${target.stats.committed} transactions imported from ${target.fileName} will be removed. Anything you added by hand stays.` : 'Nothing has been saved, so your transactions are unaffected.'} confirmLabel={target?.status === 'committed' ? 'Undo import' : 'Discard'} pending={undo.isPending} onConfirm={() => target && undo.mutate(target.id, { onSuccess: (r) => { toast.success(r.removedTransactions ? `Removed ${r.removedTransactions} transactions` : 'Import discarded'); setTarget(null); }, onError: (e) => toast.error(errorMessage(e)) })} />
    </Card>
  );
}

export function ImportPage() {
  const [active, setActive] = useState<{ id: string; bankHint?: string | null; skipped: UploadResult['skipped'] } | null>(null);
  const [done, setDone] = useState(false);

  return (
    <div className="space-y-5 animate-in fade-in-0 duration-300">
      <PageHeader title="Import" description="Bring in bank statements instead of typing every transaction." />

      {done ? (
        <Alert variant="success"><CheckCircle2 /><span>Import complete. <Link to="/transactions" className="font-medium underline">View your transactions</Link> or <Link to="/" className="font-medium underline">go to the dashboard</Link>.</span></Alert>
      ) : null}

      {active ? (
        <Review importId={active.id} bankHint={active.bankHint} skipped={active.skipped} onDone={() => { setActive(null); setDone(true); }} />
      ) : (
        <>
          <Uploader onStaged={(r) => { setDone(false); setActive({ id: r.import.id, bankHint: r.bankHint, skipped: r.skipped }); }} />
          <Card className="gap-2 p-5 text-sm">
            <h3 className="font-semibold">How it works</h3>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Download a statement from your bank&apos;s net-banking site or app (CSV works best; PDFs must contain real text, not a scan).</li>
              <li>Upload it here. We read the table, spot merchants and suggest categories. UPI apps (GPay, PhonePe, BHIM) appear in your bank statement as UPI lines.</li>
              <li>Review the preview, fix anything, and approve. Likely duplicates are left out by default.</li>
            </ol>
            <p className="mt-1 text-xs text-muted-foreground">Different banks format statements differently, so always skim the preview. We never ask for your bank login, card number or UPI PIN.</p>
          </Card>
        </>
      )}
      <History onReview={(id) => { setDone(false); setActive({ id, skipped: [] }); }} />
    </div>
  );
}
