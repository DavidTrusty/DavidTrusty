/* Service worker: caches ONLY the static application shell (code, styles,
 * fonts, icons, PDF.js, document libraries) so the installed app starts and
 * opens saved documents without internet. It never caches API calls, AI answers
 * or documents — documents live in the encrypted on-device library, not here. */
const VERSION = 'mas-v1.8.0';
const SHELL = [
  './',
  'manifest.webmanifest',
  'assets/css/app.css?v=1.8.0',
  'assets/js/app.js?v=1.8.0',
  'assets/js/viewer.js', 'assets/js/input.js', 'assets/js/gestures.js', 'assets/js/textmodel.js',
  'assets/js/ai.js', 'assets/js/panel.js', 'assets/js/i18n.js', 'assets/js/docindex.js', 'assets/js/indexer.js', 'assets/js/nav.js',
  'assets/js/annotations.js', 'assets/js/notes.js', 'assets/js/docsource.js', 'assets/js/doclibs.js', 'assets/js/gdrive.js', 'assets/js/scanner.js', 'assets/js/scanproc.js', 'assets/js/vault.js', 'assets/js/library.js', 'assets/js/outline.js', 'assets/js/compare.js', 'assets/js/ink.js', 'assets/js/penui.js', 'assets/js/chat.js', 'assets/js/hwpad.js',
  'assets/vendor/doclibs/doclibs.min.js', 'assets/vendor/heic/heic-worker.js', 'assets/vendor/heic/libheif-bundle.js',
  'assets/vendor/pdfjs/pdf.min.js', 'assets/vendor/pdfjs/pdf.worker.min.js',
  'assets/fonts/noto-sans-khmer-khmer-400-normal.woff2', 'assets/fonts/noto-sans-khmer-khmer-600-normal.woff2',
  'assets/fonts/noto-sans-khmer-khmer-700-normal.woff2', 'assets/fonts/noto-sans-khmer-latin-400-normal.woff2',
  'assets/fonts/noto-sans-khmer-latin-600-normal.woff2', 'assets/fonts/noto-sans-khmer-latin-700-normal.woff2',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/maskable-512.png', 'assets/icons/icon.svg', 'assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // never touch POSTs (AI requests)
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.includes('/api/') || path.endsWith('.php') && !path.endsWith('/index.php')) return; // no API caching
  if (req.mode === 'navigate') {
    // Network first so the latest version and security headers are used; the cached
    // shell when offline — or when the network does not answer within 4 seconds
    // (weak meeting-room Wi-Fi must not leave a blank screen).
    e.respondWith((async () => {
      const cached = await caches.match('./', { ignoreSearch: true });
      const net = fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put('./', copy)); }
        return res;
      });
      if (!cached) return net;
      const slow = new Promise((resolve) => setTimeout(() => resolve(cached), 4000));
      return Promise.race([net.catch(() => cached), slow]);
    })());
    return;
  }
  if (path.includes('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    })));
  }
});
