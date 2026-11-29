import { BRAND } from '@expense-tracker/shared';

import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn('size-8', className)}>
      <rect width="32" height="32" rx="9" fill="#FACC15" />
      <path
        d="M8.5 20.5 13.5 15l3.5 3.5 6.5-7"
        fill="none"
        stroke="#171717"
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      <div className="leading-tight">
        <div className="text-[15px] font-semibold tracking-tight">{BRAND.name}</div>
        <div className="text-[11px] text-sidebar-muted">{BRAND.tagline}</div>
      </div>
    </div>
  );
}
