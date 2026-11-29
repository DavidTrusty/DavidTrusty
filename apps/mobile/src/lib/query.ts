import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from './api';

const cache = new Map<string, unknown>();
const subscribers = new Map<string, Set<() => void>>();
export function invalidate(prefix: string): void {
  for (const [k, subs] of subscribers) if (k.startsWith(prefix)) subs.forEach((s) => s());
}

/** GET with cache-then-network, refetch on screen focus, and explicit error state. */
export function useApi<T = any>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | undefined>(() => (path ? (cache.get(path) as T | undefined) : undefined));
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path && !cache.has(path));
  const [refreshing, setRefreshing] = useState(false);
  const alive = useRef(true);

  const load = useCallback(async (manual = false) => {
    if (!path) return;
    if (manual) setRefreshing(true);
    try {
      const r = await api<T>('GET', path);
      cache.set(path, r);
      if (alive.current) {
        setData(r);
        setError(null);
      }
    } catch (e) {
      if (alive.current) setError(e instanceof ApiError ? e : new ApiError(0, 'UNKNOWN', 'Something went wrong.'));
    } finally {
      if (alive.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [path]);

  useEffect(() => {
    alive.current = true;
    if (path) {
      setData(cache.get(path) as T | undefined);
      setLoading(!cache.has(path));
      const set = subscribers.get(path) ?? new Set();
      const fn = () => void load();
      set.add(fn);
      subscribers.set(path, set);
      return () => {
        alive.current = false;
        set.delete(fn);
      };
    }
    return () => {
      alive.current = false;
    };
  }, [path, load]);

  useFocusEffect(useCallback(() => {
    void load();
    if (!opts.pollMs) return;
    const t = setInterval(() => void load(), opts.pollMs);
    return () => clearInterval(t);
  }, [load, opts.pollMs]));

  return { data, error, loading, refreshing, refetch: () => load(true) };
}
