/* Service worker: caches ONLY the static application shell (code, styles,
 * fonts, icons, PDF.js). It never caches API calls, AI answers or PDFs —
 * PDFs are opened from local files and never fetched over the network. */
const VERSION = 'mas-v1.4.0';
const SHELL = [
  './',
  'manifest.webmanifest',
  'assets/css/app.css?v=1.4.0',
  'assets/js/app.js?v=1.4.0',
  'assets/js/viewer.js', 'assets/js/input.js', 'assets/js/gestures.js', 'assets/js/textmodel.js',
  'assets/js/ai.js', 'assets/js/panel.js', 'assets/js/i18n.js', 'assets/js/docindex.js', 'assets/js/indexer.js', 'assets/js/nav.js',
  'assets/js/annotations.js', 'assets/js/notes.js', 'assets/js/docsource.js', 'assets/js/doclibs.js', 'assets/js/gdrive.js', 'assets/js/scanner.js', 'assets/js/scanproc.js',
  'assets/vendor/pdfjs/pdf.min.js', 'assets/vendor/pdfjs/pdf.worker.min.js',
  'assets/fonts/noto-sans-khmer-khmer-400-normal.woff2', 'assets/fonts/noto-sans-khmer-khmer-600-normal.woff2',
  'assets/fonts/noto-sans-khmer-khmer-700-normal.woff2', 'assets/fonts/noto-sans-khmer-latin-400-normal.woff2',
  'assets/icons/icon-192.png', 'assets/icons/icon-512.png', 'assets/icons/icon.svg', 'assets/icons/apple-touch-icon.png',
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
    // Network first so the latest version and security headers are used;
    // cached shell only when offline.
    e.respondWith(fetch(req).catch(() => caches.match('./', { ignoreSearch: true })));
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
