// v2.3 Knowledge Centre — search across the whole library, on the device. Pure functions: nothing here touches the
// network or storage. The "index" is the text already kept for each document (text layer, Word text, on-device OCR);
// it is split into passages and scored per question, so there is no second copy of the text to keep in step.
//
// Khmer is written without spaces between words, so matching is done on the normalised text with all spacing
// removed: (a) whole terms — words the user separated with spaces, document numbers, and terms suggested by the AI
// from the QUESTION ONLY — and (b) overlapping 3-character pieces of the question, which find passages that share
// wording without needing a word list. Scores follow BM25. This is keyword / wording search, not a language model.
import { norm, compact, queryCore } from './docindex.js';

const SIZE = 700;           // target passage length (characters)

/** Start offset of every page inside a text record's text, when it can be known (pages joined by a blank line). */
export function pageOffsets(text, pages, po) {
  if (Array.isArray(po) && po.length) return po;
  if (!pages || pages < 2) return [0];
  const parts = text.split('\n\n');
  if (parts.length > pages) return null;                         // cannot tell pages apart: cite the document only
  // fewer parts than pages: the text was cut at the size limit — the pages that are there are still right
  const out = []; let at = 0;
  for (const p of parts) { out.push(at); at += p.length + 2; }
  return out;
}

/** Split a document's text into passages of about SIZE characters at paragraph / sentence ends. */
export function passages(text, { pages = 0, po = null, size = SIZE } = {}) {
  const offs = pageOffsets(text, pages, po);
  const pageAt = (i) => { if (!offs) return 0; let p = 0; while (p + 1 < offs.length && offs[p + 1] <= i) p++; return p + 1; };
  const out = [];
  const push = (a, b) => { const t = text.slice(a, b); if (t.trim().length >= 12) out.push({ i: out.length, start: a, end: b, page: pageAt(a), text: t }); };
  let start = 0, i = 0;
  const n = text.length;
  while (i < n) {
    let nl = text.indexOf('\n', i); if (nl < 0) nl = n;
    const pageBreak = offs && offs.length > 1 && pageAt(start) !== pageAt(Math.min(n - 1, nl + 1));
    if (nl - start >= size * 1.6) {                              // one very long paragraph: cut at a sentence end
      let cut = -1;
      for (const m of ['។', '៕', '. ', '; ', '៖', ' ']) { cut = text.lastIndexOf(m, start + size * 1.3); if (cut > start + size * 0.5) { cut += m.length; break; } cut = -1; }
      if (cut < 0) cut = start + size;
      push(start, cut); start = cut; i = cut; continue;
    }
    if (nl - start >= size || pageBreak || nl >= n) { push(start, nl); start = nl + 1; }
    i = nl + 1;
  }
  if (start < n) push(start, n);
  return out;
}

/** The parts of a question that are searched for. extra: terms suggested from the question (optional). */
export function queryTerms(question, extra = []) {
  const core = queryCore(question);
  const seen = new Set(), terms = [];
  const add = (raw, w, kind) => { const c = compact(raw); if (c.length < 2 || seen.has(c)) return; seen.add(c); terms.push({ c, w, kind, raw: String(raw).trim() }); };
  for (const m of norm(question).matchAll(/\d{1,6}\s*[/.]\s*\d{2,4}|\d{3,}/g)) add(m[0], 3, 'number');
  const words = norm(question).split(/\s+/).filter(Boolean).map((w) => queryCore(w)).filter((w) => w.length >= 2);
  if (words.length > 1) for (const w of words) add(w, w.length >= 4 ? 2 : 1.2, 'word');
  if (core.length >= 2 && core.length <= 40) add(core, 4, 'phrase');
  for (const x of extra || []) add(x, 1.5, 'ai');
  const grams = [];
  const gseen = new Set();
  for (let i = 0; i + 3 <= core.length && grams.length < 120; i++) { const g = core.slice(i, i + 3); if (!gseen.has(g) && !/^\d+$/.test(g)) { gseen.add(g); grams.push(g); } }
  return { core, terms, grams };
}

function count(hay, needle, cap = 6) { let n = 0, i = 0; while (n < cap && (i = hay.indexOf(needle, i)) >= 0) { n++; i += needle.length; } return n; }

