// v3.4.1 — folder model for the library explorer (pure functions: no storage, no network, no DOM).
//
// Documents keep their folder as a path in their own details (`doc.folder = "Laws/2026"`, v2.2, synced with the
// document), so older versions keep working. Folders themselves are records (so a folder can exist while empty and
// carry a colour, an icon, a favourite/pinned mark and dates):
//   synced:      vault kv 'folders'        {v:1, items:{<id>: {path, color, icon, fav, pin, key, created, modified}}}
//   this device: vault kv 'folders:local'  v3.4.1 only (folders kept on one device). Since v3.4.2 everything syncs:
//                library.loadFolders() moves these records into 'folders' once and empties this record.
// Items are keyed by a random id so two devices editing different folders merge field by field (syncmerge.js).
// A folder that only exists because documents name it (older data, another device) is shown all the same.
import { normFolder, parentOf } from './docmeta.js';

export const COLORS = ['blue', 'indigo', 'teal', 'green', 'amber', 'orange', 'red', 'pink', 'violet', 'slate'];
export const ICONS = ['folder', 'meeting', 'law', 'letter', 'report', 'slides', 'book', 'person', 'news', 'project', 'star', 'lock'];

/** Optional starter folders (created only when the owner asks; never filled automatically). `cats` are the on-device
 *  document types (docintel.js CATEGORIES) that belong there, used for suggestions. */
export const STARTERS = [
  { key: 'meetings', km: 'ឯកសារកិច្ចប្រជុំ', en: 'Meeting documents', icon: 'meeting', color: 'blue', cats: ['invitation', 'minutes'] },
  { key: 'laws', km: 'ច្បាប់ និងបទប្បញ្ញត្តិ', en: 'Laws and regulations', icon: 'law', color: 'indigo', cats: ['law', 'draftLaw', 'subDecree', 'prakas', 'policy'] },
  { key: 'letters', km: 'លិខិតរដ្ឋបាល', en: 'Official letters', icon: 'letter', color: 'teal', cats: ['letter', 'memo', 'correspondence'] },
  { key: 'reports', km: 'របាយការណ៍', en: 'Reports', icon: 'report', color: 'green', cats: ['report'] },
  { key: 'slides', km: 'បទបង្ហាញ', en: 'Presentations', icon: 'slides', color: 'orange', cats: ['presentation'] },
  { key: 'reference', km: 'ឯកសារយោង', en: 'Reference documents', icon: 'book', color: 'slate', cats: [] },
  { key: 'personal', km: 'ឯកសារផ្ទាល់ខ្លួន', en: 'Personal documents', icon: 'person', color: 'pink', cats: ['personal'] },
  { key: 'news', km: 'ព័ត៌មានសំខាន់ៗ', en: 'Saved news', icon: 'news', color: 'red', cats: [] },
  { key: 'projects', km: 'ឯកសារគម្រោង', en: 'Project documents', icon: 'project', color: 'violet', cats: [] },
];
const starterOf = (key) => STARTERS.find((s) => s.key === key) || null;

export const newId = () => 'f' + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Validate stored folder data (from this device or another one). */
export function normData(v) {
  const o = v && typeof v === 'object' && v.items && typeof v.items === 'object' && !Array.isArray(v.items) ? v.items : {};
  const items = {};
  const seen = new Set();
  for (const id of Object.keys(o).slice(0, 5000)) {
    const x = o[id];
    if (!/^f[0-9a-f]{6,32}$/.test(id) || !x || typeof x !== 'object') continue;
    const path = normFolder(x.path);
    if (!path || seen.has(path)) continue;            // two records for one path (merged from two devices): keep the first
    seen.add(path);
    items[id] = {
      path,
      color: COLORS.includes(x.color) ? x.color : '',
      icon: ICONS.includes(x.icon) ? x.icon : '',
      fav: !!x.fav, pin: !!x.pin,
      key: starterOf(x.key) ? x.key : '',
      created: +x.created > 0 ? +x.created : 0,
      modified: +x.modified > 0 ? +x.modified : 0,
    };
  }
  return { v: 1, items };
}

/**
 * The folder tree: Map(path → node). node = {path, name, parent, depth, id, local, meta, direct, total, docs (ids of
 * direct documents), children (paths), created, modified}. Built from the folder records AND every path documents
 * name (with their parents), so nothing a document points to is ever hidden.
 */
