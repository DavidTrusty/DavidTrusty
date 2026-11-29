import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from './config';
import { sha256 } from './lib/crypto';
import { one, type Db } from './lib/db';
import { AppError, badRequest, forbidden, unauthorized } from './lib/errors';
import type { ProviderRegistry } from './providers/types';
import type { PaymentEngine } from './modules/engine';

export interface Ctx {
  config: Config;
  db: Db;
  providers: ProviderRegistry;
  engine: PaymentEngine;
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw badRequest('VALIDATION_ERROR', 'The request is invalid.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return r.data;
}

export interface AuthedUser {
  id: string;
  sessionId: string;
  kycStatus: string;
  homeCurrency: string;
  isDemoAccount: boolean;
}

const bearer = (req: FastifyRequest): string | null => {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice(7) : null;
};

export async function requireUser(ctx: Ctx, req: FastifyRequest): Promise<AuthedUser> {
  const token = bearer(req);
  if (!token) throw unauthorized();
  const row = await one<any>(
    ctx.db,
    `SELECT s.id AS session_id, s.access_expires_at, s.revoked_at, u.id, u.status, u.kyc_status, u.home_currency, u.is_demo_account
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.access_hash = $1`,
    [sha256(token)],
  );
  if (!row || row.revoked_at) throw unauthorized('SESSION_INVALID', 'Your session is no longer valid. Please sign in again.');
  if (new Date(row.access_expires_at) < new Date()) throw unauthorized('ACCESS_TOKEN_EXPIRED', 'Session expired.');
  if (row.status !== 'active') throw forbidden('ACCOUNT_SUSPENDED', 'This account is suspended.');
  void ctx.db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [row.session_id]).catch(() => undefined);
  return { id: row.id, sessionId: row.session_id, kycStatus: row.kyc_status, homeCurrency: row.home_currency, isDemoAccount: row.is_demo_account };
}

export type AdminRole = 'viewer' | 'support' | 'compliance' | 'admin';
export interface AuthedAdmin {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
}
/** Role-based access control: each admin route lists the roles allowed to call it. */
export async function requireAdmin(ctx: Ctx, req: FastifyRequest, roles: AdminRole[]): Promise<AuthedAdmin> {
  const token = bearer(req);
  if (!token) throw unauthorized();
  const row = await one<any>(
    ctx.db,
    'SELECT a.id, a.email, a.name, a.role, s.expires_at, s.revoked_at FROM admin_sessions s JOIN admin_users a ON a.id = s.admin_id WHERE s.token_hash = $1',
    [sha256(token)],
  );
  if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) throw unauthorized('SESSION_INVALID', 'Admin session expired.');
  if (!roles.includes(row.role)) throw forbidden('ROLE_FORBIDDEN', `This action requires one of: ${roles.join(', ')}.`);
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

export function requireDemo(ctx: Ctx): void {
  if (ctx.config.env !== 'demo') throw new AppError(404, 'NOT_FOUND', 'Not found.');
}
