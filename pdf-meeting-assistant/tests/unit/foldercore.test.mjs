// v3.4.1 — folder model for the library explorer (public/assets/js/foldercore.js). Synthetic documents only.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../public/assets/js/foldercore.js';

const doc = (id, folder, o = {}) => ({ id, folder, createdAt: 1000, updatedAt: 1000, ...o });
const rec = (path, o = {}) => ({ path, color: '', icon: '', fav: false, pin: false, key: '', created: 500, modified: 500, ...o });

test('normData keeps valid records, drops junk and duplicate paths', () => {
  const v = F.normData({ items: { f0123456789: rec(' Laws / 2026 ', { color: 'red', icon: 'law', key: 'laws' }), fbadbad1: rec('Laws/2026'), x1: rec('X'), f99999999: rec(''), faaaaaaaa: { path: 'Y', color: 'neon', icon: 'skull', key: 'nope' } } });
  assert.deepEqual(Object.keys(v.items).sort(), ['f0123456789', 'faaaaaaaa']);
  assert.equal(v.items.f0123456789.path, 'Laws/2026');
  assert.deepEqual([v.items.faaaaaaaa.color, v.items.faaaaaaaa.icon, v.items.faaaaaaaa.key], ['', '', '']);
  assert.deepEqual(F.normData(null), { v: 1, items: {} });
  assert.match(F.newId(), /^f[0-9a-f]{16}$/);
});

test('tree: empty folders from records, folders named only by documents, counts direct and total', () => {
  const data = { items: { f00000001: rec('Laws', { pin: true }), f00000002: rec('Empty') } };
  const docs = [doc('a', 'Laws/2026'), doc('b', 'Laws/2026', { updatedAt: 9000 }), doc('c', 'Laws'), doc('d', 'Old/Imported/x'), doc('e', '')];
  const t = F.buildTree(docs, data, null);
  assert.deepEqual([...t.keys()].sort(), ['Empty', 'Laws', 'Laws/2026', 'Old', 'Old/Imported', 'Old/Imported/x']);
  assert.equal(t.get('Laws').direct, 1); assert.equal(t.get('Laws').total, 3);
  assert.equal(t.get('Laws/2026').direct, 2);
  assert.equal(t.get('Empty').total, 0);
  assert.equal(t.get('Laws').modified, 9000, 'modified = newest change inside');
  assert.deepEqual(t.get('Laws').children, ['Laws/2026']);
  assert.equal(t.get('Old/Imported').depth, 2);
  assert.deepEqual(F.pinned(t).map((n) => n.path), ['Laws']);
});

test('device-only folders: flagged local, and everything inside them too', () => {
  const t = F.buildTree([doc('a', 'Private/Sub')], { items: {} }, { items: { f00000009: rec('Private') } });
  assert.equal(t.get('Private').local, true);
  assert.equal(t.get('Private/Sub').local, true);
});

test('children sorted by name (Khmer and numbers), created or modified; breadcrumb; search', () => {
  const data = { items: { f00000001: rec('ខ', { created: 3 }), f00000002: rec('ក', { created: 1 }), f00000003: rec('Folder 10', { created: 2 }), f00000004: rec('Folder 9', { created: 4, modified: 999 }) } };
  const t = F.buildTree([], data, null);
  assert.deepEqual(F.childrenOf(t, '').map((n) => n.name), ['ក', 'ខ', 'Folder 9', 'Folder 10'], 'Khmer-first collation, numbers in numeric order');
  assert.deepEqual(F.childrenOf(t, '', 'created').map((n) => n.name), ['Folder 9', 'ខ', 'Folder 10', 'ក']);
  assert.equal(F.childrenOf(t, '', 'modified')[0].name, 'Folder 9');
  assert.deepEqual(F.breadcrumb('A/B/C'), [{ name: 'A', path: 'A' }, { name: 'B', path: 'A/B' }, { name: 'C', path: 'A/B/C' }]);
  const t2 = F.buildTree([doc('x', 'Ministry/Letters 2026'), doc('y', 'Letters')], { items: {} }, null);
  assert.deepEqual(F.searchFolders(t2, 'letters').map((n) => n.path), ['Letters', 'Ministry/Letters 2026']);
  assert.deepEqual(F.searchFolders(t2, ''), []);
});

test('names, join, recent folders', () => {
  assert.equal(F.cleanName('  a/b\\c  '), 'a b c');
  assert.equal(F.join('Laws', 'New'), 'Laws/New');
  assert.equal(F.join('', 'Top'), 'Top');
  const t = F.buildTree([doc('a', 'A'), doc('b', 'B')], { items: {} }, null);
  assert.deepEqual(F.recentFolders(t, { A: 5, B: 9, Gone: 99 }).map((n) => n.path), ['B', 'A']);
});

