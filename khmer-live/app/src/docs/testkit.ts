/** Helpers for the tests in this folder only (Node). Not imported by the app. */

/**
 * Node built-ins without `import 'node:…'`: the app's tsconfig has no Node types (it is an Expo
 * project) and must not get them just for these tests.
 */
interface ChildProcess {
  execFileSync(cmd: string, args: string[], opts?: { input?: string; encoding?: 'utf8'; stdio?: unknown }): string;
  spawnSync(cmd: string, args: string[], opts?: { stdio?: unknown }): { error?: unknown };
}
interface Fs {
  mkdtempSync(prefix: string): string;
  writeFileSync(file: string, data: Uint8Array | string): void;
  readFileSync(file: string): Uint8Array;
  rmSync(path: string, opts: { recursive: boolean; force: boolean }): void;
}
function builtin<T>(name: string): T {
  const proc = (globalThis as unknown as { process: { getBuiltinModule(n: string): unknown } }).process;
  return proc.getBuiltinModule(name) as T;
}
export const childProcess = builtin<ChildProcess>('node:child_process');
export const fs = builtin<Fs>('node:fs');
export const tmpDir = () => builtin<{ tmpdir(): string }>('node:os').tmpdir();

/** app/node_modules, found from the current directory (vitest runs in app/) */
export function appModule(path: string): Uint8Array {
  const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
  const roots = [cwd, `${cwd}/app`, `${cwd}/../app`];
  for (const r of roots) {
    try { return new Uint8Array(fs.readFileSync(`${r}/node_modules/${path}`)); } catch { /* next */ }
  }
  throw new Error(`node_modules/${path} not found`);
}

/** The PDF resources as Node reads them (the app fetches the same files, see pdfAssets.ts). */
export function pdfResources() {
  return {
    harfbuzzWasm: appModule('harfbuzzjs/dist/harfbuzz.wasm'),
    regular: appModule('@expo-google-fonts/kantumruy-pro/400Regular/KantumruyPro_400Regular.ttf'),
    bold: appModule('@expo-google-fonts/kantumruy-pro/700Bold/KantumruyPro_700Bold.ttf'),
  };
}

/** Inflate a zlib (FlateDecode) stream. */
export async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const w = ds.writable.getWriter();
  void w.write(data as unknown as BufferSource);
  void w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

/** The decoded content streams of a PDF written by pdf.ts, in page order (plus fonts/cmaps). */
export async function pdfStreams(pdf: Uint8Array): Promise<string[]> {
  const latin1 = new TextDecoder('latin1').decode(pdf);
  const out: string[] = [];
  const re = /<<([^]*?)>>\nstream\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latin1))) {
    const len = Number(/\/Length (\d+)/.exec(m[1])![1]);
    const start = m.index + m[0].length;
    const raw = pdf.subarray(start, start + len);
    const data = /FlateDecode/.test(m[1]) ? await inflate(raw) : raw;
    if (/Length1/.test(m[1])) { out.push('[font program]'); continue; }
    out.push(new TextDecoder('latin1').decode(data));
  }
  return out;
}
const { execFileSync, spawnSync } = childProcess;
import { crc32 } from './zip';

export const Z = String.fromCharCode(0x200b);

export interface Unzipped { name: string; data: Uint8Array; text: string }

/** Read a stored-only zip by hand (no zlib): central directory → local headers → bytes, CRC checked. */
export function unzipStored(bytes: Uint8Array): Unzipped[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dec = new TextDecoder('utf-8', { fatal: true });
  const eocd = bytes.length - 22;
  if (v.getUint32(eocd, true) !== 0x06054b50) throw new Error('no end-of-central-directory record');
  const count = v.getUint16(eocd + 10, true);
  const dirSize = v.getUint32(eocd + 12, true);
  let p = v.getUint32(eocd + 16, true);
  if (p + dirSize !== eocd) throw new Error('central directory does not end at the end record');
  const out: Unzipped[] = [];
  for (let i = 0; i < count; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('bad central header');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (method !== 0) throw new Error(`${name}: not stored`);
    if (!(flags & 0x0800)) throw new Error(`${name}: UTF-8 flag missing`);
    if (v.getUint32(offset, true) !== 0x04034b50) throw new Error(`${name}: bad local header`);
    if (v.getUint32(offset + 14, true) !== crc || v.getUint32(offset + 18, true) !== size) throw new Error(`${name}: local header differs`);
    const localName = v.getUint16(offset + 26, true);
    const localExtra = v.getUint16(offset + 28, true);
    const start = offset + 30 + localName + localExtra;
    const data = bytes.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`${name}: CRC mismatch`);
    out.push({ name, data, text: new TextDecoder().decode(data) });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export function have(cmd: string): boolean {
  const r = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
  return !r.error;
}

/** xmllint --noout on a string; throws with xmllint's message when not well-formed. */
export function xmllint(xml: string): void {
  execFileSync('xmllint', ['--noout', '-'], { input: xml, stdio: ['pipe', 'pipe', 'pipe'] });
}

/**
 * Tiny XML well-formedness check (enough for the parts we write): one root, tags balanced and
 * properly nested, attributes quoted and unique, no raw "<" or "&" in text or attribute values,
 * only the five predefined entities or numeric references. Returns null when fine, else a message.
 */
export function xmlProblem(xml: string): string | null {
  let s = xml.replace(/^\uFEFF/, '');
  s = s.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack: string[] = [];
  let roots = 0;
  let i = 0;
  const entity = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const text = s.slice(i, lt < 0 ? s.length : lt);
    if (entity.test(text)) return `bad "&" in text near: ${text.slice(0, 40)}`;
    if (text.trim() && !stack.length) return 'text outside the root element';
    if (lt < 0) break;
    const gt = s.indexOf('>', lt);
    if (gt < 0) return 'unclosed "<"';
    const tag = s.slice(lt + 1, gt);
    if (tag.includes('<')) return `"<" inside a tag: ${tag.slice(0, 40)}`;
    if (tag.startsWith('/')) {
      const name = tag.slice(1).trim();
      if (stack.pop() !== name) return `unexpected </${name}>`;
    } else {
      const m = /^([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*"[^"<]*")*)\s*(\/?)$/.exec(tag);
      if (!m) return `malformed tag: <${tag.slice(0, 60)}>`;
      const names = [...m[2].matchAll(/([A-Za-z_][\w.:-]*)\s*=\s*"([^"]*)"/g)];
      const seen = new Set<string>();
      for (const a of names) {
        if (seen.has(a[1])) return `duplicate attribute ${a[1]}`;
        seen.add(a[1]);
        if (entity.test(a[2])) return `bad "&" in attribute ${a[1]}`;
      }
      if (!stack.length) roots++;
      if (!m[3]) stack.push(m[1]);
    }
    i = gt + 1;
  }
  if (stack.length) return `unclosed <${stack[stack.length - 1]}>`;
  if (roots !== 1) return `${roots} root elements`;
  return null;
}
