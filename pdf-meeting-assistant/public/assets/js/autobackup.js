// v3.2 automatic encrypted backups and retention — every option is OFF by default and chosen by the user.
//
// What a browser can and cannot do (stated in the app as well, never over-promised):
//  - Chrome / Edge on a computer can write into a folder the user chose once (File System Access API). There the
//    backup is truly automatic: when it is due and the app is open and unlocked, an encrypted backup is made, every
//    record is decrypted and checked, the file is written, and only the newest N automatic backups are kept.
//  - Android Chrome, iPad and iPhone (Safari) have no such folder access, and no web app can save a file on its own
//    or while closed. There the app shows a small "backup due" bar on the home screen with one button; nothing pops up
//    over a document that is being read.
//  - Bin retention removes an item from the recycle bin only when (a) the user chose a number of days, (b) it has been
//    in the bin longer than that, and (c) a checked backup made AFTER it went to the bin exists — so an automatic
//    removal never deletes the only copy.
// Backups are the same encrypted .masbackup files as the manual ones (vault.exportBackup): the password is needed to
// restore them; nothing readable is written.

const DAY = 86400000;
export const PERIODS = { off: 0, daily: DAY, weekly: 7 * DAY };
export const KEEP_CHOICES = [3, 7, 14];
export const BIN_CHOICES = [0, 30, 90];
export const NAME_RE = /^chandydocument-auto-(\d{8})-(\d{6})\.masbackup$/;

/** Due when the period has passed since the last backup (manual or automatic); up to an hour early is fine. */
export function isDue(now, last, period) {
  if (!period) return false;
  return !last || now - last >= period - 3600000;
}

export function autoName(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `chandydocument-auto-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.masbackup`;
}

/** Names of automatic backups to delete so that only the newest `keep` remain. Other files are never touched. */
export function toPrune(names, keep) {
  const mine = names.filter((n) => NAME_RE.test(n)).sort();          // the name sorts by date and time
  return keep > 0 && mine.length > keep ? mine.slice(0, mine.length - keep) : [];
}

/**
 * Bin retention decision. Returns { purge: ids, waiting: count } — `waiting` are expired items kept because no
 * checked backup newer than their move to the bin exists yet.
 */
export function binDecision(docs, now, days, backupAt) {
  const out = { purge: [], waiting: 0 };
  if (!days) return out;
  for (const d of docs) {
    if (!d.binnedAt || now - d.binnedAt <= days * DAY) continue;
    if (backupAt && backupAt > d.binnedAt) out.purge.push(d.id);
    else out.waiting++;
  }
  return out;
}

// ------------------------------------------------------------------ folder handle (Chromium only)
// A FileSystemDirectoryHandle cannot be stored as JSON; it is kept in a small IndexedDB store of its own. It holds no
// document data — only the browser's permission token for the chosen folder.
const HDB = 'mas-handles';
function idb(mode, fn) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(HDB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore('h');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('h', mode);
      const r = fn(tx.objectStore('h'));
      tx.oncomplete = () => { db.close(); resolve(r && r.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}
export const handles = {
  get: (k) => idb('readonly', (s) => s.get(k)).catch(() => null),
  set: (k, v) => idb('readwrite', (s) => s.put(v, k)),
  del: (k) => idb('readwrite', (s) => s.delete(k)).catch(() => {}),
};
export const folderSupported = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
