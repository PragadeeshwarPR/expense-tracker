import { initializeApp, getApps } from 'firebase/app';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as fbSignOut,
  updateProfile,
  type Auth,
} from 'firebase/auth';

export type AuthUser = { uid: string; email: string | null; displayName: string | null; providers: string[] };

/** Everything the UI needs from an identity provider. Firebase in production; swappable in tests/e2e. */
export interface AuthClient {
  configured: boolean;
  onChange(cb: (user: AuthUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signUp(name: string, email: string, password: string): Promise<void>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  getToken(): Promise<string | null>;
  /** Re-checks the user's identity (required by Firebase before destructive actions). */
  reauthenticate(password?: string): Promise<void>;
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
  'auth/invalid-credential': 'Incorrect email or password.',
  'auth/wrong-password': 'Incorrect email or password.',
  'auth/user-not-found': 'Incorrect email or password.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/email-already-in-use': 'An account with this email already exists. Try signing in.',
  'auth/weak-password': 'Choose a stronger password (at least 6 characters).',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'auth/network-request-failed': 'Network error. Check your connection and try again.',
  'auth/user-disabled': 'This account has been disabled.',
  'auth/requires-recent-login': 'For your security, please sign in again and retry.',
  'auth/popup-blocked': 'Your browser blocked the sign-in popup. Allow popups and try again.',
  'auth/operation-not-allowed': 'This sign-in method is not enabled for the app yet.',
};

export function toAuthError(err: unknown): AuthError {
  const code = (err as { code?: string })?.code ?? 'auth/unknown';
  return new AuthError(code, MESSAGES[code] ?? 'Something went wrong. Please try again.');
}

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId);

function toUser(u: import('firebase/auth').User): AuthUser {
  return { uid: u.uid, email: u.email, displayName: u.displayName, providers: u.providerData.map((p) => p.providerId) };
}

export function createFirebaseAuthClient(): AuthClient {
  if (!isFirebaseConfigured) {
    const unavailable = async () => {
      throw new AuthError('auth/not-configured', 'Sign-in is not configured for this deployment.');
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
      getToken: async () => null,
      reauthenticate: unavailable,
      deleteIdentity: unavailable,
    };
  }

  const app = getApps()[0] ?? initializeApp(firebaseConfig as Record<string, string>);
  const auth: Auth = getAuth(app);

  const wrap = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      throw toAuthError(err);
    }
  };

  return {
    configured: true,
    onChange: (cb) => onAuthStateChanged(auth, (u) => cb(u ? toUser(u) : null)),
    signIn: (email, password) => wrap(async () => void (await signInWithEmailAndPassword(auth, email, password))),
    signUp: (name, email, password) =>
      wrap(async () => {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        if (name.trim()) await updateProfile(cred.user, { displayName: name.trim() });
      }),
    signInWithGoogle: () => wrap(async () => void (await signInWithPopup(auth, new GoogleAuthProvider()))),
    signOut: () => wrap(() => fbSignOut(auth)),
    sendPasswordReset: (email) => wrap(() => sendPasswordResetEmail(auth, email)),
    getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null),
    reauthenticate: (password) =>
      wrap(async () => {
        const user = auth.currentUser;
        if (!user) throw new AuthError('auth/no-user', 'You are signed out.');
        if (user.providerData.some((p) => p.providerId === 'password')) {
          if (!password || !user.email) throw new AuthError('auth/missing-password', 'Enter your password to continue.');
          await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
        } else {
          await reauthenticateWithPopup(user, new GoogleAuthProvider());
        }
      }),
    deleteIdentity: () =>
      wrap(async () => {
        if (auth.currentUser) await deleteUser(auth.currentUser);
      }),
  };
}

/**
 * Development-only stand-in used by the end-to-end harness (`VITE_E2E_AUTH=1` with `vite dev`).
 * `import.meta.env.DEV` is false in production builds, so this branch is removed from the shipped bundle.
 */
export function createE2EAuthClient(): AuthClient {
  const user: AuthUser = { uid: 'e2e-user', email: 'e2e@example.test', displayName: 'E2E Tester', providers: ['password'] };
  let signedIn = localStorage.getItem('et-e2e-signed-in') !== '0';
  const listeners = new Set<(u: AuthUser | null) => void>();
  const emit = () => listeners.forEach((l) => l(signedIn ? user : null));
  return {
    configured: true,
    onChange: (cb) => {
      listeners.add(cb);
      queueMicrotask(() => cb(signedIn ? user : null));
      return () => listeners.delete(cb);
    },
    signIn: async () => { signedIn = true; localStorage.setItem('et-e2e-signed-in', '1'); emit(); },
    signUp: async () => { signedIn = true; localStorage.setItem('et-e2e-signed-in', '1'); emit(); },
    signInWithGoogle: async () => { signedIn = true; emit(); },
    signOut: async () => { signedIn = false; localStorage.setItem('et-e2e-signed-in', '0'); emit(); },
    sendPasswordReset: async () => {},
    getToken: async () => (signedIn ? `test:${user.uid}:${user.email}` : null),
    reauthenticate: async () => {},
    deleteIdentity: async () => { signedIn = false; emit(); },
  };
}

export function createAuthClient(): AuthClient {
  if (import.meta.env.DEV && import.meta.env.VITE_E2E_AUTH === '1') return createE2EAuthClient();
  return createFirebaseAuthClient();
}