/**
 * Prepare a document once: {id, title, text, pages?, po?, date?, tags?, number?} → adds .ps (passages with .c compact text).
 * Kept in memory only while the Knowledge Centre is in use.
 */
export function prepare(doc) {
  if (doc.ps) return doc;
  doc.ps = passages(doc.text || '', { pages: doc.pages, po: doc.po });
  for (const p of doc.ps) p.c = compact(p.text);
  doc.c = doc.ps.map((p) => p.c).join('\u0001');
  doc.head = compact([doc.title || '', (doc.tags || []).join(' '), doc.number || ''].join(' '));
  return doc;
}

/**
 * Search prepared documents. Returns {hits: best passages first [{id, p (passage), score, terms: [raw…], share}],
 * docs: [{id, score, n}] best first, scanned: {docs, passages}}.
 */
export function searchLibrary(docs, question, { extra = [], limit = 40, perDoc = 3 } = {}) {
  const q = queryTerms(question, extra);
  const feats = [...q.terms.map((t) => ({ s: t.c, w: t.w, term: t })), ...q.grams.map((g) => ({ s: g, w: 0, gram: true }))];
  if (!feats.length) return { hits: [], docs: [], scanned: { docs: 0, passages: 0 }, q };
  const gramW = q.grams.length ? Math.min(0.5, 6 / q.grams.length) : 0;      // all pieces together weigh about as much as two or three terms
  const df = new Float64Array(feats.length);
  const cand = [];
  let N = 0, totalLen = 0;
  for (const d of docs) {
    prepare(d);
    N += d.ps.length;
    const live = [];
    for (let f = 0; f < feats.length; f++) if (d.c.includes(feats[f].s) || (!feats[f].gram && d.head.includes(feats[f].s))) live.push(f);
    for (const p of d.ps) {
      totalLen += p.c.length;
      if (!live.length) continue;
      let tf = null;
      for (const f of live) { const n = count(p.c, feats[f].s, feats[f].gram ? 3 : 6); if (n) { (tf || (tf = new Map())).set(f, n); df[f]++; } }
      if (tf) cand.push({ d, p, tf });
    }
  }
  const avg = N ? totalLen / N : 1, k1 = 1.2, b = 0.6;
  const idf = Array.from(df, (n) => Math.log(1 + (N - n + 0.5) / (n + 0.5)));
  const nGrams = q.grams.length;
  const hits = [];
  for (const { d, p, tf } of cand) {
    let s = 0, gHit = 0; const found = [];
    for (const [f, n] of tf) {
      const F = feats[f];
      const part = idf[f] * (n * (k1 + 1)) / (n + k1 * (1 - b + b * p.c.length / avg));
      if (F.gram) { s += gramW * part; gHit++; } else { s += F.w * part; found.push(F.term.raw); }
    }
    const share = nGrams ? gHit / nGrams : 0;
    if (!found.length && share < 0.34) continue;                 // only scattered pieces in common: not a match
    s *= 0.6 + 0.8 * share;                                      // passages sharing more of the question's wording first
    for (const t of q.terms) if (t.kind !== 'ai' && d.head.includes(t.c)) s += 0.6 * t.w;      // in the title, tags or number
    hits.push({ id: d.id, p, score: s, terms: found, share: Math.round(share * 100) / 100 });
  }
  hits.sort((a, b2) => b2.score - a.score);
  const per = new Map(), out = [], byDoc = new Map();
  for (const h of hits) {
    const e = byDoc.get(h.id) || { id: h.id, score: 0, n: 0 }; e.n++; if (e.n <= 3) e.score += h.score / e.n; byDoc.set(h.id, e);
    const n = per.get(h.id) || 0; if (n >= perDoc || out.length >= limit) continue;
    per.set(h.id, n + 1); out.push(h);
  }
  return { hits: out, docs: [...byDoc.values()].sort((a, b2) => b2.score - a.score), scanned: { docs: docs.length, passages: N }, q };
}

/**
 * Choose what is sent to the AI: best passages first, at most perDoc per document and maxDocs documents, within a
 * character budget. Returns numbered sources [{n, id, page, text}] — n is what the answer must cite.
 */
