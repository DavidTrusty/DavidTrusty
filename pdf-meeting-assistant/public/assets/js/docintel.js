// v2.2 — document suggestions computed ON THE DEVICE (no network): category, document date, document number,
// subject-based name, tags, related documents with reasons, and near-duplicate / revision detection.
// Pure functions over text the device already has (PDF text layer or OCR). Document text is data only: nothing
// here executes or follows it. Suggestions are never applied without the user's confirmation.
import { norm, compact } from './docindex.js';

const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
const toArabic = (s) => String(s).replace(/[០-៩]/g, (d) => String(KH_DIGITS.indexOf(d)));
const clean = (s) => String(s || '').replace(/[​-‍⁠﻿­]/g, '').replace(/[ \t]+/g, ' ');

// ------------------------------------------------------------------ category
export const CATEGORIES = ['letter', 'invitation', 'report', 'law', 'draftLaw', 'subDecree', 'prakas', 'memo', 'policy', 'minutes', 'presentation', 'personal', 'correspondence', 'other'];

// [category, pattern, weight]. Longer, more specific forms first so "សេចក្តីព្រាងច្បាប់" wins over "ច្បាប់".
// v3.4.1: "ច្បាប់ / ស្តីពី…" and "ប្រកាស / ស្តីពី…" are usually printed on two lines — whitespace allowed between them.
const CAT_RULES = [
  ['draftLaw', /សេចក្[តដ]ីព្រាងច្បាប់|draft\s+law/i, 6],
  ['subDecree', /អនុក្រឹត្យ|sub-?decree/i, 6],
  ['law', /ព្រះរាជក្រម|ច្បាប់\s*ស្[តដ]ីពី|\blaw\s+on\b/i, 5],
  ['prakas', /ប្រកាស\s*ស្[តដ]ីពី|ប្រកាសលេខ|\bprakas\b|regulation/i, 5],
  ['invitation', /លិខិតអញ្ជើញ|សូមគោរពអញ្ជើញ|អញ្ជើញ.{0,40}(ចូលរួម|អញ្ជើញមក)|invitation|you are (cordially )?invited/i, 5],
  ['minutes', /កំណត់ហេតុ(នៃ)?កិច្ចប្រជុំ|minutes of (the )?meeting/i, 5],
  ['memo', /អនុស្សរណៈ|memorandum|\bmemo\b/i, 4],
  ['policy', /គោលនយោបាយ|\bpolicy\b/i, 3],
  ['report', /របាយការណ៍|\breport\b/i, 3],
  ['presentation', /បទបង្ហាញ|presentation|slides?/i, 3],
  ['letter', /កម្មវត្ថុ\s*[៖:]|subject\s*:|លិខិតលេខ|សូមគោរពជូន|dear\s+(sir|madam|excellency)/i, 2],
  ['correspondence', /សំបុត្រ|ឆ្លើយតប|in reply to|with reference to/i, 2],
  ['personal', /កំណត់ត្រាផ្ទាល់ខ្លួន|personal note/i, 3],
];

/**
 * Suggest a category. text: the document text (first pages are enough); title: its title/name.
 * The title block (first ~600 characters) counts double. Returns {category, score, why} — category 'other' when
 * nothing is convincing.
 */
export function categorize(text, title = '') {
  const head = clean(title) + '\n' + clean(text).slice(0, 600);
  const body = clean(text).slice(0, 20000);
  const scores = new Map();
  const why = new Map();
  for (const [cat, re, w] of CAT_RULES) {
    let s = 0;
    const mh = head.match(re), mb = body.match(re);
    if (mh) s += w * 2; else if (mb) s += w;
    if (s) { scores.set(cat, (scores.get(cat) || 0) + s); if (!why.has(cat)) why.set(cat, (mh || mb)[0].trim().slice(0, 40)); }
  }
  let best = 'other', bs = 0;
  for (const [c, s] of scores) if (s > bs) { best = c; bs = s; }
  if (bs < 4) return { category: 'other', score: bs, why: '' };
  return { category: best, score: bs, why: why.get(best) };
}

