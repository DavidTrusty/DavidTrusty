// v2.2 — reading text from scanned pages and photos ON THIS DEVICE (Tesseract.js, Khmer + English).
//
// Everything runs in a Web Worker in this browser. The engine (≈4 MB) and the Khmer/English language data (≈4 MB)
// are loaded only from this site (public/assets/vendor/tesseract/, see tools/vendor-tesseract.md) — never from a
// CDN — the first time OCR is used; the service worker then keeps them for offline use (sw.js OCR_CACHE: public
// program and language files only, never document text).
// Nothing is sent over the network: page images and recognised text stay in memory and are then stored
// encrypted in the vault by the caller.
//
// Honesty rules: the result is exactly what the engine read. Nothing is filled in or corrected. Every page carries
// the engine's confidence; pages below UNCERTAIN_CONF are reported as uncertain so the screen can say so, and a
// reading below UNREADABLE_CONF (e.g. a badly blurred photo) is discarded and the page reported as unreadable —
// garbage characters are never stored as if they were the document's text.
// The original document is never changed.

export const UNCERTAIN_CONF = 70;   // page mean confidence (0–100) below which the page is flagged as uncertain
export const UNREADABLE_CONF = 45;  // below this the reading is mostly wrong characters: it is NOT kept (page = unreadable)
const LOW_WORD_CONF = 50;
const LOAD_TIMEOUT_MS = 90000;       // engine + language files (≈ 8 MB) on a slow connection
const MAX_IN = 9e6;                  // a page image larger than this is reduced before reading
const MAX_PIXELS = 12e6;              // largest page image handed to the engine (memory: ≈ 4 bytes per pixel, several copies)
const BASE = new URL('../vendor/tesseract/', import.meta.url);

let libP = null, workerP = null, progressCb = null, busy = Promise.resolve();

async function lib() {
  if (!libP) libP = import(new URL('tesseract.esm.min.js', BASE).href).then((m) => m.default || m);
  return libP;
}

/** Load the engine and the Khmer + English data (once). onProgress(fraction 0–1, status) while loading. */
export async function ready(onProgress) {
  progressCb = onProgress || null;
  if (!workerP) {
    workerP = (async () => {
      const T = await lib();
      const workerPath = new URL('worker.min.js', BASE).href;
      return T.createWorker(['khm', 'eng'], 1 /* LSTM only */, {
        workerPath,
        corePath: new URL('core/', BASE).href,
        langPath: new URL('lang', BASE).href,
        workerBlobURL: false,   // the worker is a plain file from this site (a blob: worker hangs in WebKit)
        gzip: true,
        cacheMethod: 'none',    // the service worker keeps these files (sw.js OCR_CACHE); no second copy in IndexedDB
        logger: (m) => { if (progressCb && m && typeof m.progress === 'number') progressCb(m.progress, m.status || ''); },
        errorHandler: () => {},
      });
    })();
    // a load that never finishes (e.g. offline before the files were kept) must not stall the reading queue
    const mine = workerP;
    let timer;
    const guard = new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('ocr_load_timeout'), { code: 'ocr_load' })), LOAD_TIMEOUT_MS); });
    workerP = Promise.race([mine, guard]).finally(() => clearTimeout(timer))
      .catch((e) => { workerP = null; mine.then((w) => w.terminate()).catch(() => {}); throw e; });
  }
  return workerP;
}

export const isLoaded = () => !!workerP;

/** Free the engine's memory (≈100–200 MB while loaded). It is loaded again on the next use. */
export async function unload() {
  const p = workerP;
  workerP = null;
  await busy;                 // never terminate under a page being read (its promise would never settle)
  if (p) { try { await (await p).terminate(); } catch (_) { /* ignore */ } }
}

