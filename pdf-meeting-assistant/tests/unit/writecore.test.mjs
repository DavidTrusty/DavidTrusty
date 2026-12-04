// v2.6 writing core: suggestion checking, applying only what was accepted, tracked changes, Word export.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as W from '../../public/assets/js/writecore.js';

const KM = 'សូមគោរពជូន ឯកឧត្តមរដ្ឋមន្ត្រី\nកម្មវត្ថុ៖ សំណើសុំពិនិត្យសេចក្តីព្រាង\nក្រសួងសូមជំរាបជូនថា កិច្ចប្រជុំនឹងធ្វើនៅថ្ងៃទី១២ ខែមីនា។\nសូមមេត្តាពិនិត្យ និងផ្តល់យោបល់។';

test('suggestions: only wording that is in the text can be applied; invented or unchanged ones are refused', () => {
  const s = W.prepSuggestions(KM, [
    { from: 'ជំរាបជូន', to: 'ជម្រាបជូន', kind: 'spelling', why: 'អក្ខរាវិរុទ្ធ' },
    { from: 'ពាក្យដែលគ្មានក្នុងអត្ថបទ', to: 'x', kind: 'formal' },
    { from: 'សូមមេត្តា', to: 'សូមមេត្តា', kind: 'formal' },
    { from: 'សូម', to: 'សូមគោរព', kind: 'bogus-kind' },
  ]);
  assert.equal(s.length, 3, 'the unchanged one is dropped');
  assert.deepEqual(s.map((x) => x.ok), [true, false, true]);
  assert.equal(s[2].kind, 'formal', 'unknown kind falls back');
  assert.equal(KM.substr(s[0].at, s[0].from.length), 'ជំរាបជូន');
});
test('suggestions: overlapping ones do not both apply; the same words twice take different places', () => {
  const t = 'ក ខ ក ខ ក';
  const s = W.prepSuggestions(t, [{ from: 'ក ខ', to: 'X' }, { from: 'ខ ក', to: 'Y' }, { from: 'ក ខ', to: 'Z' }]);
  assert.equal(s.filter((x) => x.ok).length, 2, 'two of the three fit without overlapping: ' + JSON.stringify(s.map((x) => x.at)));
  assert.equal(s[0].at, 0);
  const taken = s.filter((x) => x.ok).map((x) => [x.at, x.at + x.from.length]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < taken.length; i++) assert.ok(taken[i][0] >= taken[i - 1][1], 'no overlap');
});
test('applying: only the accepted suggestions change the text, the rest stays byte for byte', () => {
  const s = W.prepSuggestions(KM, [{ from: 'ជំរាបជូន', to: 'ជម្រាបជូន' }, { from: 'ផ្តល់យោបល់', to: 'ផ្តល់មតិយោបល់' }, { from: 'គ្មាន', to: 'x' }]);
  const r = W.applySuggestions(KM, s, [1, 2]);
  assert.equal(r.applied, 1);
  assert.equal(r.text, KM.replace('ផ្តល់យោបល់', 'ផ្តល់មតិយោបល់'));
  assert.equal(W.applySuggestions(KM, s, []).text, KM);
  assert.equal(W.applySuggestions(KM, s, [0, 1]).text, KM.replace('ជំរាបជូន', 'ជម្រាបជូន').replace('ផ្តល់យោបល់', 'ផ្តល់មតិយោបល់'));
});
test('tracked changes: old text and new text can both be rebuilt exactly from the change list', () => {
  const cases = [[KM, KM.replace('ទី១២', 'ទី១៥').replace('សូមមេត្តាពិនិត្យ', 'សូមមេត្តាពិនិត្យដោយអនុគ្រោះ')], ['', 'abc'], ['abc', ''], ['a\nb\nc\n', 'a\nc\nd\n'], [KM, KM], ['The meeting is on Monday.', 'The meeting is on Tuesday morning.']];
  for (const [a, b] of cases) {
    const d = W.diff(a, b);
    assert.equal(d.filter((x) => x.t !== 'ins').map((x) => x.s).join(''), a);
    assert.equal(d.filter((x) => x.t !== 'del').map((x) => x.s).join(''), b);
  }
  const d = W.diff(KM, KM.replace('ទី១២', 'ទី១៥'));
  const st = W.diffStats(d);
  assert.ok(st.added > 0 && st.added < 12 && st.removed > 0 && st.removed < 12, 'a small change is shown as a small change: ' + JSON.stringify(st));
  assert.deepEqual(W.diff(KM, KM), [{ t: 'eq', s: KM }]);
});
test('tracked changes: a long document does not blow up', () => {
  const a = Array.from({ length: 1500 }, (_, i) => `បន្ទាត់ទី ${i} នៃឯកសារសាកល្បង`).join('\n');
  const b = a.replace('បន្ទាត់ទី 700 ', 'បន្ទាត់ថ្មី 700 ') + '\nបន្ថែម';
  const t0 = Date.now(); const d = W.diff(a, b);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(d.filter((x) => x.t !== 'del').map((x) => x.s).join(''), b);
});
test('placeholders and versions', () => {
  assert.deepEqual(W.placeholders('លេខ [សូមបំពេញ៖ លេខលិខិត] ចុះថ្ងៃទី [ថ្ងៃ] និង [a\nb]'), ['[សូមបំពេញ៖ លេខលិខិត]', '[ថ្ងៃ]']);
  let d = W.normDraft({ title: 'x', text: 'one' });
  d = W.withVersion(d, 'ai'); d = W.withVersion(d, 'ai');
  assert.equal(d.versions.length, 1, 'same wording is not stored twice');
  for (let i = 0; i < 20; i++) d = W.withVersion({ ...d, text: 'v' + i }, 'edit');
  assert.equal(d.versions.length, 12);
  assert.equal(W.normDraft({ status: 'official' }).status, 'draft');
});
test('Word export: a valid ZIP with well-formed XML, the Khmer text intact, the chosen font, and no author or date properties', () => {
  const u8 = W.docx(KM + '\nA & B <c> "d"\tTab', { font: 'Khmer OS Battambang', size: 12, centerTop: 2, margin: 2 }, 'title');
  const dir = mkdtempSync(join(tmpdir(), 'docx-')), f = join(dir, 'out.docx');
  writeFileSync(f, u8);
  const out = execFileSync('python3', ['-c', `
import zipfile, sys, xml.dom.minidom as M
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names = z.namelist(); print('|'.join(names))
for n in names: M.parseString(z.read(n))
d = M.parseString(z.read('word/document.xml'))
ps = d.getElementsByTagName('w:p')
print(len(ps))
print('\\n'.join(''.join(t.firstChild.data for t in p.getElementsByTagName('w:t') if t.firstChild) for p in ps))
print(d.getElementsByTagName('w:jc')[0].getAttribute('w:val'), d.getElementsByTagName('w:jc')[3].getAttribute('w:val'), d.getElementsByTagName('w:rFonts')[0].getAttribute('w:cs'), d.getElementsByTagName('w:pgMar')[0].getAttribute('w:left'))
`, f], { encoding: 'utf8' }).split('\n');
  assert.equal(out[0], '[Content_Types].xml|_rels/.rels|word/document.xml', 'no docProps part');
  assert.equal(out[1], '5');
  assert.equal(out.slice(2, 7).join('\n'), KM + '\nA & B <c> "d"Tab');
  assert.equal(out[7], 'center both Khmer OS Battambang 1134');
  assert.equal(W.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  assert.equal(W.fileName('លិខិត: a/b*c?', 'docx'), 'លិខិត a b c.docx');
});

test('v3.1 transcript search: drafts by title, text and kept meeting record; spaces ignored; snippet around the hit', () => {
  const drafts = [
    W.normDraft({ id: 'a', title: 'SYNTHETIC minutes', text: 'Decisions only', kind: 'minutes', record: 'ឯកឧត្តម A ស្នើ ឱ្យ ពិនិត្យ ថវិកា SYNTHETIC-BUDGET ឡើងវិញ', updatedAt: 2 }),
    W.normDraft({ id: 'b', title: 'Letter', text: 'Contains SYNTHETIC-BUDGET in the text', updatedAt: 3 }),
    W.normDraft({ id: 'c', title: 'Other', text: 'nothing', updatedAt: 1 }),
  ];
  const r = W.searchDrafts(drafts, 'synthetic-budget');
  assert.deepEqual(r.map((x) => [x.id, x.where]), [['b', 'text'], ['a', 'record']]);
  assert.ok(r[1].snippet.includes('SYNTHETIC-BUDGET'));
  assert.equal(W.searchDrafts(drafts, 'ពិនិត្យថវិកា').length, 1, 'Khmer words match with or without spaces');
  assert.equal(W.searchDrafts(drafts, 'x').length, 0, 'one character is not searched');
  assert.equal(W.normDraft({ record: 5 }).record, '', 'record must be text');
});

test('v3.1 Word export: header text, logo, footer text and page numbers — opened by python-docx and rendered by LibreOffice', () => {
  // 1×1 PNG (synthetic logo)
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const u = Uint8Array.from(Buffer.from(png, 'base64'));
  const size = W.imageSize(u);
  assert.deepEqual(size, { type: 'png', w: 1, h: 1 });
  const fmt = W.normFmt({ header: 'SYNTHETIC MINISTRY HEADER', footer: 'SYNTHETIC footer line', pageNum: 'center', logo: { ...size, b64: png } });
  assert.equal(W.normFmt({ logo: { type: 'gif', b64: 'AAAA', w: 1, h: 1 } }).logo, null, 'only PNG / JPEG');
  const text = Array.from({ length: 90 }, (_, i) => 'Paragraph ' + (i + 1) + ' of the synthetic letter.').join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'docxhf-')), f = join(dir, 'hf.docx');
  writeFileSync(f, W.docx(text, fmt, 't'));
  const out = execFileSync('python3', ['-c', `
import sys, docx
d = docx.Document(sys.argv[1]); s = d.sections[0]
print(' | '.join(p.text for p in s.header.paragraphs))
print(len(s.header.part.element.xpath('.//pic:pic')))
print(' | '.join(p.text for p in s.footer.paragraphs))
print('PAGE' in s.footer.part.element.xml)
`, f], { encoding: 'utf8' }).trim().split('\n');
  assert.equal(out[0].trim(), '| SYNTHETIC MINISTRY HEADER', 'logo paragraph (no text) then the header text');
  assert.equal(out[1], '1', 'one picture in the header');
  assert.ok(out[2].startsWith('SYNTHETIC footer line'), out[2]);
  assert.equal(out[3], 'True', 'page number field');
  // LibreOffice renders it: header and footer on every page, page numbers counted
  execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dir, f], { stdio: 'ignore', timeout: 120000 });
  const txt = execFileSync('pdftotext', ['-layout', join(dir, 'hf.pdf'), '-'], { encoding: 'utf8' });
  const pages = txt.split('\f').filter((p) => p.trim());
  assert.ok(pages.length >= 2, 'pages ' + pages.length);
  assert.ok(pages.every((p) => p.includes('SYNTHETIC MINISTRY HEADER') && p.includes('SYNTHETIC footer line')), 'header and footer on every page');
  assert.ok(/\b2\b/.test(pages[1]), 'page number 2 on the second page');
});

