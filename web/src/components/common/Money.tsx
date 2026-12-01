import { cn } from '@/lib/utils';
import { useMoney } from '@/hooks/useMoney';

/** Renders an amount in the user's currency. `tone` colours income/expense. */
export function Money({ minor, tone, compact, className, signed }: { minor: number; tone?: 'income' | 'expense' | 'auto'; compact?: boolean; className?: string; signed?: boolean }) {
  const fmt = useMoney();
  const color = tone === 'income' ? 'text-positive' : tone === 'expense' ? 'text-negative' : tone === 'auto' ? (minor >= 0 ? 'text-positive' : 'text-negative') : '';
  const sign = signed ? (tone === 'income' ? '+' : tone === 'expense' ? '−' : minor < 0 ? '−' : '+') : minor < 0 ? '−' : '';
  return <span className={cn('tabular whitespace-nowrap', color, className)}>{sign}{fmt(Math.abs(minor), { compact })}</span>;
}
