import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { Providers } from './Providers';
import { routes } from './router';

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <Providers>
      <RouterProvider router={router} />
    </Providers>,
  );
  return router;
}

function mockHealth(body: unknown, ok = true) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify(body), { status: ok ? 200 : 503, headers: { 'Content-Type': 'application/json' } }),
  );
}

describe('App shell', () => {
  it('renders the brand, navigation and the current module', async () => {
    mockHealth({ status: 'ok', db: 'up', uptimeSeconds: 1 });
    renderAt('/');
    expect(screen.getAllByText('Expense Tracker').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /Transactions/ })).toHaveAttribute('href', '/transactions');
  });

  it('navigates between modules', async () => {
    mockHealth({ status: 'ok', db: 'up', uptimeSeconds: 1 });
    const router = renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    await userEvent.click(within(nav).getByRole('link', { name: /Budgets/ }));
    expect(router.state.location.pathname).toBe('/budgets');
    expect(screen.getByRole('heading', { level: 1, name: 'Budgets' })).toBeInTheDocument();
  });

  it('shows a 404 page for unknown routes', () => {
    mockHealth({ status: 'ok', db: 'up', uptimeSeconds: 1 });
    renderAt('/nope');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });

  it('reflects the real API health state', async () => {
    mockHealth({ status: 'ok', db: 'up', uptimeSeconds: 1 });
    renderAt('/');
    expect((await screen.findAllByText('Server connected')).length).toBeGreaterThan(0);
  });

  it('reports when the server is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    renderAt('/');
    expect((await screen.findAllByText('Server unreachable')).length).toBeGreaterThan(0);
  });
});

describe('Theme toggle', () => {
  it('switches to dark mode and persists the choice', async () => {
    mockHealth({ status: 'ok', db: 'up', uptimeSeconds: 1 });
    renderAt('/');
    await userEvent.click(screen.getByRole('button', { name: 'Change theme' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: /Dark/ }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('et-theme')).toBe('dark');
  });
});
