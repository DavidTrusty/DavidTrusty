/**
 * Where the browser gets the files `toPdf` needs. Everything comes from the app's own files —
 * nothing from a CDN:
 *
 *  - harfbuzz.wasm (444 KB, from the harfbuzzjs package) is copied by the build into
 *    `<app base>/vendor/harfbuzz.wasm` (the same place as the Speech SDK) and fetched the first
 *    time a PDF is made. Metro does not bundle .wasm files without a custom config, so it is not
 *    `require`d. The browser caches it like any other file.
 *  - the Kantumruy Pro Regular and Bold .ttf files are the ones the app already ships for its
 *    interface (Metro assets); their URLs come from expo-asset.
 *
 * Not imported by index.ts on purpose: the `require` of .ttf files only works inside the Metro
 * bundle (Node tests and tools pass `PdfMeta.resources` instead).
 *
 * Usage (once, at start-up):  setPdfResourceLoader(() => loadPdfResources(appBase))
 */
import { Asset } from 'expo-asset';
import type { PdfResources } from './pdf';

/* eslint-disable @typescript-eslint/no-require-imports */
const REGULAR = require('@expo-google-fonts/kantumruy-pro/400Regular/KantumruyPro_400Regular.ttf');
const BOLD = require('@expo-google-fonts/kantumruy-pro/700Bold/KantumruyPro_700Bold.ttf');

let cached: Promise<PdfResources> | null = null;

async function bytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function assetBytes(mod: number): Promise<Uint8Array> {
  const a = Asset.fromModule(mod);
  return bytes(a.localUri ?? a.uri);
}

/**
 * Fetch the shaper and the fonts once (kept in memory afterwards).
 * @param base the app's base URL (where index.html and vendor/ are), e.g. "/khmerlive"
 */
export function loadPdfResources(base: string): Promise<PdfResources> {
  cached ??= (async () => {
    const [harfbuzzWasm, regular, bold] = await Promise.all([
      bytes(base.replace(/\/+$/, '') + '/vendor/harfbuzz.wasm'),
      assetBytes(REGULAR),
      assetBytes(BOLD),
    ]);
    return { harfbuzzWasm, regular, bold };
  })();
  cached.catch(() => { cached = null; });
  return cached;
}
