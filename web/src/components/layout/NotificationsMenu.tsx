import { Bell, CheckCheck, Target, PiggyBank, FileUp, Info } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useMarkRead, useNotifications } from '@/features/notifications/api';
import { relativeTime } from '@/lib/dates';
import { cn } from '@/lib/utils';

const ICONS = { budget_threshold: Target, budget_exceeded: Target, goal_milestone: PiggyBank, import_complete: FileUp, system: Info } as const;

export function NotificationsMenu() {
  const { data } = useNotifications();
  const mark = useMarkRead();
  const unread = data?.unread ?? 0;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell />
          {unread > 0 ? <span className="absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-bold text-primary-foreground">{unread > 9 ? '9+' : unread}</span> : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 ? (
            <button type="button" className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => mark.mutate('all')}>
              <CheckCheck className="size-3.5" /> Mark all read
            </button>
          ) : null}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {!data?.items.length ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            <ul>
              {data.items.map((n) => {
                const Icon = ICONS[n.type];
                return (
                  <li key={n.id}>
                    <button type="button" onClick={() => !n.readAt && mark.mutate(n.id)} className={cn('flex w-full gap-3 border-b px-4 py-3 text-left last:border-0 hover:bg-muted/60', !n.readAt && 'bg-accent/40')}>
                      <Icon className={cn('mt-0.5 size-4 shrink-0', n.type === 'budget_exceeded' ? 'text-negative' : 'text-muted-foreground')} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{n.title}</span>
                          <span className="shrink-0 text-[11px] text-muted-foreground">{relativeTime(n.createdAt)}</span>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">{n.body}</span>
                      </span>
                      {!n.readAt ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
