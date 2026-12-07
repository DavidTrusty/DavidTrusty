// Client for /api/ask.php: POST JSON, read the SSE stream progressively.
// Handles abort, first-byte timeout, stall detection and one automatic retry
// for network failures that happen before any answer text arrived.

const FIRST_BYTE_TIMEOUT_MS = 45_000;
const STALL_TIMEOUT_MS = 40_000;

export class ApiError extends Error {
  constructor(code, status, extra) { super(code); this.code = code; this.status = status; this.extra = extra || {}; }
}

let csrf = '';
export function setCsrf(token) { csrf = token || ''; }
export function getCsrf() { return csrf; }

// v3.4.2 "stay signed in": when the server session has ended (idle, 12-hour limit, browser closed) the device
// token starts a new one, and the request is sent once more with the new session's CSRF token. Shared by every
// caller so a burst of requests asks only once.
let renewing = null;
const RENEWABLE = (status, code) => status === 401 || (status === 403 && code === 'bad_csrf');
export function renewSession() {
  if (!renewing) {
    renewing = (async () => {
      try {
        const r = await fetch('api/session.php', { credentials: 'same-origin', cache: 'no-store' });
        if (!r.ok) return false;
        const s = await r.json();
        if (s.csrf) csrf = s.csrf;
        return !!(s.authenticated && s.staySignedIn);
      } catch (_) { return false; }
    })().finally(() => { setTimeout(() => { renewing = null; }, 0); });
  }
  return renewing;
}
export const renewable = RENEWABLE;

// v2.2: requests that send document content to the AI pass through one check — the open document's classification
// (restricted: never; confidential: asks). The guard is set by the app; it resolves true (go) or false (stop).
// only requests that carry the open document's pages or text (meeting audio, calendar images and query words do not)
// Every endpoint that can carry document content (text, passages or page images). search-expand carries only the typed query.
const AI_URL = /api\/(ask|compare|chat|handwriting|overview|search-rank|knowledge|schedule|transcribe|tasks|write)\.php/;
let aiGuard = null;
export function setAiGuard(fn) { aiGuard = fn; }
async function guardAi(url, body) {
  if (aiGuard && AI_URL.test(url) && !(await aiGuard(url, body || {}))) throw new ApiError('not_allowed', 0);
}

export async function postJson(url, body, _retried = false) {
  if (!_retried) await guardAi(url, body);
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(body || {}),
    });
  } catch (_) {
    throw new ApiError('net', 0);
  }
  let data = {};
  try { data = await res.json(); } catch (_) { /* ignore */ }
  // never for sign-in itself: a wrong password must stay a wrong password
  if (!res.ok && !_retried && !/api\/(login|verify-password|change-password)\.php/.test(url) && RENEWABLE(res.status, data.error) && (await renewSession())) return postJson(url, body, true);
  if (!res.ok) throw new ApiError(data.error || 'http_' + res.status, res.status, data);
  return data;
}

export async function getJson(url) {
  let res;
  try { res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' }); } catch (_) { throw new ApiError('net', 0); }
  if (!res.ok) throw new ApiError('http_' + res.status, res.status);
  return res.json();
}

/**
 * Stream an answer.
 * @param {object} payload
 * @param {{onDelta:(t:string)=>void, onDone:(meta)=>void, onError:(err:ApiError)=>void, onNotice?:(n)=>void}} h
 * @returns {{abort: () => void}}
 */
export function askStream(payload, h, url = 'api/ask.php') {
  const ctrl = new AbortController();
  let aborted = false;
  let gotText = false;
  let attempt = 0;
  let renewed = false;

  const run = async () => {
    attempt++;
    // before the timers start: answering a confirmation may take a while
    if (attempt === 1) { try { await guardAi(url, payload); } catch (e) { h.onError(e); return; } if (aborted) return; }
    let firstTimer = setTimeout(() => ctrl.abort('first-byte'), FIRST_BYTE_TIMEOUT_MS);
    let stallTimer = null;
    const bumpStall = () => { clearTimeout(stallTimer); stallTimer = setTimeout(() => ctrl.abort('stall'), STALL_TIMEOUT_MS); };
    let finished = false;
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Accept: 'text/event-stream' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (!res.ok || !(res.headers.get('content-type') || '').includes('text/event-stream')) {
        let data = {};
        try { data = await res.json(); } catch (_) { /* ignore */ }
        // v3.4.2: session ended before anything was answered → renew once and send again
        if (!res.ok && !renewed && RENEWABLE(res.status, data.error) && (await renewSession())) {
          renewed = true; clearTimeout(firstTimer); finished = true; return run();
        }
        throw new ApiError(data.error || 'http_' + res.status, res.status, data);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      // v1.9 QA: the server's opening padding and request id are not an answer. The "too slow" timer keeps
      // running until a real event (text, notice, done or error) arrives; only then does stall detection take over.
      let started = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (started) bumpStall();
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          let ev = 'message', data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (!data) continue;
          let obj;
          try { obj = JSON.parse(data); } catch (_) { continue; }
          if (!started && ev !== 'meta') { started = true; clearTimeout(firstTimer); bumpStall(); }
          if (ev === 'delta') { gotText = true; h.onDelta(obj.text || ''); }
          else if (ev === 'done') { finished = true; h.onDone(obj); }
          else if (ev === 'error') { finished = true; h.onError(new ApiError(obj.code || 'api_error', 200)); }
          else if (ev === 'notice' && h.onNotice) h.onNotice(obj);
        }
      }
      if (!finished && !aborted) throw new ApiError(gotText ? 'stalled' : 'net', 0);
    } catch (err) {
      if (aborted) return;
      let e = err instanceof ApiError ? err : null;
      if (!e) {
        const reason = ctrl.signal.reason;
        e = new ApiError(reason === 'first-byte' ? 'api_timeout' : (reason === 'stall' ? 'stalled' : 'net'), 0);
      }
      // One quiet retry for transient network failures before any text arrived.
      if (!gotText && attempt < 2 && (e.code === 'net') && navigator.onLine) {
        await new Promise((r) => setTimeout(r, 1500));
        if (!aborted) return run();
        return;
      }
      h.onError(e);
    } finally {
      clearTimeout(firstTimer);
      clearTimeout(stallTimer);
    }
  };
  run();
  return {
    abort() { aborted = true; try { ctrl.abort('user'); } catch (_) { /* ignore */ } },
  };
}
