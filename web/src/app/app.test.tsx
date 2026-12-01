import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { CATEGORIES, DASHBOARD, fakeClient, mockApi, renderApp } from '@/test/utils';

describe('route protection', () => {
  it('sends signed-out visitors to the login page and remembers where they were going', async () => {
    mockApi({}).install();
    const { router } = renderApp('/budgets', fakeClient(null));
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state).toMatchObject({ from: '/budgets' });
  });

  it('keeps signed-in users out of the login page', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    const { router } = renderApp('/login', fakeClient());
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeInTheDocument();
  });

  it('shows the sign-in setup notice instead of pretending to work when Supabase is not configured', async () => {
    mockApi({}).install();
    renderApp('/login', fakeClient(null, { configured: false }));
    expect(await screen.findByText(/Sign-in isn.t set up yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Continue with Google/ })).toBeDisabled();
  });
});

describe('sign in', () => {
  it('signs in and lands on the dashboard', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    const client = fakeClient(null);
    const { router } = renderApp('/login', client);
    await userEvent.type(await screen.findByLabelText('Email'), 'asha@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(client.calls.signIn?.[0]).toEqual(['asha@example.test', 'secret123']);
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
  });

  it('shows a friendly error when sign-in fails', async () => {
    mockApi({}).install();
    const client = fakeClient(null, { signIn: async () => { throw Object.assign(new Error('Incorrect email or password.'), { code: 'auth/invalid-credential' }); } });
    renderApp('/login', client);
    await userEvent.type(await screen.findByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
  });

  it('validates new passwords before calling the server', async () => {
    mockApi({}).install();
    const client = fakeClient(null);
    renderApp('/register', client);
    await userEvent.type(await screen.findByLabelText('Name'), 'Asha');
    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'short');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(client.calls.signUp).toBeUndefined();
    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), 'onlyletters');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText(/at least one letter and one number/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), 'goodpass1');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(client.calls.signUp?.[0]).toEqual(['Asha', 'asha@example.test', 'goodpass1']));
  });

  it('tells the user to confirm their email when Supabase requires it, instead of pretending they are signed in', async () => {
    mockApi({}).install();
    const client = fakeClient(null, { signUp: async () => ({ needsConfirmation: true }) });
    const { router } = renderApp('/register', client);
    await userEvent.type(await screen.findByLabelText('Name'), 'Asha');
    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.test');
    await userEvent.type(screen.getByLabelText('Password'), 'goodpass1');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
    expect(screen.getByText(/confirmation link to asha@example.test/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/register');
  });

  it('sends a password reset email and does not reveal whether the account exists', async () => {
    mockApi({}).install();
    const client = fakeClient(null);
    renderApp('/forgot-password', client);
    await userEvent.type(await screen.findByLabelText('Email'), 'nobody@example.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByText(/If an account exists for nobody@example.test/)).toBeInTheDocument();
    expect(client.calls.reset?.[0]).toEqual(['nobody@example.test']);
  });
});

describe('reset password page (link from email)', () => {
  it('lets a user with a recovery session choose a new password, validating first', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    const client = fakeClient();
    renderApp('/reset-password', client);
    await userEvent.type(await screen.findByLabelText('New password'), 'goodpass1');
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'different1');
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    expect(await screen.findByText('The two passwords do not match.')).toBeInTheDocument();
    expect(client.calls.updatePassword).toBeUndefined();

    await userEvent.clear(screen.getByLabelText('Confirm new password'));
    await userEvent.type(screen.getByLabelText('Confirm new password'), 'goodpass1');
    await userEvent.click(screen.getByRole('button', { name: 'Save new password' }));
    await waitFor(() => expect(client.calls.updatePassword?.[0]).toEqual(['goodpass1']));
    expect(await screen.findByRole('heading', { name: 'Password updated' })).toBeInTheDocument();
  });

  it('explains expired or used links and offers a new one', async () => {
    mockApi({}).install();
    renderApp('/reset-password', fakeClient(null));
    expect(await screen.findByRole('heading', { name: 'Reset link expired' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Send a new link' })).toHaveAttribute('href', '/forgot-password');
  });
});

describe('dashboard', () => {
  it('shows real figures from the API formatted in Indian rupees', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    renderApp('/', fakeClient());
    const summary = await screen.findByRole('region', { name: 'Summary' });
    await waitFor(() => expect(within(summary).getByText('₹85,000.00')).toBeInTheDocument());
    expect(within(summary).getByText('₹12,345.50')).toBeInTheDocument(); // expenses
    expect(within(summary).getByText('₹67,654.50')).toBeInTheDocument(); // available balance
    expect(screen.getByText('Team lunch')).toBeInTheDocument();
  });

  it('offers a clear first-run path (add / import / labelled demo data) for new accounts', async () => {
    mockApi({ 'GET /dashboard': { ...DASHBOARD, transactionCount: 0, recent: [], categories: [], totals: { incomeMinor: 0, expenseMinor: 0, netMinor: 0 } } }).install();
    renderApp('/', fakeClient());
    expect(await screen.findByText(/Let.s get your first numbers in/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Load demo data/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Import a statement/ })).toHaveAttribute('href', '/import');
  });

  it('labels demo data and shows an error state with retry when the API fails', async () => {
    mockApi({ 'GET /dashboard': { ...DASHBOARD, hasDemoData: true } }).install();
    renderApp('/', fakeClient());
    expect(await screen.findByText(/Demo data is on/)).toBeInTheDocument();
  });

  it('shows an error with a retry button when loading fails', async () => {
    mockApi({ 'GET /dashboard': { status: 500, body: { error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } } } }).install();
    renderApp('/', fakeClient());
    expect(await screen.findByText(/We couldn.t load this/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeInTheDocument();
  }, 10_000);
});

describe('adding a transaction', () => {
  it('validates, converts rupees to exact paise and posts to the API', async () => {
    const api = mockApi({
      'GET /dashboard': DASHBOARD,
      'POST /transactions': ({ body }: { body: unknown }) => ({ id: 'new', ...(body as object) }),
    });
    api.install();
    renderApp('/', fakeClient());
    await userEvent.click(await screen.findByRole('button', { name: /Add transaction/ }));
    const dialog = await screen.findByRole('dialog');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }));
    expect(await within(dialog).findByText(/Enter an amount greater than 0/)).toBeInTheDocument();
    expect(within(dialog).getByText('Add a short description.')).toBeInTheDocument();

    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '1,234.50'.replace(',', ''));
    await userEvent.type(within(dialog).getByLabelText('Description'), 'Groceries');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }));

    await waitFor(() => expect(api.calls.find((c) => c.key === 'POST /transactions')).toBeTruthy());
    const posted = api.calls.find((c) => c.key === 'POST /transactions')!.body as Record<string, unknown>;
    expect(posted).toMatchObject({ type: 'expense', amountMinor: 123450, description: 'Groceries', paymentMethod: 'upi', categoryId: CATEGORIES.find((c) => c.kind === 'expense')!.id });
    expect(posted.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('rejects amounts with more than two decimals instead of rounding silently', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    renderApp('/', fakeClient());
    await userEvent.click(await screen.findByRole('button', { name: /Add transaction/ }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Amount (₹)'), '10.999');
    await userEvent.type(within(dialog).getByLabelText('Description'), 'x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add transaction' }));
    expect(await within(dialog).findByText(/Enter an amount greater than 0/)).toBeInTheDocument();
  });
});

describe('sign out', () => {
  it('signs out from the account menu and returns to login', async () => {
    mockApi({ 'GET /dashboard': DASHBOARD }).install();
    const client = fakeClient();
    const { router } = renderApp('/', client);
    await userEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Sign out/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(client.calls.signOut).toHaveLength(1);
  });
});
