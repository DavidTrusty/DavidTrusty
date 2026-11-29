import type { Queryable } from './db';
import { redact } from './redact';

export interface AuditEntry {
  actorType: 'user' | 'admin' | 'system' | 'provider';
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  ip?: string;
  detail?: Record<string, unknown>;
}
export async function audit(q: Queryable, e: AuditEntry): Promise<void> {
  await q.query(
    'INSERT INTO audit_logs (actor_type, actor_id, action, target_type, target_id, ip, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [e.actorType, e.actorId ?? null, e.action, e.targetType ?? null, e.targetId ?? null, e.ip ?? null, JSON.stringify(redact(e.detail ?? {}))],
  );
}
export async function notify(q: Queryable, userId: string, type: string, title: string, body: string, data: Record<string, unknown> = {}): Promise<void> {
  await q.query('INSERT INTO notifications (user_id, type, title, body, data) VALUES ($1,$2,$3,$4,$5)', [userId, type, title, body, JSON.stringify(data)]);
}
export async function raiseAlert(q: Queryable, a: { userId?: string | null; paymentId?: string | null; type: string; severity: 'low' | 'medium' | 'high'; detail?: Record<string, unknown> }): Promise<void> {
  await q.query('INSERT INTO risk_alerts (user_id, payment_id, type, severity, detail) VALUES ($1,$2,$3,$4,$5)', [a.userId ?? null, a.paymentId ?? null, a.type, a.severity, JSON.stringify(redact(a.detail ?? {}))]);
}
