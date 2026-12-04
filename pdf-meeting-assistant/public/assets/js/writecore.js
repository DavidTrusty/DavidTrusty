// v2.6 official document writing — pure rules (no screen, no storage, no network):
//  drafts and templates, checking AI wording suggestions against the text they refer to, applying only the accepted
//  ones, tracked changes between two versions, and a small Word (.docx) writer.
// The .docx writer produces plain paragraphs with a font, size, spacing, margins and alignment. It is NOT a full
// Word implementation: tables, images, headers/footers and numbering of an original Word file are not reproduced.
export const D_STATUS = ['draft', 'review', 'approved', 'final'];
export const KINDS = ['letter', 'memo', 'report', 'minutes', 'proposal', 'briefing', 'presentation', 'other'];
export const LANGS = ['km', 'en', 'fr', 'zh'];
export const S_KINDS = ['spelling', 'grammar', 'punctuation', 'formal'];
export const TEXT_MAX = 60000;
const VERSIONS_MAX = 12;

export const newId = (p) => p + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
const str = (v, max) => (typeof v === 'string' ? v : '').slice(0, max);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const numIn = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export const FMT_DEFAULT = { font: 'Khmer OS Siemreap', size: 12, line: 1.5, margin: 2.5, align: 'both', centerTop: 0, indent: true };
export function normFmt(f) {
  f = f && typeof f === 'object' ? f : {};
  return {
    font: str(f.font, 80).replace(/[<>&"']/g, '').trim() || FMT_DEFAULT.font,
    size: numIn(f.size, 8, 28, FMT_DEFAULT.size),
    line: numIn(f.line, 1, 3, FMT_DEFAULT.line),
    margin: numIn(f.margin, 1, 5, FMT_DEFAULT.margin),
    align: pick(f.align, ['both', 'left', 'center'], 'both'),
    centerTop: Math.round(numIn(f.centerTop, 0, 12, 0)),
    indent: f.indent !== false,
    // v3.1 header / footer text, page number position, and a small logo at the top of every page (PNG or JPEG, ≤ 200 KB)
    header: str(f.header, 300).replace(/\s+/g, ' ').trim(),
    footer: str(f.footer, 300).replace(/\s+/g, ' ').trim(),
    pageNum: pick(f.pageNum, ['none', 'center', 'right'], 'none'),
    logo: f.logo && typeof f.logo === 'object' && ['png', 'jpeg'].includes(f.logo.type) && typeof f.logo.b64 === 'string' && f.logo.b64.length <= 280000 && /^[A-Za-z0-9+/=]+$/.test(f.logo.b64)
      && f.logo.w > 0 && f.logo.h > 0 ? { type: f.logo.type, b64: f.logo.b64, w: Math.round(f.logo.w), h: Math.round(f.logo.h) } : null,
  };
}
/** v3.1: width and height of a PNG or JPEG (from its header), or null. */
export function imageSize(u8) {
  if (u8.length > 24 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) {
    const v = new DataView(u8.buffer, u8.byteOffset); return { type: 'png', w: v.getUint32(16), h: v.getUint32(20) };
  }
  if (u8[0] === 0xFF && u8[1] === 0xD8) {
    let i = 2;
    while (i + 9 < u8.length) {
      if (u8[i] !== 0xFF) { i++; continue; }
      const m = u8[i + 1], len = (u8[i + 2] << 8) | u8[i + 3];
      if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) return { type: 'jpeg', h: (u8[i + 5] << 8) | u8[i + 6], w: (u8[i + 7] << 8) | u8[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}
export function normTemplate(x, now = Date.now()) {
  x = x && typeof x === 'object' ? x : {};
  return {
    id: str(x.id, 60) || newId('tp'), name: str(x.name, 200).trim() || '?', kind: pick(x.kind, KINDS, 'letter'),
    text: str(x.text, TEXT_MAX), fmt: normFmt(x.fmt),
    source: x.source && typeof x.source === 'object' && x.source.doc ? { doc: str(x.source.doc, 80), name: str(x.source.name, 200) } : null,
    createdAt: typeof x.createdAt === 'number' ? x.createdAt : now, updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : now,
  };
}
export function normDraft(x, now = Date.now()) {
  x = x && typeof x === 'object' ? x : {};
  const tr = x.tr && typeof x.tr === 'object' && typeof x.tr.text === 'string' ? {
    lang: pick(x.tr.lang, LANGS, 'en'), text: str(x.tr.text, TEXT_MAX), at: typeof x.tr.at === 'number' ? x.tr.at : now,
    uncertain: (Array.isArray(x.tr.uncertain) ? x.tr.uncertain : []).slice(0, 30).map((u) => ({ term: str(u && u.term, 200), note: str(u && u.note, 300) })).filter((u) => u.term),
  } : null;
  return {
    id: str(x.id, 60) || newId('d'), title: str(x.title, 300).trim(), text: str(x.text, TEXT_MAX),
    kind: pick(x.kind, KINDS, 'letter'), status: pick(x.status, D_STATUS, 'draft'), template: str(x.template, 60), fmt: normFmt(x.fmt),
    source: x.source && typeof x.source === 'object' && x.source.doc ? { doc: str(x.source.doc, 80), name: str(x.source.name, 200) } : null,
    // base: the wording this draft started from (a document's text, a template, or the AI's first draft) — tracked changes are shown against it
    base: typeof x.base === 'string' ? str(x.base, TEXT_MAX) : null,
    ai: !!x.ai,           // contains wording written by the AI that is still to be checked by the author
    versions: (Array.isArray(x.versions) ? x.versions : []).filter((v) => v && typeof v.text === 'string').slice(-VERSIONS_MAX).map((v) => ({ at: typeof v.at === 'number' ? v.at : now, why: str(v.why, 40), text: str(v.text, TEXT_MAX) })),
    // v3.1: minutes keep the meeting record they were drafted from (typed notes or a pasted transcript), so it can be searched
    record: typeof x.record === 'string' ? str(x.record, 14000) : '',
    tr, createdAt: typeof x.createdAt === 'number' ? x.createdAt : now, updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : now,
  };
}
/** v3.1 search across drafts, minutes and their meeting records. Spaces are ignored (Khmer has none between words). */
export const normQ = (s) => String(s || '').toLowerCase().replace(/[\s\u200b\u200c\u200d]+/g, '');
export function snippet(text, q, n = 90) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const i = t.toLowerCase().indexOf(String(q || '').toLowerCase().trim());
  if (i < 0) return t.slice(0, n) + (t.length > n ? '…' : '');
  const a = Math.max(0, i - 30);
  return (a ? '…' : '') + t.slice(a, a + n) + (a + n < t.length ? '…' : '');
}
export function searchDrafts(drafts, q) {
  const k = normQ(q);
  if (k.length < 2) return [];
  const out = [];
  for (const d of drafts || []) {
    const where = normQ(d.title).includes(k) ? 'title' : normQ(d.text).includes(k) ? 'text' : normQ(d.record).includes(k) ? 'record' : '';
    if (where) out.push({ id: d.id, title: d.title, kind: d.kind, where, snippet: snippet(where === 'record' ? d.record : d.text, q), at: d.updatedAt });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 30);
}
export function normWrite(v) {
  v = v && typeof v === 'object' ? v : {};
  return { v: 1, drafts: (Array.isArray(v.drafts) ? v.drafts : []).map((d) => normDraft(d)), templates: (Array.isArray(v.templates) ? v.templates : []).map((x) => normTemplate(x)), register: normRegister(v.register) };
}

// ------------------------------------------------------------------ v3.1 names and titles register
// The owner's own list of official names with the title each should carry and known wrong spellings. Checked on the
// device only (no AI, nothing sent). It flags; it never changes text without the author tapping "Use".
export const REG_MAX = 500;
const regStr = (x, n) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim().slice(0, n);
export function normRegister(list) {
  const out = [], seen = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e !== 'object') continue;
    const name = regStr(e.name, 120); if (name.length < 2 || seen.has(name)) continue;
    seen.add(name);
    const variants = [...new Set((Array.isArray(e.variants) ? e.variants : []).map((v) => regStr(v, 120)).filter((v) => v.length >= 2 && v !== name))].slice(0, 10);
    out.push({ name, title: regStr(e.title, 120), variants });
    if (out.length >= REG_MAX) break;
  }
  return out;
}
/** One entry per line: «title | name | wrong spelling; wrong spelling». The title and wrong spellings may be left out.
 *  Returns {entries, bad: [line numbers]}. Lines starting with # are comments. */
export function parseRegister(text) {
  const entries = [], bad = [];
  String(text || '').split(/\r?\n/).forEach((line, i) => {
    const l = line.trim(); if (!l || l.startsWith('#')) return;
    const parts = l.split('|').map((x) => x.trim());
    let title = '', name = '', vars = '';
    if (parts.length === 1) name = parts[0];
    else if (parts.length === 2) [title, name] = parts;
    else [title, name, vars] = parts;
    if (regStr(name, 120).length < 2 || parts.length > 3) { bad.push(i + 1); return; }
    entries.push({ title, name, variants: vars ? vars.split(/[;；]/) : [] });
  });
  return { entries: normRegister(entries), bad };
}
export function registerText(list) { return normRegister(list).map((e) => [e.title, e.name, e.variants.join('; ')].join(' | ').replace(/( \| )+$/, '')).join('\n'); }

function allIndexes(text, word) { const r = []; if (!word) return r; let i = text.indexOf(word); while (i >= 0) { r.push(i); i = text.indexOf(word, i + word.length); } return r; }
/** Edit distance with an early stop once it exceeds max (returns max + 1). */
function dist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < low) low = cur[j]; }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}
/** Issues: {kind: 'variant' | 'near' | 'title', at, found, expect, name}. 'variant' = a listed wrong spelling;
 *  'near' = one or two characters away from a listed name (names of 6+ characters only, to avoid noise);
 *  'title' = the name is preceded by another listed title instead of its own. Sorted by position, no overlaps. */
