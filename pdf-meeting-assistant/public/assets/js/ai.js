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

export async function postJson(url, body) {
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

  const run = async () => {
    attempt++;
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
