import type { QueryClient } from '@tanstack/react-query';

/** After any change to money data, everything derived from it must refresh. */
export function invalidateMoneyData(qc: QueryClient) {
  for (const key of ['transactions', 'dashboard', 'budgets', 'analytics', 'notifications', 'goals', 'imports', 'me']) {
    void qc.invalidateQueries({ queryKey: [key] });
  }
}

export function toQueryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}
