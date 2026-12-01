import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export function StatCard({ label, icon: Icon, value, hint, loading, accent }: { label: string; icon: LucideIcon; value: ReactNode; hint?: ReactNode; loading?: boolean; accent?: boolean }) {
  return (
    <Card className={cn('gap-3 p-5', accent && 'border-primary/40 bg-accent/40')}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary/15 text-foreground"><Icon className="size-4" /></span>
      </div>
      {loading ? <Skeleton className="h-8 w-32" /> : <div className="text-2xl font-semibold tracking-tight">{value}</div>}
      {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
    </Card>
  );
}
