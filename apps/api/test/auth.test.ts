import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PASSCODE, deviceKey, harness, registerUser, stepUp, type Harness } from './helpers';

let h: Harness;
beforeAll(async () => { h = await harness(); });
afterAll(async () => { await h.close(); });
const device = { deviceId: 'device-abcdefgh', deviceName: 'Test', platform: 'android' };

describe('registration', () => {
  it('registers with an international phone number and OTP', async () => {
    const start = await h.api('POST', '/v1/auth/register/start', { body: { identifier: '+61 412 345 678' } });
    expect(start.status).toBe(200);
    expect(start.body.channel).toBe('phone');
    expect(start.body.sandboxOtp).toMatch(/^\d{6}$/);
    const wrong = await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: start.body.challengeId, code: start.body.sandboxOtp === '000000' ? '111111' : '000000' } });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('OTP_INVALID');
    const ok = await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: start.body.challengeId, code: start.body.sandboxOtp } });
    expect(ok.status).toBe(200);
    const done = await h.api('POST', '/v1/auth/register/complete', { body: { registrationToken: ok.body.registrationToken, fullName: 'Mia Chen', nationality: 'AU', language: 'km', homeCurrency: 'AUD', passcode: PASSCODE, device } });
    expect(done.status).toBe(200);
    expect(done.body.user).toMatchObject({ phone: '+61412345678', email: null, language: 'km', homeCurrency: 'AUD', kycStatus: 'not_started' });
    // The registration token is single use.
    const again = await h.api('POST', '/v1/auth/register/complete', { body: { registrationToken: ok.body.registrationToken, fullName: 'Mia Chen', nationality: 'AU', language: 'en', homeCurrency: 'AUD', passcode: PASSCODE, device } });
    expect(again.body.error.code).toBe('REGISTRATION_EXPIRED');
  });
  it('rejects duplicates, invalid identifiers, weak passcodes and unsupported currencies', async () => {
    const u = await registerUser(h);
    expect((await h.api('POST', '/v1/auth/register/start', { body: { identifier: u.email } })).body.error.code).toBe('ALREADY_REGISTERED');
    expect((await h.api('POST', '/v1/auth/register/start', { body: { identifier: '0412345678' } })).status).toBe(400);
    expect((await h.api('POST', '/v1/auth/register/start', { body: { identifier: 'not-an-email@' } })).status).toBe(400);
    const s = await h.api('POST', '/v1/auth/register/start', { body: { identifier: 'weak@example.com' } });
    const v = await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: s.body.challengeId, code: s.body.sandboxOtp } });
    const base = { registrationToken: v.body.registrationToken, fullName: 'Weak Pass', nationality: 'US', language: 'en', homeCurrency: 'USD', device };
    expect((await h.api('POST', '/v1/auth/register/complete', { body: { ...base, passcode: '123456' } })).body.error.code).toBe('WEAK_PASSCODE');
    expect((await h.api('POST', '/v1/auth/register/complete', { body: { ...base, passcode: PASSCODE, homeCurrency: 'BTC' } })).body.error.code).toBe('VALIDATION_ERROR');
  });
  it('blocks OTP brute force', async () => {
    const s = await h.api('POST', '/v1/auth/register/start', { body: { identifier: 'brute@example.com' } });
    const wrong = s.body.sandboxOtp === '999999' ? '111111' : '999999';
    let last;
    for (let i = 0; i < 6; i++) last = await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: s.body.challengeId, code: wrong } });
    expect(last!.status).toBe(429);
    expect((await h.api('POST', '/v1/auth/register/verify', { body: { challengeId: s.body.challengeId, code: s.body.sandboxOtp } })).status).toBe(429);
  });
  it('never stores the passcode or OTP in clear text', async () => {
    await registerUser(h);
    const rows = (await h.ctx.db.query('SELECT passcode_hash FROM users')).rows;
    for (const r of rows) expect(r.passcode_hash).toMatch(/^scrypt\$/);
    const otps = (await h.ctx.db.query('SELECT code_hash FROM otp_challenges')).rows;
    for (const o of otps) expect(o.code_hash).toMatch(/^[0-9a-f]{64}$/);
    const s = (await h.ctx.db.query('SELECT access_hash, refresh_hash FROM sessions')).rows;
    for (const x of s) expect(x.access_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('authentication and sessions', () => {
  it('logs in, rejects bad passcodes and locks the account after 5 failures', async () => {
    const u = await registerUser(h);
    const ok = await h.api('POST', '/v1/auth/login', { body: { identifier: u.email.toUpperCase(), passcode: PASSCODE, device } });
    expect(ok.status).toBe(200);
    expect((await h.api('GET', '/v1/me', { token: ok.body.accessToken })).body.user.email).toBe(u.email);
    for (let i = 0; i < 4; i++) expect((await h.api('POST', '/v1/auth/login', { body: { identifier: u.email, passcode: '999999', device } })).status).toBe(401);
    expect((await h.api('POST', '/v1/auth/login', { body: { identifier: u.email, passcode: '999999', device } })).status).toBe(423);
    // Even the correct passcode is refused while locked.
    expect((await h.api('POST', '/v1/auth/login', { body: { identifier: u.email, passcode: PASSCODE, device } })).body.error.code).toBe('ACCOUNT_LOCKED');
    const alert = await h.ctx.db.query("SELECT 1 FROM risk_alerts WHERE user_id = $1 AND type = 'account_lockout'", [u.id]);
    expect(alert.rowCount).toBe(1);
  });
  it('does not reveal whether an account exists', async () => {
    const a = await h.api('POST', '/v1/auth/login', { body: { identifier: 'nobody@example.com', passcode: PASSCODE, device } });
    const u = await registerUser(h);
    const b = await h.api('POST', '/v1/auth/login', { body: { identifier: u.email, passcode: '135790', device } });
    expect(a.status).toBe(401);
    expect(a.body.error).toMatchObject({ code: b.body.error.code, message: b.body.error.message });
  });
  it('requires authentication and expires access tokens', async () => {
    expect((await h.api('GET', '/v1/me')).status).toBe(401);
    expect((await h.api('GET', '/v1/me', { token: 'kga_forged' })).status).toBe(401);
    const u = await registerUser(h);
    await h.ctx.db.query("UPDATE sessions SET access_expires_at = now() - interval '1 second' WHERE id = $1", [u.sessionId]);
    const r = await h.api('GET', '/v1/me', { token: u.token });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('ACCESS_TOKEN_EXPIRED');
  });
  it('rotates refresh tokens and revokes the session when an old one is replayed', async () => {
    const u = await registerUser(h);
    const r1 = await h.api('POST', '/v1/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(r1.status).toBe(200);
    expect((await h.api('GET', '/v1/me', { token: u.token })).status).toBe(401); // old access token is dead
    expect((await h.api('GET', '/v1/me', { token: r1.body.accessToken })).status).toBe(200);
    const replay = await h.api('POST', '/v1/auth/refresh', { body: { refreshToken: u.refreshToken } });
    expect(replay.status).toBe(401);
    expect((await h.api('GET', '/v1/me', { token: r1.body.accessToken })).status).toBe(401); // whole session revoked
    expect((await h.ctx.db.query("SELECT 1 FROM risk_alerts WHERE type = 'refresh_token_reuse' AND user_id = $1", [u.id])).rowCount).toBe(1);
  });
  it('lists and revokes device sessions, and logs out', async () => {
    const u = await registerUser(h);
    const second = await h.api('POST', '/v1/auth/login', { body: { identifier: u.email, passcode: PASSCODE, device: { ...device, deviceId: 'second-device-1' } } });
    const list = await h.api('GET', '/v1/auth/sessions', { token: u.token });
    expect(list.body.sessions).toHaveLength(2);
    expect((await h.api('DELETE', `/v1/auth/sessions/${second.body.sessionId}`, { token: u.token })).status).toBe(200);
    expect((await h.api('GET', '/v1/me', { token: second.body.accessToken })).status).toBe(401);
    const other = await registerUser(h);
    expect((await h.api('DELETE', `/v1/auth/sessions/${u.sessionId}`, { token: other.token })).status).toBe(404);
    await h.api('POST', '/v1/auth/logout', { token: u.token });
    expect((await h.api('GET', '/v1/me', { token: u.token })).status).toBe(401);
  });
});

describe('step-up (payment confirmation) authentication', () => {
  it('issues a step-up token for the correct passcode only', async () => {
    const u = await registerUser(h);
    expect((await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'passcode', passcode: '777123' } })).status).toBe(401);
    expect((await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'passcode', passcode: PASSCODE } })).body.stepUpToken).toMatch(/^kgsu_/);
  });
  it('supports biometric confirmation with a device-bound Ed25519 key', async () => {
    const u = await registerUser(h);
    const key = deviceKey();
    // Enrolment needs a fresh passcode confirmation.
    expect((await h.api('POST', '/v1/auth/biometric/enrol', { token: u.token, body: { publicKey: key.publicKeyHex, stepUpToken: 'kgsu_invalid_token' } })).status).toBe(401);
    expect((await h.api('POST', '/v1/auth/biometric/enrol', { token: u.token, body: { publicKey: key.publicKeyHex, stepUpToken: await stepUp(h, u) } })).status).toBe(200);
    const ch = await h.api('POST', '/v1/auth/step-up/challenge', { token: u.token });
    const good = await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'biometric', challengeId: ch.body.challengeId, signature: key.sign(`${ch.body.challengeId}.${ch.body.nonce}`) } });
    expect(good.status).toBe(200);
    expect(good.body.method).toBe('biometric');
    // A challenge cannot be reused.
    const reuse = await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'biometric', challengeId: ch.body.challengeId, signature: key.sign(`${ch.body.challengeId}.${ch.body.nonce}`) } });
    expect(reuse.status).toBe(401);
    // A signature from a different key is rejected.
    const ch2 = await h.api('POST', '/v1/auth/step-up/challenge', { token: u.token });
    const bad = await h.api('POST', '/v1/auth/step-up', { token: u.token, body: { method: 'biometric', challengeId: ch2.body.challengeId, signature: deviceKey().sign(`${ch2.body.challengeId}.${ch2.body.nonce}`) } });
    expect(bad.status).toBe(401);
  });
});
