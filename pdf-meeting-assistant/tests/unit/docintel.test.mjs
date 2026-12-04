// v2.2 on-device document suggestions. SYNTHETIC texts only (invented institutions' wording patterns, no real letters).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../public/assets/js/docintel.js';

const INVITE = `ព្រះរាជាណាចក្រកម្ពុជា
ជាតិ សាសនា ព្រះមហាក្សត្រ
ក្រសួងសាកល្បងឌីជីថល
លេខ ១២៣ សបឌ.អក
រាជធានីភ្នំពេញ ថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៦
លិខិតអញ្ជើញ
កម្មវត្ថុ៖ អញ្ជើញចូលរួមកិច្ចប្រជុំពិនិត្យសេចក្តីព្រាងផែនការសាកល្បង (SYNTHETIC)
សូមគោរពអញ្ជើញ ឯកឧត្តម អញ្ជើញចូលរួមកិច្ចប្រជុំ នៅថ្ងៃទី២០ ខែមករា ឆ្នាំ២០២៦ វេលាម៉ោង ៨:៣០ ព្រឹក។`;

const REPLY = `ក្រសួងសាកល្បងឌីជីថល
លេខ ១៤៥ សបឌ.អក
ថ្ងៃទី២២ ខែមករា ឆ្នាំ២០២៦
កម្មវត្ថុ៖ របាយការណ៍លទ្ធផលកិច្ចប្រជុំ (SYNTHETIC)
យោង៖ លិខិតលេខ ១២៣ សបឌ.អក ចុះថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៦
របាយការណ៍នេះ សង្ខេបលទ្ធផលកិច្ចប្រជុំ។`;

const SUBDECREE = `អនុក្រឹត្យ
ស្តីពី ការរៀបចំនិងការប្រព្រឹត្តទៅនៃអង្គភាពសាកល្បង (SYNTHETIC)
ជំពូកទី១ បទប្បញ្ញត្តិទូទៅ`;

test('category: invitation, sub-decree, report, other', () => {
  assert.equal(D.categorize(INVITE).category, 'invitation');
  assert.equal(D.categorize(SUBDECREE).category, 'subDecree');
  assert.equal(D.categorize(REPLY).category, 'report');
  assert.equal(D.categorize('hello world, nothing official here').category, 'other');
  assert.equal(D.categorize('សេចក្តីព្រាងច្បាប់ ស្តីពី ការសាកល្បង').category, 'draftLaw', 'draft law beats law');
  assert.equal(D.categorize('MINUTES OF THE MEETING held on 3 March 2026').category, 'minutes');
});

test('dates: Khmer digits and month names, Western forms; impossible dates rejected; lunar line ignored', () => {
  assert.deepEqual(D.findDates(INVITE).map((d) => d.date), ['2026-01-15', '2026-01-20']);
  assert.equal(D.documentDate(INVITE), '2026-01-15');
  assert.equal(D.findDates('ថ្ងៃទី៣១ ខែកុម្ភៈ ឆ្នាំ២០២៦').length, 0, '31 February');
  assert.deepEqual(D.findDates('Phnom Penh, 3 March 2026 and March 4, 2026; 05/03/2026; 2026-03-06').map((d) => d.date), ['2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06']);
  assert.equal(D.findDates('ថ្ងៃសុក្រ ៥កើត ខែមាឃ ឆ្នាំម្សាញ់ សប្តស័ក ព.ស.២៥៦៩').length, 0);
  assert.equal(D.documentDate('no date at all'), null);
});

