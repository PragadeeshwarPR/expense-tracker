import { cn } from '@/lib/utils';

type Props = { value: number; className?: string; barClassName?: string; label?: string; color?: string };

/** Accessible progress bar. `value` is a percentage (clamped to 0–100). */
export function Progress({ value, className, barClassName, label, color }: Props) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label} className={cn('h-2 w-full overflow-hidden rounded-full bg-secondary', className)}>
      <div className={cn('h-full rounded-full bg-primary transition-[width] duration-500 ease-out', barClassName)} style={{ width: `${v}%`, ...(color ? { backgroundColor: color } : {}) }} />
    </div>
  );
}
