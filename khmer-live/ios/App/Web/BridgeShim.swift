// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Web/BridgeShim.swift — target: KhmerLive.
//
// The JavaScript injected at document start (main frame only, page content world) that gives the
// web app the same `window.KhmerLiveNative` object the Android app provides (bridge.ts, version 1).
//
// WHY A SHIM: on Android the WebView calls Kotlin synchronously. On iOS a WKWebView can only post
// messages to native code, asynchronously. So:
//   • ACTIONS (setSession, startMedia, authenticate, saveFile, …) post a JSON message
//     {"m": name, "a": [args]} to the handler "khmerLive" and return at once;
//   • SYNCHRONOUS GETTERS answer from a cache inside the page that native code keeps current:
//       info()            – filled at install time
//       mediaStatus()     – updated by every 'media' event (and optimistically by pause/resume)
//       canAuthenticate() – filled at install time and on every return to the app
//       updateStatus()    – always "idle" on iOS (a sideloaded app cannot update itself)
//       pendingShares()   – only items whose bytes have been pushed completely into the page
//       readShare()       – slices those pushed bytes (no round trip to native)
//   • saveFile / shareFile return 'saved' / 'shared' when the file was HANDED to iOS (the system
//     sheet then opens); they return 'error' only for an empty or oversized file. Whether the person
//     then actually saved or shared is not reported (bridge v1 has no event for it).
// Events from native reach the web app through window.__klNative.emit, which bridge.ts installs.
// If the shim runs before bridge.ts has installed it, events are queued and delivered as soon as
// bridge.ts assigns window.__klNative (a property setter catches the assignment).
//
// SECURITY: the script does nothing unless location.origin equals the configured origin and it
// runs in the top frame. Native code checks the origin of every message again (NativeBridge).

import Foundation

enum BridgeShim {
    static let handlerName = "khmerLive"
    /// Largest base64 file the page may hand to native in one saveFile/shareFile call.
    static let maxFileBase64 = 36 * 1024 * 1024

