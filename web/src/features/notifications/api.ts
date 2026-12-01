import type { NotificationDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function useNotifications() {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<{ items: NotificationDTO[]; unread: number }>('/notifications'),
    enabled: status === 'signedIn',
    refetchInterval: 60_000,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string | 'all'): Promise<void> => {
      if (id === 'all') await apiFetch<void>('/notifications/read-all', { method: 'POST' });
      else await apiFetch<NotificationDTO>(`/notifications/${id}`, { method: 'PATCH', body: {} });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