test('number, subject and suggested name keep the original extension', () => {
  assert.equal(D.documentNumber(INVITE), '123 សបឌ.អក'.replace('123', '១២៣'));
  assert.match(D.subjectLine(INVITE), /^អញ្ជើញចូលរួមកិច្ចប្រជុំ/);
  const name = D.suggestName(INVITE, 'scan_0001.pdf');
  assert.match(name, /^2026-01-15 \(១២៣ សបឌ\.អក\) អញ្ជើញចូលរួម.*\.pdf$/);
  assert.ok(!/[\\/:*?"<>|]/.test(name.replace(/\.pdf$/, '')), 'no characters that are invalid in file names');
  assert.equal(D.suggestName('', 'a.pdf'), null);
});

test('tags: institution, year and category; capped', () => {
  const tags = D.suggestTags(INVITE, 'invitation');
  assert.equal(tags[0], '#invitation');
  assert.ok(tags.includes('ក្រសួងសាកល្បងឌីជីថល'), tags.join('|'));
  assert.ok(tags.includes('2026'));
  assert.ok(D.suggestTags(INVITE.repeat(30), 'invitation', 3).length <= 3);
});

test('references and related documents explain why', () => {
  assert.deepEqual(D.references(REPLY), ['123']);
  const items = [
    { id: 'a', text: INVITE, tags: ['ក្រសួងសាកល្បងឌីជីថល'] },
    { id: 'b', text: REPLY, tags: ['ក្រសួងសាកល្បងឌីជីថល'] },
    { id: 'c', text: SUBDECREE, tags: [] },
  ];
  const r = D.related(items[0], items);
  assert.equal(r[0].id, 'b');
  assert.ok(r[0].why.some((w) => w.k === 'refBy' && w.v === '123'), JSON.stringify(r[0].why));
  assert.ok(r[0].why.some((w) => w.k === 'tags'));
  assert.ok(!r.some((x) => x.id === 'c'), 'unrelated sub-decree not suggested');
  const back = D.related(items[1], items);
  assert.ok(back[0].id === 'a' && back[0].why.some((w) => w.k === 'ref'));
});

test('revision detection: same subject + overlap is likely; different documents are not; nothing decided alone', () => {
  const v2 = INVITE.replace('៨:៣០', '៩:០០').replace('ថ្ងៃទី២០', 'ថ្ងៃទី២១');
  const r = D.revisionOf({ text: INVITE }, { text: v2 });
  assert.ok(r.likely && r.sameSubject && r.similarity > 0.85, JSON.stringify(r));
  assert.equal(D.revisionOf({ text: INVITE }, { text: SUBDECREE }).likely, false);
});

test('exact duplicates by SHA-256 of the file', async () => {
  const a = await D.blobSha256(new Blob(['%PDF-1.4 synthetic']));
  const b = await D.blobSha256(new Blob(['%PDF-1.4 synthetic']));
  const c = await D.blobSha256(new Blob(['%PDF-1.4 synthetic!']));
  assert.equal(a, b); assert.notEqual(a, c); assert.equal(a.length, 64);
});

test('similarity is fast enough for a large library', () => {
  const items = Array.from({ length: 2000 }, (_, i) => ({ id: 'd' + i, text: `ក្រសួងសាកល្បង លេខ ${i} កម្មវត្ថុ៖ ប្រធានបទ ${i % 37} SYNTHETIC ` + 'អត្ថបទ '.repeat(40 + (i % 13)) }));
  const cache = new Map(items.map((x) => [x.id, D.grams(x.text)]));
  const t0 = performance.now();
  D.related({ id: 'new', text: INVITE }, items, { gramsOf: (x) => cache.get(x.id) || D.grams(x.text || '') });
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${Math.round(ms)} ms for 2000 documents`);
});

test('diffTexts: a changed sentence is one removal and one addition; spacing differences are not changes', () => {
  const a = 'មាត្រា ១.- កិច្ចប្រជុំចាប់ផ្តើមម៉ោង ៨:០០ ព្រឹក។ មាត្រា ២.- សមាជិកត្រូវចូលរួម។\nមាត្រា ៣.- ឯកសារត្រូវរក្សាទុក។';
  const b = 'មាត្រា ១.- កិច្ចប្រជុំចាប់ផ្តើមម៉ោង ៩:០០ ព្រឹក។ មាត្រា ២.- សមាជិក ត្រូវ ចូលរួម។\nមាត្រា ៣.- ឯកសារត្រូវរក្សាទុក។\nមាត្រា ៤.- ថ្មី។';
  const d = D.diffTexts(a, b);
  assert.equal(d.removed, 1); assert.equal(d.added, 2); assert.equal(d.same, 2);
  assert.deepEqual(d.ops.map((o) => o.op), ['del', 'add', 'same', 'same', 'add']);
  assert.match(d.ops[0].text, /៨:០០/); assert.match(d.ops[1].text, /៩:០០/);
  assert.equal(d.truncated, false);
});
test('diffTexts: identical texts have no changes; empty sides are all additions or removals; long texts are capped and say so', () => {
  assert.deepEqual([D.diffTexts('ក។ ខ។', 'ក។ ខ។').added, D.diffTexts('ក។ ខ។', 'ក។ ខ។').removed], [0, 0]);
  assert.equal(D.diffTexts('', 'ក។ ខ។').added, 2);
  assert.equal(D.diffTexts('ក។ ខ។', '').removed, 2);
  const long = Array.from({ length: 30 }, (_, i) => 'line ' + i).join('\n');
  assert.equal(D.diffTexts(long, long + '\nextra', 10).truncated, true);
});