export function checkRegister(text, list) {
  text = String(text || ''); const reg = normRegister(list), issues = [];
  if (!text || !reg.length) return issues;
  const exact = [];                                                // spans of correctly written names
  for (const e of reg) for (const i of allIndexes(text, e.name)) exact.push([i, i + e.name.length, e]);
  const covered = (a, b) => exact.some(([x, y]) => a < y && b > x) || issues.some((s) => a < s.at + s.found.length && b > s.at);
  for (const e of reg) for (const v of e.variants) for (const i of allIndexes(text, v)) if (!covered(i, i + v.length)) issues.push({ kind: 'variant', at: i, found: v, expect: e.name, name: e.name });
  for (const e of reg) {
    const n = e.name; if (n.length < 6) continue;
    const max = n.length >= 12 ? 2 : 1;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== n[0] && text[i + 1] !== n[1]) continue;
      let best = null;
      for (let L = n.length - max; L <= n.length + max; L++) {
        if (L < 2 || i + L > text.length) continue;
        const w = text.slice(i, i + L); if (w === n) { best = null; break; }
        const d = dist(w, n, max); if (d <= max && (!best || d < best.d)) best = { d, w };
      }
      if (best && !covered(i, i + best.w.length)) { issues.push({ kind: 'near', at: i, found: best.w, expect: n, name: n }); i += best.w.length - 1; }
    }
  }
  const titles = [...new Set(reg.map((e) => e.title).filter(Boolean))];
  for (const [i, , e] of exact) {
    if (!e.title) continue;
    const before = text.slice(Math.max(0, i - 50), i);
    if (before.trimEnd().endsWith(e.title)) continue;
    const other = titles.filter((x) => x !== e.title && before.trimEnd().endsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (other) issues.push({ kind: 'title', at: i - (before.length - before.lastIndexOf(other)), found: other, expect: e.title, name: e.name });
  }
  return issues.sort((a, b) => a.at - b.at);
}
/** Keep the present wording as a version before it is replaced (same wording as the last version is not stored twice). */
export function withVersion(d, why, now = Date.now()) {
  const last = d.versions[d.versions.length - 1];
  if (!d.text || (last && last.text === d.text)) return d;
  return { ...d, versions: [...d.versions, { at: now, why, text: d.text }].slice(-VERSIONS_MAX) };
}
/** Items left for the author to fill in: [ … ] */
export function placeholders(text) { return [...String(text || '').matchAll(/\[[^\[\]\n]{1,160}\]/g)].map((m) => m[0]); }