export function pickSources(hits, { budget = 14000, perDoc = 3, maxDocs = 10, max = 16 } = {}) {
  const out = [], per = new Map(); let used = 0;
  for (const h of hits) {
    const n = per.get(h.id) || 0;
    if (n >= perDoc || (!per.has(h.id) && per.size >= maxDocs) || out.length >= max) continue;
    const text = h.p.text.trim().slice(0, 1600);
    if (used + text.length > budget) continue;
    used += text.length; per.set(h.id, n + 1);
    out.push({ n: out.length + 1, id: h.id, page: h.p.page || 0, text, start: h.p.start });
  }
  return out;
}

/** Does the quoted wording really occur in the source text? (spacing, digit style and punctuation ignored) */
export function verifyQuote(quote, sourceText) {
  const qc = compact(String(quote || '').replace(/[…]|\.\.\./g, ' '));
  if (qc.length < 6) return false;
  const sc = compact(sourceText || '');
  if (sc.includes(qc)) return true;
  // a quote shortened with "…" in the middle: every part must occur, in order
  const parts = String(quote).split(/…|\.\.\./).map((x) => compact(x)).filter((x) => x.length >= 6);
  if (parts.length < 2) return false;
  let at = 0;
  for (const part of parts) { const i = sc.indexOf(part, at); if (i < 0) return false; at = i + part.length; }
  return true;
}

/** Where a passage's words occur in its text, for highlighting: [[start, end]…] on the original text. */
export function highlights(text, terms) {
  const n = norm(text), map = [];                                // map: index in compact text → index in original
  for (let i = 0; i < n.length; i++) if (!/\s/.test(n[i])) map.push(i);
  const c = n.replace(/\s+/g, ''); const out = [];
  for (const t of terms) { const tc = compact(t); if (tc.length < 2) continue; let i = 0; while ((i = c.indexOf(tc, i)) >= 0 && out.length < 40) { out.push([map[i], map[i + tc.length - 1] + 1]); i += tc.length; } }
  out.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const r of out) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1]) l[1] = Math.max(l[1], r[1]); else merged.push(r); }
  return merged;
}

/**
 * Relationship map around one document: nodes and edges for the documents related to it (and, at depth 2, to
 * those). relatedOf(item) → [{id, score, why}] (docintel.related). Returns {nodes: [{id, level, x, y}], edges:
 * [{a, b, why, score}]} with positions on rings (x, y in -1…1).
 */
export function relationMap(center, relatedOf, { depth = 2, first = 8, second = 3, max = 28 } = {}) {
  const nodes = new Map([[center.id, { id: center.id, level: 0, x: 0, y: 0 }]]), edges = [], ekey = new Set();
  const edge = (a, b, r) => { const k = a < b ? a + '|' + b : b + '|' + a; if (ekey.has(k)) return; ekey.add(k); edges.push({ a, b, why: r.why, score: r.score }); };
  const l1 = relatedOf(center.id).slice(0, first);
  l1.forEach((r, i) => { const ang = (i / Math.max(1, l1.length)) * Math.PI * 2 - Math.PI / 2; nodes.set(r.id, { id: r.id, level: 1, ang, x: 0.5 * Math.cos(ang), y: 0.5 * Math.sin(ang) }); edge(center.id, r.id, r); });
  if (depth >= 2) for (const r1 of l1) {
    const kids = relatedOf(r1.id).filter((r) => r.id !== center.id);
    let k = 0;
    for (const r of kids) {
      if (nodes.has(r.id)) { edge(r1.id, r.id, r); continue; }
      if (k >= second || nodes.size >= max) continue;
      const base = nodes.get(r1.id).ang, ang = base + (k - (second - 1) / 2) * (Math.PI * 2 / Math.max(6, l1.length) / (second + 0.5));
      nodes.set(r.id, { id: r.id, level: 2, ang, x: 0.92 * Math.cos(ang), y: 0.92 * Math.sin(ang) }); edge(r1.id, r.id, r); k++;
    }
  }
  return { nodes: [...nodes.values()], edges };
}
