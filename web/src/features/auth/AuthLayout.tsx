import { BRAND } from '@expense-tracker/shared';
import { ShieldCheck, Sparkles, TrendingUp } from 'lucide-react';
import type { ReactNode } from 'react';

import { Alert } from '@/components/ui/alert';
import { LogoMark } from '@/components/layout/Logo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { useAuth } from '@/lib/auth';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  const { client } = useAuth();
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <LogoMark className="size-10" />
          <span className="text-lg font-semibold tracking-tight">{BRAND.name}</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">
            Spend smarter.
            <br />
            <span className="text-primary">Save better.</span>
          </h2>
          <ul className="mt-8 space-y-5 text-sidebar-muted">
            <li className="flex gap-3"><TrendingUp className="mt-0.5 size-5 shrink-0 text-primary" /> See income, spending and savings in one clear dashboard.</li>
            <li className="flex gap-3"><Sparkles className="mt-0.5 size-5 shrink-0 text-primary" /> Import bank statements instead of typing every transaction.</li>
            <li className="flex gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" /> We never ask for UPI PINs or bank passwords.</li>
          </ul>
        </div>
        <p className="text-xs text-sidebar-muted">© {new Date().getFullYear()} {BRAND.name}</p>
        <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full bg-primary/10 blur-3xl" />
      </aside>

      <main className="flex flex-col px-4 py-6 sm:px-10">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="flex items-center gap-2 lg:hidden"><LogoMark className="size-8" /><span className="font-semibold">{BRAND.name}</span></div>
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 mb-6 text-sm text-muted-foreground">{subtitle}</p>
          {!client.configured ? (
            <Alert variant="info" className="mb-5">
              <ShieldCheck />
              <div>
                <p className="font-medium">Sign-in isn&apos;t set up yet</p>
                <p className="mt-1">Add your Supabase project URL and anon key (<code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>) to <code>web/.env</code> and restart. See the README.</p>
              </div>
            </Alert>
          ) : null}
          {children}
        </div>
      </main>
    </div>
  );
}
