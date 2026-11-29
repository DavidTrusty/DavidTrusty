/* HEIC/HEIF decoder worker (v1.3). Runs libheif (WebAssembly, LGPL-3.0) isolated from
 * the app page: it receives only the image bytes and returns RGBA pixels. libheif's
 * bindings generate helper functions at runtime, which the app page's strict
 * security policy does not allow, so decoding happens here instead. */
importScripts('libheif-bundle.js');
let libP = null;
const getLib = () => (libP ||= (async () => {
  let l = typeof libheif === 'function' ? libheif() : libheif;
  if (l && typeof l.then === 'function') l = await l;
  if (l && l.ready && typeof l.ready.then === 'function') await l.ready;
  return l;
})());
onmessage = async (e) => {
  try {
    const lib = await getLib();
    const dec = new lib.HeifDecoder();
    const imgs = dec.decode(new Uint8Array(e.data.buf));
    if (!imgs || !imgs.length) throw new Error('no image');
    const im = imgs[0];
    const w = im.get_width(), h = im.get_height();
    const data = new Uint8ClampedArray(w * h * 4);
    await new Promise((res, rej) => im.display({ data, width: w, height: h }, (d) => (d ? res() : rej(new Error('display')))));
    for (const x of imgs) { try { x.free && x.free(); } catch (_) { /* ignore */ } }
    postMessage({ ok: true, w, h, data: data.buffer }, [data.buffer]);
  } catch (err) {
    postMessage({ ok: false, error: String((err && err.message) || err) });
  }
};
