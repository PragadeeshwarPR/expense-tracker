import type { CategoryDTO } from '@expense-tracker/shared';

import { getIcon } from '@/lib/icons';
import { cn } from '@/lib/utils';

export function CategoryIcon({ category, className, size = 'md' }: { category?: Pick<CategoryDTO, 'icon' | 'color' | 'name'>; className?: string; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = getIcon(category?.icon);
  const color = category?.color ?? '#737373';
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full', size === 'sm' ? 'size-7' : size === 'lg' ? 'size-11' : 'size-9', className)}
      style={{ backgroundColor: `${color}26`, color }}
    >
      <Icon className={size === 'sm' ? 'size-3.5' : size === 'lg' ? 'size-5' : 'size-4'} />
    </span>
  );
}