// v3.1 names and titles register (SYNTHETIC names)
test('register: parsing, wrong spellings, near misses, wrong titles; nothing flagged for correct text', () => {
  const { entries, bad } = W.parseRegister('# comment\nឯកឧត្តម | សុខ សុវណ្ណារ៉ា | សុខ សុវណ្ណរ៉ា\nលោកជំទាវ | ចាន់ ធីតាវង្ស\nDr. | SYNTHETIC Johnathan Smith | Jonathan Smith\nOnly Name Here\n| a | b | c | d');
  assert.equal(entries.length, 4); assert.deepEqual(bad, [6]);
  assert.deepEqual(W.parseRegister(W.registerText(entries)).entries, entries, 'text round trip');
  const txt = 'ឯកឧត្តម សុខ សុវណ្ណរ៉ា បានជួប លោកជំទាវ ចាន់ ធីតាវង្ស និង ឯកឧត្តម ចាន់ ធីតាវង្ស ។ Dr. SYNTHETIC Johnatan Smith and Jonathan Smith.';
  const iss = W.checkRegister(txt, entries);
  assert.deepEqual(iss.map((x) => x.kind), ['variant', 'title', 'near', 'variant']);
  for (const x of iss) assert.equal(txt.slice(x.at, x.at + x.found.length), x.found, 'position points at the found words');
  assert.equal(iss[1].expect, 'លោកជំទាវ');
  assert.deepEqual(W.checkRegister('ឯកឧត្តម សុខ សុវណ្ណារ៉ា និង លោកជំទាវ ចាន់ ធីតាវង្ស ។ Dr. SYNTHETIC Johnathan Smith.', entries), []);
  assert.deepEqual(W.checkRegister(txt, []), []);
  assert.equal(W.normWrite({ register: entries }).register.length, 4, 'kept in the writing data (synced with it)');
});
