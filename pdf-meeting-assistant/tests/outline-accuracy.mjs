// Heading-detection accuracy against manually labelled outlines (tests/fixtures/outline/*-truth.json
// and the older chapter/article PDFs). Usage: node tests/outline-accuracy.mjs [--md docs/HEADING-ACCURACY.md] [--debug name]
import fs from 'node:fs';
import path from 'node:path';
import { buildTextModel } from '../public/assets/js/textmodel.js';
import { lineRecords, buildOutline } from '../public/assets/js/outline.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const vendor = path.join(here, '../public/assets/vendor/pdfjs');
const asModule = (f) => 'data:text/javascript;base64,' + fs.readFileSync(path.join(vendor, f)).toString('base64');
globalThis.pdfjsWorker = await import(asModule('pdf.worker.min.js'));
const pdfjs = await import(asModule('pdf.min.js'));
const squash = (s) => String(s || '').replace(/[\s.\-–—:៖()]/g, '').replace(/[០-៩]/g, (d) => '០១២៣៤៥៦៧៨៩'.indexOf(d));

export async function outlineOfPdf(file, opts = {}) {
  const data = new Uint8Array(fs.readFileSync(file));
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, disableFontFace: true }).promise;
  const pages = [], reliable = [];
  let extract = 0;
  for (let i = 0; i < pdf.numPages; i++) {
    const pg = await pdf.getPage(i + 1);
    const t = performance.now();
    const model = buildTextModel(await pg.getTextContent(), pg.getViewport({ scale: 1 }), pdfjs.Util.transform);
    reliable.push(!!model.reliable);
    pages.push(model.reliable ? lineRecords(model, i) : []);   // like the app: unreadable pages give no headings
    extract += performance.now() - t;
    pg.cleanup();
  }
  const t0 = performance.now();
  const outline = buildOutline(pages, opts);
  return { outline, pages: pdf.numPages, ms: performance.now() - t0, extract, reliable };
}

/** Compare a detected outline with the expected one. A heading matches on page + number + start of title. */
export function score(outline, truth) {
  const used = new Set();
  let tp = 0, levelOk = 0;
  const missed = [];
  // relative levels: compare the nesting order rather than absolute numbers
  for (const t of truth) {
    const key = squash(t.label) + '|' + squash(t.title).slice(0, 12);
    const i = outline.findIndex((e, k) => !used.has(k) && e.page === t.page && (squash(e.label) + '|' + squash(e.title).slice(0, 12)) === key);
    const j = i >= 0 ? i : outline.findIndex((e, k) => !used.has(k) && e.page === t.page && squash(e.label + e.title).startsWith(squash(t.label + t.title).slice(0, 14)));
    if (j >= 0) { used.add(j); tp++; t._m = outline[j]; } else missed.push(t);
  }
  const fp = outline.filter((_, k) => !used.has(k));
  // level check: for consecutive matched headings, deeper / same / shallower must agree
  const m = truth.filter((t) => t._m);
  let rel = 0;
  for (let i = 1; i < m.length; i++) if (Math.sign(m[i].level - m[i - 1].level) === Math.sign(m[i]._m.level - m[i - 1]._m.level)) rel++;
  levelOk = m.length > 1 ? rel / (m.length - 1) : 1;
  const precision = outline.length ? tp / outline.length : 1, recall = truth.length ? tp / truth.length : 1;
  return { expected: truth.length, detected: outline.length, tp, fp: fp.length, fn: missed.length, precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0, levelOk, fpList: fp, missed };
}

if (process.argv[1] && process.argv[1].endsWith('outline-accuracy.mjs')) {
  const dbg = process.argv.includes('--debug') ? process.argv[process.argv.indexOf('--debug') + 1] : '';
  const rows = [];
  for (const name of ['guideline', 'report', 'law-long', 'circular']) {
    const truth = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/outline', name + '-truth.json'), 'utf8')).headings;
    const r = await outlineOfPdf(path.join(here, 'fixtures/outline', name + '.pdf'), { debug: dbg === name });
    const s = score(r.outline, truth);
    rows.push({ name, pages: r.pages, ms: r.ms, extract: r.extract, ...s });
    console.log(`${name.padEnd(10)} pages ${String(r.pages).padStart(3)}  expected ${s.expected}  detected ${s.detected}  correct ${s.tp}  false+ ${s.fp}  missed ${s.fn}  precision ${(s.precision * 100).toFixed(1)}%  recall ${(s.recall * 100).toFixed(1)}%  nesting ${(s.levelOk * 100).toFixed(0)}%  outline ${r.ms.toFixed(0)} ms`);
    for (const e of s.fpList.slice(0, 12)) console.log('   FALSE+ p' + (e.page + 1), `[L${e.level} ${e.source} ${e.score}]`, e.label, e.title.slice(0, 60));
    for (const t of s.missed.slice(0, 12)) console.log('   MISSED p' + (t.page + 1), t.label, t.title.slice(0, 60));
    if (dbg === name) for (const c of r.outline.debug.filter((c) => c.score > 1 || c.num)) console.log('   ', c.score.toFixed(1), 'p' + (c.l.page + 1), c.text.slice(0, 40), '|', c.why.join(' '));
    if (process.argv.includes('--print')) for (const e of r.outline.slice(0, 60)) console.log('   ' + '  '.repeat(Math.max(0, e.level - 1)) + e.label + ' ' + e.title.slice(0, 50) + '  …' + (e.page + 1));
  }
  fs.writeFileSync(path.join(here, 'outline-accuracy.json'), JSON.stringify(rows.map(({ fpList, missed, ...r }) => ({ ...r, fpList: fpList.map((e) => e.label + ' ' + e.title), missed: missed.map((t) => t.label + ' ' + t.title) })), null, 1));
}
