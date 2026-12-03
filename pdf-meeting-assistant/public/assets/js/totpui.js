// v2.1 two-step sign-in — Settings screens (turn on with an authenticator app, backup codes, turn off).
// The sign-in screen part (asking for the code) is in app.js. The server side is app/lib/Totp.php + api/totp.php.
import { postJson } from './ai.js';
import { t, num } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const errText = (e) => (e && e.code === 'otp_invalid' ? t('otpWrong') : e && e.code === 'invalid' ? t('wrongPassword') : e && e.code === 'locked' ? t('tooManyAttempts', { m: num(Math.ceil(((e.extra && e.extra.retry_after) || 900) / 60)) }) : t('err_api_error'));

export class TotpUI {
  /** c: dialog, toast, online():bool */
  constructor(c) {
    this.c = c;
    $('btn-2fa-on')?.addEventListener('click', () => this.turnOn());
    $('btn-2fa-off')?.addEventListener('click', () => this.turnOff());
    $('btn-2fa-renew')?.addEventListener('click', () => this.renew());
  }

  /** known: the status from api/session.php (Settings already asks for it), so opening Settings sends nothing extra */
  async refresh(known) {
    const g = $('set-2fa');
    if (!g) return;
    if (!this.c.online()) { g.hidden = true; return; }
    try {
      const s = known || await postJson('api/totp.php', { a: 'status' });
      g.hidden = false;
      $('otp-status').textContent = s.enabled ? t('otpOnText', { n: num(s.backupLeft) }) : t('otpOffText');
      $('btn-2fa-on').hidden = s.enabled; $('btn-2fa-off').hidden = !s.enabled; $('btn-2fa-renew').hidden = !s.enabled;
    } catch (_) { g.hidden = true; }
  }

  async _password() {
    const r = await this.c.dialog({ title: t('otpTitle'), html: `<p>${esc(t('otpNeedPw'))}</p>`, input: { type: 'password' } });
    return r.ok && r.value ? r.value : null;
  }
  async _code(title = t('otpTitle')) {
    const r = await this.c.dialog({ title, html: `<p>${esc(t('otpPrompt'))}</p>`, input: { type: 'text', inputMode: 'numeric', placeholder: t('otpPlaceholder') } });
    return r.ok && r.value.trim() ? r.value.trim() : null;
  }
  async _showBackup(codes) {
    await this.c.dialog({ title: t('otpBackupTitle'), html: `<p>${esc(t('otpBackupBody'))}</p><pre class="sync-code otp-codes" dir="ltr">${codes.map(esc).join('\n')}</pre>`, cancel: null });
  }

  async turnOn() {
    let s;
    try { s = await postJson('api/totp.php', { a: 'start' }); } catch (e) { return this.c.toast(errText(e), 5000); }
    const r = await this.c.dialog({
      title: t('otpOn'),
      html: `<p>${esc(t('otpSetup'))}</p><p class="sync-code" dir="ltr">${esc(s.secret)}</p><p><a class="btn-secondary" href="${esc(s.uri)}">${esc(t('otpOpenApp'))}</a></p><p>${esc(t('otpSetup2'))}</p>`,
      input: { type: 'text', inputMode: 'numeric', placeholder: t('otpPlaceholder') },
    });
    if (!r.ok || !r.value.trim()) return;
    const pw = await this._password();
    if (!pw) return;
    try {
      const res = await postJson('api/totp.php', { a: 'confirm', code: r.value.trim(), password: pw });
      await this._showBackup(res.backupCodes);
      this.c.toast(t('otpEnabled'), 5000);
    } catch (e) { this.c.toast(errText(e), 6000); }
    this.refresh();
  }

  async turnOff() {
    const pw = await this._password(); if (!pw) return;
    const code = await this._code(t('otpOff')); if (!code) return;
    try { await postJson('api/totp.php', { a: 'disable', password: pw, code }); this.c.toast(t('otpDisabled'), 5000); } catch (e) { this.c.toast(errText(e), 6000); }
    this.refresh();
  }

  async renew() {
    const pw = await this._password(); if (!pw) return;
    const code = await this._code(t('otpRenew')); if (!code) return;
    try { const res = await postJson('api/totp.php', { a: 'renew', password: pw, code }); await this._showBackup(res.backupCodes); } catch (e) { this.c.toast(errText(e), 6000); }
    this.refresh();
  }
}