export function buildTree(docs, data, localData) {
  const nodes = new Map();
  const add = (path, rec, id, local) => {
    let p = path;
    const chain = [];
    while (p) { chain.unshift(p); p = parentOf(p); }
    for (const q of chain) {
      if (!nodes.has(q)) nodes.set(q, { path: q, name: q.slice(q.lastIndexOf('/') + 1), parent: parentOf(q), depth: q.split('/').length, id: '', local: false, meta: null, direct: 0, total: 0, docs: [], children: [], created: 0, modified: 0 });
    }
    if (rec) { const n = nodes.get(path); if (!n.meta || local) { n.id = id; n.meta = rec; n.local = !!local; n.created = rec.created || 0; n.modified = rec.modified || 0; } }
  };
  for (const [id, rec] of Object.entries((data && data.items) || {})) add(rec.path, rec, id, false);
  for (const [id, rec] of Object.entries((localData && localData.items) || {})) add(rec.path, rec, id, true);
  for (const d of docs) {
    const f = normFolder(d.folder);
    if (!f) continue;
    add(f, null, '', false);
    const n = nodes.get(f);
    n.direct++; n.docs.push(d.id);
    const t = d.updatedAt || d.createdAt || 0;
    for (let p = f; p; p = parentOf(p)) { const a = nodes.get(p); a.total++; if (t > a.modified) a.modified = t; if (!a.meta && d.createdAt) a.created = a.created ? Math.min(a.created, d.createdAt) : d.createdAt; }
  }
  for (const n of nodes.values()) if (n.parent && nodes.has(n.parent)) nodes.get(n.parent).children.push(n.path);
  // a folder inside a device-only folder is device-only too
  for (const n of nodes.values()) for (let p = n.parent; p; p = parentOf(p)) if (nodes.get(p) && nodes.get(p).local) { n.local = true; break; }
  return nodes;
}

const collator = typeof Intl !== 'undefined' ? new Intl.Collator(['km', 'en'], { numeric: true, sensitivity: 'base' }) : null;
const byName = (a, b) => (collator ? collator.compare(a.name, b.name) : a.name.localeCompare(b.name));

/** Child folders of `path` ('' = top level), sorted: 'name' | 'created' (newest first) | 'modified' (newest first). */
export function childrenOf(tree, path, sort = 'name') {
  const list = [...tree.values()].filter((n) => n.parent === (path || ''));
  const cmp = sort === 'created' ? (a, b) => (b.created - a.created) || byName(a, b)
    : sort === 'modified' ? (a, b) => (b.modified - a.modified) || byName(a, b) : byName;
  return list.sort(cmp);
}

/** Breadcrumb for a path: [{name, path}] from the top. */
export function breadcrumb(path) {
  const out = [];
  let acc = '';
  for (const part of normFolder(path).split('/').filter(Boolean)) { acc = acc ? acc + '/' + part : part; out.push({ name: part, path: acc }); }
  return out;
}

/** Folders whose name contains every word of q (Khmer-aware lower-case), best (shallowest, shortest) first. */
export function searchFolders(tree, q, max = 30) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return [...tree.values()].filter((n) => { const h = n.name.toLowerCase(); return words.every((w) => h.includes(w)); })
    .sort((a, b) => a.depth - b.depth || a.name.length - b.name.length || byName(a, b)).slice(0, max);
}

/** Pinned and favourite folders (pinned first). */
export const pinned = (tree) => [...tree.values()].filter((n) => n.meta && n.meta.pin).sort(byName);
export const favourites = (tree) => [...tree.values()].filter((n) => n.meta && n.meta.fav && !n.meta.pin).sort(byName);

/** Recently opened folders from a device-local {path: time} map, newest first, only folders that still exist. */
export function recentFolders(tree, opened, max = 6) {
  return Object.entries(opened || {}).filter(([p]) => tree.has(p)).sort((a, b) => b[1] - a[1]).slice(0, max).map(([p]) => tree.get(p));
}

