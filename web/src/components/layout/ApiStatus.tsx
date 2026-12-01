import { useQuery } from '@tanstack/react-query';

import { getHealth } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Live indicator backed by GET /api/v1/health — reflects the real API and database state. */
export function ApiStatus({ className }: { className?: string }) {
  const { data, isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
    refetchInterval: 60_000,
    retry: false,
  });

  const state = isPending ? 'checking' : isError ? 'offline' : data.db !== 'up' || (data.auth && data.auth !== 'ok') ? 'degraded' : 'online';
  const label = {
    checking: 'Checking server…',
    online: 'Server connected',
    degraded: 'Service degraded',
    offline: 'Server unreachable',
  }[state];

  return (
    <div role="status" className={cn('flex items-center gap-2 text-xs text-sidebar-muted', className)}>
      <span
        className={cn(
          'size-2 rounded-full',
          state === 'online' && 'bg-green-400',
          state === 'degraded' && 'bg-primary',
          state === 'offline' && 'bg-red-400',
          state === 'checking' && 'animate-pulse bg-sidebar-muted',
        )}
      />
      {label}
    </div>
  );
}
