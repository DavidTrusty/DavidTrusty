/**
 * Text shaping with HarfBuzz (the `harfbuzz.wasm` file shipped by the `harfbuzzjs` package, MIT,
 * HarfBuzz itself under the "Old MIT" licence), called directly through WebAssembly.
 *
 * Why not the package's own JavaScript wrapper: it starts with a top-level `await` and finds the
 * .wasm through `import.meta.url` / Node's `module`, which Metro (the app's bundler) cannot bundle
 * for the web. The .wasm needs only five trivial imports, so a 100-line binding to the handful of
 * HarfBuzz functions we use is simpler and works the same in the browser and in Node.
 *
 * The caller supplies the .wasm bytes (browser: fetched from the app's own files, see
 * pdfAssets.ts; Node: read from node_modules). Nothing is downloaded from a CDN.
 */

export interface ShapedGlyph {
  /** glyph id in the font */
  gid: number;
  /** UTF-16 index of the first character of the glyph's cluster in the shaped text */
  cluster: number;
  /** in font units (the font is shaped at scale = unitsPerEm) */
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}

export interface HbFont {
  readonly upem: number;
  shape(text: string, script: 'Khmr' | 'Latn', lang: string): ShapedGlyph[];
}

export interface Shaper {
  loadFont(bytes: Uint8Array): HbFont;
}

interface HbExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  malloc(n: number): number;
  free(p: number): void;
  hb_blob_create(data: number, len: number, mode: number, user: number, destroy: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_get_upem(face: number): number;
  hb_font_create(face: number): number;
  hb_font_set_scale(font: number, x: number, y: number): void;
  hb_buffer_create(): number;
  hb_buffer_destroy(buf: number): void;
  hb_buffer_add_utf16(buf: number, text: number, len: number, offset: number, itemLen: number): void;
  hb_buffer_set_direction(buf: number, dir: number): void;
  hb_buffer_set_script(buf: number, script: number): void;
  hb_buffer_set_language(buf: number, lang: number): void;
  hb_language_from_string(str: number, len: number): number;
  hb_buffer_get_length(buf: number): number;
  hb_buffer_get_glyph_infos(buf: number, len: number): number;
  hb_buffer_get_glyph_positions(buf: number, len: number): number;
  hb_shape(font: number, buf: number, features: number, numFeatures: number): void;
}

const HB_DIRECTION_LTR = 4;
const HB_MEMORY_MODE_READONLY = 1;
const tag = (s: string) => ((s.charCodeAt(0) << 24) | (s.charCodeAt(1) << 16) | (s.charCodeAt(2) << 8) | s.charCodeAt(3)) >>> 0;

/** Instantiate HarfBuzz from the bytes of `harfbuzz.wasm`. */
export async function createShaper(wasm: Uint8Array | ArrayBuffer): Promise<Shaper> {
  let memory: WebAssembly.Memory | null = null;
  const fail = (what: string) => () => { throw new Error(`harfbuzz: ${what}`); };
  const imports = {
    env: {
      _emscripten_runtime_keepalive_clear: () => {},
      _abort_js: fail('abort'),
      _setitimer_js: () => 0,
      emscripten_resize_heap: (requested: number) => {
        if (!memory) return 0;
        const need = (requested >>> 0) - memory.buffer.byteLength;
        if (need <= 0) return 1;
        try { memory.grow(Math.ceil(need / 65536)); return 1; } catch { return 0; }
      },
    },
    wasi_snapshot_preview1: { proc_exit: fail('exit') },
  };
  const bytes = wasm instanceof Uint8Array ? wasm : new Uint8Array(wasm);
  const { instance } = await WebAssembly.instantiate(bytes as unknown as BufferSource, imports);
  const hb = instance.exports as unknown as HbExports;
  memory = hb.memory;
  hb.__wasm_call_ctors();

  const u8 = () => new Uint8Array(hb.memory.buffer);
  const langs = new Map<string, number>();
  const language = (code: string) => {
    let l = langs.get(code);
    if (l === undefined) {
      const p = hb.malloc(code.length + 1);
      const m = u8();
      for (let i = 0; i < code.length; i++) m[p + i] = code.charCodeAt(i) & 0x7f;
      m[p + code.length] = 0;
      l = hb.hb_language_from_string(p, -1); // interned by HarfBuzz, the string can go
      hb.free(p);
      langs.set(code, l);
    }
    return l;
  };

  return {
    loadFont(fontBytes: Uint8Array): HbFont {
      // the font stays in wasm memory for the life of the shaper (read-only blob, never freed)
      const p = hb.malloc(fontBytes.length);
      u8().set(fontBytes, p);
      const blob = hb.hb_blob_create(p, fontBytes.length, HB_MEMORY_MODE_READONLY, 0, 0);
      const face = hb.hb_face_create(blob, 0);
      const upem = hb.hb_face_get_upem(face);
      const font = hb.hb_font_create(face);
      hb.hb_font_set_scale(font, upem, upem);
      return {
        upem,
        shape(text, script, lang) {
          if (!text) return [];
          const buf = hb.hb_buffer_create();
          const tp = hb.malloc(text.length * 2);
          const words = new Uint16Array(hb.memory.buffer, tp, text.length);
          for (let i = 0; i < text.length; i++) words[i] = text.charCodeAt(i);
          hb.hb_buffer_add_utf16(buf, tp, text.length, 0, text.length);
          hb.free(tp);
          hb.hb_buffer_set_direction(buf, HB_DIRECTION_LTR);
          hb.hb_buffer_set_script(buf, tag(script));
          hb.hb_buffer_set_language(buf, language(lang));
          hb.hb_shape(font, buf, 0, 0);
          const n = hb.hb_buffer_get_length(buf);
          const infos = hb.hb_buffer_get_glyph_infos(buf, 0) >>> 2;
          const pos = hb.hb_buffer_get_glyph_positions(buf, 0) >>> 2;
          const U = new Uint32Array(hb.memory.buffer);
          const I = new Int32Array(hb.memory.buffer);
          const out: ShapedGlyph[] = [];
          // hb_glyph_info_t and hb_glyph_position_t are both 5 × 32 bits
          for (let i = 0; i < n; i++) {
            out.push({
              gid: U[infos + i * 5],
              cluster: U[infos + i * 5 + 2],
              xAdvance: I[pos + i * 5],
              xOffset: I[pos + i * 5 + 2],
              yOffset: I[pos + i * 5 + 3],
            });
          }
          hb.hb_buffer_destroy(buf);
          return out;
        },
      };
    },
  };
}
