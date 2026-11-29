import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { HOME_CURRENCIES } from '@khgopay/core';
import { z } from 'zod';
import { parse, requireUser, type Ctx } from '../context';
import { audit, raiseAlert } from '../lib/audit';
import { hashSecret, newOtp, newToken, safeEqual, sha256, verifyEd25519, verifySecret } from '../lib/crypto';
import { many, one, tx, type Queryable } from '../lib/db';
import { AppError, badRequest, conflict, notFound, unauthorized } from '../lib/errors';

export const ACCESS_TTL_MIN = 15;
export const REFRESH_TTL_DAYS = 30;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;
export const OTP_TTL_MIN = 10;
export const STEP_UP_TTL_SEC = 120;
export const SUPPORTED_LANGUAGES = ['en', 'km', 'zh'] as const;

const Email = z.string().trim().toLowerCase().email().max(254);
const Phone = z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Use international format, e.g. +61412345678');
const Passcode = z.string().regex(/^\d{6}$/, 'Passcode must be 6 digits');
const Device = z.object({ deviceId: z.string().min(8).max(100), deviceName: z.string().max(100).optional(), platform: z.enum(['ios', 'android', 'web']).optional() });
const WEAK = new Set(['000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999', '123456', '654321', '012345', '123123']);

function normaliseIdentifier(raw: string): { channel: 'email' | 'phone'; identifier: string } {
  const v = raw.trim();
  if (v.includes('@')) return { channel: 'email', identifier: parse(Email, v) };
  return { channel: 'phone', identifier: parse(Phone, v.replace(/[\s()-]/g, '')) };
}

export async function createSession(q: Queryable, userId: string, device: z.infer<typeof Device>, ip: string) {
  const accessToken = newToken('kga');
  const refreshToken = newToken('kgr');
  const row = await one<{ id: string; access_expires_at: Date }>(
    q,
    `INSERT INTO sessions (user_id, device_id, device_name, platform, access_hash, access_expires_at, refresh_hash, refresh_expires_at, ip)
     VALUES ($1,$2,$3,$4,$5, now() + interval '${ACCESS_TTL_MIN} minutes', $6, now() + interval '${REFRESH_TTL_DAYS} days', $7) RETURNING id, access_expires_at`,
    [userId, device.deviceId, device.deviceName ?? null, device.platform ?? null, sha256(accessToken), sha256(refreshToken), ip],
  );
  return { sessionId: row!.id, accessToken, refreshToken, accessExpiresAt: row!.access_expires_at };
}

export async function publicUser(q: Queryable, userId: string) {
  const u = await one<any>(q, 'SELECT id, email, phone, full_name, nationality, language, home_currency, kyc_status, is_demo_account, created_at FROM users WHERE id = $1', [userId]);
  if (!u) throw notFound('User');
  return { id: u.id, email: u.email, phone: u.phone, fullName: u.full_name, nationality: u.nationality, language: u.language, homeCurrency: u.home_currency, kycStatus: u.kyc_status, isDemoAccount: u.is_demo_account, createdAt: u.created_at };
}

