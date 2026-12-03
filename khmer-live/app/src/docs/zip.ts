/**
 * Minimal ZIP writer: stored (uncompressed) entries, CRC-32, UTF-8 names, central directory.
 * Enough for a .docx, which is a zip of small XML parts. No dependency, runs in the browser and
 * in Node (`Uint8Array` + `TextEncoder` only).
 */

export interface ZipEntry {
  /** path inside the archive, forward slashes */
  name: string;
  data: Uint8Array | string;
}

let table: Uint32Array | null = null;

export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Build a zip archive. `date` is the modification time written for every entry. */
export function zip(entries: ZipEntry[], date: Date = new Date()): Uint8Array {
  const { time, date: day } = dosDateTime(date);
  const files = entries.map((e) => {
    const data = typeof e.data === 'string' ? utf8(e.data) : e.data;
    return { name: utf8(e.name), data, crc: crc32(data), offset: 0 };
  });

  let size = 22;
  for (const f of files) size += 30 + f.name.length + f.data.length + 46 + f.name.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (v: number) => { view.setUint16(p, v, true); p += 2; };
  const u32 = (v: number) => { view.setUint32(p, v >>> 0, true); p += 4; };
  const raw = (b: Uint8Array) => { out.set(b, p); p += b.length; };

  const FLAGS = 0x0800; // bit 11: names are UTF-8
  for (const f of files) {
    f.offset = p;
    u32(0x04034b50); // local file header
    u16(20); // version needed
    u16(FLAGS);
    u16(0); // method: stored
    u16(time); u16(day);
    u32(f.crc);
    u32(f.data.length); u32(f.data.length);
    u16(f.name.length); u16(0);
    raw(f.name); raw(f.data);
  }
  const dirStart = p;
  for (const f of files) {
    u32(0x02014b50); // central directory header
    u16(20); // version made by (2.0, MS-DOS attributes)
    u16(20); // version needed
    u16(FLAGS);
    u16(0);
    u16(time); u16(day);
    u32(f.crc);
    u32(f.data.length); u32(f.data.length);
    u16(f.name.length); u16(0); u16(0); // name, extra, comment
    u16(0); u16(0); // disk number, internal attributes
    u32(0); // external attributes
    u32(f.offset);
    raw(f.name);
  }
  const dirSize = p - dirStart;
  u32(0x06054b50); // end of central directory
  u16(0); u16(0);
  u16(files.length); u16(files.length);
  u32(dirSize); u32(dirStart);
  u16(0);
  return out;
}
