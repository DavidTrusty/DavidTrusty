// v3.1 sign-in and access history — Settings screen and the warning after signing in.
// Server side: app/lib/SecLog.php + api/security.php. Only times, event types, shortened addresses and
// browser names are shown; no document information is involved.
import { postJson } from './ai.js';
import { t, num, getLang } from './i18n.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BAD = new Set(['login_fail', 'otp_fail', 'locked', 'password_check_fail', 'device_removed', 'sessions_revoked', 'session_revoked']);

export function fmtWhen(sec) {
  const d = new Date(sec * 1000);
  try { return d.toLocaleString(getLang() === 'km' ? 'km-KH' : 'en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (_) { return d.toISOString().slice(0, 16).replace('T', ' '); }
}

export class SecUI {
  /** c: dialog, toast, online():bool */
  constructor(c) {
    this.c = c;
    $('btn-sec-history')?.addEventListener('click', () => this.show());
    $('btn-sec-others')?.addEventListener('click', () => this.revokeOthers());
  }

  refresh() {
    const g = $('set-sec');
    if (g) g.hidden = !this.c.online();
  }

  /** After a successful sign-in: say so when wrong passwords or codes were tried since the previous sign-in. */
  async afterLogin(sec) {
    if (!sec || (!sec.fails && !sec.locked)) return;
    // never replace a dialog that is already open (e.g. the first-run privacy notice): wait until it is answered
    for (let i = 0; i < 1200 && !$('dialog').hidden; i++) await new Promise((r) => setTimeout(r, 250));
    if (!$('dialog').hidden) return;
    const body = t('secAlertBody', { n: num(sec.fails), l: num(sec.locked), when: sec.prev ? fmtWhen(sec.prev) : t('secNever') });
    const r = await this.c.dialog({ title: t('secAlertTitle'), html: `<p>${esc(body)}</p><p class="muted">${esc(t('secAlertHelp'))}</p>`, ok: t('secView') });
    if (r.ok) this.show();
  }

  async show() {
    let d;
    try { d = await postJson('api/security.php', { a: 'history' }); } catch (e) { return this.c.toast(t('err_api_error'), 5000); }
    const sess = d.sessions.map((s) => `<li class="sec-sess" data-id="${esc(s.id)}"><b>${esc(s.ua)}</b> · ${esc(s.ip)}<br><small>${esc(t('secSignedIn', { a: fmtWhen(s.at), b: fmtWhen(s.last) }))}</small> ${s.current ? `<span class="sec-cur">${esc(t('secThis'))}</span>` : `<button type="button" class="link-btn" data-revoke="${esc(s.id)}">${esc(t('secSignOut'))}</button>`}</li>`).join('');
    const rows = d.events.map((e) => `<tr class="${BAD.has(e.type) ? 'sec-bad' : ''}"><td>${esc(fmtWhen(e.t))}</td><td>${esc(t('sec_' + e.type))}${e.label ? ' — ' + esc(e.label) : ''}</td><td dir="ltr">${esc(e.ip)}</td><td>${esc(e.ua)}</td></tr>`).join('');
    const p = this.c.dialog({
      title: t('secTitle'),
      html: `<h4>${esc(t('secSessions'))}</h4><ul class="sec-list" id="sec-sessions">${sess || `<li>${esc(t('secNone'))}</li>`}</ul>
        <h4>${esc(t('secEvents'))}</h4><div class="sec-scroll"><table class="sec-t" id="sec-events"><thead><tr><th>${esc(t('secWhen'))}</th><th>${esc(t('secWhat'))}</th><th>${esc(t('secAddr'))}</th><th>${esc(t('secBrowser'))}</th></tr></thead><tbody>${rows || `<tr><td colspan="4">${esc(t('secNone'))}</td></tr>`}</tbody></table></div>
        <p class="muted">${esc(t('secPrivacy'))}</p>`,
      cancel: null,
    });
    const body = $('dialog-body');
    body.onclick = async (ev) => {
      const b = ev.target.closest('[data-revoke]');
      if (!b) return;
      b.disabled = true;
      try {
        const r = await postJson('api/security.php', { a: 'revoke', id: b.dataset.revoke });
        if (r.ok) { b.closest('li').remove(); this.c.toast(t('secSignedOut'), 4000); }
      } catch (_) { b.disabled = false; this.c.toast(t('err_api_error'), 5000); }
    };
    await p;
    body.onclick = null;
  }

  async revokeOthers() {
    const r = await this.c.dialog({ title: t('secOthers'), html: `<p>${esc(t('secOthersBody'))}</p>`, input: { type: 'password' }, ok: t('secOthers'), danger: true });
    if (!r.ok || !r.value) return;
    try {
      const res = await postJson('api/security.php', { a: 'revoke-others', password: r.value });
      this.c.toast(t('secOthersDone', { n: num(res.count) }), 5000);
    } catch (e) {
      this.c.toast(e && e.code === 'invalid' ? t('wrongPassword') : e && e.code === 'locked' ? t('tooManyAttempts', { m: num(Math.ceil(((e.extra && e.extra.retry_after) || 900) / 60)) }) : t('err_api_error'), 6000);
    }
  }
}
