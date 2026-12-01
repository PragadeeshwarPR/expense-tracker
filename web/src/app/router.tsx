import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';

import { AppShell } from '@/components/layout/AppShell';
import { Skeleton } from '@/components/ui/skeleton';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { PublicOnly, RequireAuth } from '@/features/auth/guards';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';

import { NotFoundPage } from './NotFoundPage';

// Heavy pages (charts, import tooling) load on demand to keep the first load fast.
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const TransactionsPage = lazy(() => import('@/features/transactions/TransactionsPage').then((m) => ({ default: m.TransactionsPage })));
const ImportPage = lazy(() => import('@/features/import/ImportPage').then((m) => ({ default: m.ImportPage })));
const BudgetsPage = lazy(() => import('@/features/budgets/BudgetsPage').then((m) => ({ default: m.BudgetsPage })));
const AnalyticsPage = lazy(() => import('@/features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })));
const GoalsPage = lazy(() => import('@/features/goals/GoalsPage').then((m) => ({ default: m.GoalsPage })));
const AssistantPage = lazy(() => import('@/features/assistant/AssistantPage').then((m) => ({ default: m.AssistantPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));

const page = (node: ReactNode) => (
  <Suspense fallback={<div className="space-y-4" role="status" aria-label="Loading page"><Skeleton className="h-10 w-56" /><Skeleton className="h-40" /><Skeleton className="h-64" /></div>}>{node}</Suspense>
);

export const routes: RouteObject[] = [
  // Reached from the emailed link with a temporary recovery session, so it sits outside both guards.
  { path: '/reset-password', element: <ResetPasswordPage /> },
  {
    element: <PublicOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/forgot-password', element: <ForgotPasswordPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: page(<DashboardPage />) },
          { path: '/transactions', element: page(<TransactionsPage />) },
          { path: '/import', element: page(<ImportPage />) },
          { path: '/budgets', element: page(<BudgetsPage />) },
          { path: '/analytics', element: page(<AnalyticsPage />) },
          { path: '/goals', element: page(<GoalsPage />) },
          { path: '/assistant', element: page(<AssistantPage />) },
          { path: '/settings', element: page(<SettingsPage />) },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
