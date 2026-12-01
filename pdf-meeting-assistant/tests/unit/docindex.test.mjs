// Unit tests: local document index (normalisation, outline detection, search)
// on the real Khmer test PDFs, using the app's own bundled PDF.js in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildTextModel } from '../../public/assets/js/textmodel.js';
import * as D from '../../public/assets/js/docindex.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const vendor = path.join(here, '../../public/assets/vendor/pdfjs');
const asModule = (f) => 'data:text/javascript;base64,' + fs.readFileSync(path.join(vendor, f)).toString('base64');
globalThis.pdfjsWorker = await import(asModule('pdf.worker.min.js'));
const pdfjs = await import(asModule('pdf.min.js'));

async function indexPdf(file) {
  const data = new Uint8Array(fs.readFileSync(path.join(here, '../fixtures', file)));
  const pdf = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, disableFontFace: true }).promise;
  const idx = D.createIndex();
  const t0 = Date.now();
  for (let i = 0; i < pdf.numPages; i++) {
    const pg = await pdf.getPage(i + 1);
    const model = buildTextModel(await pg.getTextContent(), pg.getViewport({ scale: 1 }), pdfjs.Util.transform);
    D.addPage(idx, D.indexPage(model, i, idx.ids));
    pg.cleanup();
  }
  return { idx, pages: pdf.numPages, ms: Date.now() - t0 };
}

const short = await indexPdf('khmer-textlayer.pdf');
const longFile = path.join(here, '../fixtures/khmer-textlayer-long.pdf');
const long = fs.existsSync(longFile) ? await indexPdf('khmer-textlayer-long.pdf') : null;
// Ground truth from an independent extractor (pypdf), so the test does not trust our own index.
import { execFileSync } from 'node:child_process';
const PAGE_780 = long ? +execFileSync('python3', ['-c', "import pypdf,sys\nr=pypdf.PdfReader(sys.argv[1])\nprint([i+1 for i,p in enumerate(r.pages) if 'មាត្រា ៧៨០.-' in p.extract_text()][0])", longFile]).toString().trim() : 0;

test('normalisation keeps length and unifies Khmer variants', () => {
  const s = 'ឲ្យ ១០ ឆ្នាំ។ ស្ដី';
  assert.equal(D.norm(s).length, s.length);
  assert.equal(D.compact('ឲ្យ ១០'), D.compact('ឱ្យ10'));
  assert.equal(D.compact('ស្ដីពី'), D.compact('ស្តីពី'));
});

test('outline: chapters (with titles) and articles detected on the 2-page draft', () => {
  const toc = D.toc(short.idx);
  const chapters = toc.filter((e) => e.source === 'key' && !e.leaf);
  const articles = toc.filter((e) => e.leaf);
  assert.equal(chapters.length, 5, chapters.map((c) => c.label).join(','));
  assert.ok(toc.filter((e) => !e.leaf && e.source !== 'key' && !e.docTitle).length === 0, 'no extra entries: ' + toc.filter((e) => !e.leaf && e.source !== 'key').map((e) => e.title).join(' | '));
  assert.ok(articles.every((a) => a.level > chapters[0].level), 'articles nest under chapters');
  assert.equal(chapters[0].title, 'បទប្បញ្ញត្តិទូទៅ');
  assert.equal(articles.length, 10);
  assert.deepEqual(articles.map((a) => a.label), ['មាត្រា ១', 'មាត្រា ២', 'មាត្រា ៣', 'មាត្រា ៤', 'មាត្រា ៥', 'មាត្រា ៦', 'មាត្រា ៧', 'មាត្រា ៨', 'មាត្រា ៩', 'មាត្រា ១០']);
  assert.equal(articles.find((a) => a.label === 'មាត្រា ៨').page, 1, 'article 8 is on page 2');
  assert.ok(!toc.some((e) => /ព្រះរាជាណាចក្រ/.test(e.title)), 'national motto not in outline');
});

test('exact Khmer keyword search returns correct page + article', () => {
  const r = D.search(short.idx, 'ទីស្តីការគណៈរដ្ឋមន្ត្រី');
  assert.ok(r.length >= 2);
  const top = r[0];
  assert.equal(top.kind, 'exact');
  const arts = r.map((x) => `${x.para.page + 1}:${x.para.article}`);
  assert.ok(arts.includes('1:មាត្រា ៥'), arts.join(' '));
  assert.ok(arts.includes('2:មាត្រា ១០'), arts.join(' '));
});

test('search ignores spacing and Khmer/Arabic digit differences', () => {
  const r = D.search(short.idx, 'ថ្ងៃទី 31 ខែមីនា');
  assert.ok(r.length >= 1 && r[0].para.article === 'មាត្រា ៥', r.map((x) => x.para.article).join(','));
  const r2 = D.search(short.idx, '72 (ចិតសិបពីរ) ម៉ោង');
  assert.equal(r2[0].para.article, 'មាត្រា ៨');
});

test('natural-language question finds the right article (local similarity)', () => {
  const r = D.search(short.idx, 'តើរយៈពេលរក្សាទុកឯកសារអេឡិចត្រូនិកប៉ុន្មានឆ្នាំ?');
  assert.ok(r.length, 'results');
  assert.equal(r[0].para.article, 'មាត្រា ៦', r.slice(0, 3).map((x) => x.para.article + ':' + x.kind).join(' '));
});

