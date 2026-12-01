import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { setTokenProvider } from './api';
import type { AuthClient, AuthUser } from './auth-client';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signedOut'; user: null }
  | { status: 'signedIn'; user: AuthUser };

type AuthContextValue = AuthState & { client: AuthClient };

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ client, children }: { client: AuthClient; children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });

  useEffect(() => {
    setTokenProvider(() => client.getToken());
    return client.onChange((user) => setState(user ? { status: 'signedIn', user } : { status: 'signedOut', user: null }));
  }, [client]);

  const value = useMemo(() => ({ ...state, client }) as AuthContextValue, [state, client]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

export type ActionResult<R> = { ok: true; value: R } | { ok: false };

/** Runs an async auth action, exposing pending/error state for forms. */
export function useAuthAction<A extends unknown[], R = void>(action: (...args: A) => Promise<R>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A): Promise<ActionResult<R>> => {
      setPending(true);
      setError(null);
      try {
        return { ok: true, value: await action(...args) };
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong.');
        return { ok: false };
      } finally {
        setPending(false);
      }
    },
    [action],
  );
  return { run, pending, error, clearError: () => setError(null) };
}
