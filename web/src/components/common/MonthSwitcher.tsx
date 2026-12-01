import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { addMonths, currentMonth, formatMonthLong } from '@/lib/dates';

export function MonthSwitcher({ month, onChange, allowFuture = false }: { month: string; onChange: (m: string) => void; allowFuture?: boolean }) {
  const isCurrent = month >= currentMonth();
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border bg-card p-1 shadow-xs">
      <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => onChange(addMonths(month, -1))}><ChevronLeft /></Button>
      <button type="button" className="min-w-36 px-2 text-center text-sm font-medium" onClick={() => onChange(currentMonth())} title="Jump to this month" aria-live="polite">
        {formatMonthLong(month)}
      </button>
      <Button variant="ghost" size="icon-sm" aria-label="Next month" disabled={!allowFuture && isCurrent} onClick={() => onChange(addMonths(month, 1))}><ChevronRight /></Button>
    </div>
  );
}
