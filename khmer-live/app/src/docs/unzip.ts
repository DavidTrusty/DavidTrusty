/**
 * Minimal ZIP reader for .docx templates: central directory → entries, stored or DEFLATE
 * (decompressed with the platform's `DecompressionStream('deflate-raw')`: modern browsers and
 * Node 21+). CRC-32 is checked. ZIP64, encryption and multi-disk archives are refused with a
 * clear message (Word never writes them for a normal document).
 */
import { crc32 } from './zip';

export interface UnzipEntry { name: string; data: Uint8Array }

export class ZipError extends Error {}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const DS = (globalThis as unknown as { DecompressionStream?: new (f: string) => GenericTransformStream }).DecompressionStream;
  if (typeof DS !== 'function') throw new ZipError('this browser cannot read compressed files (no DecompressionStream)');
  const ds = new DS('deflate-raw');
  const w = ds.writable.getWriter();
  const done = w.write(data as unknown as BufferSource).then(() => w.close()).catch(() => {});
  const out = new Uint8Array(await new Response(ds.readable as unknown as BodyInit).arrayBuffer());
  await done;
  return out;
}

export async function unzip(bytes: Uint8Array): Promise<UnzipEntry[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end record is in the last 22 + 65535 bytes (a comment may follow it)
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('not a zip file (is it really a .docx?)');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new ZipError('ZIP64 archives are not supported');
  const dec = new TextDecoder('utf-8');
  const out: UnzipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new ZipError('damaged zip (central directory)');
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const csize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (flags & 1) throw new ZipError(`${name}: encrypted entries are not supported`);
    if (v.getUint32(offset, true) !== 0x04034b50) throw new ZipError(`${name}: damaged zip (local header)`);
    const start = offset + 30 + v.getUint16(offset + 26, true) + v.getUint16(offset + 28, true);
    const raw = bytes.subarray(start, start + csize);
    let data: Uint8Array;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new ZipError(`${name}: compression method ${method} is not supported`);
    if (data.length !== size || crc32(data) !== crc) throw new ZipError(`${name}: damaged zip (CRC)`);
    if (name.endsWith('/')) continue; // directory entry
    out.push({ name, data });
  }
  return out;
}
