import type { UserDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { invalidateMoneyData } from '@/lib/query';

export function useMe() {
  const { status } = useAuth();
  return useQuery({ queryKey: ['me'], queryFn: () => apiFetch<UserDTO>('/me'), enabled: status === 'signedIn', staleTime: 5 * 60_000 });
}

type ProfilePatch = {
  displayName?: string;
  preferences?: { theme?: UserDTO['preferences']['theme']; currency?: UserDTO['preferences']['currency']; notifications?: Partial<UserDTO['preferences']['notifications']> };
};

export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ProfilePatch) => apiFetch<UserDTO>('/me', { method: 'PATCH', body: patch }),
    onSuccess: (me) => qc.setQueryData(['me'], me),
  });
}

export function useLoadDemoData() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => apiFetch<{ transactions: number }>('/me/demo-data', { method: 'POST' }), onSuccess: () => invalidateMoneyData(qc) });
}

export function useRemoveDemoData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ transactions: number; budgets: number; goals: number }>('/me/demo-data', { method: 'DELETE' }),
    onSuccess: () => invalidateMoneyData(qc),
  });
}

/** `identityDeleted` is false when the server has no Supabase service key, so the login itself remains. */
export const deleteAccountData = () => apiFetch<{ deleted: boolean; identityDeleted: boolean }>('/me', { method: 'DELETE' });
