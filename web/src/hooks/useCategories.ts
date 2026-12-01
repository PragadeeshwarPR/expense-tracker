import type { CategoryDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useAuth } from '@/lib/auth';
import { apiFetch } from '@/lib/api';

export function useCategories() {
  const { status } = useAuth();
  const q = useQuery({ queryKey: ['categories'], queryFn: () => apiFetch<{ items: CategoryDTO[] }>('/categories'), enabled: status === 'signedIn', staleTime: 5 * 60_000 });
  const items = q.data?.items;
  const byId = useMemo(() => new Map((items ?? []).map((c) => [c.id, c])), [items]);
  return { ...q, categories: items ?? [], byId };
}

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; kind: 'expense' | 'income'; icon?: string; color?: string; keywords?: string[] }) => apiFetch<CategoryDTO>('/categories', { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['categories'] }),
  });
}