test('move/rename: documents and records below follow; into itself, existing name and too deep refused', () => {
  const data = { items: { f00000001: rec('Meetings'), f00000002: rec('Meetings/2026', { color: 'red' }), f00000003: rec('Archive') } };
  const docs = [doc('a', 'Meetings/2026'), doc('b', 'Meetings'), doc('c', 'Other')];
  const t = F.buildTree(docs, data, null);
  const p = F.movePlan(t, docs, data, null, 'Meetings', 'Archive/Meetings', 77);
  assert.equal(p.ok, true);
  assert.deepEqual(p.docs, [{ id: 'a', folder: 'Archive/Meetings/2026' }, { id: 'b', folder: 'Archive/Meetings' }]);
  assert.equal(p.items.synced.items.f00000002.path, 'Archive/Meetings/2026');
  assert.equal(p.items.synced.items.f00000002.color, 'red');
  assert.equal(p.items.synced.items.f00000002.modified, 77);
  assert.equal(p.items.synced.items.f00000003.path, 'Archive');
  assert.equal(F.movePlan(t, docs, data, null, 'Meetings', 'Meetings/2026/x').error, 'inside');
  assert.equal(F.movePlan(t, docs, data, null, 'Meetings', 'Archive').error, 'exists');
  assert.equal(F.movePlan(t, docs, data, null, 'Meetings', 'Meetings').error, 'same');
  assert.equal(F.movePlan(t, docs, data, null, 'Meetings', '1/2/3/4/5/6/7/8').error, 'deep');
  const r = F.movePlan(t, docs, data, null, 'Meetings', 'Board meetings');
  assert.deepEqual(r.docs.map((x) => x.folder), ['Board meetings/2026', 'Board meetings']);
});

test('delete: documents inside go to the bin, records inside removed, the rest untouched', () => {
  const data = { items: { f00000001: rec('A'), f00000002: rec('A/B'), f00000003: rec('AB') } };
  const p = F.deletePlan([doc('1', 'A'), doc('2', 'A/B/C'), doc('3', 'AB'), doc('4', '')], data, { items: { f00000004: rec('A/Local') } }, 'A');
  assert.deepEqual(p.bin, ['1', '2']);
  assert.deepEqual(Object.keys(p.items.synced.items), ['f00000003'], '"AB" is not inside "A"');
  assert.deepEqual(p.items.local.items, {});
});

test('starter folders: only the missing ones, in the chosen language, never with documents', () => {
  const t = F.buildTree([doc('a', 'របាយការណ៍')], { items: { f00000001: rec('My laws', { key: 'laws' }) } }, null);
  const recs = Object.values(F.starterRecords(t, { items: { f00000001: rec('My laws', { key: 'laws' }) } }, 'km', 5));
  assert.equal(recs.length, F.STARTERS.length - 2, 'laws (by key) and reports (by name) already exist');
  assert.ok(recs.every((r) => r.created === 5 && r.key && r.icon && r.color));
  assert.ok(recs.some((r) => r.path === 'ឯកសារកិច្ចប្រជុំ'));
  const en = Object.values(F.starterRecords(F.buildTree([], { items: {} }, null), { items: {} }, 'en'));
  assert.ok(en.some((r) => r.path === 'Meeting documents'));
});

test('suggestions: a folder of that kind first, then folders of similar documents, else a starter to create', () => {
  const data = { items: { f00000001: rec('Board/Invitations', { key: 'meetings' }) } };
  const t = F.buildTree([doc('x', 'Projects/Grid')], data, null);
  const s = F.suggest(t, 'invitation', [{ folder: 'Projects/Grid', score: 3 }, { folder: 'Gone', score: 1 }]);
  assert.deepEqual(s.map((x) => [x.path, x.reason]), [['Board/Invitations', 'kind'], ['Projects/Grid', 'similar']]);
  const n = F.suggest(F.buildTree([], { items: {} }, null), 'subDecree');
  assert.deepEqual([n[0].reason, n[0].key, n[0].name.km], ['new', 'laws', 'ច្បាប់ និងបទប្បញ្ញត្តិ']);
  assert.deepEqual(F.suggest(t, 'invitation', [], 'Board/Invitations').map((x) => x.reason), [], 'never the current folder; no starter offered when one of that kind exists');
  assert.deepEqual(F.suggest(t, 'other'), []);
  assert.equal(F.kindOf(t.get('Board/Invitations')), 'meetings');
  assert.equal(F.kindOf(F.buildTree([doc('a', 'Reports')], { items: {} }, null).get('Reports')), 'reports', 'English starter name recognised');
});

test('misplaced: a law filed under Reports is flagged; unknown types and plain folders are not', () => {
  const t = F.buildTree([], { items: { f00000001: rec('របាយការណ៍', { key: 'reports' }), f00000002: rec('Misc') } }, null);
  const docs = [doc('a', 'របាយការណ៍/2026'), doc('b', 'របាយការណ៍'), doc('c', 'Misc'), doc('d', 'របាយការណ៍')];
  const cat = { a: 'law', b: 'report', c: 'law', d: 'other' };
  assert.deepEqual(F.misplaced(t, docs, (d) => cat[d.id]), [{ id: 'a', folder: 'របាយការណ៍/2026', category: 'law', expected: 'laws' }]);
});