// ---------------------------------------------------------------- wording suggestions
/**
 * Check the AI's suggestions against the text. A suggestion is usable only if its `from` words are in the text
 * exactly, it changes something, and it does not overlap an earlier one. Returns [{from, to, kind, why, at, ok}];
 * `ok: false` ones are shown as "not found in the text" and cannot be applied.
 */
export function prepSuggestions(text, list) {
  const taken = [];
  const free = (a, b) => taken.every(([x, y]) => b <= x || a >= y);
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    const from = str(s && s.from, 600), to = str(s && s.to, 800);
    if (!from.trim() || from === to) continue;
    const item = { from, to, kind: pick(s.kind, S_KINDS, 'formal'), why: str(s.why, 300), at: -1, ok: false };
    for (let i = text.indexOf(from); i >= 0; i = text.indexOf(from, i + 1)) {
      if (free(i, i + from.length)) { item.at = i; item.ok = true; taken.push([i, i + from.length]); break; }
    }
    out.push(item);
  }
  return out;
}
/** Apply the accepted suggestions (those with ok and the given indexes). Nothing else in the text changes. */
export function applySuggestions(text, list, accepted) {
  const use = list.map((s, i) => ({ s, i })).filter(({ s, i }) => s.ok && accepted.includes(i) && text.substr(s.at, s.from.length) === s.from).sort((a, b) => b.s.at - a.s.at);
  let out = text;
  for (const { s } of use) out = out.slice(0, s.at) + s.to + out.slice(s.at + s.from.length);
  return { text: out, applied: use.length };
}

