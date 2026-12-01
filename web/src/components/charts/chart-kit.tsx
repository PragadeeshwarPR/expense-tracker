import type { ReactNode } from 'react';

/** Shared chart styling. Colours come from CSS variables so charts follow light/dark themes. */
export const CHART = {
  expense: 'var(--primary)',
  income: 'var(--foreground)',
  grid: 'var(--border)',
  axis: 'var(--muted-foreground)',
} as const;

export const axisProps = { stroke: CHART.axis, tickLine: false, axisLine: false, fontSize: 12 } as const;

type TooltipPayload = { name?: string; value?: number; color?: string; payload?: Record<string, unknown>; dataKey?: string }[];

/** Card-styled tooltip. `format` renders each value (e.g. as ₹). */
export function ChartTooltip({ active, payload, label, format, labelFormat }: { active?: boolean; payload?: TooltipPayload; label?: string; format: (v: number) => string; labelFormat?: (l: string) => string }): ReactNode {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-card">
      {label ? <p className="mb-1 font-medium text-popover-foreground">{labelFormat ? labelFormat(label) : label}</p> : null}
      <ul className="space-y-0.5">
        {payload.map((p) => (
          <li key={String(p.dataKey ?? p.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
            <span className="tabular font-medium text-popover-foreground">{format(Number(p.value ?? 0))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