test('AI-expanded terms find passages that use different wording', () => {
  // Query word "ពិន័យ" (fine) does not occur; the document says "ទណ្ឌកម្មវិន័យ".
  assert.equal(D.search(short.idx, 'ពិន័យ').filter((x) => x.kind !== 'similar').length, 0);
  const r = D.search(short.idx, 'ពិន័យ', { terms: ['ពិន័យ', 'ទណ្ឌកម្ម', 'ទោស'] });
  assert.equal(r[0].para.article, 'មាត្រា ៩');
  assert.equal(r[0].kind, 'ai');
});

test('snippet marks and highlight rectangles line up with the match', () => {
  const r = D.search(short.idx, 'ហត្ថលេខាឌីជីថល')[0];
  const sn = D.snippet(r.para, r.matches);
  const [a, b] = sn.marks[0];
  assert.equal(D.compact(sn.text.slice(a, b)), D.compact('ហត្ថលេខាឌីជីថល'));
  const rects = D.matchRects(r.para, r.matches);
  assert.ok(rects.length >= 1 && rects.every((q) => q.x1 > q.x0 && q.y1 > q.y0));
  const line = r.para.lines[0];
  assert.ok(rects[0].x0 > line.x0 && rects[0].x1 < line.x1, 'partial-line highlight');
});

test('pageRanges compresses lists', () => assert.equal(D.pageRanges([1, 2, 3, 5, 7, 8]), '1–3, 5, 7–8'));

test('transcribed (scanned) page becomes searchable with headings', () => {
  const idx = D.createIndex();
  const e = D.indexTranscribed([{ text: 'មាត្រា ២.- អនុក្រឹត្យនេះមានវិសាលភាព', y0: 0.4, y1: 0.45 }], 0, 595, 842, idx.ids);
  D.addPage(idx, e);
  const r = D.search(idx, 'វិសាលភាព');
  assert.equal(r[0].para.article, 'មាត្រា ២');
  assert.equal(D.toc(idx)[0].source, 'ai');
});

test('broken Khmer extraction pages are marked unreadable, not indexed', async () => {
  const b = await indexPdf('khmer-draft-subdecree.pdf');
  assert.ok(b.idx.pages.every((p) => p.status === 'unreadable'), b.idx.pages.map((p) => p.reason).join(','));
  assert.equal(b.idx.paras.size, 0);
  const s = await indexPdf('khmer-scanned.pdf');
  assert.ok(s.idx.pages.every((p) => p.status === 'scanned'));
});

test('long 101-page document: indexing speed, outline size and accurate deep search', { skip: !long && 'run tests/make-fixtures.mjs --long first' }, () => {
  const toc = D.toc(long.idx);
  const articles = toc.filter((e) => e.leaf);
  // Completeness: every article heading present in the extracted text is in the outline.
  // (A few headings sit exactly on the generated fixture's screenshot page breaks and are cut
  // from both the page image and PDF.js's extracted text; those cannot be found by anyone.)
  const inText = new Set();
  for (const p of long.idx.paras.values()) for (const m of p.text.matchAll(/មាត្រា\s*([០-៩]+)\.-/g)) inText.add('មាត្រា ' + m[1]);
  const labels = new Set(articles.map((a) => a.label));
  const missed = [...inText].filter((l) => !labels.has(l));
  assert.deepEqual(missed, [], 'outline misses headings present in text');
  assert.ok(articles.length >= 890, `articles ${articles.length}/900`);
  assert.ok(toc.filter((e) => e.source === 'key' && !e.leaf).length >= 445);
  assert.ok(toc.filter((e) => !e.leaf && e.source !== 'key' && !e.docTitle).length <= 3, 'no clutter beside chapters and articles: ' + toc.filter((e) => !e.leaf && e.source !== 'key' && !e.docTitle).slice(0, 5).map((e) => e.title).join(' | '));
  // Article numbers must not match longer numbers: "មាត្រា ៧៨" ≠ "មាត្រា ៧៨០".
  const r = D.search(long.idx, 'មាត្រា ៧៨');
  assert.equal(r[0].para.article, 'មាត្រា ៧៨');
  assert.ok(!r.some((x) => x.kind === 'exact' && x.para.article === 'មាត្រា ៧៨០'), 'no 780 for 78');
  const r780 = D.search(long.idx, 'មាត្រា ៧៨០');
  assert.equal(r780[0].para.article, 'មាត្រា ៧៨០');
  assert.equal(r780[0].para.page + 1, PAGE_780, 'page of article 780 (from pypdf)');
  const t0 = Date.now();
  const q = D.search(long.idx, 'តើត្រូវរាយការណ៍ការលេចធ្លាយទិន្នន័យក្នុងរយៈពេលប៉ុន្មានម៉ោង');
  const ms = Date.now() - t0;
  assert.ok(q.length > 0 && /៧២/.test(q[0].para.text), q.slice(0, 2).map((x) => x.para.text.slice(0, 40)).join(' | '));
  assert.ok(ms < 500, `search took ${ms} ms`);
  console.log(`# long doc: ${long.pages} pages indexed in ${long.ms} ms (Node), ${long.idx.paras.size} paragraphs, ${articles.length}/900 articles (${inText.size} in extracted text), search ${ms} ms`);
});
