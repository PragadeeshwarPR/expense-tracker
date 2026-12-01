import type { BudgetStatusDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { invalidateMoneyData } from '@/lib/query';

export const useBudgets = (month: string) =>
  useQuery({ queryKey: ['budgets', month], queryFn: () => apiFetch<{ month: string; items: BudgetStatusDTO[] }>(`/budgets?month=${month}`) });

export function useSaveBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id?: string; month?: string; categoryId?: string | null; limitMinor: number; alertThresholdPct?: number }) =>
      id ? apiFetch<BudgetStatusDTO>(`/budgets/${id}`, { method: 'PATCH', body: { limitMinor: body.limitMinor, alertThresholdPct: body.alertThresholdPct } }) : apiFetch<BudgetStatusDTO>('/budgets', { method: 'POST', body }),
    onSuccess: () => invalidateMoneyData(qc),
  });
}

export function useDeleteBudget() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => apiFetch<void>(`/budgets/${id}`, { method: 'DELETE' }), onSuccess: () => invalidateMoneyData(qc) });
}

export function useCopyBudgets() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { fromMonth: string; toMonth: string }) => apiFetch<{ created: number; skipped: number }>('/budgets/copy', { method: 'POST', body }),
    onSuccess: () => invalidateMoneyData(qc),
  });
}
