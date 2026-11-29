// Google Docs / Drive import (v1.3). Active only when the administrator has
// configured a Google Cloud OAuth client (app/config.php). The user signs in
// to Google and picks ONE file with the official Google Picker; the app gets
// access to that file only (drive.file scope). Google Docs are exported as
// Word (.docx). The file goes straight from Google to this device — it is not
// uploaded to our server — and the access token is revoked after use.

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const loadScript = (src) => new Promise((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)) return res();
  const s = document.createElement('script');
  s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('load ' + src));
  document.head.appendChild(s);
});

export async function pickFromDrive(cfg) {
  await loadScript('https://apis.google.com/js/api.js');
  await new Promise((r) => window.gapi.load('picker', r));
  await loadScript('https://accounts.google.com/gsi/client');
  const token = await new Promise((res, rej) => {
    const tc = window.google.accounts.oauth2.initTokenClient({
      client_id: cfg.clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => (r && r.access_token ? res(r.access_token) : rej(new Error('auth'))),
      error_callback: () => rej(new Error('auth')),
    });
    tc.requestAccessToken({ prompt: '' });
  });
  const picked = await new Promise((res) => {
    const G = window.google.picker;
    const view = new G.DocsView(G.ViewId.DOCS).setIncludeFolders(false)
      .setMimeTypes(['application/vnd.google-apps.document', 'application/pdf', DOCX, 'application/msword', 'application/vnd.oasis.opendocument.text', 'application/rtf', 'text/plain', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'].join(','));
    const picker = new G.PickerBuilder().setAppId(cfg.appId).setOAuthToken(token).setDeveloperKey(cfg.apiKey)
      .addView(view).setLocale(document.documentElement.lang === 'km' ? 'km' : 'en')
      .setCallback((d) => {
        if (d.action === G.Action.PICKED) res(d.docs[0]);
        else if (d.action === G.Action.CANCEL) res(null);
      }).build();
    picker.setVisible(true);
  });
  try {
    if (!picked) return null;
    const isGdoc = picked.mimeType === 'application/vnd.google-apps.document';
    const url = isGdoc
      ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(picked.id)}/export?mimeType=${encodeURIComponent(DOCX)}`
      : `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(picked.id)}?alt=media`;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('download ' + r.status);
    const blob = await r.blob();
    const name = (picked.name || 'document') + (isGdoc && !/\.docx$/i.test(picked.name || '') ? '.docx' : '');
    return new File([blob], name, { type: isGdoc ? DOCX : (blob.type || picked.mimeType) });
  } finally {
    try { window.google.accounts.oauth2.revoke(token, () => {}); } catch (_) { /* ignore */ }
  }
}
