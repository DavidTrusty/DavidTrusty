// v2.2 — document organisation rules (pure functions, no storage, no network): nested folders, version chains,
// recycle bin, filters, statuses, classifications and what each classification allows.
// All values live in the document's details (synced encrypted by v2.1); documents without them behave as before.

export const STATUSES = ['draft', 'review', 'awaiting', 'approved', 'final', 'archived'];
export const CLASSES = ['normal', 'internal', 'confidential', 'restricted'];
export const BIN_DAYS = 30;
const MAX_LEVELS = 8, MAX_SEG = 60, MAX_TAGS = 30, MAX_TAG = 40;

// ------------------------------------------------------------------ folders ("A/B/C")
/** Clean a folder path typed by the user: trimmed parts, no empty parts, ≤ 8 levels (v3.4.1; was 4), ≤ 60 characters each. */
export function normFolder(path) {
  return String(path || '').split('/').map((s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_SEG)).filter(Boolean).slice(0, MAX_LEVELS).join('/');
}
export const parentOf = (path) => { const i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i); };
export const inFolder = (doc, path) => !path || doc.folder === path || String(doc.folder || '').startsWith(path + '/');

/** Folder tree with counts (documents in the folder and below): [{name, path, count, children}] sorted by name. */
export function folderTree(docs) {
  const root = { children: new Map() };
  for (const d of docs) {
    const f = normFolder(d.folder);
    if (!f) continue;
    let node = root, path = '';
    for (const part of f.split('/')) {
      path = path ? path + '/' + part : part;
      if (!node.children.has(part)) node.children.set(part, { name: part, path, count: 0, children: new Map() });
      node = node.children.get(part);
      node.count++;
    }
  }
  const out = (m) => [...m.values()].sort((a, b) => a.name.localeCompare(b.name)).map((n) => ({ name: n.name, path: n.path, count: n.count, children: out(n.children) }));
  return out(root.children);
}

/** Every folder path (with parents), sorted — for "move to" suggestions. */
export function allFolders(docs) {
  const s = new Set();
  for (const d of docs) { let f = normFolder(d.folder); while (f) { s.add(f); f = parentOf(f); } }
  return [...s].sort((a, b) => a.localeCompare(b));
}

/** Rename or move a folder: the new folder value of each affected document ({id, folder}[]). */
export function renameFolder(docs, from, to) {
  from = normFolder(from); to = normFolder(to);
  if (!from) return [];
  return docs.filter((d) => inFolder(d, from)).map((d) => ({ id: d.id, folder: normFolder(to + String(d.folder).slice(from.length)) }));
}

// ------------------------------------------------------------------ tags
export function normTags(list) {
  const out = [];
  for (const t of list || []) {
    const v = String(t || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TAG);
    if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out.slice(0, MAX_TAGS);
}
export function allTags(docs) {
  const n = new Map();
  for (const d of docs) for (const t of d.tags || []) n.set(t, (n.get(t) || 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag, count]) => ({ tag, count }));
}

// ------------------------------------------------------------------ versions
/** The chain a document belongs to (id of its first version). */
export const chainOf = (d) => d.versionOf || d.id;
const curTime = (d) => d.currentAt || d.createdAt || 0;

/**
 * Version chains: Map(chainId → versions sorted by version number). The current version of a chain is the one made
 * current most recently (`currentAt`, default: when it was added) — a merge-friendly rule for synced devices.
 */
export function chains(docs) {
  const m = new Map();
  for (const d of docs) { const k = chainOf(d); if (!m.has(k)) m.set(k, []); m.get(k).push(d); }
  for (const list of m.values()) list.sort((a, b) => (a.version || 1) - (b.version || 1));
  return m;
}
export function currentOf(list) { return list.reduce((best, d) => (curTime(d) > curTime(best) ? d : best), list[0]); }

/** Details for a new version of `head`'s chain. */
export function newVersionFields(chainDocs, now = Date.now()) {
  const root = chainDocs.find((d) => !d.versionOf) || chainDocs[0];
  const top = Math.max(...chainDocs.map((d) => d.version || 1));
  return { versionOf: root.id, version: top + 1, currentAt: now };
}

// ------------------------------------------------------------------ recycle bin
export const inBin = (d) => !!d.binnedAt;
export const binExpired = (d, now = Date.now(), days = BIN_DAYS) => !!d.binnedAt && now - d.binnedAt > days * 86400_000;

/**
 * What the library list shows: not in the bin, and only the current version of each chain. Returns documents with
 * `versions` (count) added for chains with more than one.
 */
export function visible(docs) {
  const live = docs.filter((d) => !inBin(d));
  const out = [];
  for (const list of chains(live).values()) {
    const cur = currentOf(list);
    out.push(list.length > 1 ? { ...cur, versions: list.length } : cur);
  }
  return out;
}

// ------------------------------------------------------------------ filters
/**
 * f: {folder, fav, status, category, classification, tag, q, deep}. q matches title, name, original name, tags and
 * folder (Khmer-aware lower-case only; the full-text search is separate).
 */
export function matches(d, f = {}) {
  if (f.fav && !d.fav) return false;
  if (f.folder && !(f.deep === false ? d.folder === f.folder : inFolder(d, f.folder))) return false;
  if (f.status && (d.status || '') !== f.status) return false;
  if (f.category && (d.category || 'other') !== f.category) return false;
  if (f.classification && (d.classification || 'normal') !== f.classification) return false;
  if (f.tag && !(d.tags || []).includes(f.tag)) return false;
  if (f.q) {
    const hay = [d.title, d.name, d.origName, d.folder, ...(d.tags || [])].filter(Boolean).join(' ').toLowerCase();
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false;
  }
  return true;
}

/** Recently opened (device-local openedAt, or the synced lastOpenedAt), newest first. */
export function recent(docs, n = 30) {
  const t = (d) => Math.max(d.openedAt || 0, d.lastOpenedAt || 0);
  return docs.filter((d) => !inBin(d) && t(d) > 0).sort((a, b) => t(b) - t(a)).slice(0, n);
}

/**
 * Timeline entries for a set of documents: ordered by the document's own date when known, else the date added;
 * each entry says which date it is so the screen can label it ('doc' | 'added').
 */
export function timeline(docs) {
  return docs.filter((d) => !inBin(d)).map((d) => {
    const own = /^\d{4}-\d{2}-\d{2}$/.test(d.docDate || '') ? Date.parse(d.docDate + 'T00:00:00Z') : null;
    return { id: d.id, at: own ?? (d.createdAt || 0), kind: own != null ? 'doc' : 'added', added: d.createdAt || 0, revised: d.version > 1 ? (d.currentAt || d.createdAt) : null };
  }).sort((a, b) => a.at - b.at);
}

// ------------------------------------------------------------------ classification → permissions
/**
 * May this document's pages or text be sent to the AI?  'yes' | 'ask' (confirm each time, naming the document) |
 * 'never'. A label is not security on its own: it only changes what the app offers to do.
 */
export function aiPermission(d) {
  const c = (d && d.classification) || 'normal';
  return c === 'restricted' ? 'never' : c === 'confidential' ? 'ask' : 'yes';
}
