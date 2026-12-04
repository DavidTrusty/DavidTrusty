// v2.2 organisation rules (pure). Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../public/assets/js/docmeta.js';

const docs = [
  { id: 'a', title: 'Letter A', folder: 'Ministry/2026/Letters', tags: ['budget'], createdAt: 1 },
  { id: 'b', title: 'Letter B', folder: 'Ministry/2026', tags: ['budget', 'meeting'], createdAt: 2, fav: true },
  { id: 'c', title: 'Old', folder: 'Personal', createdAt: 3 },
  { id: 'd', title: 'Plain', createdAt: 4 },
];

test('folders: normalising, tree with counts, all paths, rename/move keeps sub-folders', () => {
  assert.equal(M.normFolder('  Ministry / / 2026 /Letters/x/y '), 'Ministry/2026/Letters/x/y');
  assert.equal(M.normFolder('1/2/3/4/5/6/7/8/9/10'), '1/2/3/4/5/6/7/8', 'v3.4.1: at most 8 levels (was 4)');
  assert.equal(M.normFolder('Old single name'), 'Old single name', 'v2.1 single folder names stay as they are');
  const tree = M.folderTree(docs);
  assert.deepEqual(tree.map((n) => [n.name, n.count]), [['Ministry', 2], ['Personal', 1]]);
  assert.deepEqual(tree[0].children[0].children.map((n) => n.path), ['Ministry/2026/Letters']);
  assert.deepEqual(M.allFolders(docs), ['Ministry', 'Ministry/2026', 'Ministry/2026/Letters', 'Personal']);
  assert.deepEqual(M.renameFolder(docs, 'Ministry/2026', 'Archive/2026'), [{ id: 'a', folder: 'Archive/2026/Letters' }, { id: 'b', folder: 'Archive/2026' }]);
  assert.ok(M.inFolder(docs[0], 'Ministry') && !M.inFolder(docs[2], 'Ministry'));
});

test('tags: trimmed, case-insensitive unique, capped; counts', () => {
  assert.deepEqual(M.normTags([' Budget ', 'budget', '', 'x'.repeat(50)]), ['Budget', 'x'.repeat(40)]);
  assert.equal(M.normTags(Array.from({ length: 40 }, (_, i) => 't' + i)).length, 30);
  assert.deepEqual(M.allTags(docs)[0], { tag: 'budget', count: 2 });
});

test('versions: chain, newest restored is current, list shows one entry with a count', () => {
  const v = [
    { id: 'r', title: 'v1', createdAt: 10 },
    { id: 's', title: 'v2', versionOf: 'r', version: 2, createdAt: 20, currentAt: 20 },
    { id: 't', title: 'v3', versionOf: 'r', version: 3, createdAt: 30, currentAt: 30 },
  ];
  let vis = M.visible(v);
  assert.equal(vis.length, 1); assert.equal(vis[0].id, 't'); assert.equal(vis[0].versions, 3);
  v[0].currentAt = 40;                       // "restore" version 1
  vis = M.visible(v);
  assert.equal(vis[0].id, 'r');
  assert.deepEqual(M.newVersionFields(v, 50), { versionOf: 'r', version: 4, currentAt: 50 });
});

test('recycle bin: hidden from the list, expires after 30 days only', () => {
  const now = Date.UTC(2026, 11, 3);
  const b = { id: 'x', binnedAt: now - 29 * 86400_000 }, old = { id: 'y', binnedAt: now - 31 * 86400_000 };
  assert.deepEqual(M.visible([b, old, { id: 'z' }]).map((d) => d.id), ['z']);
  assert.equal(M.binExpired(b, now), false);
  assert.equal(M.binExpired(old, now), true);
  assert.equal(M.binExpired({ id: 'n' }, now), false);
});

test('filters: folder (deep or not), fav, status, category, classification, tag, text', () => {
  const ds = [
    { id: 1, title: 'លិខិតអញ្ជើញ', folder: 'A/B', status: 'awaiting', category: 'invitation', classification: 'confidential', tags: ['x'], fav: true },
    { id: 2, title: 'Report', folder: 'A', origName: 'scan01.pdf' },
  ];
  const ids = (f) => ds.filter((d) => M.matches(d, f)).map((d) => d.id);
  assert.deepEqual(ids({ folder: 'A' }), [1, 2]);
  assert.deepEqual(ids({ folder: 'A', deep: false }), [2]);
  assert.deepEqual(ids({ fav: true }), [1]);
  assert.deepEqual(ids({ status: 'awaiting' }), [1]);
  assert.deepEqual(ids({ category: 'other' }), [2], 'no category = other');
  assert.deepEqual(ids({ classification: 'normal' }), [2], 'no classification = normal');
  assert.deepEqual(ids({ tag: 'x' }), [1]);
  assert.deepEqual(ids({ q: 'scan01' }), [2], 'original name is searchable');
  assert.deepEqual(ids({ q: 'អញ្ជើញ' }), [1]);
});

test('recent and timeline label which date is used', () => {
  const ds = [
    { id: 'a', openedAt: 5, createdAt: Date.UTC(2026, 5, 1), docDate: '2026-01-15' },
    { id: 'b', lastOpenedAt: 9, createdAt: Date.UTC(2026, 2, 1) },
    { id: 'c', createdAt: 1, binnedAt: 2, openedAt: 99 },
  ];
  assert.deepEqual(M.recent(ds).map((d) => d.id), ['b', 'a']);
  const tl = M.timeline(ds);
  assert.deepEqual(tl.map((e) => [e.id, e.kind]), [['a', 'doc'], ['b', 'added']]);
});

test('classification decides AI processing; a missing label means normal', () => {
  assert.equal(M.aiPermission({}), 'yes');
  assert.equal(M.aiPermission({ classification: 'internal' }), 'yes');
  assert.equal(M.aiPermission({ classification: 'confidential' }), 'ask');
  assert.equal(M.aiPermission({ classification: 'restricted' }), 'never');
});

test('2 000 documents: tree, visible and filters stay fast', () => {
  const many = Array.from({ length: 2000 }, (_, i) => ({ id: 'd' + i, title: 'Doc ' + i, folder: `F${i % 20}/S${i % 7}`, tags: ['t' + (i % 50)], createdAt: i, versionOf: i % 10 === 0 && i ? 'd' + (i - 10) : undefined, version: i % 10 === 0 && i ? 2 : undefined }));
  const t0 = performance.now();
  M.folderTree(many); const v = M.visible(many); many.filter((d) => M.matches(d, { folder: 'F3', q: 'doc' })); M.allTags(many);
  const ms = performance.now() - t0;
  assert.ok(v.length < 2000 && ms < 300, `${Math.round(ms)} ms`);
});
