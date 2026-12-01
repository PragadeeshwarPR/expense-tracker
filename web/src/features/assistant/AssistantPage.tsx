import { BotMessageSquare, Loader2, MessageSquarePlus, Send, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { toast } from 'sonner';

import { ErrorState, errorMessage, PageHeader } from '@/components/common/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import { useAssistantStatus, useConversation, useConversations, useCreateConversation, useDeleteConversation, useSendMessage } from './api';

const SUGGESTIONS = [
  'How much did I spend this month?',
  'Which category consumes most of my money?',
  'How much did I spend on food this month?',
  'Am I exceeding my budget?',
  'How much can I save this month?',
];

function Thread({ id, onFirstSend }: { id: string; onFirstSend?: never }) {
  void onFirstSend;
  const convo = useConversation(id);
  const send = useSendMessage(id);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [convo.data?.messages.length, pending]);

  async function submit(content: string) {
    const c = content.trim();
    if (!c || send.isPending) return;
    setError(null);
    setPending(c);
    setText('');
    try {
      await send.mutateAsync(c);
    } catch (e) {
      setText(c);
      setError(errorMessage(e));
    } finally {
      setPending(null);
    }
  }
  const onSubmit = (e: FormEvent) => { e.preventDefault(); void submit(text); };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(text); } };

  if (convo.isError) return <ErrorState error={convo.error} onRetry={() => void convo.refetch()} />;
  const messages = convo.data?.messages ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
        {convo.isPending ? <Skeleton className="h-20 w-2/3" /> : messages.length === 0 && !pending ? (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground"><Sparkles className="size-6" /></span>
            <div><h2 className="text-lg font-semibold">Ask about your own money</h2><p className="mt-1 text-sm text-muted-foreground">Answers come from your actual transactions, budgets and goals — nothing is made up, and nobody else&apos;s data is ever used.</p></div>
            <div className="flex flex-wrap justify-center gap-2">{SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => void submit(s)} className="rounded-full border bg-card px-3 py-1.5 text-sm hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">{s}</button>)}</div>
          </div>
        ) : null}
        {[...messages.map((m) => ({ role: m.role, content: m.content, key: m.createdAt + m.role })), ...(pending ? [{ role: 'user' as const, content: pending, key: 'pending' }] : [])].map((m) => (
          <div key={m.key} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
            <div className={cn('max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap', m.role === 'user' ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md border bg-card')}>{m.content}</div>
          </div>
        ))}
        {send.isPending ? <div className="flex justify-start"><div className="flex items-center gap-2 rounded-2xl rounded-bl-md border bg-card px-4 py-2.5 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Looking at your numbers…</div></div> : null}
        <div ref={bottom} />
      </div>
      <form onSubmit={onSubmit} className="border-t p-3 sm:p-4">
        {error ? <Alert variant="destructive" className="mb-3">{error}</Alert> : null}
        <div className="flex items-end gap-2">
          <Textarea aria-label="Ask a question" rows={1} className="max-h-32 min-h-10 resize-none" placeholder="e.g. How much did I spend on food this month?" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
          <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() || send.isPending}><Send /></Button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">AI can make mistakes — check important numbers on the Dashboard. This is general guidance, not financial advice.</p>
      </form>
    </div>
  );
}

export function AssistantPage() {
  const status = useAssistantStatus();
  const list = useConversations();
  const create = useCreateConversation();
  const del = useDeleteConversation();
  const [activeId, setActiveId] = useState<string | null>(null);

  // Open the most recent conversation by default, or create one on first visit.
  useEffect(() => {
    if (activeId || !status.data?.enabled || !list.data) return;
    if (list.data.items[0]) setActiveId(list.data.items[0].id);
    else if (!create.isPending && !create.isSuccess) create.mutate(undefined, { onSuccess: (c) => setActiveId(c.id), onError: (e) => toast.error(errorMessage(e)) });
  }, [activeId, status.data, list.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (status.isError) return <ErrorState error={status.error} onRetry={() => void status.refetch()} />;

  return (
    <div className="animate-in fade-in-0 duration-300">
      <PageHeader
        title="Assistant"
        description="Ask questions about your own money."
        actions={status.data?.enabled ? <Button variant="outline" disabled={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (c) => setActiveId(c.id), onError: (e) => toast.error(errorMessage(e)) })}><MessageSquarePlus /> New chat</Button> : undefined}
      />
      {status.isPending ? <Skeleton className="h-96" /> : !status.data.enabled ? (
        <Card className="max-w-2xl gap-3 p-6">
          <div className="flex items-center gap-3"><span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground"><BotMessageSquare className="size-5" /></span><h2 className="font-semibold">The assistant isn&apos;t switched on for this server</h2></div>
          <p className="text-sm text-muted-foreground">It needs a Gemini API key on the server. Whoever runs the API can set <code className="rounded bg-muted px-1">GEMINI_API_KEY</code> (see the README) and restart it. Keys are only ever kept on the server — never in the browser.</p>
        </Card>
      ) : (
        <Card className="grid h-[calc(100dvh-14rem)] min-h-[28rem] gap-0 overflow-hidden p-0 md:grid-cols-[16rem_1fr]">
          <aside className="hidden min-h-0 flex-col border-r md:flex">
            <p className="px-4 py-3 text-xs font-medium text-muted-foreground">Conversations</p>
            <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {list.data?.items.map((c) => (
                <li key={c.id} className="group flex items-center">
                  <button type="button" onClick={() => setActiveId(c.id)} aria-current={c.id === activeId} className={cn('min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-sm hover:bg-muted', c.id === activeId && 'bg-muted font-medium')}>{c.title}</button>
                  <Button variant="ghost" size="icon-sm" className="opacity-0 group-focus-within:opacity-100 group-hover:opacity-100" aria-label={`Delete chat ${c.title}`} onClick={() => del.mutate(c.id, { onSuccess: () => { if (activeId === c.id) setActiveId(null); toast.success('Chat deleted'); } })}><Trash2 /></Button>
                </li>
              ))}
            </ul>
          </aside>
          <section className="min-h-0">{activeId ? <Thread key={activeId} id={activeId} /> : <div className="p-6"><Skeleton className="h-20 w-2/3" /></div>}</section>
        </Card>
      )}
    </div>
  );
}