// ---------------------------------------------------------------- tracked changes
/** Words for comparing: Khmer has no spaces, so the browser's word segmenter is used when there is one; otherwise clusters. */
export function tokens(s) {
  s = String(s || '');
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) return [...new Intl.Segmenter('km', { granularity: 'word' }).segment(s)].map((x) => x.segment);
  } catch (_) { /* fall through */ }
  return s.match(/\s+|[ក-ឳ][឴-៓]*(?:្[ក-ឳ][឴-៓]*)*|[A-Za-z0-9]+|[\s\S]/g) || [];
}
function lcs(a, b) {            // classic table; callers keep the sizes small
  const n = a.length, m = b.length, w = m + 1, t = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out = []; let i = 0, j = 0;
  const push = (k, s) => { const l = out[out.length - 1]; if (l && l.t === k) l.s += s; else out.push({ t: k, s }); };
  while (i < n && j < m) {
    if (a[i] === b[j]) { push('eq', a[i]); i++; j++; } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) push('del', a[i++]); else push('ins', b[j++]);
  }
  while (i < n) push('del', a[i++]);
  while (j < m) push('ins', b[j++]);
  return out;
}
function seq(a, b, split, deeper) {
  let p = 0; while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0; while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const ma = a.slice(p, a.length - q), mb = b.slice(p, b.length - q);
  let mid;
  if (!ma.length || !mb.length || ma.length * mb.length > 4e6) mid = [...(ma.length ? [{ t: 'del', s: ma.join('') }] : []), ...(mb.length ? [{ t: 'ins', s: mb.join('') }] : [])];
  else mid = lcs(ma, mb);
  if (deeper) {                 // a removed block followed by an added block: compare the two word by word
    const r = [];
    for (let i = 0; i < mid.length; i++) {
      if (mid[i].t === 'del' && mid[i + 1] && mid[i + 1].t === 'ins') { r.push(...seq(deeper(mid[i].s), deeper(mid[i + 1].s), null, null)); i++; } else r.push(mid[i]);
    }
    mid = r;
  }
  return [...(p ? [{ t: 'eq', s: a.slice(0, p).join('') }] : []), ...mid, ...(q ? [{ t: 'eq', s: a.slice(a.length - q).join('') }] : [])];
}
/** [{t:'eq'|'del'|'ins', s}] from the old wording to the new one; joining eq+del gives the old text, eq+ins the new. */
export function diff(a, b) {
  const lines = (s) => String(s || '').match(/[^\n]*\n|[^\n]+$/g) || [];
  const raw = seq(lines(a), lines(b), null, tokens);
  const out = [];
  for (const x of raw) { if (!x.s) continue; const l = out[out.length - 1]; if (l && l.t === x.t) l.s += x.s; else out.push({ ...x }); }
  return out;
}
export function diffStats(d) { return { added: d.filter((x) => x.t === 'ins').reduce((n, x) => n + x.s.length, 0), removed: d.filter((x) => x.t === 'del').reduce((n, x) => n + x.s.length, 0) }; }

// ---------------------------------------------------------------- Word (.docx) export
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
/** A ZIP file with the entries stored as they are (no compression): [{name, data: Uint8Array}]. */
export function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), n = f.data.length;
    const head = [0x50, 0x4B, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(n), ...u32(n), ...u16(name.length), ...u16(0)];
    parts.push(Uint8Array.from(head), name, f.data);
    central.push(Uint8Array.from([0x50, 0x4B, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(n), ...u32(n), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), name);
    off += head.length + name.length + n;
  }
  const cdSize = central.reduce((a, x) => a + x.length, 0);
  const end = Uint8Array.from([0x50, 0x4B, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(off), ...u16(0)]);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((a, x) => a + x.length, 0));
  let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}
const xml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * Word file from plain text: one paragraph per line (an empty line is an empty paragraph). `fmt` (normFmt) sets the
 * font, size, line spacing, margins, alignment, how many top lines are centred, and first-line indent.
 * No document properties are written (no author, no dates, no application name).
 */
