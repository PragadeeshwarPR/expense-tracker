import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';

import { ApiError } from '@/lib/api';
import { AuthProvider, useAuth } from '@/lib/auth';
import { type AuthClient, createAuthClient } from '@/lib/auth-client';
import { ThemeProvider, useTheme } from '@/lib/theme';
import { useMe } from '@/features/settings/api';

function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster theme={resolved} position="bottom-right" richColors closeButton />;
}

/** Adopts the theme saved on the account once, right after sign-in. */
function ThemeFromAccount() {
  const { data } = useMe();
  const { setTheme } = useTheme();
  const saved = data?.preferences.theme;
  useEffect(() => { if (saved) setTheme(saved); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Clears cached data when the user signs out so the next person never sees it. */
function ClearOnSignOut({ client }: { client: QueryClient }) {
  const { status } = useAuth();
  useEffect(() => { if (status === 'signedOut') client.clear(); }, [status, client]);
  return null;
}

export function Providers({ children, authClient }: { children: ReactNode; authClient?: AuthClient }) {
  const client = useMemo(() => authClient ?? createAuthClient(), [authClient]);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // Don't retry client errors (4xx) — they won't fix themselves.
            retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
          },
        },
      }),
  );

  return (
    <ThemeProvider>
      <AuthProvider client={client}>
        <QueryClientProvider client={queryClient}>
          <ClearOnSignOut client={queryClient} />
          <ThemeFromAccount />
          {children}
          <ThemedToaster />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
