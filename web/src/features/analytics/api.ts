import type { CategoryTotalDTO, Granularity, SeriesPoint } from '@expense-tracker/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';

export const useSeries = (from: string, to: string, granularity: Granularity) =>
  useQuery({ queryKey: ['analytics', 'series', from, to, granularity], queryFn: () => apiFetch<{ points: SeriesPoint[] }>(`/analytics/series?from=${from}&to=${to}&granularity=${granularity}`), placeholderData: keepPreviousData });

export const useCategoryComparison = (from: string, to: string) =>
  useQuery({ queryKey: ['analytics', 'categories', from, to], queryFn: () => apiFetch<{ items: CategoryTotalDTO[] }>(`/analytics/categories?from=${from}&to=${to}`), placeholderData: keepPreviousData });

export type SavingsPoint = { month: string; incomeMinor: number; expenseMinor: number; savedMinor: number; savingsRatePct: number | null; cumulativeMinor: number };
export const useSavingsTrend = (month: string, months: number) =>
  useQuery({ queryKey: ['analytics', 'savings', month, months], queryFn: () => apiFetch<{ points: SavingsPoint[] }>(`/analytics/savings-trend?month=${month}&months=${months}`), placeholderData: keepPreviousData });
