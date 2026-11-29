import { createBrowserRouter, type RouteObject } from 'react-router';

import { AppShell } from '@/components/layout/AppShell';
import { ModulePage } from '@/features/placeholder/ModulePage';

import { NAV_ITEMS } from './navigation';
import { NotFoundPage } from './NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      ...NAV_ITEMS.map((item) => ({
        path: item.path,
        element: <ModulePage item={item} />,
      })),
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
