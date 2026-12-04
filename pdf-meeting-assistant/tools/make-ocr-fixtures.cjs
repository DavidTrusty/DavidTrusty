// Makes SYNTHETIC scanned pages for the on-device OCR tests (tests/fixtures/ocr/).
// The text is the made-up test letter in tests/fixtures/docs/khmer-meeting.txt plus invented English lines and
// numbers — no real document. Pages are drawn with the bundled Khmer font, then degraded (tilt, blur, noise, grey
// paper, low JPEG quality, sideways / upside down) and saved as images and as an image-only PDF (no text layer).
// truth.json holds the exact text that was drawn, for measuring character accuracy.
// Usage: node tools/make-ocr-fixtures.cjs   (needs Playwright's Chromium)
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'tests/fixtures/ocr');
fs.mkdirSync(out, { recursive: true });
const src = fs.readFileSync(path.join(root, 'tests/fixtures/docs/khmer-meeting.txt'), 'utf8').replace(/^﻿/, '').split(/\r?\n/);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const font = (w) => fs.readFileSync(path.join(root, 'public/assets/fonts', `noto-sans-khmer-khmer-${w}-normal.woff2`)).toString('base64');
const latin = fs.readFileSync(path.join(root, 'public/assets/fonts', 'noto-sans-khmer-latin-400-normal.woff2')).toString('base64');

const PAGES = {
  // page 1: letter head, articles, mixed English line, Khmer numerals
  p1: [
    ['c', src[0]], ['c', src[1]], ['b', src[2]],
    ['', src[4]], ['', src[5]], ['', src[6]],
    ['', 'Ref: MEF/2026/0417 — Inter-ministerial meeting, 12 March 2026, 14:30, Room B2'],
    ['', 'លេខ ៖ ៣៤៧ សជណ ចុះថ្ងៃទី១២ ខែមីនា ឆ្នាំ២០២៦ ម៉ោង ១៤:៣០'],
  ],
  // page 2: a small table and further articles
  p2: [
    ['b', src[10]],
    ['t', [[src[15], src[16], src[17]], [src[18], src[19], src[20]], [src[21], src[22], src[23]], [src[24], src[25], src[26]]]],
    ['', src[7]], ['', src[8]],
  ],
};

const html = (rows) => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:K;src:url(data:font/woff2;base64,${font(400)})}
@font-face{font-family:K;font-weight:700;src:url(data:font/woff2;base64,${font(700)})}
@font-face{font-family:K;src:url(data:font/woff2;base64,${latin});unicode-range:U+0000-00FF,U+2014}
body{margin:0;background:#fff}#pg{width:1240px;padding:90px 100px;box-sizing:border-box;font-family:K;font-size:27px;line-height:1.9;color:#111}
p{margin:0 0 14px}.c{text-align:center}.b{font-weight:700;text-align:center}
table{border-collapse:collapse;margin:10px 0 18px}td{border:2px solid #222;padding:4px 16px}
</style><div id="pg">${rows.map(([k, v]) => k === 't'
  ? `<table>${v.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
  : `<p class="${k}">${esc(v)}</p>`).join('')}</div>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1240, height: 1754 } });
  const truth = {}, png = {};
  for (const [k, rows] of Object.entries(PAGES)) {
    await p.setContent(html(rows));
    await p.evaluate(() => document.fonts.ready);
    truth[k] = rows.map(([t, v]) => (t === 't' ? v.map((r) => r.join(' ')).join('\n') : v)).join('\n');
    png[k] = (await p.locator('#pg').screenshot()).toString('base64');
  }
  // degradations, drawn on a canvas in the browser
  const variants = {
    'p1-clean.jpg': { page: 'p1', q: 0.92 },
    'p1-photo.jpg': { page: 'p1', q: 0.45, tilt: 1.8, blur: 1.1, noise: 28, paper: 228, scale: 0.75 },
    'p1-sideways.jpg': { page: 'p1', q: 0.8, rot: 90, scale: 0.85 },
    'p1-upside.jpg': { page: 'p1', q: 0.8, rot: 180, scale: 0.85, noise: 12 },
    'p2-table.jpg': { page: 'p2', q: 0.7, tilt: -0.8, noise: 14, paper: 238, scale: 0.85 },
    // far too blurred and noisy to read reliably: the result must be flagged as uncertain (or empty), not trusted
    'p1-unreadable.jpg': { page: 'p1', q: 0.25, blur: 3.2, noise: 110, paper: 200, scale: 0.4 },
  };
  for (const [name, v] of Object.entries(variants)) {
    const b64 = await p.evaluate(async ({ img, v }) => {
      const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + img)).blob());
      const s = v.scale || 1, w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
      const rot = v.rot || 0, swap = rot === 90 || rot === 270;
      const c = document.createElement('canvas'); c.width = swap ? h : w; c.height = swap ? w : h;
      const x = c.getContext('2d');
      x.fillStyle = `rgb(${v.paper || 255},${v.paper || 255},${(v.paper || 255) - 8})`; x.fillRect(0, 0, c.width, c.height);
      x.translate(c.width / 2, c.height / 2); x.rotate(((rot + (v.tilt || 0)) * Math.PI) / 180);
      if (v.blur) x.filter = `blur(${v.blur}px)`;
      x.globalCompositeOperation = 'multiply';
      x.drawImage(bmp, -w / 2, -h / 2, w, h);
      x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'none'; x.globalCompositeOperation = 'source-over';
      if (v.noise) {
        const d = x.getImageData(0, 0, c.width, c.height); let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        for (let i = 0; i < d.data.length; i += 4) { const n = (rnd() - 0.5) * v.noise; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
        x.putImageData(d, 0, 0);
      }
      return c.toDataURL('image/jpeg', v.q).split(',')[1];
    }, { img: png[v.page], v });
    fs.writeFileSync(path.join(out, name), Buffer.from(b64, 'base64'));
  }
  // image-only two-page PDF (a "scanned" document with no text layer): photo page 1 + table page 2
  const img = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(out, f)).toString('base64');
  await p.setContent(`<style>@page{size:A4;margin:0}body{margin:0}img{width:210mm;height:297mm;object-fit:contain;display:block;page-break-after:always}</style>
    <img src="${img('p1-photo.jpg')}"><img src="${img('p2-table.jpg')}">`);
  await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  fs.writeFileSync(path.join(out, 'scan-2pages.pdf'), await p.pdf({ format: 'A4', printBackground: true }));
  fs.writeFileSync(path.join(out, 'truth.json'), JSON.stringify({ note: 'SYNTHETIC test text (tools/make-ocr-fixtures.cjs) — not a real document', ...truth }, null, 1));
  await b.close();
  console.log('written', fs.readdirSync(out).join(', '));
})().catch((e) => { console.error(e); process.exit(1); });
