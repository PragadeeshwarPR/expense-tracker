import type { Granularity, SeriesPoint } from '@expense-tracker/shared';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { useMoney } from '@/hooks/useMoney';
import { formatBucket } from '@/lib/dates';

import { axisProps, CHART, ChartTooltip } from './chart-kit';

export function IncomeExpenseChart({ points, granularity, height = 260, showIncome = true }: { points: SeriesPoint[]; granularity: Granularity; height?: number; showIncome?: boolean }) {
  const fmt = useMoney();
  const total = points.reduce((s, p) => s + p.expenseMinor, 0);
  return (
    <div role="img" aria-label={`Income and expenses by ${granularity}. Total expenses ${fmt(total)}.`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={4}>
          <CartesianGrid vertical={false} stroke={CHART.grid} strokeDasharray="3 3" />
          <XAxis dataKey="bucket" {...axisProps} tickFormatter={(b: string) => formatBucket(b, granularity)} interval="preserveStartEnd" minTickGap={16} />
          <YAxis {...axisProps} width={56} tickFormatter={(v: number) => fmt(v, { compact: true })} />
          <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip format={(v) => fmt(v)} labelFormat={(l) => formatBucket(l, granularity)} />} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {showIncome ? <Bar dataKey="incomeMinor" name="Income" fill={CHART.income} radius={[4, 4, 0, 0]} maxBarSize={28} /> : null}
          <Bar dataKey="expenseMinor" name="Expenses" fill={CHART.expense} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