// ------------------------------------------------------------------ dates
const KH_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const iso = (y, m, d) => {
  y = +y; m = +m; d = +d;
  if (!(y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;          // 31 February etc.
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/**
 * All solar dates found in the text, in order: Khmer "ថ្ងៃទី១៥ ខែមករា ឆ្នាំ២០២៦" (also without ថ្ងៃទី / with
 * Khmer or Western digits), "15/01/2026", "2026-01-15", "15 January 2026", "January 15, 2026".
 * The lunar line (ថ្ងៃ…កើត/រោច … ព.ស.) is not a solar date and is ignored.
 */
export function findDates(text) {
  const t = toArabic(clean(text));
  const out = [];
  const push = (at, v) => { if (v) out.push({ at, date: v }); };
  const khRe = new RegExp(`(?:ថ្ងៃទី\\s*)?(\\d{1,2})\\s*ខែ\\s*(${KH_MONTHS.join('|')})\\s*ឆ្នាំ\\s*(\\d{4})`, 'g');
  for (const m of t.matchAll(khRe)) push(m.index, iso(m[3], KH_MONTHS.indexOf(m[2]) + 1, m[1]));
  for (const m of t.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) push(m.index, iso(m[1], m[2], m[3]));
  for (const m of t.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) push(m.index, iso(m[3], m[2], m[1]));   // day first (Cambodian usage)
  const enRe = new RegExp(`\\b(\\d{1,2})\\s+(${EN_MONTHS.join('|')})\\s+(\\d{4})\\b|\\b(${EN_MONTHS.join('|')})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'gi');
  for (const m of t.matchAll(enRe)) {
    if (m[1]) push(m.index, iso(m[3], EN_MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]));
    else push(m.index, iso(m[6], EN_MONTHS.indexOf(m[4].toLowerCase()) + 1, m[5]));
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The document's own date: in official letters it is the dated line ("…, ថ្ងៃទី… ខែ… ឆ្នាំ…") near the top or above
 * the signature. Heuristic: the first solar date in the first 1 500 characters, else the last date in the text.
 */
export function documentDate(text) {
  const all = findDates(text);
  if (!all.length) return null;
  const early = all.find((d) => d.at < 1500);
  return (early || all[all.length - 1]).date;
}

// ------------------------------------------------------------------ number, subject, name
/** Official document number: "លេខ ១២៣ សហវ.អក" / "No. 123/2026 MEF" (first one in the title block). */
export function documentNumber(text) {
  const t = clean(text).slice(0, 3000);
  // spaces only (never a line break): the number and its office code are on one line
  const m = t.match(/(?:លេខ|ល\.?[ \t]?រ\.?|No\.?|Ref\.?)[ \t]*[:៖]?[ \t]*([០-៩0-9]{1,6}(?:[ \t]*[/.\-][ \t]*[០-៩0-9]{2,4})?(?:[ \t]*[A-Za-zក-ឳ.]{1,12}){0,3})/);
  if (!m) return null;
  return m[1].replace(/[ \t]+/g, ' ').trim().replace(/[.\s]+$/, '');
}

/** The subject line (កម្មវត្ថុ / Subject / Re:). */
export function subjectLine(text) {
  const t = clean(text).slice(0, 6000);
  const m = t.match(/(?:កម្មវត្ថុ|Subject|Re)\s*[៖:]\s*([^\n]{4,300})/i);
  return m ? m[1].trim().replace(/\s+/g, ' ') : null;
}

/**
 * A meaningful name: subject (shortened), with the number and date when found. Keeps the extension of the original
 * file name. Returns null when nothing better than the original can be said.
 */
export function suggestName(text, origName = '') {
  const subj = subjectLine(text);
  const first = clean(text).split('\n').map((l) => l.trim()).find((l) => l.length >= 8 && l.length <= 120 && !/^(ព្រះរាជាណាចក្រ|ជាតិ|សាសនា|kingdom of cambodia|nation)/i.test(l));
  const core = (subj || first || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim();
  if (core.length < 4) return null;
  const short = core.length > 70 ? core.slice(0, 70).replace(/\s+\S*$/, '') + '…' : core;
  const date = documentDate(text);
  const no = documentNumber(text);
  const ext = (origName.match(/\.[A-Za-z0-9]{2,5}$/) || [''])[0];
  return [date, no ? '(' + no + ')' : '', short].filter(Boolean).join(' ') + ext;
}

// ------------------------------------------------------------------ tags
const INSTITUTION_RE = /(ក្រសួង[ក-៿]{2,40}?)(?=[\s,។៖:]|$)|(អគ្គនាយកដ្ឋាន[ក-៿]{2,40}?)(?=[\s,។៖:]|$)|(ទីស្[តដ]ីការគណៈរដ្ឋមន្[តដ]្រី)|(រាជរដ្ឋាភិបាល)|(រដ្ឋសភា)|(ព្រឹទ្ធសភា)|(Ministry of [A-Z][A-Za-z,& ]{2,60}?)(?=[.,;\n]|$)/g;

/** Tags from the text: institutions, the category, the year; at most `max`. Manual tags are kept by the caller. */
export function suggestTags(text, category, max = 8) {
  const t = clean(text).slice(0, 20000);
  const count = new Map();
  for (const m of t.matchAll(INSTITUTION_RE)) {
    const name = (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7] || '').trim();
    if (name.length >= 4) count.set(name, (count.get(name) || 0) + 1);
  }
  const tags = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n.slice(0, 40));
  const d = documentDate(text);
  if (d) tags.push(d.slice(0, 4));
  if (category && category !== 'other') tags.unshift('#' + category);
  return [...new Set(tags)].slice(0, max);
}

// ------------------------------------------------------------------ similarity (no word spaces in Khmer: 3-grams)
/** A compact fingerprint of a text: the set of character 3-grams of its normalised form (capped). */
export function grams(text, cap = 6000) {
  const c = compact(clean(text).slice(0, 60000));
  const s = new Set();
  for (let i = 0; i + 3 <= c.length && s.size < cap; i++) s.add(c.slice(i, i + 3));
  return s;
}
/** Share of the smaller text's 3-grams that also occur in the other (0…1). */
export function overlap(a, b) {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let n = 0;
  for (const g of small) if (big.has(g)) n++;
  return n / small.size;
}

/** References to other documents' numbers in a text ("យោង៖ លិខិតលេខ ១២៣ …", "with reference to No. 45/2026"). */
export function references(text) {
  const t = toArabic(clean(text).slice(0, 20000));
  const out = new Set();
  for (const m of t.matchAll(/(?:យោង|តបលិខិត|reference|ref\.?)[^\n]{0,60}?(?:លេខ|No\.?)\s*[:៖]?\s*(\d{1,6}(?:\s*[/.\-]\s*\d{2,4})?)/gi)) out.add(m[1].replace(/\s+/g, ''));
  return [...out];
}

/**
 * Related documents with reasons. items: [{id, text, tags?, folder?, number?}]; target: one of them (or a new one).
 * Returns [{id, score, why: [{k, v}]}] best first — k is 'ref' | 'refBy' | 'tags' | 'similar' | 'folder'.
 */
export function related(target, items, { limit = 8, gramsOf = (x) => grams(x.text || '') } = {}) {
  const tg = gramsOf(target);
  const tRefs = new Set(references(target.text || ''));
  const tNo = toArabic(target.number || documentNumber(target.text || '') || '').match(/^\d{1,6}(?:\s*[/.\-]\s*\d{2,4})?/);
  const tNum = tNo ? tNo[0].replace(/\s+/g, '') : null;
  const tTags = new Set((target.tags || []).filter((x) => !x.startsWith('#')));
  const out = [];
  for (const it of items) {
    if (it.id === target.id) continue;
    const why = [];
    let score = 0;
    const no = toArabic(it.number || documentNumber(it.text || '') || '').match(/^\d{1,6}(?:\s*[/.\-]\s*\d{2,4})?/);
    const num = no ? no[0].replace(/\s+/g, '') : null;
    if (num && tRefs.has(num)) { score += 5; why.push({ k: 'ref', v: num }); }
    if (tNum && references(it.text || '').includes(tNum)) { score += 5; why.push({ k: 'refBy', v: tNum }); }
    const shared = (it.tags || []).filter((x) => tTags.has(x));
    if (shared.length) { score += Math.min(3, shared.length); why.push({ k: 'tags', v: shared.slice(0, 4).join(', ') }); }
    const sim = overlap(tg, gramsOf(it));
    if (sim >= 0.35) { score += sim * 4; why.push({ k: 'similar', v: Math.round(sim * 100) }); }
    if (target.folder && it.folder === target.folder) { score += 0.5; why.push({ k: 'folder', v: it.folder }); }
    if (score >= 1.5) out.push({ id: it.id, score: Math.round(score * 100) / 100, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Is b possibly a revision / near-duplicate of a? Same number or subject with high text overlap, or very high
 * overlap alone. Never decides on its own: the caller asks the user (link as version / not related).
 */
export function revisionOf(a, b) {
  const sim = overlap(grams(a.text || ''), grams(b.text || ''));
  const sameNo = !!(documentNumber(a.text || '') && documentNumber(a.text || '') === documentNumber(b.text || ''));
  const sa = subjectLine(a.text || ''), sb = subjectLine(b.text || '');
  const sameSubj = !!(sa && sb && compact(sa) === compact(sb));
  const likely = sim >= 0.85 || ((sameNo || sameSubj) && sim >= 0.5);
  return { likely, similarity: Math.round(sim * 100) / 100, sameNumber: sameNo, sameSubject: sameSubj };
}

/** SHA-256 of a Blob (hex) — exact duplicate detection, computed on the device. */
export async function blobSha256(blob) {
  const buf = await blob.arrayBuffer();
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const _internal = { toArabic, norm };

// ------------------------------------------------------------------ v2.2: comparing two versions (on the device)
/** Sentences / lines of a text: split at line ends and at the Khmer full stop «។» (kept with its sentence). */
export function sentences(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    for (const part of line.split(/(?<=។)/)) { const s = part.replace(/\s+/g, ' ').trim(); if (s) out.push(s); }
  }
  return out;
}
/**
 * What changed between two texts, sentence by sentence (longest common subsequence). Spaces and zero-width
 * characters are ignored when deciding whether two sentences are the same (OCR and Word space Khmer differently).
 * Returns [{op: 'same' | 'del' | 'add', text}] in reading order, and counts. Nothing is interpreted or summarised.
 * For very long texts only the first `cap` sentences of each side are compared (truncated: true).
 */
export function diffTexts(oldText, newText, cap = 1500) {
  const A0 = sentences(oldText), B0 = sentences(newText);
  const truncated = A0.length > cap || B0.length > cap;
  const A = A0.slice(0, cap), B = B0.slice(0, cap);
  const key = (s) => s.replace(/[\s​‌‍]+/g, '');
  const ka = A.map(key), kb = B.map(key);
  const n = A.length, m = B.length;
  const W = m + 1, L = new Uint16Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * W + j] = ka[i] === kb[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) { ops.push({ op: 'same', text: B[j] }); i++; j++; }
    else if (L[(i + 1) * W + j] >= L[i * W + j + 1]) ops.push({ op: 'del', text: A[i++] });
    else ops.push({ op: 'add', text: B[j++] });
  }
  while (i < n) ops.push({ op: 'del', text: A[i++] });
  while (j < m) ops.push({ op: 'add', text: B[j++] });
  return { ops, added: ops.filter((o) => o.op === 'add').length, removed: ops.filter((o) => o.op === 'del').length, same: ops.filter((o) => o.op === 'same').length, truncated };
}
