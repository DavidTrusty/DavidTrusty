import { useEffect } from 'react';
import { api } from '@/lib/api';
import { createStore } from '@/lib/store';

export interface AppConfig {
  environment: 'demo' | 'sandbox' | 'production';
  simulated: boolean;
  banner: string | null;
  fees: { serviceFeeBps: number; serviceFeeFixedUsdMinor: number; fxMarkupBps: number };
  limits: { perTransactionMaxUsdMinor: number; dailyMaxUsdMinor: number; unverifiedPerTransactionMaxUsdMinor: number; unverifiedDailyMaxUsdMinor: number };
}
const store = createStore<{ config: AppConfig | null; reachable: boolean | null }>({ config: null, reachable: null });
export async function loadConfig(): Promise<void> {
  try {
    store.set({ config: await api<AppConfig>('GET', '/v1/config'), reachable: true });
  } catch {
    store.set({ reachable: false });
  }
}
export function useConfig() {
  const s = store.use((x) => x);
  useEffect(() => {
    if (!s.config) void loadConfig();
  }, [s.config]);
  return s;
}
