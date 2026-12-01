import type { DashboardDTO } from '@expense-tracker/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';

export const useDashboard = (month: string) =>
  useQuery({ queryKey: ['dashboard', month], queryFn: () => apiFetch<DashboardDTO>(`/dashboard?month=${month}`), placeholderData: keepPreviousData });
