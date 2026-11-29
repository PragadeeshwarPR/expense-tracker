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

type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown;
  /** Supplies a Firebase ID token once auth lands (Phase 3). */
  getToken?: () => Promise<string | null>;
};

/** Thin fetch wrapper: JSON in/out, typed errors, auth header when a token is available. */
export async function apiFetch<T>(path: string, { body, getToken, headers, ...init }: RequestOptions = {}): Promise<T> {
  const h = new Headers(headers);
  if (body !== undefined && !(body instanceof FormData)) h.set('Content-Type', 'application/json');
  const token = await getToken?.();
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

  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data: unknown = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return data as T;
}

export type HealthResponse = { status: 'ok' | 'degraded'; db: 'up' | 'down'; uptimeSeconds: number };

export function getHealth() {
  return apiFetch<HealthResponse>('/health');
}
