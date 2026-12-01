import type { ConversationDTO, ConversationSummaryDTO } from '@expense-tracker/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';

export const useAssistantStatus = () => useQuery({ queryKey: ['assistant', 'status'], queryFn: () => apiFetch<{ enabled: boolean }>('/assistant/status'), staleTime: 5 * 60_000 });
export const useConversations = () => useQuery({ queryKey: ['assistant', 'list'], queryFn: () => apiFetch<{ items: ConversationSummaryDTO[] }>('/assistant/conversations') });
export const useConversation = (id: string | null) => useQuery({ queryKey: ['assistant', 'one', id], queryFn: () => apiFetch<ConversationDTO>(`/assistant/conversations/${id}`), enabled: !!id });

export function useCreateConversation() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => apiFetch<ConversationDTO>('/assistant/conversations', { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['assistant', 'list'] }) });
}

export function useSendMessage(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (content: string) => apiFetch<ConversationDTO>(`/assistant/conversations/${id}/messages`, { method: 'POST', body: { content } }),
    onSuccess: (convo) => {
      qc.setQueryData(['assistant', 'one', id], convo);
      void qc.invalidateQueries({ queryKey: ['assistant', 'list'] });
    },
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => apiFetch<void>(`/assistant/conversations/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['assistant'] }) });
}
