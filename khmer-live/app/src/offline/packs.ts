/**
 * 4.0 optional offline packs: files downloaded on the user's request from this app's own server
 * (never a third-party CDN), kept in the browser's Cache Storage (also inside the Android app's
 * WebView), shown with their size, and deletable. Nothing is downloaded by itself and no pack is
 * required for anything that worked before.
 *
 * Only packs measured as useful are listed (docs/OFFLINE_FEASIBILITY_4.0.md). An offline Khmer
 * translation model is NOT offered in 4.0: see that report.
 */
export type PackKind = 'ocr';

export interface PackFile { path: string; bytes: number }
export interface Pack {
  id: string;
  kind: PackKind;
  /** language the pack reads (ISO 639-1) */
  lang: string;
  files: PackFile[];
  /** a one-word quality label measured in the feasibility report, shown next to the pack */
  quality: 'good' | 'fair';
}

/** The cache all packs live in; deleting it removes every pack. */
export const PACK_CACHE = 'kl-packs-v1';

export const packBytes = (p: Pack) => p.files.reduce((s, f) => s + f.bytes, 0);

/** Minimal Cache Storage surface (a fake in tests). */
export interface CacheLike {
  match(url: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | undefined>;
  put(url: string, res: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
}
export interface PackEnv {
  open(): Promise<CacheLike>;
  fetch(url: string, init?: { signal?: AbortSignal }): Promise<Response>;
  /** base URL of the app's own server, ending with '/' */
  base: string;
}

export function browserPackEnv(base: string): PackEnv | null {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') return null;
  return {
    open: async () => (await caches.open(PACK_CACHE)) as unknown as CacheLike,
    fetch: (u, i) => fetch(u, { cache: 'no-store', ...i }),
    base,
  };
}

const urlOf = (env: PackEnv, f: PackFile) => env.base + f.path;

export async function isInstalled(env: PackEnv, p: Pack): Promise<boolean> {
  const c = await env.open();
  for (const f of p.files) if (!(await c.match(urlOf(env, f)))) return false;
  return true;
}

/**
 * Download every file of a pack, reporting progress as a fraction of the pack's bytes. A file is
 * stored only when it arrived completely (size checked), so an interrupted download leaves nothing
 * half-installed; files already installed are not downloaded again.
 */
export async function install(env: PackEnv, p: Pack, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
  const c = await env.open();
  const total = packBytes(p) || 1;
  let done = 0;
  for (const f of p.files) {
    const url = urlOf(env, f);
    if (await c.match(url)) { done += f.bytes; onProgress(done / total); continue; }
    const res = await env.fetch(url, { signal });
    if (!res.ok) throw new Error(`pack_http_${res.status}`);
    const chunks: Uint8Array[] = [];
    let got = 0;
    const reader = res.body?.getReader();
    if (reader) {
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        chunks.push(value);
        got += value.length;
        onProgress(Math.min(1, (done + got) / total));
      }
    } else {
      const b = new Uint8Array(await res.arrayBuffer());
      chunks.push(b); got = b.length;
    }
    if (f.bytes && got !== f.bytes) throw new Error('pack_incomplete');
    const all = new Uint8Array(got);
    let o = 0;
    for (const ch of chunks) { all.set(ch, o); o += ch.length; }
    await c.put(url, new Response(all, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(got) } }));
    done += f.bytes || got;
    onProgress(done / total);
  }
  onProgress(1);
}

export async function remove(env: PackEnv, p: Pack): Promise<void> {
  const c = await env.open();
  for (const f of p.files) await c.delete(urlOf(env, f));
}

/** Bytes of one installed file (for workers that need the data), or null. */
export async function readFile(env: PackEnv, path: string): Promise<ArrayBuffer | null> {
  const c = await env.open();
  const r = await c.match(env.base + path);
  return r ? r.arrayBuffer() : null;
}

/** Human size: 1.4 MB, 820 KB. */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}
