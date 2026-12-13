/* Service worker: caches ONLY the static application shell (code, styles,
 * fonts, icons, PDF.js, document libraries) so the installed app starts and
 * opens saved documents without internet. It never caches API calls, AI answers
 * or documents — documents live in the encrypted on-device library, not here.
 *
 * Update rules (1.8.1+):
 *  - Every file of a new version is downloaded fresh from the server (bypassing the
 *    browser's HTTP cache), so a new version can never be mixed with old files.
 *  - Files are served only from THIS version's cache.
 *  - A new version waits until the page says it is safe (assets/js/update.js sends
 *    SKIP_WAITING), so an open document is never reloaded under the user.
 *  - Only this app's own "mas-…" caches are ever deleted. IndexedDB, localStorage and
 *    cookies are never touched. */
const VERSION = 'mas-v4.0.0';
const SHELL = [
  './',
  'manifest.webmanifest',
  'assets/css/app.css?v=4.0.0',
  'assets/js/app.js?v=4.0.0',
  'assets/js/update.js?v=4.0.0',
  'assets/js/viewer.js', 'assets/js/input.js', 'assets/js/gestures.js', 'assets/js/textmodel.js',
  'assets/js/ai.js', 'assets/js/klib.js', 'assets/js/workcore.js', 'assets/js/work.js', 'assets/js/refpane.js', 'assets/js/briefcore.js', 'assets/js/writecore.js', 'assets/js/write.js', 'assets/js/redact.js', 'assets/js/recorder.js', 'assets/js/knowledge.js', 'assets/js/news.js', 'assets/js/newscore.js', 'assets/js/foldercore.js', 'assets/js/libexplorer.js', 'assets/js/panel.js', 'assets/js/i18n.js', 'assets/js/docindex.js', 'assets/js/indexer.js', 'assets/js/nav.js',
  'assets/js/annotations.js', 'assets/js/notes.js', 'assets/js/docsource.js', 'assets/js/doclibs.js', 'assets/js/gdrive.js', 'assets/js/scanner.js', 'assets/js/scanproc.js', 'assets/js/vault.js', 'assets/js/autobackup.js', 'assets/js/speak.js', 'assets/js/nativebridge.js', 'assets/js/assistant.js', 'assets/js/library.js', 'assets/js/outline.js', 'assets/js/compare.js', 'assets/js/ink.js', 'assets/js/penui.js', 'assets/js/chat.js', 'assets/js/hwpad.js', 'assets/js/calcore.js', 'assets/js/calendar.js', 'assets/js/schedule.js', 'assets/js/synccrypto.js', 'assets/js/syncmerge.js', 'assets/js/sync.js', 'assets/js/syncui.js', 'assets/js/claudebridge.js', 'assets/js/totpui.js', 'assets/js/secui.js', 'assets/js/biometric.js', 'assets/js/docmeta.js', 'assets/js/docintel.js', 'assets/js/bulkimport.js', 'assets/js/ocr.js',
  'assets/vendor/doclibs/doclibs.min.js', 'assets/vendor/heic/heic-worker.js', 'assets/vendor/heic/libheif-bundle.js',
  'assets/vendor/pdfjs/pdf.min.js', 'assets/vendor/pdfjs/pdf.worker.min.js',
  'assets/fonts/noto-sans-khmer-khmer-400-normal.woff2', 'assets/fonts/noto-sans-khmer-khmer-600-normal.woff2',
  'assets/fonts/noto-sans-khmer-khmer-700-normal.woff2', 'assets/fonts/noto-sans-khmer-latin-400-normal.woff2',
  'assets/fonts/noto-sans-khmer-latin-600-normal.woff2', 'assets/fonts/noto-sans-khmer-latin-700-normal.woff2',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-512.png', 'assets/icons/icon.svg', 'assets/icons/apple-touch-icon.png',
];

// Download one file straight from the server: a unique query string plus cache:'reload'
// so neither the browser's HTTP cache nor any proxy can hand back an older copy.
async function fresh(path) {
  const url = new URL(path, self.registration.scope);
  url.searchParams.set('__sw', VERSION);
  let res;
  try { res = await fetch(url.href, { cache: 'reload', credentials: 'same-origin' }); }
  catch (e) { res = await fetch(url.href, { credentials: 'same-origin' }); }   // very old Safari
  if (!res.ok) throw new Error('install: ' + path + ' ' + res.status);
  return res;
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    const files = await Promise.all(SHELL.map(async (p) => [p, await fresh(p)]));
    await Promise.all(files.map(([p, res]) => cache.put(new URL(p, self.registration.scope).href, res)));
    // First install (no older version running): take over at once. Otherwise wait for the
    // page's SKIP_WAITING message, so an unlocked document is never reloaded mid-use.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mas-') && k !== VERSION && k !== SHARE_INBOX && k !== OCR_CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// v2.0 "Share to ChandyDocument" (Android, installed app): the shared files are held in a short-lived cache
// only until the app (after sign-in) moves them into the encrypted library, then the cache is emptied.
const SHARE_INBOX = 'mas-share-inbox';
// v2.2 on-device OCR engine and Khmer/English language data (~16 MB on the server, ~8 MB used per device): NOT in the
// shell above, so a device downloads them only when OCR is switched on. Kept in their own cache, named after the
// engine version, so an app update does not download them again. These files are public program/language data —
// never document content.
const OCR_CACHE = 'mas-ocr-tesseract-7.0.0';
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).searchParams.has('share-target')) {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const files = form.getAll('files').filter((f) => f && typeof f === 'object' && f.size > 0).slice(0, 10);
        const inbox = await caches.open(SHARE_INBOX);
        for (const k of await inbox.keys()) await inbox.delete(k);
        let i = 0;
        for (const f of files) {
          if (f.size > 150 * 1024 * 1024) continue;
          await inbox.put(new URL('shared/' + (i++), self.registration.scope).href, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || 'document') } }));
        }
      } catch (_) { /* nothing shared */ }
      return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;                       // never touch POSTs (AI requests)
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.includes('/__native/')) return;                 // v4.0: files handed over by the Android app (never cached)
  if (path.includes('/api/') || path.endsWith('.php') && !path.endsWith('/index.php')) return; // no API caching
  if (req.mode === 'navigate') {
    // Network first so the latest version and security headers are used; the cached
    // shell when offline — or when the network does not answer within 4 seconds
    // (weak meeting-room Wi-Fi must not leave a blank screen).
    e.respondWith((async () => {
      const cache = await caches.open(VERSION);
      const cached = await cache.match('./', { ignoreSearch: true });
      const net = fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); cache.put('./', copy); }
        return res;
      });
      if (!cached) return net;
      const slow = new Promise((resolve) => setTimeout(() => resolve(cached), 4000));
      return Promise.race([net.catch(() => cached), slow]);
    })());
    return;
  }
  if (path.includes('/assets/')) {
    e.respondWith((async () => {
      const cache = await caches.open(path.includes('/assets/vendor/tesseract/') ? OCR_CACHE : VERSION);   // this version's files only
      const hit = await cache.match(req);
      if (hit) return hit;
      let res;
      try { res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }); }
      catch (err) { res = await fetch(req); }
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    })());
  }
});
