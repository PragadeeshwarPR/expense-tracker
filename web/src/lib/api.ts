import type { ApiErrorBody } from '@expense-tracker/shared';

const BASE_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let tokenProvider: () => Promise<string | null> = async () => null;
/** Set once by <AuthProvider>; every API call then carries the current Supabase access token. */
export function setTokenProvider(fn: () => Promise<string | null>) {
  tokenProvider = fn;
}

type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
  /** Skip the Authorization header (public endpoints). */
  anonymous?: boolean;
};

/** Thin fetch wrapper: JSON in/out, typed errors, auth header when a token is available. */
export async function apiFetch<T>(path: string, { body, anonymous, headers, ...init }: RequestOptions = {}): Promise<T> {
  const h = new Headers(headers);
  if (body !== undefined && !(body instanceof FormData)) h.set('Content-Type', 'application/json');
  const token = anonymous ? null : await tokenProvider();
  if (token) h.set('Authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}/api/v1${path}`, {
      ...init,
      headers: h,
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection.');
  }

  if (res.status === 204) return undefined as T;
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data: unknown = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return data as T;
}

export type HealthResponse = { status: 'ok' | 'degraded'; db: 'up' | 'down'; auth?: 'ok' | 'no-signing-keys' | 'unreachable'; uptimeSeconds: number };

export function getHealth() {
  return apiFetch<HealthResponse>('/health', { anonymous: true });
}