function rotated(src, deg) {
  const c = document.createElement('canvas');
  const swap = deg === 90 || deg === 270;
  c.width = swap ? src.height : src.width;
  c.height = swap ? src.width : src.height;
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/**
 * Table borders and underlines: long straight dark lines confuse the engine's layout analysis (it may skip whole
 * table rows). They are painted white on a COPY of the page image before reading — no text pixels are added.
 * Returns the number of lines removed (a page with ruling lines is reported as having a table/lines).
 */
export function removeRules(canvas) {
  const w = canvas.width, h = canvas.height;
  if (!w || !h) return 0;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const dark = new Uint8Array(w * h);
  for (let i = 0, j = 0; j < w * h; i += 4, j++) dark[j] = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) < 120 ? 1 : 0;
  const minH = Math.max(60, Math.round(w * 0.12)), minV = Math.max(60, Math.round(h * 0.06));
  let lines = 0;
  const wipe = (j) => { const i = j * 4; d[i] = d[i + 1] = d[i + 2] = 255; };
  // horizontal runs
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      if (!dark[y * w + x]) { x++; continue; }
      let e = x; let gap = 0;
      while (e < w && gap <= 2) { if (dark[y * w + e]) gap = 0; else gap++; e++; }
      if (e - x - gap >= minH) { for (let k = x; k < e; k++) wipe(y * w + k); lines++; }
      x = e;
    }
  }
  // vertical runs
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      if (!dark[y * w + x]) { y++; continue; }
      let e = y; let gap = 0;
      while (e < h && gap <= 2) { if (dark[e * w + x]) gap = 0; else gap++; e++; }
      if (e - y - gap >= minV) { for (let k = y; k < e; k++) wipe(k * w + x); lines++; }
      y = e;
    }
  }
  if (lines) ctx.putImageData(img, 0, 0);
  return lines;
}

/** A working copy of the page image: optionally enlarged (small text) and with its grey levels stretched. */
function prepare(src, { up = 0, norm = false } = {}) {
  const k = up > 0 ? up : 1;
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  if (norm) {
    const img = ctx.getImageData(0, 0, c.width, c.height), d = img.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = g; hist[g]++; }
    const n = d.length / 4; let lo = 0, hi = 255, acc = 0;
    for (let g = 0; g < 256; g++) { acc += hist[g]; if (acc >= n * 0.01) { lo = g; break; } }
    acc = 0; for (let g = 255; g >= 0; g--) { acc += hist[g]; if (acc >= n * 0.4) { hi = g; break; } }   // paper level (median-ish of the bright side)
    const span = Math.max(40, hi - lo);
    for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, Math.round((d[i] - lo) * 255 / span))); d[i] = d[i + 1] = d[i + 2] = v; }
    ctx.putImageData(img, 0, 0);
  }
  return c;
}

function copyOf(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

function summarise(data) {
  const words = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) for (const w of l.words || []) words.push(w);
  const text = String(data.text || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const low = words.filter((w) => (w.confidence || 0) < LOW_WORD_CONF).length;
  // median height of a text line, in pixels of the image that was read
  const hs = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) if (l.bbox && (l.text || '').trim().length > 3) hs.push(l.bbox.y1 - l.bbox.y0);
  hs.sort((a, b) => a - b);
  return { text, conf: Math.round(data.confidence || 0), words: words.length, lowWords: low, lineH: hs.length ? hs[hs.length >> 1] : 0 };
}
const score = (r) => r.conf * Math.min(1, r.text.replace(/\s/g, '').length / 200);

/**
 * Recognise one page image (canvas / ImageBitmap / image element).
 * Pages photographed sideways or upside down: when the first reading is weak, the page is also read turned
 * 90°, 180° and 270°, and the best-scoring reading is kept (its angle is reported).
 * @returns {{text, conf, uncertain, unreadable, angle, words, lowWords}}  (text is '' when unreadable)
 */
