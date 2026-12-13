/* Update keeper (classic script, loaded before the app module).
 *
 * Makes every copy of the app move to a new version by itself — Chrome/Edge on Windows, Android
 * Chrome and Samsung Internet, iPhone/iPad Safari and home-screen apps, AND the built-in browsers of
 * Telegram, Facebook, Messenger, Instagram, LINE etc., which often have no service worker — and
 * repairs a copy whose cached files come from two different versions (the v1.8.0 problem).
 *
 * It ONLY touches the app's own program files: Cache Storage entries named "mas-…" and the browser's
 * HTTP cache for files under assets/. It never reads, changes or deletes IndexedDB (encrypted
 * documents, notes, conversations), the user's settings, cookies (sign-in) or anything on the server.
 * Its only own records: "mas.update.v" (last version seen, localStorage) and a reload counter
 * (sessionStorage).
 *
 * Policy:
 *  - The app failed to start (mixed old/new files)  -> refresh the program files and reload at once.
 *  - The app is on the lock / sign-in screen          -> apply a waiting update and reload.
 *  - The app is unlocked and in use                    -> never reload under the user: show a small
 *    bar ("new version — tap to update"); the update is applied the next time the app locks.
 *  - At most 2 automatic reloads per 2 minutes; after that a message with a "Try again" button.
 */
