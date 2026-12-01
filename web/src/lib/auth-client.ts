import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

/** `providers` uses Supabase's names: 'email' (password) and 'google'. */
export type AuthUser = { uid: string; email: string | null; displayName: string | null; providers: string[] };

/** Everything the UI needs from an identity provider. Supabase in production; swappable in tests/e2e. */
export interface AuthClient {
  configured: boolean;
  onChange(cb: (user: AuthUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  /** `needsConfirmation` is true when Supabase emailed a confirmation link instead of starting a session. */
  signUp(name: string, email: string, password: string): Promise<{ needsConfirmation: boolean }>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  /** Sets a new password for the current session (used after following a reset link). */
  updatePassword(newPassword: string): Promise<void>;
  getToken(): Promise<string | null>;
  /** Re-checks a password user's password before destructive actions. Social logins rely on their live session. */
  reauthenticate(password?: string): Promise<void>;
  /** Called after the server deleted the account: ends the local session. */
  deleteIdentity(): Promise<void>;
}

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Incorrect email or password.',
  email_not_confirmed: 'Please confirm your email first — check your inbox for the link we sent.',
  user_already_exists: 'An account with this email already exists. Try signing in.',
  email_exists: 'An account with this email already exists. Try signing in.',
  weak_password: 'Choose a stronger password (at least 8 characters with letters and numbers).',
  same_password: 'Choose a password different from your current one.',
  validation_failed: 'Enter a valid email address.',
  email_address_invalid: 'Enter a valid email address.',
  signup_disabled: 'Sign-ups are currently disabled.',
  over_request_rate_limit: 'Too many attempts. Please wait a moment and try again.',
  over_email_send_rate_limit: 'We have sent too many emails to this address recently. Please wait a few minutes and try again.',
  user_banned: 'This account has been disabled.',
  session_expired: 'Your session expired. Please sign in again.',
  provider_disabled: 'This sign-in method is not enabled for the app yet.',
  oauth_provider_not_supported: 'This sign-in method is not enabled for the app yet.',
};

export function toAuthError(err: unknown): AuthError {
  const e = err as { code?: string; status?: number; message?: string; name?: string };
  if (e?.name === 'AuthRetryableFetchError' || e?.status === 0) return new AuthError('network', 'Network error. Check your connection and try again.');
  const code = e?.code ?? (e?.status === 429 ? 'over_request_rate_limit' : 'unknown');
  return new AuthError(code, MESSAGES[code] ?? 'Something went wrong. Please try again.');
}

export const supabaseConfig = {
  url: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  // The "anon" / publishable key is designed to be public; access is enforced by the API and database policies.
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
};

export const isSupabaseConfigured = Boolean(supabaseConfig.url && supabaseConfig.anonKey);

function toUser(session: Session | null): AuthUser | null {
  const u = session?.user;
  if (!u) return null;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const name = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? null;
  const providers = Array.isArray(u.app_metadata?.providers) ? (u.app_metadata.providers as string[]) : (u.identities ?? []).map((i) => i.provider);
  return { uid: u.id, email: u.email ?? null, displayName: name, providers };
}

export function createSupabaseAuthClient(): AuthClient {
  if (!isSupabaseConfigured) {
    const unavailable = async (): Promise<never> => {
      throw new AuthError('not_configured', 'Sign-in is not configured for this deployment.');
    };
    return {
      configured: false,
      onChange: (cb) => {
        queueMicrotask(() => cb(null));
        return () => {};
      },
      signIn: unavailable,
      signUp: unavailable,
      signInWithGoogle: unavailable,
      signOut: async () => {},
      sendPasswordReset: unavailable,
      updatePassword: unavailable,
      getToken: async () => null,
      reauthenticate: unavailable,
      deleteIdentity: async () => {},
    };
  }

  const supabase: SupabaseClient = createClient(supabaseConfig.url!, supabaseConfig.anonKey!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  });

  const check = (error: unknown) => {
    if (error) throw toAuthError(error);
  };

  return {
    configured: true,
    onChange(cb) {
      // onAuthStateChange delivers the initial session too. Never call other Supabase methods inside it (can deadlock).
      const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(toUser(session)));
      return () => data.subscription.unsubscribe();
    },
    async signIn(email, password) {
      check((await supabase.auth.signInWithPassword({ email, password })).error);
    },
    async signUp(name, email, password) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: name.trim() }, emailRedirectTo: window.location.origin },
      });
      check(error);
      // With "Confirm email" on (Supabase's default) no session is returned until the link is clicked.
      return { needsConfirmation: !data.session };
    },
    async signInWithGoogle() {
      check((await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } })).error);
    },
    async signOut() {
      check((await supabase.auth.signOut()).error);
    },
    async sendPasswordReset(email) {
      check((await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })).error);
    },
    async updatePassword(newPassword) {
      check((await supabase.auth.updateUser({ password: newPassword })).error);
    },
    async getToken() {
      return (await supabase.auth.getSession()).data.session?.access_token ?? null;
    },
    async reauthenticate(password) {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (!user) throw new AuthError('session_expired', MESSAGES.session_expired!);
      if (user.app_metadata?.provider === 'email' || (Array.isArray(user.app_metadata?.providers) && user.app_metadata.providers.includes('email'))) {
        if (!password || !user.email) throw new AuthError('missing_password', 'Enter your password to continue.');
        check((await supabase.auth.signInWithPassword({ email: user.email, password })).error);
      }
    },
    async deleteIdentity() {
      await supabase.auth.signOut({ scope: 'local' });
    },
  };
}

/**
 * Development-only stand-in used by the end-to-end harness (`VITE_E2E_AUTH=1` with `vite dev`).
 * `import.meta.env.DEV` is false in production builds, so this branch is removed from the shipped bundle.
 */
export function createE2EAuthClient(): AuthClient {
  const user: AuthUser = { uid: 'e2e-user', email: 'e2e@example.test', displayName: 'E2E Tester', providers: ['email'] };
  let signedIn = localStorage.getItem('et-e2e-signed-in') !== '0';
  const listeners = new Set<(u: AuthUser | null) => void>();
  const emit = () => listeners.forEach((l) => l(signedIn ? user : null));
  const set = (v: boolean) => {
    signedIn = v;
    localStorage.setItem('et-e2e-signed-in', v ? '1' : '0');
    emit();
  };
  return {
    configured: true,
    onChange: (cb) => {
      listeners.add(cb);
      queueMicrotask(() => cb(signedIn ? user : null));
      return () => listeners.delete(cb);
    },
    signIn: async () => set(true),
    signUp: async () => {
      set(true);
      return { needsConfirmation: false };
    },
    signInWithGoogle: async () => set(true),
    signOut: async () => set(false),
    sendPasswordReset: async () => {},
    updatePassword: async () => {},
    getToken: async () => (signedIn ? `test:${user.uid}:${user.email}` : null),
    reauthenticate: async () => {},
    deleteIdentity: async () => set(false),
  };
}

export function createAuthClient(): AuthClient {
  if (import.meta.env.DEV && import.meta.env.VITE_E2E_AUTH === '1') return createE2EAuthClient();
  return createSupabaseAuthClient();
}
