import { CheckCircle2 } from 'lucide-react';

import type { NavItem } from '@/app/navigation';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * Honest placeholder for modules that haven't been built yet. It describes what's coming
 * and when — it contains no controls that pretend to work.
 */
export function ModulePage({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <div className="animate-in fade-in-0 slide-in-from-bottom-2 duration-300">
      <div className="flex items-start gap-4">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <Icon className="size-6" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{item.label}</h1>
          <p className="mt-1 text-muted-foreground">{item.summary}</p>
        </div>
      </div>

      <Card className="mt-8 max-w-2xl">
        <CardHeader>
          <Badge variant="demo">Planned · Phase {item.phase}</Badge>
          <CardTitle className="mt-2 text-lg">What this module will do</CardTitle>
          <CardDescription>This screen is part of the build plan and isn&apos;t active yet.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-3">
            {item.highlights.map((h) => (
              <li key={h} className="flex items-start gap-3 text-sm">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
