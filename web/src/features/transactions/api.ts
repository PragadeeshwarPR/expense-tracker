import type { Paginated, TransactionCreateInput, TransactionDTO, TransactionListQuery, TransactionUpdateInput } from '@expense-tracker/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { invalidateMoneyData, toQueryString } from '@/lib/query';

export type TransactionPage = Paginated<TransactionDTO> & { totals: { incomeMinor: number; expenseMinor: number } };
export type TransactionFilters = Partial<Pick<TransactionListQuery, 'q' | 'from' | 'to' | 'type' | 'categoryId' | 'paymentMethod' | 'sort' | 'page' | 'limit'>>;

export function useTransactions(filters: TransactionFilters) {
  return useQuery({
    queryKey: ['transactions', filters],
    queryFn: () => apiFetch<TransactionPage>(`/transactions${toQueryString(filters)}`),
    placeholderData: keepPreviousData,
  });
}

export function useSaveTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: TransactionCreateInput | TransactionUpdateInput }) =>
      id ? apiFetch<TransactionDTO>(`/transactions/${id}`, { method: 'PATCH', body: input }) : apiFetch<TransactionDTO>('/transactions', { method: 'POST', body: input }),
    onSuccess: () => invalidateMoneyData(qc),
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => apiFetch<void>(`/transactions/${id}`, { method: 'DELETE' }), onSuccess: () => invalidateMoneyData(qc) });
}
