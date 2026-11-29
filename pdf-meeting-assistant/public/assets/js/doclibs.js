// Lazy loaders for the self-hosted document libraries (only fetched when needed).
let libs = null, heic = null;
export function load() { return (libs ||= import('../vendor/doclibs/doclibs.min.js')); }
/** Decode HEIC/HEIF bytes in an isolated worker (libheif, WebAssembly) → {w, h, data: ArrayBuffer RGBA}. */
export function decodeHeic(buf) {
  return new Promise((resolve, reject) => {
    let w;
    try { w = makeHeicWorker(); } catch (e) { reject(e); return; }
    const done = () => { try { w.terminate(); } catch (_) { /* ignore */ } };
    const timer = setTimeout(() => { done(); reject(new Error('heic_timeout')); }, 60000);
    w.onmessage = (e) => { clearTimeout(timer); done(); e.data.ok ? resolve(e.data) : reject(new Error(e.data.error)); };
    w.onerror = (e) => { clearTimeout(timer); done(); reject(new Error(e.message || 'heic_worker')); };
    w.postMessage({ buf }, [buf]);
  });
}
export function makeHeicWorker() { return new Worker(new URL('../vendor/heic/heic-worker.js', import.meta.url)); }
