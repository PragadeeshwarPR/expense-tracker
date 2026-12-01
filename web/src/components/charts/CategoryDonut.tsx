import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

import { useMoney } from '@/hooks/useMoney';

import { ChartTooltip } from './chart-kit';

export type Slice = { id: string; name: string; value: number; color: string };

export function CategoryDonut({ data, centerLabel, height = 220 }: { data: Slice[]; centerLabel?: string; height?: number }) {
  const fmt = useMoney();
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative" role="img" aria-label={`Spending by category. Total ${fmt(total)}.`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={data.length > 1 ? 2 : 0} stroke="none" startAngle={90} endAngle={-270}>
            {data.map((d) => <Cell key={d.id} fill={d.color} />)}
          </Pie>
          <Tooltip content={<ChartTooltip format={(v) => fmt(v)} />} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xs text-muted-foreground">{centerLabel ?? 'Total'}</span>
        <span className="tabular text-lg font-semibold">{fmt(total, { compact: true })}</span>
      </div>
    </div>
  );
}