export async function recognize(image, { tryRotations = true, shouldStop = () => false, up = 0, norm = false, psm = 0, auto = true } = {}) {
  const run = async () => {
    const w = await ready(progressCb);
    if (psm) await w.setParameters({ tessedit_pageseg_mode: String(psm) });
    const read = async (img) => summarise((await w.recognize(img, {}, { text: true, blocks: true })).data);
    // ruling lines are removed at the original size (thin, sharp lines), then the copy is enlarged if asked
    // very large photos (12 MP and more) are reduced first: no gain in accuracy, several times the memory
    const fit = image.width * image.height > MAX_IN ? Math.sqrt(MAX_IN / (image.width * image.height)) : 0;
    const base = prepare(image, { norm, up: fit });
    const rules = removeRules(base);
    let page = base;
    if (up > 0 && up !== 1) { page = prepare(base, { up }); base.width = base.height = 0; }
    let best = { ...(await read(page)), angle: 0 };
    // Small print (a phone photo of a whole page, a low-resolution scan): the engine reads best when a text line is
    // about 40 px tall. If the lines found are much smaller, the page is read once more enlarged and the reading
    // the engine is more confident about is kept.
    if (auto && best.lineH && best.lineH < 30 && best.text.replace(/\s/g, '').length >= 20 && !shouldStop()) {
      const k = Math.min(2.5, 42 / best.lineH);
      if (page.width * k * page.height * k <= MAX_PIXELS) {
        const big = prepare(page, { up: k });
        const r = { ...(await read(big)), angle: 0, enlarged: Math.round(k * 100) / 100 };
        if (r.conf >= best.conf + 2) { best = r; page.width = page.height = 0; page = big; } else big.width = big.height = 0;
      }
    }
    const tried = [[0, best.conf, best.text.replace(/\s/g, '').length]];
    // a page read the right way up scores clearly higher; only weak first readings are tried turned
    if (tryRotations && (best.conf < 60 || best.text.replace(/\s/g, '').length < 40)) {
      for (const deg of [90, 180, 270]) {
        if (shouldStop()) break;
        const c = rotated(page, deg);
        const r = { ...(await read(c)), angle: deg };
        tried.push([deg, r.conf, r.text.replace(/\s/g, '').length]);
        c.width = c.height = 0;
        if (score(r) > score(best) * 1.15) best = r;
        if (best.conf >= 80) break;
      }
    }
    best.uncertain = best.conf < UNCERTAIN_CONF;
    best.unreadable = best.conf < UNREADABLE_CONF;
    if (best.unreadable) best.text = '';
    best.tried = tried;      // [angle, confidence, characters] of each reading (for tests and diagnosis)
    best.rules = rules;      // ruling lines (table borders, underlines) removed before reading
    page.width = page.height = 0;
    return best;
  };
  // one page at a time: the worker is single-threaded
  const p = busy.then(run, run);
  busy = p.catch(() => {});
  return p;
}

/**
 * Read the pages of a PDF that have no text layer (or all pages if `pages` is omitted).
 * @returns {{texts: Map<page, string>, conf: Map<page, number>, uncertain: number[], unreadable: number[], angles: Map<page, number>}}
 */
export async function ocrPdfPages(pdfjsLib, data, pages, { scale = 2.2, shouldStop = () => false, onPage, worker } = {}) {
  const pdf = await pdfjsLib.getDocument({ worker, data, isEvalSupported: false, isImageDecoderSupported: false /* see viewer.js */ }).promise;
  const texts = new Map(), conf = new Map(), angles = new Map(), uncertain = [], unreadable = [];
  try {
    const list = pages && pages.length ? pages : Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    for (const n of list) {
      if (shouldStop()) break;
      const page = await pdf.getPage(n);
      const vp = page.getViewport({ scale: Math.min(scale, 3000 / Math.max(page.view[2], page.view[3])) });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      const r = await recognize(c, { shouldStop });
      c.width = c.height = 0;
      texts.set(n, r.text); conf.set(n, r.conf); angles.set(n, r.angle);
      if (r.unreadable) unreadable.push(n); else if (r.uncertain) uncertain.push(n);
      if (onPage) await onPage(n, r);
    }
  } finally {
    try { await pdf.destroy(); } catch (_) { /* ignore */ }
  }
  return { texts, conf, angles, uncertain, unreadable, pages: pdf.numPages };
}