/** Verify a passcode with lockout accounting. Returns the user id on success. */
export async function checkPasscode(ctx: Ctx, user: { id: string; passcode_hash: string; failed_attempts: number; locked_until: Date | null }, passcode: string, ip: string): Promise<void> {
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    throw new AppError(423, 'ACCOUNT_LOCKED', 'Too many incorrect attempts. Try again later.', { lockedUntil: user.locked_until });
  }
  if (await verifySecret(passcode, user.passcode_hash)) {
    if (user.failed_attempts) await ctx.db.query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
    return;
  }
  const r = await one<{ failed_attempts: number }>(
    ctx.db,
    `UPDATE users SET failed_attempts = failed_attempts + 1,
       locked_until = CASE WHEN failed_attempts + 1 >= ${MAX_FAILED_ATTEMPTS} THEN now() + interval '${LOCKOUT_MINUTES} minutes' ELSE locked_until END
     WHERE id = $1 RETURNING failed_attempts`,
    [user.id],
  );
  await audit(ctx.db, { actorType: 'user', actorId: user.id, action: 'auth.passcode_failed', ip, detail: { attempts: r?.failed_attempts } });
  if ((r?.failed_attempts ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await ctx.db.query('UPDATE users SET failed_attempts = 0 WHERE id = $1', [user.id]);
    await raiseAlert(ctx.db, { userId: user.id, type: 'account_lockout', severity: 'medium', detail: { ip } });
    throw new AppError(423, 'ACCOUNT_LOCKED', 'Too many incorrect attempts. Your account is locked for 15 minutes.');
  }
  throw unauthorized('INVALID_CREDENTIALS', 'Incorrect details. Please try again.');
}

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const { db, config } = ctx;
  const strict = { config: { rateLimit: { max: config.strictRateLimitMax, timeWindow: '1 minute' } } };

  app.post('/v1/auth/register/start', strict, async (req) => {
    const body = parse(z.object({ identifier: z.string().min(3).max(254) }), req.body);
    const { channel, identifier } = normaliseIdentifier(body.identifier);
    const exists = await one(db, `SELECT 1 FROM users WHERE ${channel} = $1`, [identifier]);
    if (exists) throw conflict('ALREADY_REGISTERED', 'An account already exists for this contact. Please sign in.');
    const code = newOtp();
    const row = await one<{ id: string; expires_at: Date }>(
      db,
      `INSERT INTO otp_challenges (channel, identifier, code_hash, expires_at) VALUES ($1,$2,$3, now() + interval '${OTP_TTL_MIN} minutes') RETURNING id, expires_at`,
      [channel, identifier, sha256(code)],
    );
    // No SMS/e-mail gateway is connected. In demo mode ONLY, the code is returned so the app can show it.
    return { challengeId: row!.id, channel, expiresAt: row!.expires_at, delivery: config.env === 'demo' ? 'sandbox_inline' : 'not_configured', ...(config.env === 'demo' ? { sandboxOtp: code } : {}) };
  });

  app.post('/v1/auth/register/verify', strict, async (req) => {
    const body = parse(z.object({ challengeId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) }), req.body);
    const ch = await one<any>(db, 'UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING *', [body.challengeId]);
    if (!ch || ch.verified_at || new Date(ch.expires_at) < new Date()) throw badRequest('OTP_EXPIRED', 'This code has expired. Request a new one.');
    if (ch.attempts > 5) throw new AppError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many attempts. Request a new code.');
    if (!safeEqual(sha256(body.code), ch.code_hash)) throw badRequest('OTP_INVALID', 'That code is not correct.');
    const registrationToken = newToken('kgreg');
    await db.query('UPDATE otp_challenges SET verified_at = now(), registration_token_hash = $2 WHERE id = $1', [ch.id, sha256(registrationToken)]);
    return { registrationToken };
  });

  app.post('/v1/auth/register/complete', strict, async (req) => {
    const body = parse(
      z.object({
        registrationToken: z.string().min(10),
        fullName: z.string().trim().min(2).max(80),
        nationality: z.string().regex(/^[A-Z]{2}$/),
        language: z.enum(SUPPORTED_LANGUAGES),
        homeCurrency: z.enum(HOME_CURRENCIES),
        passcode: Passcode,
        device: Device,
      }),
      req.body,
    );
    if (WEAK.has(body.passcode)) throw badRequest('WEAK_PASSCODE', 'Choose a passcode that is harder to guess.');
    const passcodeHash = await hashSecret(body.passcode);
    return tx(db, async (c) => {
      const ch = await one<any>(c, "UPDATE otp_challenges SET consumed_at = now() WHERE registration_token_hash = $1 AND consumed_at IS NULL AND verified_at > now() - interval '30 minutes' RETURNING *", [sha256(body.registrationToken)]);
      if (!ch) throw badRequest('REGISTRATION_EXPIRED', 'Registration session expired. Please start again.');
      let user;
      try {
        user = await one<{ id: string }>(
          c,
          `INSERT INTO users (${ch.channel}, full_name, nationality, language, home_currency, passcode_hash) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
          [ch.identifier, body.fullName, body.nationality, body.language, body.homeCurrency, passcodeHash],
        );
      } catch (e: any) {
        if (e.code === '23505') throw conflict('ALREADY_REGISTERED', 'An account already exists for this contact.');
        throw e;
      }
      const session = await createSession(c, user!.id, body.device, req.ip);
      await audit(c, { actorType: 'user', actorId: user!.id, action: 'auth.registered', ip: req.ip, detail: { channel: ch.channel } });
      return { ...session, user: await publicUser(c, user!.id) };
    });
  });

  app.post('/v1/auth/login', strict, async (req) => {
    const body = parse(z.object({ identifier: z.string().min(3).max(254), passcode: Passcode, device: Device }), req.body);
    const { channel, identifier } = normaliseIdentifier(body.identifier);
    const user = await one<any>(db, `SELECT id, passcode_hash, failed_attempts, locked_until, status FROM users WHERE ${channel} = $1`, [identifier]);
    if (!user) {
      await hashSecret(body.passcode); // equalise timing so accounts cannot be enumerated
      throw unauthorized('INVALID_CREDENTIALS', 'Incorrect details. Please try again.');
    }
    await checkPasscode(ctx, user, body.passcode, req.ip);
    if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended.');
    const known = await one(db, 'SELECT 1 FROM sessions WHERE user_id = $1 AND device_id = $2 LIMIT 1', [user.id, body.device.deviceId]);
    const hadAny = await one(db, 'SELECT 1 FROM sessions WHERE user_id = $1 LIMIT 1', [user.id]);
    const session = await createSession(db, user.id, body.device, req.ip);
    await db.query('UPDATE users SET last_active_at = now() WHERE id = $1', [user.id]);
    await audit(db, { actorType: 'user', actorId: user.id, action: 'auth.login', ip: req.ip, detail: { deviceId: body.device.deviceId, newDevice: !known } });
    if (!known && hadAny) await raiseAlert(db, { userId: user.id, type: 'new_device_login', severity: 'low', detail: { deviceName: body.device.deviceName, ip: req.ip } });
    return { ...session, user: await publicUser(db, user.id) };
  });

  app.post('/v1/auth/refresh', async (req) => {
    const body = parse(z.object({ refreshToken: z.string().min(10) }), req.body);
    const hash = sha256(body.refreshToken);
    const s = await one<any>(db, 'SELECT * FROM sessions WHERE refresh_hash = $1', [hash]);
    if (!s) {
      // Reuse of a rotated refresh token means it was stolen or replayed: revoke the whole session.
      const reused = await one<any>(db, "UPDATE sessions SET revoked_at = now(), revoked_reason = 'refresh_token_reuse' WHERE previous_refresh_hash = $1 AND revoked_at IS NULL RETURNING user_id, id", [hash]);
      if (reused) await raiseAlert(db, { userId: reused.user_id, type: 'refresh_token_reuse', severity: 'high', detail: { sessionId: reused.id } });
      throw unauthorized('SESSION_INVALID', 'Please sign in again.');
    }
    if (s.revoked_at || new Date(s.refresh_expires_at) < new Date()) throw unauthorized('SESSION_INVALID', 'Please sign in again.');
    const accessToken = newToken('kga');
    const refreshToken = newToken('kgr');
    const r = await one<any>(
      db,
      `UPDATE sessions SET access_hash = $2, access_expires_at = now() + interval '${ACCESS_TTL_MIN} minutes', refresh_hash = $3, previous_refresh_hash = $4, last_seen_at = now()
       WHERE id = $1 AND refresh_hash = $4 RETURNING access_expires_at`,
      [s.id, sha256(accessToken), sha256(refreshToken), hash],
    );
    if (!r) throw unauthorized('SESSION_INVALID', 'Please sign in again.');
    return { sessionId: s.id, accessToken, refreshToken, accessExpiresAt: r.access_expires_at };
  });

  app.post('/v1/auth/logout', async (req) => {
    const user = await requireUser(ctx, req);
    await db.query("UPDATE sessions SET revoked_at = now(), revoked_reason = 'logout' WHERE id = $1", [user.sessionId]);
    return { ok: true };
  });

  app.get('/v1/auth/sessions', async (req) => {
    const user = await requireUser(ctx, req);
    const rows = await many<any>(db, 'SELECT id, device_name, platform, ip, created_at, last_seen_at, biometric_public_key IS NOT NULL AS biometric FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND refresh_expires_at > now() ORDER BY last_seen_at DESC', [user.id]);
    return { sessions: rows.map((r) => ({ id: r.id, deviceName: r.device_name, platform: r.platform, ip: r.ip, createdAt: r.created_at, lastSeenAt: r.last_seen_at, biometricEnabled: r.biometric, current: r.id === user.sessionId })) };
  });

  app.delete('/v1/auth/sessions/:id', async (req) => {
    const user = await requireUser(ctx, req);
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const r = await db.query("UPDATE sessions SET revoked_at = now(), revoked_reason = 'revoked_by_user' WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL", [id, user.id]);
    if (!r.rowCount) throw notFound('Session');
    await audit(db, { actorType: 'user', actorId: user.id, action: 'auth.session_revoked', targetType: 'session', targetId: id, ip: req.ip });
    return { ok: true };
  });

  // ---- Step-up authentication: required immediately before every payment ----
  app.post('/v1/auth/step-up/challenge', async (req) => {
    const user = await requireUser(ctx, req);
    const nonce = randomBytes(24).toString('hex');
    const row = await one<{ id: string }>(db, "INSERT INTO step_up (user_id, session_id, nonce, challenge_expires_at) VALUES ($1,$2,$3, now() + interval '2 minutes') RETURNING id", [user.id, user.sessionId, nonce]);
    return { challengeId: row!.id, nonce };
  });

  app.post('/v1/auth/step-up', strict, async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(
      z.discriminatedUnion('method', [
        z.object({ method: z.literal('passcode'), passcode: Passcode }),
        z.object({ method: z.literal('biometric'), challengeId: z.string().uuid(), signature: z.string().regex(/^[0-9a-f]{128}$/i) }),
      ]),
      req.body,
    );
    const token = newToken('kgsu');
    if (body.method === 'passcode') {
      const u = await one<any>(db, 'SELECT id, passcode_hash, failed_attempts, locked_until FROM users WHERE id = $1', [user.id]);
      await checkPasscode(ctx, u, body.passcode, req.ip);
      await db.query(`INSERT INTO step_up (user_id, session_id, nonce, method, token_hash, challenge_expires_at, token_expires_at) VALUES ($1,$2,'-', 'passcode', $3, now(), now() + interval '${STEP_UP_TTL_SEC} seconds')`, [user.id, user.sessionId, sha256(token)]);
    } else {
      const s = await one<any>(db, 'SELECT biometric_public_key FROM sessions WHERE id = $1', [user.sessionId]);
      const ch = await one<any>(db, 'SELECT * FROM step_up WHERE id = $1 AND user_id = $2 AND session_id = $3 AND token_hash IS NULL AND challenge_expires_at > now()', [body.challengeId, user.id, user.sessionId]);
      if (!s?.biometric_public_key || !ch || !verifyEd25519(s.biometric_public_key, `${ch.id}.${ch.nonce}`, body.signature)) {
        await audit(db, { actorType: 'user', actorId: user.id, action: 'auth.biometric_failed', ip: req.ip });
        throw unauthorized('STEP_UP_FAILED', 'Biometric confirmation failed. Use your passcode instead.');
      }
      const r = await db.query(`UPDATE step_up SET method = 'biometric', token_hash = $2, token_expires_at = now() + interval '${STEP_UP_TTL_SEC} seconds' WHERE id = $1 AND token_hash IS NULL`, [ch.id, sha256(token)]);
      if (!r.rowCount) throw unauthorized('STEP_UP_FAILED', 'Challenge already used.');
    }
    return { stepUpToken: token, method: body.method, expiresInSeconds: STEP_UP_TTL_SEC };
  });

  /** Register the device key that biometrics unlock. Requires a fresh passcode step-up. */
  app.post('/v1/auth/biometric/enrol', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ publicKey: z.string().regex(/^[0-9a-f]{64}$/i), stepUpToken: z.string() }), req.body);
    const su = await consumeStepUp(db, user.id, user.sessionId, body.stepUpToken);
    if (su !== 'passcode') throw unauthorized('STEP_UP_REQUIRED', 'Confirm your passcode to enable biometrics.');
    await db.query('UPDATE sessions SET biometric_public_key = $2 WHERE id = $1', [user.sessionId, body.publicKey.toLowerCase()]);
    await audit(db, { actorType: 'user', actorId: user.id, action: 'auth.biometric_enrolled', ip: req.ip });
    return { ok: true };
  });
  app.delete('/v1/auth/biometric', async (req) => {
    const user = await requireUser(ctx, req);
    await db.query('UPDATE sessions SET biometric_public_key = NULL WHERE id = $1', [user.sessionId]);
    return { ok: true };
  });

  app.get('/v1/me', async (req) => {
    const user = await requireUser(ctx, req);
    return { user: await publicUser(db, user.id) };
  });
  app.patch('/v1/me', async (req) => {
    const user = await requireUser(ctx, req);
    const body = parse(z.object({ fullName: z.string().trim().min(2).max(80).optional(), language: z.enum(SUPPORTED_LANGUAGES).optional(), homeCurrency: z.enum(HOME_CURRENCIES).optional(), nationality: z.string().regex(/^[A-Z]{2}$/).optional() }), req.body);
    await db.query('UPDATE users SET full_name = COALESCE($2, full_name), language = COALESCE($3, language), home_currency = COALESCE($4, home_currency), nationality = COALESCE($5, nationality) WHERE id = $1', [user.id, body.fullName ?? null, body.language ?? null, body.homeCurrency ?? null, body.nationality ?? null]);
    return { user: await publicUser(db, user.id) };
  });
}

/** Single-use, session-bound step-up token. Returns the method used, or null when invalid. */
export async function consumeStepUp(q: Queryable, userId: string, sessionId: string, token: string): Promise<'passcode' | 'biometric' | null> {
  const r = await one<{ method: 'passcode' | 'biometric' }>(
    q,
    'UPDATE step_up SET used_at = now() WHERE token_hash = $1 AND user_id = $2 AND session_id = $3 AND used_at IS NULL AND token_expires_at > now() RETURNING method',
    [sha256(token), userId, sessionId],
  );
  return r?.method ?? null;
}
