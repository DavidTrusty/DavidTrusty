// v4.0 Chandy AI Anywhere — the link between this web app and the ChandyDocument Android app.
//
// The Android app shows this same website in a WebView. It adds one object, window.ChandyNative, and only for pages
// from https://chandyhack.com (WebViewCompat.addWebMessageListener with an origin rule; other sites never see it).
// Messages are small JSON strings. The Android app never holds the password, the encryption key or an API key: it
// only passes on text the user chose to send (Ask Chandy AI / Share), and offers device features the WebView lacks:
//   speech      — the device's text-to-speech engine (Android WebView has no speechSynthesis)
//   voice input — Android's speech recogniser (shown by the system, started only when the user taps the microphone)
//   share/save  — the Android share sheet, and "save file" for downloads made in the page (blob: links)
//   window      — close / expand / minimise the floating assistant
// In an ordinary browser there is no window.ChandyNative and nothing here changes the page.

const N = typeof window !== 'undefined' ? window.ChandyNative : null;
export const hasNative = !!(N && typeof N.postMessage === 'function');

const listeners = new Set();
const waiting = new Map();
let seq = 0;

if (hasNative) {
  N.onmessage = (e) => {
    let m = null;
    try { m = JSON.parse(typeof e === 'string' ? e : e.data); } catch (_) { return; }
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
    if (m.re && waiting.has(m.re)) { const w = waiting.get(m.re); waiting.delete(m.re); clearTimeout(w.timer); w.resolve(m); }
    for (const f of listeners) { try { f(m); } catch (_) { /* one listener failing must not stop the others */ } }
  };
}

/** Send a message to the Android app (no reply expected). */
export function send(type, data = {}) {
  if (!hasNative) return false;
  try { N.postMessage(JSON.stringify({ ...data, type })); return true; } catch (_) { return false; }
}
/** Send and wait for the reply that carries the same id. Resolves null on timeout or without the app. */
export function request(type, data = {}, timeout = 8000) {
  if (!hasNative) return Promise.resolve(null);
  const id = 'r' + (++seq) + '-' + Date.now().toString(36);
  return new Promise((resolve) => {
    const timer = timeout ? setTimeout(() => { waiting.delete(id); resolve(null); }, timeout) : 0;
    waiting.set(id, { resolve, timer });
    if (!send(type, { ...data, id })) { waiting.delete(id); clearTimeout(timer); resolve(null); }
  });
}
/** Listen to messages from the Android app. Returns a function that stops listening. */
export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ------------------------------------------------------------------ speech (read aloud) on the device engine
// A small speechSynthesis stand-in with the parts speak.js uses: getVoices, voiceschanged, speak, pause, resume,
// cancel and utterance end/error events. Pause is "stop and remember": speak.js reads in short pieces, so resume
// starts the current piece again.
// It replaces the WebView's own speechSynthesis even when one is present: in Android WebView it lists no voices and
// says nothing.
function installSpeech() {
  let voices = [];
  const evt = new EventTarget();
  let cur = null, curU = null, paused = false;
  class Utterance { constructor(text) { this.text = String(text || ''); this.lang = ''; this.voice = null; this.rate = 1; this.pitch = 1; this.onend = null; this.onerror = null; this.onstart = null; } }
  const speakNow = (u) => { cur = 'u' + (++seq); curU = u; send('tts', { op: 'speak', uid: cur, text: u.text.slice(0, 3900), lang: (u.voice && u.voice.lang) || u.lang || '', voice: (u.voice && u.voice.name) || '', rate: u.rate || 1 }); };
  const synth = {
    get speaking() { return !!curU; }, get paused() { return paused; }, get pending() { return false; },
    getVoices: () => voices.slice(),
    addEventListener: (k, f) => evt.addEventListener(k, f), removeEventListener: (k, f) => evt.removeEventListener(k, f),
    onvoiceschanged: null,
    speak(u) { paused = false; speakNow(u); },
    pause() { if (!curU) return; paused = true; send('tts', { op: 'stop' }); },
    resume() { if (!curU || !paused) return; paused = false; speakNow(curU); },
    cancel() { const u = curU; curU = null; cur = null; paused = false; send('tts', { op: 'stop' }); if (u && u.onerror) setTimeout(() => u.onerror({ error: 'interrupted' }), 0); },
  };
  on((m) => {
    if (m.type === 'ttsVoices' && Array.isArray(m.voices)) {
      voices = m.voices.filter((v) => v && typeof v.name === 'string').map((v) => ({ name: v.name, lang: String(v.lang || ''), localService: v.local !== false, default: !!v.default, voiceURI: v.name }));
      evt.dispatchEvent(new Event('voiceschanged')); if (typeof synth.onvoiceschanged === 'function') synth.onvoiceschanged();
    } else if (m.type === 'ttsEvent' && m.uid === cur && !paused) {
      const u = curU;
      if (m.ev === 'start') { if (u && u.onstart) u.onstart({}); return; }
      curU = null; cur = null;
      if (m.ev === 'end' && u && u.onend) u.onend({});
      if (m.ev === 'error' && u && u.onerror) u.onerror({ error: m.error || 'synthesis-failed' });
    }
  });
  try { Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true }); window.SpeechSynthesisUtterance = Utterance; } catch (_) { return; }
  send('tts', { op: 'voices' });
}

// ------------------------------------------------------------------ share and downloads
function installShare() {
  if (!navigator.share) {
    try {
      navigator.share = async (d = {}) => {
        const r = await request('share', { title: String(d.title || '').slice(0, 300), text: String(d.text || '').slice(0, 100000), url: String(d.url || '').slice(0, 2000) }, 0);
        if (r && r.cancelled) throw new DOMException('cancelled', 'AbortError');
      };
    } catch (_) { /* navigator is read-only here: the page's own fallback (copy/download) is used */ }
  }
  // <a download href="blob:…"> links do nothing in a WebView: the file is handed to Android's "save" screen instead.
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (!a || !/^(blob|data):/.test(a.href)) return;
    e.preventDefault();
    saveFile(a.href, a.getAttribute('download') || 'ChandyDocument');
  }, true);
  // links made in code and clicked without being in the page (a.click()) do not bubble: catch those too
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download') && /^(blob|data):/.test(this.href) && !this.isConnected) { saveFile(this.href, this.getAttribute('download') || 'ChandyDocument'); return; }
    return click.call(this);
  };
}
async function saveFile(href, name) {
  try {
    const blob = await (await fetch(href)).blob();
    if (blob.size > 60 * 1024 * 1024) { send('toast', { key: 'tooLarge' }); return; }
    const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
    send('saveFile', { name: String(name).slice(0, 200), mime: blob.type || 'application/octet-stream', b64 });
  } catch (_) { /* nothing saved; the page keeps working */ }
}

if (hasNative) {
  try { document.documentElement.classList.add('native-app'); } catch (_) { /* ignore */ }
  installSpeech();
  installShare();
}