/** A name a user typed for a new folder: one level, no "/" (that would silently create several). */
export function cleanName(name) { return String(name || '').replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
export const join = (parent, name) => normFolder(parent ? parent + '/' + name : name);
export const isInside = (path, ancestor) => !!ancestor && (path === ancestor || path.startsWith(ancestor + '/'));

/**
 * Move or rename folder `from` to the new path `to` (with everything inside). Returns
 * {ok, error?, docs: [{id, folder}], items: {synced, local}} — the new folder value of each affected document and the
 * updated folder records. Moving a folder into itself or below itself is refused; a name already used at the
 * destination is refused (no silent merge).
 */
export function movePlan(tree, docs, data, localData, from, to, now = Date.now()) {
  from = normFolder(from); to = normFolder(to);
  if (!from || !to) return { ok: false, error: 'empty' };
  if (from === to) return { ok: false, error: 'same' };
  if (isInside(to, from)) return { ok: false, error: 'inside' };
  if (tree.has(to)) return { ok: false, error: 'exists' };
  if (to.split('/').length + maxDepthBelow(tree, from) > 8) return { ok: false, error: 'deep' };
  const re = (p) => (isInside(p, from) ? normFolder(to + p.slice(from.length)) : p);
  const moved = docs.filter((d) => isInside(normFolder(d.folder), from)).map((d) => ({ id: d.id, folder: re(normFolder(d.folder)) }));
  const remap = (dd) => { const items = {}; for (const [id, r] of Object.entries((dd && dd.items) || {})) items[id] = isInside(r.path, from) ? { ...r, path: re(r.path), modified: now } : r; return { v: 1, items }; };
  return { ok: true, docs: moved, items: { synced: remap(data), local: remap(localData) } };
}
function maxDepthBelow(tree, path) {
  let m = 0;
  const base = path.split('/').length;
  for (const n of tree.values()) if (isInside(n.path, path)) m = Math.max(m, n.depth - base);
  return m;
}

/** Delete folder `path`: the documents inside (any level) go to the recycle bin, the folder records are removed. */
export function deletePlan(docs, data, localData, path) {
  path = normFolder(path);
  const bin = docs.filter((d) => isInside(normFolder(d.folder), path)).map((d) => d.id);
  const drop = (dd) => { const items = {}; for (const [id, r] of Object.entries((dd && dd.items) || {})) if (!isInside(r.path, path)) items[id] = r; return { v: 1, items }; };
  return { bin, items: { synced: drop(data), local: drop(localData) } };
}

/** Records for the starter folders that do not exist yet (by key or by name), nothing else. */
export function starterRecords(tree, data, lang = 'km', now = Date.now()) {
  const have = new Set(Object.values((data && data.items) || {}).map((r) => r.key).filter(Boolean));
  const out = {};
  for (const s of STARTERS) {
    const name = lang === 'en' ? s.en : s.km;
    if (have.has(s.key) || tree.has(name) || tree.has(s.km) || tree.has(s.en)) continue;
    out[newId()] = { path: name, color: s.color, icon: s.icon, fav: false, pin: false, key: s.key, created: now, modified: now };
  }
  return out;
}

/** Which starter a folder is (its key, or its name matching a starter in either language). */
export function kindOf(node) {
  if (!node) return '';
  if (node.meta && node.meta.key) return node.meta.key;
  const nm = node.name.toLowerCase();
  const s = STARTERS.find((x) => x.km === node.name || x.en.toLowerCase() === nm);
  return s ? s.key : '';
}

/**
 * Folder suggestion for a document of on-device type `category` (docintel.categorize): existing folders first (a folder
 * of that kind, then folders where similar documents are filed: `similar` = [{folder, score}]), else a starter folder to
 * create. Returns [{path, reason: 'kind'|'similar'|'new', key?}] best first, at most 3, never `current`.
 */
export function suggest(tree, category, similar = [], current = '') {
  const out = [];
  const push = (x) => { if (x.reason === 'new' ? !out.some((o) => o.reason === 'new') : (x.path && x.path !== current && !out.some((o) => o.path === x.path))) out.push(x); };
  const starter = STARTERS.find((s) => s.cats.includes(category));
  let hasKind = false;
  if (starter) {
    const nodes = [...tree.values()].filter((n) => kindOf(n) === starter.key).sort((a, b) => a.depth - b.depth);
    hasKind = nodes.length > 0;
    for (const n of nodes.slice(0, 1)) push({ path: n.path, reason: 'kind', key: starter.key });
  }
  for (const s of similar) if (tree.has(s.folder)) push({ path: s.folder, reason: 'similar' });
  if (starter && !hasKind) push({ path: '', reason: 'new', key: starter.key, name: { km: starter.km, en: starter.en } });
  return out.filter((x) => x.path || x.reason === 'new').slice(0, 3);
}

/**
 * Documents that look misplaced: filed in a starter-kind folder (or below it) while their on-device type clearly belongs
 * to another starter kind. catOf(doc) → category. Returns [{id, folder, category, expected: key}].
 */
export function misplaced(tree, docs, catOf) {
  const out = [];
  for (const d of docs) {
    const f = normFolder(d.folder);
    if (!f) continue;
    let kind = '';
    for (let p = f; p && !kind; p = parentOf(p)) kind = kindOf(tree.get(p));
    if (!kind) continue;
    const c = catOf(d);
    if (!c || c === 'other') continue;
    const want = STARTERS.find((s) => s.cats.includes(c));
    if (want && want.key !== kind && starterOf(kind).cats.length) out.push({ id: d.id, folder: f, category: c, expected: want.key });
  }
  return out;
}