(function () {
  'use strict';
  // v4.0: the compact Chandy AI window (Android "Ask Chandy AI", iPhone Shortcut) is marked before the page is drawn
  if (/[?&]assistant=1(?:&|$)/.test(location.search)) document.documentElement.classList.add('assistant');
  var ORIGIN_PATH = location.pathname.replace(/[^/]*$/, '');          // folder of the app
  var VERSION = (function () {
    var s = document.currentScript && document.currentScript.src;
    var m = s && s.match(/[?&]v=([^&#]+)/);
    return m ? decodeURIComponent(m[1]) : '';
  })();
  // Every program file (same list as sw.js). Fonts and images never change between versions.
  var FILES = ['assets/css/app.css?v=' + VERSION, 'assets/js/app.js?v=' + VERSION,
    'assets/js/viewer.js', 'assets/js/input.js', 'assets/js/gestures.js', 'assets/js/textmodel.js', 'assets/js/ai.js',
    'assets/js/panel.js', 'assets/js/i18n.js', 'assets/js/docindex.js', 'assets/js/indexer.js', 'assets/js/nav.js',
    'assets/js/annotations.js', 'assets/js/notes.js', 'assets/js/docsource.js', 'assets/js/doclibs.js', 'assets/js/gdrive.js',
    'assets/js/scanner.js', 'assets/js/scanproc.js', 'assets/js/vault.js', 'assets/js/library.js', 'assets/js/outline.js',
    'assets/js/compare.js', 'assets/js/ink.js', 'assets/js/penui.js', 'assets/js/chat.js', 'assets/js/hwpad.js',
    'assets/js/calcore.js', 'assets/js/calendar.js', 'assets/js/schedule.js',
    'assets/vendor/doclibs/doclibs.min.js', 'assets/vendor/heic/heic-worker.js', 'assets/vendor/heic/libheif-bundle.js',
    'assets/vendor/pdfjs/pdf.min.js', 'assets/vendor/pdfjs/pdf.worker.min.js', 'manifest.webmanifest'];
  // ---- signed updates (v3.1). When RELEASE_KEY holds the owner's public key, a downloaded new version is only
  // allowed to take over after the RUNNING (already trusted) version has checked it: release-manifest.json must carry a
  // valid ECDSA P-256 signature from that key, name a NEWER version, and list the SHA-256 of every program file the new
  // version stored in its cache (and of its sw.js). Otherwise the update is refused and a message is shown.
  // Limits (docs/SECURITY-ARCHITECTURE.md §Signed updates): this DETECTS a tampered update, it cannot fully PREVENT it —
  // browsers still activate a waiting service worker once every tab of the app is closed, and a device that loads the
  // app for the first time (or after its storage was cleared) trusts whatever the server sends. The page HTML is made
  // by PHP per request and is not covered. null = not set up yet: updates behave exactly as before.
  var RELEASE_KEY = null;
  try {
    if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname) && window.__masReleaseKeyTest) RELEASE_KEY = window.__masReleaseKeyTest;   // tests only
  } catch (e) { /* ignore */ }
  var verdict = { worker: null, p: null, result: null };
  function hexOf(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function sha(buf) { return crypto.subtle.digest('SHA-256', buf).then(hexOf); }
  function newer(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  }
  function b64bytes(s) { var bin = atob(String(s).trim()), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  // -> {ok, reason, version, checked}. reason: bad_signature | bad_manifest | not_newer | no_cache | file_mismatch | sw_mismatch
  function verifyRelease(manText, sigB64, jwk, current, swUrl) {
    if (!window.crypto || !crypto.subtle) return Promise.resolve({ ok: false, reason: 'no_crypto' });
    var man, version, checked = 0;
    return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
      .then(function (key) { return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64bytes(sigB64), new TextEncoder().encode(manText)); })
      .then(function (good) {
        if (!good) throw 'bad_signature';
        try { man = JSON.parse(manText); } catch (e) { throw 'bad_manifest'; }
        if (!man || man.format !== 1 || !man.files || !/^\d+\.\d+\.\d+$/.test(man.version || '')) throw 'bad_manifest';
        version = man.version;
        if (!newer(version, current)) throw 'not_newer';
        return caches.has('mas-v' + version);
      })
      .then(function (has) {
        if (!has) throw 'no_cache';
        return caches.open('mas-v' + version);
      })
      .then(function (cache) {
        var names = Object.keys(man.files).filter(function (f) { return f !== 'sw.js'; });
        return Promise.all(names.map(function (f) {
          return cache.match(new URL(f, location.origin + ORIGIN_PATH).href).then(function (r) {
            if (!r) throw 'file_mismatch';
            return r.arrayBuffer();
          }).then(sha).then(function (h) { if (h !== man.files[f]) throw 'file_mismatch'; checked++; });
        }));
      })
      .then(function () {
        if (!swUrl || !man.files['sw.js']) return;
        return fetch(swUrl, { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.arrayBuffer(); }).then(sha)
          .then(function (h) { if (h !== man.files['sw.js']) throw 'sw_mismatch'; checked++; });
      })
      .then(function () { return { ok: true, version: version, checked: checked }; },
            function (e) { return { ok: false, reason: typeof e === 'string' ? e : 'bad_signature', version: version }; });
  }
  // Check the waiting version once; resolves true when it may take over.
  function gate(w) {
    if (!RELEASE_KEY) return Promise.resolve(true);
    if (verdict.worker === w && verdict.p) return verdict.p;
    verdict.worker = w; verdict.result = null;
    var opts = { cache: 'no-store', credentials: 'same-origin' };
    verdict.p = Promise.all([fetch('release-manifest.json', opts), fetch('release-manifest.sig', opts)]).then(function (rs) {
      if (!rs[0].ok || !rs[1].ok) return { ok: false, reason: 'no_manifest' };
      return Promise.all([rs[0].text(), rs[1].text()]).then(function (t) { return verifyRelease(t[0], t[1], RELEASE_KEY, VERSION, w.scriptURL); });
    }, function () { return { ok: false, reason: 'offline' }; }).then(function (r) {
      verdict.result = r;
      if (r.reason === 'offline') { verdict.worker = null; verdict.p = null; return false; }   // try again later, no alarm
      if (!r.ok) showRefused(r.reason);
      return r.ok;
    });
    return verdict.p;
  }
  window.__masUpdate = { verify: verifyRelease, keyConfigured: function () { return !!RELEASE_KEY; }, last: function () { return verdict.result; } };

  var GUARD = 'mas.update.reloads';
  var sw = ('serviceWorker' in navigator) ? navigator.serviceWorker : null;
  var registration = null;
  var reloading = false;

  var lang = function () {
    try { return JSON.parse(localStorage.getItem('mas.lang') || '""') === 'en' ? 'en' : 'km'; } catch (e) { return 'km'; }
  };
  var booted = function () { return !!(window.__masApp && window.__masApp.booted); };
  var safeToReload = function () {
    var a = window.__masApp;
    return !a || !a.booted || (typeof a.isLocked === 'function' && a.isLocked());
  };

  function reloadGuarded() {
    if (reloading) return false;
    var now = Date.now(), log = [];
    try { log = JSON.parse(sessionStorage.getItem(GUARD) || '[]'); } catch (e) { log = []; }
    log = log.filter(function (t) { return now - t < 120000; });
    if (log.length >= 2) return false;
    log.push(now);
    try { sessionStorage.setItem(GUARD, JSON.stringify(log)); } catch (e) { /* private mode */ }
    reloading = true;
    location.reload();
    return true;
  }

  // Ask the server again for every program file and store the answer in the browser's HTTP cache.
  // mode 'reload' = download again; 'no-cache' = ask whether it changed (cheap when it did not).
  function refreshFiles(mode) {
    var urls = {};
    FILES.forEach(function (f) { urls[new URL(f, location.origin + ORIGIN_PATH).href] = 1; });
    try {
      performance.getEntriesByType('resource').forEach(function (e) {
        if (e.name.indexOf(location.origin + ORIGIN_PATH + 'assets/') === 0) urls[e.name] = 1;
      });
    } catch (e) { /* old browser */ }
    if (!window.fetch) return Promise.resolve();
    return Promise.all(Object.keys(urls).map(function (u) {
      return fetch(u, { cache: mode, credentials: 'same-origin' }).then(function (r) {
        return r.arrayBuffer();                              // read to the end so the browser stores it
      }).catch(function () {});
    }));
  }
  function deleteAppCaches() {
    if (!window.caches) return Promise.resolve();
    return caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('mas-') === 0; })
        .map(function (k) { return caches.delete(k); }));
    }).catch(function () {});
  }

  // ---- service worker (when the browser has one)
  function activateWaiting(userAsked) {
    var w = registration && registration.waiting;
    if (!w) return false;
    if (RELEASE_KEY && !(verdict.worker === w && verdict.result && verdict.result.ok)) {
      // not checked yet: check first, then take over only if it is still a good moment
      gate(w).then(function (ok) { if (ok && registration.waiting === w && (userAsked || safeToReload())) activateWaiting(userAsked); });
      return true;
    }
    w.postMessage('SKIP_WAITING');
    return true;
  }
  function decide() {
    var w = registration && registration.waiting;
    if (!w) return;
    gate(w).then(function (ok) {
      if (!ok || registration.waiting !== w) return;
      if (safeToReload()) activateWaiting(); else showBar();
    });
  }
  if (sw) {
    var hadController = !!sw.controller;
    sw.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }   // first install: nothing to refresh
      if (safeToReload()) { if (!reloadGuarded()) showStuck(); } else showBar();
    });
  }

  // ---- repair: the app module did not start (e.g. new app.js + old gestures.js)
  var repairing = false;
  function repair() {
    if (repairing || booted()) return;
    repairing = true;
    var reg = sw ? sw.getRegistration().catch(function () { return null; }) : Promise.resolve(null);
    reg.then(function (r) {
      if (r) registration = registration || r;
      if (activateWaiting()) return;                         // a fresh version is ready: use it
      var inst = registration && registration.installing;
      if (inst) {                                            // still downloading: wait for it
        var t = setTimeout(clearAndReload, 20000);
        inst.addEventListener('statechange', function () {
          if (inst.state === 'installed') { clearTimeout(t); if (!activateWaiting()) clearAndReload(); }
          else if (inst.state === 'redundant') { clearTimeout(t); clearAndReload(); }
        });
        return;
      }
      clearAndReload();
    });
  }
  var clearing = false;
  function clearAndReload() {
    if (clearing) return;
    clearing = true;
    deleteAppCaches()
      .then(function () { return refreshFiles('reload'); })
      .then(function () { return registration ? registration.update().catch(function () {}) : null; })
      .then(function () { if (!activateWaiting() && !reloadGuarded()) showStuck(); },
            function () { if (!reloadGuarded()) showStuck(); });
  }

  // Module link errors ("does not provide an export named …") reach window.onerror.
  window.addEventListener('error', function (ev) {
    var m = String((ev && ev.message) || '');
    if (!booted() && /export|import|module|Unexpected token|is not defined|SyntaxError/i.test(m)) setTimeout(repair, 300);
  }, true);
  // The new app script found the previous version's page: load the fresh page now.
  window.addEventListener('mas-stale-page', function () { setTimeout(repair, 0); });
  // Fallback: the module never reported that it started.
  window.addEventListener('load', function () {
    setTimeout(function () { if (!booted()) repair(); }, 8000);
  });

  // ---- first start of a new version: quietly re-check every program file, including those loaded
  // only later (scanner, Google Drive, Word/Excel import), so none can be an old copy.
  function checkVersionOnce() {
    var seen = null;
    try { seen = localStorage.getItem('mas.update.v'); } catch (e) { /* private mode */ }
    if (!VERSION || seen === VERSION) return;
    refreshFiles('no-cache').then(function () {
      try { localStorage.setItem('mas.update.v', VERSION); } catch (e) { /* private mode */ }
    });
  }
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (!booted()) return;
      // Started fine: the loop guard only has to stop repeated FAILED starts, so reset it.
      try { sessionStorage.removeItem(GUARD); } catch (e) { /* ignore */ }
      checkVersionOnce();
    }, 3000);
  });

  // ---- messages
  function note(id, text, buttons, top) {
    if (document.getElementById(id) || !document.body) return null;
    var box = document.createElement('div');
    box.id = id;
    box.setAttribute('role', 'status');
    box.setAttribute('style', 'position:fixed;left:50%;transform:translateX(-50%);z-index:2147483000;' +
      (top ? 'top:calc(10px + env(safe-area-inset-top));' : 'bottom:calc(12px + env(safe-area-inset-bottom));') +
      'width:max-content;max-width:min(92vw,560px);box-sizing:border-box;padding:10px 14px;border-radius:14px;' +
      'background:#14284b;color:#fff;font:inherit;font-size:14px;line-height:1.45;box-shadow:0 4px 16px rgba(0,0,0,.25)');
    var p = document.createElement('div');
    p.textContent = text;
    box.appendChild(p);
    if (buttons && buttons.length) {
      var row = document.createElement('div');
      row.setAttribute('style', 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px;flex-wrap:wrap');
      buttons.forEach(function (b) {
        var el = document.createElement(b.href ? 'a' : 'button');
        if (b.href) el.href = b.href; else el.type = 'button';
        el.textContent = b.label;
        el.setAttribute('style', 'border:0;border-radius:999px;padding:6px 14px;font:inherit;font-size:14px;cursor:pointer;text-decoration:none;' +
          (b.primary ? 'background:#fff;color:#14284b' : 'background:rgba(255,255,255,.15);color:#fff'));
        el.addEventListener('click', function (e) { if (b.onClick) { e.preventDefault(); b.onClick(); } });
        row.appendChild(el);
      });
      box.appendChild(row);
    }
    document.body.appendChild(box);
    return box;
  }
  function showBar() {
    var en = lang() === 'en';
    note('update-bar', en ? 'A new version is ready. Your documents stay saved.' : 'កំណែថ្មីរួចរាល់។ ឯកសាររបស់អ្នកនៅរក្សាទុកដដែល។',
      [{ label: en ? 'Update now' : 'ធ្វើបច្ចុប្បន្នភាពឥឡូវ', primary: true, onClick: function () {
        if (!activateWaiting(true)) { reloading = false; location.reload(); }
      } }]);
  }
  function showRefused(reason) {
    var en = lang() === 'en';
    var b = document.getElementById('update-bar'); if (b) b.remove();
    note('update-refused', (en
      ? 'A downloaded update could not be verified as an official ChandyDocument release, so it was NOT installed. Keep using this version, do not clear the browser data, and tell the person who manages the app.'
      : 'កំណែថ្មីដែលបានទាញយក មិនអាចផ្ទៀងផ្ទាត់ថាជាកំណែផ្លូវការរបស់ ChandyDocument ទេ ដូច្នេះមិនបានដំឡើងទេ។ សូមបន្តប្រើកំណែនេះ កុំលុបទិន្នន័យកម្មវិធីរុករក ហើយប្រាប់អ្នកគ្រប់គ្រងកម្មវិធី។') + ' (' + reason + ')',
      [{ label: en ? 'OK' : 'យល់ព្រម', primary: true, onClick: function () { var x = document.getElementById('update-refused'); if (x) x.remove(); } }], true);
  }
  function showStuck() {
    var en = lang() === 'en';
    note('update-stuck', en
      ? 'The app could not finish updating. Check the internet connection and try again. Your documents are safe.'
      : 'កម្មវិធីមិនអាចធ្វើបច្ចុប្បន្នភាពបានចប់ទេ។ សូមពិនិត្យអ៊ីនធឺណិត ហើយព្យាយាមម្តងទៀត។ ឯកសាររបស់អ្នកមានសុវត្ថិភាព។',
      [{ label: en ? 'Try again' : 'ព្យាយាមម្តងទៀត', primary: true, onClick: function () {
        try { sessionStorage.removeItem(GUARD); } catch (e) { /* ignore */ }
        repairing = false; clearing = false; reloading = false; repair();
      } }]);
  }

  // ---- built-in browsers of chat / social apps: keep a separate, often temporary storage
  var ua = navigator.userAgent || '';
  var inApp = /Telegram|FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|MicroMessenger|TikTok|musical_ly|Snapchat|Twitter|LinkedInApp|GSA\//i.test(ua) ||
    (/Android/i.test(ua) && /; wv\)/.test(ua));
  if (inApp) {
    document.addEventListener('DOMContentLoaded', function () {
      try { if (sessionStorage.getItem('mas.update.inappOk')) return; } catch (e) { /* ignore */ }
      var en = lang() === 'en';
      var android = /Android/i.test(ua);
      var buttons = [];
      if (android) buttons.push({ label: en ? 'Open in Chrome' : 'បើកក្នុង Chrome', primary: true,
        href: 'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(location.href) + ';end' });
      buttons.push({ label: en ? 'Continue here' : 'បន្តនៅទីនេះ', onClick: function () {
        try { sessionStorage.setItem('mas.update.inappOk', '1'); } catch (e) { /* ignore */ }
        var b = document.getElementById('inapp-note'); if (b) b.remove();
      } });
      note('inapp-note', en
        ? 'You opened the app inside another app’s browser. It works here, but documents saved in ' + (android ? 'Chrome' : 'Safari') +
          ' are not visible here and you may have to sign in each time. For your saved documents, ' +
          (android ? 'open it in Chrome.' : 'tap ⋯ or the compass icon and choose “Open in Safari”.')
        : 'អ្នកបានបើកកម្មវិធីក្នុងកម្មវិធីរុករករបស់កម្មវិធីផ្សេង។ វាដំណើរការនៅទីនេះ ប៉ុន្តែឯកសារដែលបានរក្សាទុកក្នុង ' + (android ? 'Chrome' : 'Safari') +
          ' មិនបង្ហាញនៅទីនេះទេ ហើយអាចត្រូវចូលម្តងទៀតរាល់ពេល។ ដើម្បីឃើញឯកសាររបស់អ្នក ' +
          (android ? 'សូមបើកក្នុង Chrome។' : 'សូមចុច ⋯ ឬរូបត្រីវិស័យ ហើយជ្រើស “Open in Safari”។'),
        buttons, true);
    });
  }

  // While a waiting update exists, apply it as soon as the app is locked (idle / screen locked).
  setInterval(function () {
    if (registration && registration.waiting && safeToReload()) activateWaiting();
  }, 15000);

  // ---- register and keep checking for new versions
  function start() {
    if (!sw) return;                                          // no service worker: repair above still works
    sw.register('sw.js', { scope: './', updateViaCache: 'none' }).then(function (reg) {
      registration = reg;
      reg.addEventListener('updatefound', function () {
        var nw = reg.installing;
        if (nw) nw.addEventListener('statechange', function () { if (nw.state === 'installed' && sw.controller) decide(); });
      });
      if (reg.waiting && sw.controller) decide();
      reg.update().catch(function () {});
      setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') reg.update().catch(function () {});
      });
    }).catch(function () { /* optional: the app also works without offline support */ });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
