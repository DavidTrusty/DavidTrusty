'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the same-origin server proxy. The admin token lives in an httpOnly cookie and is never visible here. */
export async function api<T>(path: string, init: { method?: 'GET' | 'POST' | 'PUT' | 'PATCH'; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? 'GET';
  let res: Response;
  try {
    res = await fetch(`/api/proxy/${path.replace(/^\/+/, '')}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The dashboard server could not be reached. Check your connection and try again.');
  }
  const data = (await res.json().catch(() => null)) as any;
  if (res.status === 401) {
    // Session expired or revoked: the proxy already cleared the cookie.
    window.location.assign('/login?expired=1');
    throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has expired. Redirecting to sign-in…');
  }
  if (!res.ok) {
    const details = data?.error?.details;
    const first = Array.isArray(details) && details[0] && typeof details[0].message === 'string' ? ` ${details[0].path ? `${details[0].path}: ` : ''}${details[0].message}` : '';
    throw new ApiError(res.status, data?.error?.code ?? 'ERROR', `${data?.error?.message ?? `Request failed (HTTP ${res.status}).`}${first}`, details);
  }
  return data as T;
}

export interface Loaded<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  /** True while re-fetching with previous data still displayed. */
  refreshing: boolean;
  reload: () => void;
}

export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean; refreshing: boolean }>({ data: null, error: null, loading: path !== null, refreshing: false });
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    if (path === null) return;
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: s.data === null, refreshing: s.data !== null, error: null }));
    api<T>(path).then(
      (data) => { if (seq.current === mine) setState({ data, error: null, loading: false, refreshing: false }); },
      (e: unknown) => {
        if (seq.current !== mine) return;
        const error = e instanceof ApiError ? e : new ApiError(0, 'ERROR', 'Something went wrong.');
        setState({ data: null, error, loading: false, refreshing: false });
      },
    );
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

/** Debounces a fast-changing value (search boxes). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}
