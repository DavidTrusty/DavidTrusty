import { describe, expect, it } from 'vitest';
import { ACTIONS, can, rolesFor, type AdminAction, type AdminRole } from './roles';

describe('role gating', () => {
  it('admin can do everything', () => {
    for (const a of Object.keys(ACTIONS) as AdminAction[]) expect(can('admin', a), a).toBe(true);
  });
  it('viewer can do nothing that writes, and cannot read the audit log', () => {
    for (const a of Object.keys(ACTIONS) as AdminAction[]) expect(can('viewer', a), a).toBe(false);
  });
  it('matches the API matrix for support and compliance', () => {
    const expected: Record<AdminAction, AdminRole[]> = {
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
    };
    for (const [action, roles] of Object.entries(expected) as [AdminAction, AdminRole[]][]) {
      for (const r of ['viewer', 'support', 'compliance', 'admin'] as AdminRole[]) expect(can(r, action), `${r} ${action}`).toBe(roles.includes(r));
    }
  });
  it('only admin can refund; unknown or missing roles get nothing', () => {
    expect(can('support', 'payment.refund')).toBe(false);
    expect(can('compliance', 'payment.refund')).toBe(false);
    expect(can(null, 'payment.statusInquiry')).toBe(false);
    expect(can(undefined, 'payment.statusInquiry')).toBe(false);
    expect(can('root' as AdminRole, 'payment.refund')).toBe(false);
  });
  it('describes required roles', () => {
    expect(rolesFor('ticket.reply')).toBe('support or admin');
    expect(rolesFor('rates.edit')).toBe('admin');
  });
});
