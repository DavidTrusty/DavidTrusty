// v2.2 bulk import queue and text queue (logic only; files are fakes, no browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ImportQueue, TextQueue, folderFor, titleOf, MAX_FILE_BYTES } from '../../public/assets/js/bulkimport.js';

const file = (name, size = 10, content = name, rel = '') => ({ name, size, content, webkitRelativePath: rel });
function deps(existing = {}, opts = {}) {
  const saved = [];
  return {
    saved,
    detect: async (f) => (f.name.endsWith('.zip') ? 'zip' : f.name.endsWith('.pdf') ? 'pdf' : 'txt'),
    hash: async (f) => 'h:' + f.content,
    existingHash: (h) => existing[h] || null,
    save: async (x) => { if (opts.failOn && x.file.name === opts.failOn) throw Object.assign(new Error('x'), { code: opts.code || 'boom' }); saved.push(x); return 'id' + saved.length; },
  };
}

test('folders from a chosen folder keep sub-folders (≤ 8 levels since v3.4.1); titles drop the extension', () => {
  assert.equal(folderFor(file('a.pdf', 1, 'a', 'Ministry/Dept/2025/a.pdf')), 'Ministry/Dept/2025');
  assert.equal(folderFor(file('a.pdf', 1, 'a', 'A/B/C/D/E/a.pdf'), 'Import'), 'Import/A/B/C/D/E');
  assert.equal(folderFor(file('a.pdf', 1, 'a', 'A/B/C/D/E/F/G/H/a.pdf'), 'Import'), 'Import/A/B/C/D/E/F/G', 'still capped at 8 levels');
  assert.equal(folderFor(file('a.pdf'), 'Import'), 'Import');
  assert.equal(folderFor(file('a.txt', 1, 'a', 'ឯកសារ/លិខិតចូល/២០២៥/a.txt'), 'នាំចូល  ២០២៦ '), 'នាំចូល ២០២៦/ឯកសារ/លិខិតចូល/២០២៥');
  assert.equal(titleOf('លិខិត ១២៣.pdf'), 'លិខិត ១២៣');
});

test('saves each file, skips exact duplicates (library and same import), lists errors without stopping', async () => {
  const d = deps({ 'h:old': { name: 'old.pdf' } });
  const q = new ImportQueue(d);
  const events = [];
  q.addEventListener('progress', (e) => events.push(e.detail.done));
  const s = await q.run([
    { file: file('a.pdf') }, { file: file('copy-of-old.pdf', 10, 'old') }, { file: file('a-again.pdf', 10, 'a.pdf') },
    { file: file('x.zip') }, { file: file('empty.txt', 0) }, { file: file('huge.pdf', MAX_FILE_BYTES + 1) }, { file: file('b.txt'), folder: 'F' },
  ]);
  assert.deepEqual(s.saved.map((x) => x.name), ['a.pdf', 'b.txt']);
  assert.deepEqual(s.skipped.map((x) => [x.name, x.dupOf]), [['copy-of-old.pdf', 'old.pdf'], ['a-again.pdf', 'a.pdf']]);
  assert.deepEqual(s.failed.map((x) => x.code), ['unsupported', 'empty', 'too_big']);
  assert.equal(s.done, 7); assert.equal(d.saved[1].folder, 'F');
  assert.ok(events.length >= 7 && !s.running);
});

test('"keep duplicates" saves them and says which document they repeat', async () => {
  const d = deps({ 'h:old': { title: 'Old letter' } });
  const s = await new ImportQueue(d).run([{ file: file('o.pdf', 10, 'old') }], { duplicates: 'keep' });
  assert.equal(s.saved.length, 1); assert.equal(s.saved[0].dupOf, 'Old letter');
});

test('a failing file is listed and the rest continue; a full device stops the import', async () => {
  let s = await new ImportQueue(deps({}, { failOn: 'b.pdf' })).run([{ file: file('a.pdf') }, { file: file('b.pdf') }, { file: file('c.pdf') }]);
  assert.deepEqual([s.saved.length, s.failed.length], [2, 1]);
  s = await new ImportQueue(deps({}, { failOn: 'b.pdf', code: 'quota' })).run([{ file: file('a.pdf') }, { file: file('b.pdf') }, { file: file('c.pdf') }]);
  assert.ok(s.stoppedFull && s.cancelled && s.saved.length === 1 && s.done === 2);
});

test('pause waits, resume continues, cancel stops after the current file; re-running continues by hash', async () => {
  const existing = {};
  const d = deps(existing);
  const q = new ImportQueue(d);
  const items = Array.from({ length: 6 }, (_, i) => ({ file: file(`f${i}.pdf`) }));
  q.addEventListener('progress', (e) => { if (e.detail.done === 2 && !e.detail.paused && !q._p) { q._p = 1; q.pause(); setTimeout(() => q.resume(), 30); } if (e.detail.done === 4) q.cancel(); });
  const s = await q.run(items);
  assert.equal(s.saved.length, 4); assert.ok(s.cancelled);
  // choosing the same files again: the 4 saved ones are recognised, the 2 others saved
  for (const x of d.saved) existing['h:' + x.file.content] = { name: x.file.name };
  const s2 = await new ImportQueue(d).run(items);
  assert.deepEqual([s2.skipped.length, s2.saved.length], [4, 2]);
});

test('text queue: stores text, marks documents without text as needing OCR, stops when asked', async () => {
  const stored = [];
  let can = true;
  const docs = { a: 'Khmer text of a document that is long enough', b: '', c: 'Another readable document with words', d: 'x' };
  const tq = new TextQueue({
    pending: async () => Object.keys(docs),
    load: async (id) => { if (id === 'd') throw new Error('gone'); return { doc: { id }, files: [{ role: 'file', id }] }; },
    extract: async (doc) => ({ text: docs[doc.id], source: 'pdf', pages: 1, empty: doc.id === 'c' ? [2] : [] }),
    store: async (id, text, source) => stored.push([id, source, !!text]),
    canRun: () => can,
  });
  const s = await tq.run();
  assert.deepEqual(stored, [['a', 'pdf', true], ['b', 'none', false], ['c', 'pdf', true]]);
  assert.deepEqual([s.withText, s.needsOcr, s.partial, s.failed, s.done], [2, 1, 1, 1, 4]);
  can = false;
  const s2 = await tq.run();
  assert.equal(s2.done, 0);
});