export function docx(text, fmt, title = '') {
  const f = normFmt(fmt), half = Math.round(f.size * 2), tw = (cm) => Math.round(cm * 567);
  const rprOf = (sz) => `<w:rPr><w:rFonts w:ascii="${xml(f.font)}" w:hAnsi="${xml(f.font)}" w:cs="${xml(f.font)}" w:eastAsia="${xml(f.font)}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/><w:lang w:val="en-US" w:bidi="km-KH"/></w:rPr>`;
  const rpr = rprOf(half), small = rprOf(Math.max(16, half - 4));
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const body = lines.map((line, i) => {
    const centre = i < f.centerTop, jc = centre ? 'center' : f.align;
    const ind = !centre && f.indent && f.align !== 'center' && line.trim() ? `<w:ind w:firstLine="${tw(1.25)}"/>` : '';
    const runs = line.split('\t').map((seg, k) => `${k ? '<w:r><w:tab/></w:r>' : ''}${seg ? `<w:r>${rpr}<w:t xml:space="preserve">${xml(seg)}</w:t></w:r>` : ''}`).join('');
    return `<w:p><w:pPr><w:spacing w:line="${Math.round(f.line * 240)}" w:lineRule="auto" w:after="80"/>${ind}<w:jc w:val="${jc}"/></w:pPr>${runs}</w:p>`;
  }).join('');
  const m = tw(f.margin);
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const para = (jc, runs) => `<w:p><w:pPr><w:jc w:val="${jc}"/></w:pPr>${runs}</w:p>`;
  const textRun = (s) => `<w:r>${small}<w:t xml:space="preserve">${xml(s)}</w:t></w:r>`;
  // v3.1 header (logo + text), footer (text + page number). Only written when set, so plain exports stay as before.
  const hasHeader = !!(f.header || f.logo), hasFooter = !!(f.footer || f.pageNum !== 'none');
  const parts = [], docRels = [], types = [];
  let logoXml = '';
  if (f.logo) {
    const hEmu = Math.round(1.6 * 360000), wEmu = Math.min(Math.round(hEmu * f.logo.w / f.logo.h), 6 * 360000);
    logoXml = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${wEmu}" cy="${hEmu}"/><wp:docPr id="1" name="Logo"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.${f.logo.type === 'png' ? 'png' : 'jpg'}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${wEmu}" cy="${hEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  }
  if (hasHeader) {
    const hx = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W_NS} xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">${f.logo ? para('center', logoXml) : ''}${f.header ? para('center', textRun(f.header)) : ''}</w:hdr>`;
    parts.push({ name: 'word/header1.xml', xml: hx });
    docRels.push('<Relationship Id="rIdHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>');
    types.push('<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>');
    if (f.logo) {
      const ext = f.logo.type === 'png' ? 'png' : 'jpg';
      parts.push({ name: 'word/_rels/header1.xml.rels', xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${ext}"/></Relationships>` });
      const bin = atob(f.logo.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      parts.push({ name: `word/media/logo.${ext}`, data: u });
      types.push(`<Default Extension="${ext}" ContentType="image/${f.logo.type}"/>`);
    }
  }
  if (hasFooter) {
    const page = `<w:r>${small}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${small}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r>${small}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${small}<w:t>1</w:t></w:r><w:r>${small}<w:fldChar w:fldCharType="end"/></w:r>`;
    const fx = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W_NS}>${f.footer ? para('center', textRun(f.footer)) : ''}${f.pageNum !== 'none' ? para(f.pageNum, page) : ''}</w:ftr>`;
    parts.push({ name: 'word/footer1.xml', xml: fx });
    docRels.push('<Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>');
    types.push('<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>');
  }
  const refs = (hasHeader ? '<w:headerReference w:type="default" r:id="rIdHdr"/>' : '') + (hasFooter ? '<w:footerReference w:type="default" r:id="rIdFtr"/>' : '');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W_NS}><w:body>${body}<w:sectPr>${refs}<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${m}" w:right="${m}" w:bottom="${m}" w:left="${m}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const typesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.filter((x) => x.startsWith('<Default')).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${types.filter((x) => x.startsWith('<Override')).join('')}</Types>`;
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const enc = new TextEncoder();
  void title;
  const files = [{ name: '[Content_Types].xml', data: enc.encode(typesXml) }, { name: '_rels/.rels', data: enc.encode(rels) }, { name: 'word/document.xml', data: enc.encode(doc) }];
  if (docRels.length) files.push({ name: 'word/_rels/document.xml.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${docRels.join('')}</Relationships>`) });
  for (const p of parts) files.push({ name: p.name, data: p.data || enc.encode(p.xml) });
  return zipStore(files);
}
/** A safe file name from a title. */
export function fileName(title, ext) { return ((String(title || '').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)) || 'document') + '.' + ext; }
