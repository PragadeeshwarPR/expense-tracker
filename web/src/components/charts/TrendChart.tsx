import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { useMoney } from '@/hooks/useMoney';
import { formatMonthShort } from '@/lib/dates';

import { axisProps, CHART, ChartTooltip } from './chart-kit';

export type TrendPoint = { month: string; savedMinor: number; cumulativeMinor: number };

export function SavingsTrendChart({ points, height = 240 }: { points: TrendPoint[]; height?: number }) {
  const fmt = useMoney();
  return (
    <div role="img" aria-label="Net savings per month" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="saveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART.expense} stopOpacity={0.45} />
              <stop offset="100%" stopColor={CHART.expense} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="3 3" />
          <XAxis dataKey="month" {...axisProps} tickFormatter={formatMonthShort} />
          <YAxis {...axisProps} width={56} tickFormatter={(v: number) => fmt(v, { compact: true })} />
          <Tooltip content={<ChartTooltip format={(v) => fmt(v)} labelFormat={formatMonthShort} />} />
          <Area type="monotone" dataKey="savedMinor" name="Saved in month" stroke={CHART.income} strokeWidth={2} fill="url(#saveFill)" />
          <Area type="monotone" dataKey="cumulativeMinor" name="Running total" stroke={CHART.expense} strokeWidth={2} fill="none" strokeDasharray="5 4" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
