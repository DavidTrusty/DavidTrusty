/**
 * Just enough of a TrueType/OpenType reader to embed a font in a PDF: metrics (head, hhea, OS/2,
 * post), glyph advances (hmtx), the PostScript name (name) and the character map (cmap formats 4
 * and 12, used for the ToUnicode fallback). Shaping itself is HarfBuzz's job (shaper.ts).
 */

export interface TtfInfo {
  bytes: Uint8Array;
  postScriptName: string;
  unitsPerEm: number;
  bbox: [number, number, number, number];
  ascender: number;
  descender: number;
  capHeight: number;
  italicAngle: number;
  numGlyphs: number;
  /** advance width of every glyph, font units */
  advances: Uint16Array;
  /** glyph id → the code point that maps to it directly in cmap (first one found) */
  glyphToCode: Map<number, number>;
  /** TrueType outlines (glyf) — required for CIDFontType2 / FontFile2 */
  isTrueType: boolean;
}

export function parseTtf(bytes: Uint8Array): TtfInfo {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = v.getUint16(4);
  const tables = new Map<string, { off: number; len: number }>();
  for (let i = 0; i < numTables; i++) {
    const r = 12 + i * 16;
    const t = String.fromCharCode(bytes[r], bytes[r + 1], bytes[r + 2], bytes[r + 3]);
    tables.set(t, { off: v.getUint32(r + 8), len: v.getUint32(r + 12) });
  }
  const need = (t: string) => {
    const x = tables.get(t);
    if (!x) throw new Error(`font has no ${t} table`);
    return x.off;
  };

  const head = need('head');
  const unitsPerEm = v.getUint16(head + 18);
  const bbox: [number, number, number, number] = [v.getInt16(head + 36), v.getInt16(head + 38), v.getInt16(head + 40), v.getInt16(head + 42)];
  const hhea = need('hhea');
  const numHMetrics = v.getUint16(hhea + 34);
  // hhea metrics: what browsers use for the line box on most systems, so the PDF lines up with
  // the HTML version
  const ascender = v.getInt16(hhea + 4);
  const descender = v.getInt16(hhea + 6);
  const numGlyphs = v.getUint16(need('maxp') + 4);

  let capHeight = Math.round(ascender * 0.7);
  const os2 = tables.get('OS/2');
  if (os2) {
    const version = v.getUint16(os2.off);
    if (version >= 2 && os2.len >= 90) capHeight = v.getInt16(os2.off + 88) || capHeight;
  }
  const post = tables.get('post');
  const italicAngle = post ? v.getInt32(post.off + 4) / 65536 : 0;

  const hmtx = need('hmtx');
  const advances = new Uint16Array(numGlyphs);
  let last = 0;
  for (let g = 0; g < numGlyphs; g++) {
    if (g < numHMetrics) last = v.getUint16(hmtx + g * 4);
    advances[g] = last;
  }

  return {
    bytes,
    postScriptName: readPostScriptName(bytes, v, tables.get('name')?.off) || 'KhmerLiveFont',
    unitsPerEm,
    bbox,
    ascender,
    descender,
    capHeight,
    italicAngle,
    numGlyphs,
    advances,
    glyphToCode: readCmap(v, need('cmap')),
    isTrueType: tables.has('glyf'),
  };
}

function readPostScriptName(bytes: Uint8Array, v: DataView, off?: number): string {
  if (off === undefined) return '';
  const count = v.getUint16(off + 2);
  const strings = off + v.getUint16(off + 4);
  for (let i = 0; i < count; i++) {
    const r = off + 6 + i * 12;
    const platform = v.getUint16(r);
    const nameId = v.getUint16(r + 6);
    if (nameId !== 6) continue;
    const len = v.getUint16(r + 8);
    const start = strings + v.getUint16(r + 10);
    let s = '';
    if (platform === 3 || platform === 0) for (let k = 0; k < len; k += 2) s += String.fromCharCode(v.getUint16(start + k));
    else for (let k = 0; k < len; k++) s += String.fromCharCode(bytes[start + k]);
    // PDF names: keep it to safe characters
    s = s.replace(/[^A-Za-z0-9+_-]/g, '');
    if (s) return s;
  }
  return '';
}

function readCmap(v: DataView, cmap: number): Map<number, number> {
  const out = new Map<number, number>();
  const n = v.getUint16(cmap + 2);
  let best = -1;
  let bestFormat = 0;
  for (let i = 0; i < n; i++) {
    const r = cmap + 4 + i * 8;
    const platform = v.getUint16(r);
    const enc = v.getUint16(r + 2);
    const sub = cmap + v.getUint32(r + 4);
    const format = v.getUint16(sub);
    const unicode = platform === 0 || (platform === 3 && (enc === 1 || enc === 10));
    if (!unicode) continue;
    if (format === 12 && bestFormat !== 12) { best = sub; bestFormat = 12; }
    else if (format === 4 && bestFormat === 0) { best = sub; bestFormat = 4; }
  }
  const add = (code: number, gid: number) => { if (gid && !out.has(gid)) out.set(gid, code); };
  if (bestFormat === 12) {
    const groups = v.getUint32(best + 12);
    for (let i = 0; i < groups; i++) {
      const g = best + 16 + i * 12;
      const start = v.getUint32(g);
      const end = v.getUint32(g + 4);
      const gid = v.getUint32(g + 8);
      for (let c = start; c <= end && c - start < 0x10000; c++) add(c, gid + (c - start));
    }
  } else if (bestFormat === 4) {
    const segX2 = v.getUint16(best + 6);
    const ends = best + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2; s += 2) {
      const end = v.getUint16(ends + s);
      const start = v.getUint16(starts + s);
      const delta = v.getInt16(deltas + s);
      const range = v.getUint16(ranges + s);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (range === 0) gid = (c + delta) & 0xffff;
        else {
          const at = ranges + s + range + (c - start) * 2;
          gid = v.getUint16(at);
          if (gid) gid = (gid + delta) & 0xffff;
        }
        add(c, gid);
      }
    }
  }
  return out;
}
