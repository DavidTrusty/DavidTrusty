/** Mirrors the role requirements in apps/api/src/modules/admin.ts. UI gating only — the API enforces. */
export type AdminRole = 'viewer' | 'support' | 'compliance' | 'admin';

export const ACTIONS = {
  'payment.refund': ['admin'],
  'payment.statusInquiry': ['support', 'compliance', 'admin'],
  'user.setStatus': ['compliance', 'admin'],
  'kyc.review': ['compliance', 'admin'],
  'alert.update': ['compliance', 'admin'],
  'ticket.reply': ['support', 'admin'],
  'reconciliation.run': ['compliance', 'admin'],
  'rates.edit': ['admin'],
  'settings.edit': ['admin'],
  'audit.view': ['compliance', 'admin'],
} as const satisfies Record<string, readonly AdminRole[]>;

export type AdminAction = keyof typeof ACTIONS;

export function can(role: AdminRole | null | undefined, action: AdminAction): boolean {
  if (!role) return false;
  return (ACTIONS[action] as readonly AdminRole[]).includes(role);
}

export function rolesFor(action: AdminAction): string {
  return ACTIONS[action].join(' or ');
}

export const ROLE_LABEL: Record<AdminRole, string> = { viewer: 'Viewer', support: 'Support', compliance: 'Compliance', admin: 'Administrator' };
