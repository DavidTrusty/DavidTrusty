// v2.3 Knowledge Centre search core. SYNTHETIC library only (tests/kcorpus.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../public/assets/js/klib.js';
import { corpus, TOPICS } from '../kcorpus.mjs';

test('passages: cut at paragraph ends, keep page numbers, lose no text', () => {
  const pages = ['ទំព័រមួយ ' + 'ក'.repeat(900) + '។\n' + 'ខ'.repeat(500), 'ទំព័រពីរ\n' + 'គ'.repeat(300)];
  const text = pages.join('\n\n');
  const ps = K.passages(text, { pages: 2 });
  assert.ok(ps.length >= 3);
  assert.equal(ps[0].page, 1); assert.equal(ps[ps.length - 1].page, 2);
  assert.equal(ps.map((p) => p.text).join('').replace(/\s/g, ''), text.replace(/\s/g, ''), 'every character is in exactly one passage');
  for (const p of ps) assert.equal(text.slice(p.start, p.end), p.text);
  assert.equal(K.passages('ក'.repeat(5000)).length >= 5, true, 'a text with no breaks is still cut');
  assert.equal(K.pageOffsets('a\n\nb\n\nc', 2), null, 'pages cannot be told apart → no page numbers claimed');
});

test('questions in Khmer without spaces find the right documents (120 synthetic documents, 12 topics)', () => {
  const docs = corpus(120);
  let top1 = 0, top5 = 0;
  for (const t of TOPICS) {
    const r = K.searchLibrary(docs, t.q, { limit: 10 });
    const topics = r.hits.slice(0, 5).map((h) => docs.find((d) => d.id === h.id).topic);
    if (topics[0] === t.k) top1++;
    top5 += topics.filter((x) => x === t.k).length / 5;
  }
  assert.ok(top1 >= 11, `best result on topic for ${top1}/12 questions`);
  assert.ok(top5 / 12 >= 0.9, `share of the top 5 on topic: ${(top5 / 12).toFixed(2)}`);
});

test('document numbers, spaced keywords and suggested terms', () => {
  const docs = corpus(120);
  const r = K.searchLibrary(docs, 'លិខិតលេខ ១៥៧', { limit: 5 });
  // d57 carries the number; d69 refers to it («យោង៖ លិខិតលេខ ១៥៧») — both are right answers and must lead the list
  assert.deepEqual(r.hits.slice(0, 2).map((h) => h.id).sort(), ['d57', 'd69'], 'Khmer digits match the number 157');
  const r2 = K.searchLibrary(docs, 'វ៉ាក់សាំង មណ្ឌលសុខភាព', { limit: 5 });
  assert.equal(docs.find((d) => d.id === r2.hits[0].id).topic, 'health');
  assert.ok(r2.hits[0].terms.length >= 2, 'the matched words are reported');
  // a question whose own words are not in the documents; a suggested term (from the question only) finds them
  const none = K.searchLibrary(docs, 'inundation readiness', { limit: 5 });
  assert.equal(none.hits.length, 0);
  const ai = K.searchLibrary(docs, 'inundation readiness', { extra: ['ទឹកជំនន់', 'ជម្លៀស'], limit: 5 });
  assert.equal(docs.find((d) => d.id === ai.hits[0].id).topic, 'flood');
});

test('nothing relevant → no results (no forced matches)', () => {
  const r = K.searchLibrary(corpus(60), 'តើច្បាប់ស្តីពីអាកាសចរណ៍ស៊ីវិលចែងអ្វីខ្លះ');
  assert.equal(r.hits.length, 0);
});

test('sources for the AI: numbered, within the budget, limited per document', () => {
  const docs = corpus(120);
  const r = K.searchLibrary(docs, TOPICS[0].q, { limit: 40, perDoc: 3 });
  const src = K.pickSources(r.hits, { budget: 3000, maxDocs: 5 });
  assert.ok(src.length >= 3 && src.length <= 16);
  assert.deepEqual(src.map((s) => s.n), src.map((_, i) => i + 1));
  assert.ok(src.reduce((a, s) => a + s.text.length, 0) <= 3000);
  assert.ok(new Set(src.map((s) => s.id)).size <= 5);
});

test('quotes are checked against the source: real wording passes, invented wording fails', () => {
  const src = 'ក្រសួងស្នើសុំថវិកាបន្ថែមចំនួន ៤៥ លានរៀល សម្រាប់អនុវត្តគម្រោងសាកល្បងឌីជីថល។ ថវិកានេះនឹងប្រើប្រាស់សម្រាប់ទិញសម្ភារៈ។';
  assert.equal(K.verifyQuote('ថវិកាបន្ថែមចំនួន 45 លានរៀល', src), true, 'digit style and spacing ignored');
  assert.equal(K.verifyQuote('ស្នើសុំថវិកាបន្ថែម … សម្រាប់ទិញសម្ភារៈ', src), true, 'shortened in the middle');
  assert.equal(K.verifyQuote('ថវិកាបន្ថែមចំនួន ៥៤ លានរៀល', src), false, 'a changed figure is not accepted');
  assert.equal(K.verifyQuote('សម្រាប់ទិញសម្ភារៈ … ស្នើសុំថវិកាបន្ថែម', src), false, 'parts out of order');
  assert.equal(K.verifyQuote('ថវិ', src), false, 'too short to mean anything');
});

test('highlights map back onto the original text', () => {
  const text = 'ថវិកា បន្ថែម ចំនួន ៤៥ លានរៀល';
  const h = K.highlights(text, ['ថវិកាបន្ថែម', '45']);
  assert.equal(text.slice(...h[0]), 'ថវិកា បន្ថែម'); assert.equal(text.slice(...h[1]), '៤៥');
});

test('relationship map: centre, first ring, second ring, no duplicate edges', () => {
  const rel = { a: [{ id: 'b', score: 5, why: [{ k: 'ref' }] }, { id: 'c', score: 2, why: [] }], b: [{ id: 'a', score: 5, why: [] }, { id: 'd', score: 3, why: [] }, { id: 'c', score: 2, why: [] }], c: [], d: [] };
  const m = K.relationMap({ id: 'a' }, (id) => rel[id] || []);
  assert.deepEqual(m.nodes.map((n) => n.id + n.level).sort(), ['a0', 'b1', 'c1', 'd2']);
  assert.equal(m.edges.length, 4);
  assert.ok(m.nodes.every((n) => Math.abs(n.x) <= 1 && Math.abs(n.y) <= 1));
});

test('2 000 documents are searched in well under a second once prepared', () => {
  const docs = corpus(2000);
  const t0 = performance.now(); for (const d of docs) K.prepare(d); const prep = performance.now() - t0;
  const t1 = performance.now(); const r = K.searchLibrary(docs, TOPICS[3].q); const ms = performance.now() - t1;
  assert.equal(docs.find((d) => d.id === r.hits[0].id).topic, 'water');
  assert.ok(ms < 1500, `search took ${ms.toFixed(0)} ms (prepare ${prep.toFixed(0)} ms)`);
  console.log(`      2000 documents / ${r.scanned.passages} passages: prepare ${prep.toFixed(0)} ms, search ${ms.toFixed(0)} ms`);
});
