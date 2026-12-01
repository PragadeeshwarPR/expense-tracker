import type { GoalDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { invalidateMoneyData } from '@/lib/query';

export const useGoals = () => useQuery({ queryKey: ['goals'], queryFn: () => apiFetch<{ items: GoalDTO[] }>('/goals') });

function useGoalMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidateMoneyData(qc) });
}

export const useSaveGoal = () =>
  useGoalMutation(({ id, ...body }: { id?: string; name: string; targetMinor: number; targetDate?: string | null; icon?: string; color?: string }) =>
    id ? apiFetch<GoalDTO>(`/goals/${id}`, { method: 'PATCH', body: { name: body.name, targetMinor: body.targetMinor, targetDate: body.targetDate ?? null } }) : apiFetch<GoalDTO>('/goals', { method: 'POST', body: { ...body, targetDate: body.targetDate || undefined } }),
  );
export const useArchiveGoal = () => useGoalMutation((id: string) => apiFetch<GoalDTO>(`/goals/${id}`, { method: 'PATCH', body: { status: 'archived' } }));
export const useDeleteGoal = () => useGoalMutation((id: string) => apiFetch<void>(`/goals/${id}`, { method: 'DELETE' }));
export const useAddContribution = () =>
  useGoalMutation(({ id, ...body }: { id: string; amountMinor: number; date: string; note?: string }) => apiFetch<GoalDTO>(`/goals/${id}/contributions`, { method: 'POST', body }));
export const useRemoveContribution = () =>
  useGoalMutation(({ id, cid }: { id: string; cid: string }) => apiFetch<GoalDTO>(`/goals/${id}/contributions/${cid}`, { method: 'DELETE' }));
