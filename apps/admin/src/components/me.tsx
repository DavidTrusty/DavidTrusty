'use client';
import { createContext, useContext } from 'react';
import { can, type AdminAction, type AdminRole } from '@/lib/roles';

export interface MeValue {
  admin: { id: string; email: string; name: string; role: AdminRole };
  environment: string;
  simulated: boolean;
}

const Ctx = createContext<MeValue | null>(null);
export const MeProvider = Ctx.Provider;

export function useMe(): MeValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMe must be used inside the dashboard shell');
  return v;
}
export function useCan(action: AdminAction): boolean {
  return can(useMe().admin.role, action);
}
