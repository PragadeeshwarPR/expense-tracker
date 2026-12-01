import type { ImportDTO, ImportRowDTO, Paginated } from '@expense-tracker/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import { invalidateMoneyData, toQueryString } from '@/lib/query';

export type RowFilter = 'all' | 'duplicates' | 'excluded' | 'issues';

export const useImports = () => useQuery({ queryKey: ['imports', 'list'], queryFn: () => apiFetch<{ items: ImportDTO[] }>('/imports') });
export const useImport = (id: string | null) => useQuery({ queryKey: ['imports', 'one', id], queryFn: () => apiFetch<ImportDTO>(`/imports/${id}`), enabled: !!id });
export const useImportRows = (id: string | null, filter: RowFilter, page: number, limit = 50) =>
  useQuery({
    queryKey: ['imports', 'rows', id, filter, page],
    queryFn: () => apiFetch<Paginated<ImportRowDTO>>(`/imports/${id}/rows${toQueryString({ filter, page, limit })}`),
    enabled: !!id,
    placeholderData: keepPreviousData,
  });

export type UploadResult = { import: ImportDTO; bankHint: string | null; skipped: { line: string; reason: string }[] };

export function useUploadStatement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, pdfPassword }: { file: File; pdfPassword?: string }) => {
      const form = new FormData();
      form.set('file', file);
      if (pdfPassword) form.set('pdfPassword', pdfPassword);
      return apiFetch<UploadResult>('/imports', { method: 'POST', body: form });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['imports'] }),
  });
}

export function useUpdateRow(importId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ rowId, ...body }: { rowId: string; include?: boolean; categoryId?: string; description?: string; type?: 'expense' | 'income' }) =>
      apiFetch<ImportRowDTO>(`/imports/${importId}/rows/${rowId}`, { method: 'PATCH', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['imports'] }),
  });
}

export function useBulkInclude(importId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { include: boolean; onlyDuplicates?: boolean }) => apiFetch<ImportDTO>(`/imports/${importId}/rows/bulk`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['imports'] }),
  });
}

export function useCommitImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ import: ImportDTO; skippedAsDuplicates: number }>(`/imports/${id}/commit`, { method: 'POST' }),
    onSuccess: () => invalidateMoneyData(qc),
  });
}

export function useDiscardImport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch<{ removedTransactions: number }>(`/imports/${id}`, { method: 'DELETE' }),
    onSuccess: (_r, id) => {
      // The import no longer exists: drop its cached queries so nothing tries to refetch a 404.
      qc.removeQueries({ queryKey: ['imports', 'one', id] });
      qc.removeQueries({ queryKey: ['imports', 'rows', id] });
      invalidateMoneyData(qc);
    },
  });
}