    /// - Parameters:
    ///   - origin: "https://host[:port]" of the configured base address.
    ///   - initial: cache values (JSON strings) known at install time.
    static func source(origin: String, initial: [String: String]) -> String {
        let initJSON = BridgeJSON.encode(initial)
        return """
        (function () {
          'use strict';
          var ORIGIN = \(JS.literal(origin));
          if (location.origin !== ORIGIN || window.top !== window) return;
          if (window.KhmerLiveNative) return;
          var wk = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.\(handlerName);
          if (!wk) return;

          var cache = \(initJSON);
          var shares = {};          // id -> { item, parts, bin, ready }
          var order = [];
          var queue = [];
          var target;
          var MAXB64 = \(maxFileBase64);

          function post(m, a) {
            try { wk.postMessage(JSON.stringify({ m: m, a: a || [] })); return true; } catch (e) { return false; }
          }
          function deliver(ev, json) {
            if (target && typeof target.emit === 'function') { try { target.emit(ev, json); } catch (e) {} }
            else { queue.push([ev, json]); if (queue.length > 200) queue.shift(); }
          }
          try {
            var existing = window.__klNative;
            Object.defineProperty(window, '__klNative', {
              configurable: true, enumerable: true,
              get: function () { return target; },
              set: function (v) { target = v; var q = queue; queue = []; for (var i = 0; i < q.length; i++) deliver(q[i][0], q[i][1]); }
            });
            if (existing) window.__klNative = existing;
          } catch (e) {}

          function patchMedia(fields) {
            try { var s = JSON.parse(cache.mediaStatus || '{}'); for (var k in fields) s[k] = fields[k]; cache.mediaStatus = JSON.stringify(s); } catch (e) {}
          }

          // ---- called by native code only (evaluateJavaScript) ----
          Object.defineProperty(window, '__klShim', { configurable: false, enumerable: false, writable: false, value: Object.freeze({
            set: function (key, json) { cache[key] = json; },
            emit: function (ev, json) {
              if (ev === 'media') cache.mediaStatus = json;
              if (ev === 'update') cache.updateStatus = json;
              deliver(ev, json);
            },
            shareBegin: function (itemJson) {
              try { var it = JSON.parse(itemJson); if (!shares[it.id]) { shares[it.id] = { item: it, parts: [], bin: null, ready: false }; order.push(it.id); } } catch (e) {}
            },
            shareChunk: function (id, b64) { var s = shares[id]; if (s && s.parts) s.parts.push(b64); },
            shareEnd: function (id) {
              var s = shares[id]; if (!s || !s.parts) return;
              try { var bin = ''; for (var i = 0; i < s.parts.length; i++) bin += atob(s.parts[i]); s.bin = bin; s.parts = null; s.ready = (bin.length === s.item.size); }
              catch (e) { s.ready = false; }
              if (s.ready) deliver('shared', JSON.stringify(s.item));
            },
            shareDrop: function (id) { delete shares[id]; order = order.filter(function (x) { return x !== id; }); }
          }) });

          // ---- window.KhmerLiveNative: same names and string results as bridge.ts ----
          var api = {
            info: function () { return cache.info || ''; },
            setSession: function (token, serverUrl, settingsJson) { post('setSession', [String(token), String(serverUrl), String(settingsJson || '{}')]); },
            clearSession: function () { post('clearSession'); },
            startMedia: function (o) { post('startMedia', [String(o || '{}')]); },
            stopMedia: function () { post('stopMedia'); },
            pauseMedia: function () { patchMedia({ paused: true }); post('pauseMedia'); },
            resumeMedia: function () { patchMedia({ paused: false }); post('resumeMedia'); },
            skipMedia: function () { post('skipMedia'); },
            replayMedia: function () { post('replayMedia'); },
            mediaStatus: function () { return cache.mediaStatus || ''; },
            pendingShares: function () {
              var out = []; for (var i = 0; i < order.length; i++) { var s = shares[order[i]]; if (s && s.ready) out.push(s.item); }
              return JSON.stringify(out);
            },
            readShare: function (id, offset, length) {
              var s = shares[id]; if (!s || !s.ready) return '';
              offset = Math.max(0, offset | 0); length = Math.max(0, length | 0);
              try { return btoa(s.bin.substr(offset, length)); } catch (e) { return ''; }
            },
            releaseShare: function (id) { window.__klShim.shareDrop(String(id)); post('releaseShare', [String(id)]); },
            authenticate: function (id, titleKm) { post('authenticate', [String(id), String(titleKm || '')]); },
            canAuthenticate: function () { return cache.canAuthenticate || 'unavailable'; },
            checkUpdate: function () { post('checkUpdate'); },
            startUpdate: function () { post('startUpdate'); },
            updateStatus: function () { return cache.updateStatus || ''; },
            startMeetingService: function (t) { post('startMeetingService', [String(t || '')]); },
            stopMeetingService: function () { post('stopMeetingService'); },
            keepScreenOn: function (on) { post('keepScreenOn', [!!on]); },
            saveFile: function (name, mime, b64) {
              if (typeof b64 !== 'string' || !b64.length || b64.length > MAXB64) return 'error';
              return post('saveFile', [String(name), String(mime), b64]) ? 'saved' : 'error';
            },
            shareFile: function (name, mime, b64, textKm) {
              if (typeof b64 !== 'string' || !b64.length || b64.length > MAXB64) return 'error';
              return post('shareFile', [String(name), String(mime), b64, String(textKm || '')]) ? 'shared' : 'error';
            },
            printHtml: function (html, jobName) { post('printHtml', [String(html), String(jobName || 'Khmer Live')]); }
          };
          Object.defineProperty(window, 'KhmerLiveNative', { configurable: false, enumerable: true, writable: false, value: Object.freeze(api) });
          post('hello');
        })();
        """
    }
}
