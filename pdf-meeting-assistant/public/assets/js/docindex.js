// Local document index: Khmer-aware normalisation, outline (table of
// contents) detection, and keyword / similarity search. Pure functions —
// nothing here touches the network. Coordinates are PDF points (scale-1).

const C = String.fromCharCode;
// Invisible characters that vary between PDFs (zero-width space/joiners, BOM, soft hyphen).
const INVISIBLE = new RegExp('[' + C(0x200B) + '-' + C(0x200D) + C(0x2060) + C(0xFEFF) + C(0xAD) + ']', 'g');
const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
// Punctuation becomes a space (keeps string length so offsets stay valid).
const PUNCT = /[។៕៖ៗ៘៙៚«»“”‘’"'()[\]{}.,:;!?–—\-/\\|•·…]/g;
const COENG = C(0x17D2);

/**
 * Normalise text for matching WITHOUT changing its length (so positions map
 * back to the original): Khmer digits → Arabic, ្ដ → ្ត, ឲ្យ/អោយ → ឱ្យ,
 * punctuation → space, Latin lower-case. Invisible characters → space.
 */
export function norm(s) {
  let out = s.replace(INVISIBLE, ' ').replace(PUNCT, ' ').toLowerCase();
  out = out.replace(/[០-៩]/g, (d) => String(KH_DIGITS.indexOf(d)));
  out = out.split(COENG + 'ដ').join(COENG + 'ត');
  out = out.split('ឲ្យ').join('ឱ្យ').split('អោយ').join('ឱ្យ');
  return out;
}

/** Normalised text without any whitespace (Khmer spacing in PDFs is unreliable). */
export function compact(s) { return norm(s).replace(/\s+/g, ''); }

const QUESTION_WORDS = ['តើ', 'ដែរឬទេ', 'ឬទេ', 'ឬអត់', 'យ៉ាងដូចម្តេច', 'យ៉ាងដូចម្ដេច', 'យ៉ាងម៉េច', 'ដូចម្តេច', 'នៅពេលណា', 'ពេលណា', 'នៅឯណា', 'ប៉ុន្មាន', 'អ្វីខ្លះ', 'អ្វី', 'ណាខ្លះ', 'ដែលណា', 'ឬ', 'ទេ', 'មែនទេ', 'what', 'when', 'which', 'how', 'who', 'where', 'the', 'is', 'are', 'does', 'do'];

/** Query → compact form with question words removed (for similarity search). */
export function queryCore(q) {
  let s = ' ' + norm(q) + ' ';
  for (const w of QUESTION_WORDS) s = s.split(norm(w)).join(' ');
  return s.replace(/\s+/g, '');
}

import { lineRecords, buildOutline, entryAt, parseNumber } from './outline.js';

// ------------------------------------------------------------------ outline
const LEVELS = [
  [/^(គន្ថី|លន្តិកៈ)\s*(ទី)?\s*[០-៩0-9ក-អ]+/, 0],
  [/^ជំពូក\s*(ទី)?\s*[០-៩0-9ក-អIVXLC]+/, 1],
  [/^ផ្នែក\s*(ទី)?\s*[០-៩0-9ក-អ]+/, 2],
  [/^(កថាភាគ|អនុផ្នែក)\s*(ទី)?\s*[០-៩0-9ក-អ]+/, 3],
  [/^មាត្រា\s*[០-៩0-9]+\s*(ថ្មី|ពីរ|បី)?/, 4],
  [/^(book|part)\s+[0-9ivxlc]+/i, 0],
  [/^chapter\s+[0-9ivxlc]+/i, 1],
  [/^section\s+[0-9ivxlc]+/i, 2],
  [/^article\s+[0-9]+/i, 4],
];
const MOTTO = /ព្រះរាជាណាចក្រកម្ពុជា|ជាតិ\s*សាសនា\s*ព្រះមហាក្សត្រ|^[0-9០-៩\s\-–—/]+$/;

/** Structured heading at the start of a text, e.g. "មាត្រា ៥.- …" → {level 4, label "មាត្រា ៥", rest "…"}. */
// Stray Khmer combining marks / signs that sometimes precede a line in extracted text.
const LEADING_DEBRIS = new RegExp('^[\\s' + C(0x17B4) + '-' + C(0x17D3) + C(0x17DD) + ']+');
export function matchHeading(text) {
  const t = text.trim().replace(LEADING_DEBRIS, '');
  for (const [re, level] of LEVELS) {
    const m = t.match(re);
    if (m) {
      const label = m[0].trim();
      const rest = t.slice(m[0].length).replace(/^[\s.\-–—:៖]+/, '').trim();
      return { level, label, rest };
    }
  }
  return null;
}

function clip(s, n) {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n).trim() + '…' : s;
}

/**
 * Index one page from its text model (textmodel.js). Returns paragraphs with
 * match maps, and outline entries. `ids` is a shared counter object.
 */
export function indexPage(model, page, ids) {
  const res = { page, status: 'ok', reason: 'ok', paras: [], toc: [] };
  if (!model || !model.lines || !model.lines.length) { res.status = 'scanned'; res.reason = 'no_text'; return res; }
  if (!model.reliable) { res.status = model.reason === 'no_text' ? 'scanned' : 'unreadable'; res.reason = model.reason; return res; }
  const W = model.wPts, H = model.hPts;
  res.lines = lineRecords(model, page);      // v1.6: features for the document-level outline (outline.js)
  const hs = model.lines.map((l) => l.h).sort((a, b) => a - b);
  const medH = hs[Math.floor(hs.length / 2)] || 10;
  const byPara = new Map();
  model.lines.forEach((l, i) => {
    if (!byPara.has(l.para)) byPara.set(l.para, []);
    byPara.get(l.para).push({ ...l, li: i });
  });
  const pending = []; // a chapter/section heading whose title is on the next line
  for (const lines of byPara.values()) {
    const p = makePara(lines, page, W, H, ids);
    if (!p) continue;
    res.paras.push(p);
    const first = lines[0];
    const isParaStart = true;
    const h = matchHeading(first.text);
    const single = lines.length === 1;
    const t = p.text;
    // A clearly marked heading ("មាត្រា ១២.-") on a later line of a merged paragraph.
    if (!h) {
      for (const l of lines.slice(1)) {
        const hh = matchHeading(l.text);
        if (hh && /^[.\-–—:៖]/.test(l.text.trim().replace(LEADING_DEBRIS, '').slice(hh.label.length).trim())) {
          const entry = { level: hh.level, label: hh.label, title: clip(hh.rest, hh.level === 4 ? 60 : 80), page, y0: l.y0, y1: l.y1, paraId: p.id, kind: 'structured' };
          res.toc.push(entry);
          p.heads.push(entry);
        }
      }
    }
    if (h && isParaStart) {
      let title = h.rest;
      if (!title && h.level < 4) { pending.push({ entry: null, level: h.level }); }
      const entry = { level: h.level, label: h.label, title: clip(title || '', h.level === 4 ? 60 : 80), page, y0: p.y0, y1: p.y1, paraId: p.id, kind: 'structured' };
      res.toc.push(entry);
      p.heads.push(entry);
      if (!title && h.level < 4) pending[pending.length - 1].entry = entry;
      continue;
    }
    // Title line right after "ជំពូកទី ១" etc.
    const open = pending.length ? pending[pending.length - 1] : null;
    if (open && open.entry && !open.entry.title && single && t.length <= 90 && !/[។,]$/.test(t)) {
      open.entry.title = clip(t, 80);
      pending.pop();
      continue;
    }
    // Generic headings: short single-line paragraph, larger or centred, not a sentence.
    if (single && t.length >= 3 && t.length <= 70 && !/[។,;:]$/.test(t) && !MOTTO.test(t)) {
      const inMargin = first.y0 < H * 0.06 || first.y1 > H * 0.94;
      const centred = Math.abs((first.x0 + first.x1) / 2 - W / 2) < W * 0.07 && (first.x1 - first.x0) < W * 0.6;
      const big = first.h > medH * 1.18;
      if (!inMargin && (big || centred)) {
        const entry = { level: big ? 1 : 3, label: '', title: clip(t, 80), page, y0: p.y0, y1: p.y1, paraId: p.id, kind: 'heading' };
        res.toc.push(entry);
        p.heads.push(entry);
      }
    }
  }
  return res;
}

function makePara(lines, page, W, H, ids) {
  const parts = [];
  const lineInfo = [];
  let text = '';
  for (const l of lines) {
    const lt = l.text || '';
    if (!lt.trim()) continue;
    if (text) text += ' ';
    lineInfo.push({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1, start: text.length, len: lt.length });
    text += lt;
    parts.push(lt);
  }
  if (!text.trim()) return null;
  return finishPara({ id: ids.next++, page, W, H, text, lines: lineInfo, heads: [], source: 'pdf' });
}

/** Build the compact match string and its maps back to text positions. */
function finishPara(p) {
  const n = norm(p.text);
  const c = [];
  const pos = [];
  for (let i = 0; i < n.length; i++) {
    if (!/\s/.test(n[i])) { c.push(n[i]); pos.push(i); }
  }
  p.c = c.join('');
  p.pos = Int32Array.from(pos);
  p.y0 = Math.min(...p.lines.map((l) => l.y0));
  p.y1 = Math.max(...p.lines.map((l) => l.y1));
  p.x0 = Math.min(...p.lines.map((l) => l.x0));
  p.x1 = Math.max(...p.lines.map((l) => l.x1));
  return p;
}

/** Index a page transcribed by Claude (paragraphs with approximate y positions 0–1). */
export function indexTranscribed(paragraphs, page, W, H, ids) {
  const res = { page, status: 'ai', reason: 'transcribed', paras: [], toc: [] };
  for (const para of paragraphs) {
    const text = String(para.text || '').trim();
    if (!text) continue;
    const y0 = Math.max(0, Math.min(1, para.y0 || 0)) * H, y1 = Math.max(0, Math.min(1, para.y1 || 0)) * H;
    const p = finishPara({ id: ids.next++, page, W, H, text, lines: [{ x0: W * 0.06, y0, x1: W * 0.94, y1: Math.max(y1, y0 + 10), start: 0, len: text.length }], heads: [], source: 'ai' });
    res.paras.push(p);
    let h = matchHeading(text);
    // v1.6: the AI reading may suggest a heading and its level; accepted only for a short paragraph on this page
    const sug = Number.isInteger(para.heading) && para.heading >= 1 && para.heading <= 3 && text.length <= 220 ? para.heading : 0;
    if (!h && sug) { const n = parseNumber(text); h = { level: sug, label: n ? n.label : '', rest: n ? n.rest : text, suggested: true }; }
    if (h) {
      const entry = { level: h.level, label: h.label, title: clip(h.rest, h.level === 4 ? 60 : 80), page, y0: p.y0, y1: p.y1, paraId: p.id, kind: 'structured', source: 'ai', suggested: !!h.suggested };
      res.toc.push(entry);
      p.heads.push(entry);
    }
  }
  return res;
}

// ------------------------------------------------------------------ index object
export function createIndex() {
  return { pages: [], paras: new Map(), grams: new Map(), ids: { next: 0 }, done: 0, total: 0, rev: 0, fontNames: new Map() };
}

/** Add (or replace) one page's entry, then recompute article/chapter context. */
export function addPage(idx, entry) {
  const old = idx.pages[entry.page];
  if (old) for (const p of old.paras) { idx.paras.delete(p.id); removeGrams(idx, p); }
  idx.pages[entry.page] = entry;
  idx.rev = (idx.rev || 0) + 1;
  for (const p of entry.paras) { idx.paras.set(p.id, p); addGrams(idx, p); }
  relink(idx, entry.page);
}

const gramsOf = (s) => { const g = new Set(); for (let i = 0; i + 3 <= s.length; i++) g.add(s.slice(i, i + 3)); return g; };
function addGrams(idx, p) {
  p.g = gramsOf(p.c);
  for (const g of p.g) { let a = idx.grams.get(g); if (!a) idx.grams.set(g, (a = new Set())); a.add(p.id); }
}
function removeGrams(idx, p) { for (const g of p.g || []) { const a = idx.grams.get(g); if (a) { a.delete(p.id); if (!a.size) idx.grams.delete(g); } } }

/** Carry the current chapter/section/article forward through paragraphs in page order. */
export function relink(idx, fromPage = 0) {
  let ctx = { chapter: '', section: '', article: '' };
  // find context at the end of the page before `fromPage`
  for (let pg = fromPage - 1; pg >= 0; pg--) {
    const e = idx.pages[pg];
    if (e && e.paras.length) { const last = e.paras[e.paras.length - 1]; ctx = { chapter: last.chapter || '', section: last.section || '', article: last.article || '' }; break; }
  }
  for (let pg = fromPage; pg < idx.pages.length; pg++) {
    const e = idx.pages[pg];
    if (!e) continue;
    for (const p of e.paras) {
      for (const h of p.heads) {
        if (h.level <= 1 && h.kind === 'structured') ctx = { chapter: h.label + (h.title ? ' ' + h.title : ''), section: '', article: '' };
        else if (h.level === 2 && h.kind === 'structured') ctx = { ...ctx, section: h.label + (h.title ? ' ' + h.title : ''), article: '' };
        else if (h.level === 4) ctx = { ...ctx, article: h.label };
      }
      p.chapter = ctx.chapter; p.section = ctx.section; p.article = ctx.article;
    }
  }
}

/**
 * The document outline (v1.6): detected on the whole document by outline.js, plus headings of
 * pages that were read by AI (marked source 'ai'). Cached until the index changes.
 */
export function toc(idx) {
  if (idx._toc && idx._tocRev === idx.rev) return idx._toc;
  const pages = [];
  for (let i = 0; i < idx.pages.length; i++) pages.push(idx.pages[i] && idx.pages[i].lines ? idx.pages[i].lines : []);
  const out = buildOutline(pages, { fontNames: idx.fontNames });
  for (const e of idx.pages) {
    if (!e || e.status !== 'ai') continue;
    for (const h of e.toc) out.push({ id: `${h.page}:${Math.round(h.y0)}:ai`, level: h.level >= 4 ? 7 : Math.max(1, h.level), label: h.label || '', title: h.title || '', page: h.page, y0: h.y0, y1: h.y1, x0: 0, conf: 0.6, source: 'ai', leaf: h.level >= 4, paraId: h.paraId });
  }
  out.sort((a, b) => a.page - b.page || a.y0 - b.y0);
  out.forEach((e, i) => { e.order = i; });
  idx._toc = out; idx._tocRev = idx.rev;
  return out;
}
/** Nearest heading at or before a position — the section a passage belongs to. */
export function sectionAt(idx, page, y) { return entryAt(toc(idx), page, y); }

// ------------------------------------------------------------------ search
const isDigit = (ch) => ch >= '0' && ch <= '9';
/** All occurrences; a needle ending/starting with a digit must not continue a longer number ("មាត្រា 34" ≠ "មាត្រា 340"). */
function findAll(hay, needle, max = 20) {
  const out = [];
  if (!needle) return out;
  const endDigit = isDigit(needle[needle.length - 1]), startDigit = isDigit(needle[0]);
  let i = hay.indexOf(needle);
  while (i >= 0 && out.length < max) {
    const okEnd = !endDigit || !isDigit(hay[i + needle.length] || '');
    const okStart = !startDigit || !isDigit(hay[i - 1] || '');
    if (okEnd && okStart) out.push([i, i + needle.length]);
    i = hay.indexOf(needle, i + 1);
  }
  return out;
}

/**
 * Search the index.
 * @param {string} query user text (Khmer/English keywords, phrase or question)
 * @param {{terms?: string[], limit?: number}} opts terms = AI-expanded terms (optional)
 * @returns {Array<{para, score, kind, matches}>} kind: exact | words | similar | ai
 */
export function search(idx, query, opts = {}) {
  const limit = opts.limit || 30;
  const results = new Map();
  const add = (p, score, kind, matches) => {
    const r = results.get(p.id);
    if (!r) results.set(p.id, { para: p, score, kind, matches: matches || [] });
    else { r.score += score; if (matches) r.matches.push(...matches); if (rank(kind) < rank(r.kind)) r.kind = kind; }
  };
  const all = [...idx.paras.values()];
  const qc = compact(query);
  // 1) exact phrase (spacing ignored)
  if (qc.length >= 1) {
    for (const p of all) {
      const m = findAll(p.c, qc);
      if (m.length) add(p, 10 + Math.log2(1 + m.length) * 2 + (p.heads.length ? 1 : 0), 'exact', m);
    }
  }
  // 2) all words present (queries with spaces)
  const words = norm(query).split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2);
  if (words.length > 1) {
    for (const p of all) {
      if (results.has(p.id)) continue;
      const ms = words.map((w) => findAll(p.c, w, 5));
      if (ms.every((m) => m.length)) add(p, 6 + words.length * 0.5, 'words', ms.flat());
    }
  }
  // 3) AI-expanded terms (semantic search): weighted term matches
  if (opts.terms && opts.terms.length) {
    opts.terms.forEach((term, i) => {
      const tc = compact(term);
      if (tc.length < 2) return;
      const w = Math.max(0.4, 1.2 - i * 0.07);
      for (const p of all) {
        const m = findAll(p.c, tc, 10);
        if (m.length) add(p, w * (3 + Math.log2(1 + m.length)), 'ai', m);
      }
    });
  }
  // 4) similarity (character trigrams, question words removed)
  const core = queryCore(query);
  if (core.length >= 4 && results.size < limit) {
    const qg = [...gramsOf(core)];
    const N = Math.max(1, idx.paras.size);
    let total = 0;
    const sc = new Map(), raw = new Map();
    for (const g of qg) {
      const posting = idx.grams.get(g);
      const df = posting ? posting.size : 0;
      const idf = Math.log(1 + N / (1 + df));
      total += idf;
      if (posting) for (const id of posting) { sc.set(id, (sc.get(id) || 0) + idf); raw.set(id, (raw.get(id) || 0) + 1); }
    }
    // Blend of plain overlap and rarity-weighted overlap: tolerant of extra words in questions.
    for (const [id, s] of sc) {
      const cov = 0.5 * (raw.get(id) / qg.length) + 0.5 * (s / (total || 1));
      if (cov >= 0.45 && !results.has(id)) add(idx.paras.get(id), cov * 6, 'similar', []);
    }
  }
  return [...results.values()]
    .map((r) => ({ ...r, matches: mergeRanges(r.matches) }))
    .sort((a, b) => b.score - a.score || a.para.page - b.para.page || a.para.y0 - b.para.y0)
    .slice(0, limit);
}
const rank = (k) => ({ exact: 0, words: 1, ai: 2, similar: 3 }[k] ?? 4);

function mergeRanges(ms) {
  const s = ms.slice().sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const m of s) {
    const last = out[out.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else out.push([m[0], m[1]]);
  }
  return out.slice(0, 8);
}

/** Text positions [start, end) in para.text for a compact range. */
export function textRange(p, [a, b]) {
  return [p.pos[a], p.pos[Math.max(a, b - 1)] + 1];
}

/** Snippet around the first match (or the start), with match ranges relative to the snippet. */
export function snippet(p, matches, around = 70) {
  const ranges = matches.map((m) => textRange(p, m));
  if (!ranges.length) return { text: clip(p.text, around * 2), marks: [] };
  const [s0] = ranges[0];
  const start = Math.max(0, s0 - around);
  const end = Math.min(p.text.length, ranges[0][1] + around);
  const text = (start > 0 ? '…' : '') + p.text.slice(start, end) + (end < p.text.length ? '…' : '');
  const off = start > 0 ? 1 - start : -start;
  const marks = ranges.filter(([a, b]) => a >= start && b <= end).map(([a, b]) => [a + off, b + off]);
  return { text, marks };
}

/** Highlight rectangles (PDF points) for matches, or the whole paragraph. */
export function matchRects(p, matches) {
  if (!matches || !matches.length) return p.lines.map((l) => ({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 }));
  const rects = [];
  for (const m of matches) {
    const [a, b] = textRange(p, m);
    for (const l of p.lines) {
      const s = Math.max(a, l.start), e = Math.min(b, l.start + l.len);
      if (e <= s) continue;
      const w = l.x1 - l.x0;
      // Khmer glyph widths vary, so positions are proportional estimates: pad by ~1 character.
      const ch = w / Math.max(1, l.len);
      rects.push({ x0: Math.max(l.x0, l.x0 + w * ((s - l.start) / l.len) - ch * 1.2), y0: l.y0, x1: Math.min(l.x1, l.x0 + w * ((e - l.start) / l.len) + ch * 1.2), y1: l.y1 });
    }
  }
  return rects.length ? rects : p.lines.map((l) => ({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 }));
}

/** Compress a list of page numbers (1-based) into "3, 5–9". */
export function pageRanges(pages) {
  const s = [...new Set(pages)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(i === j ? String(s[i]) : `${s[i]}–${s[j]}`);
    i = j;
  }
  return out.join(', ');
}

/**
 * Compact outline for the AI overview: headings and the beginning of each
 * section, with page numbers, capped at `budget` characters.
 */
export function overviewOutline(idx, budget = 24000) {
  const lines = [];
  const paras = [...idx.paras.values()].sort((a, b) => a.page - b.page || a.y0 - b.y0);
  for (const p of paras) {
    const h = p.heads[0];
    if (h) lines.push(`[ទំព័រ ${p.page + 1}] ${h.label}${h.title ? ' ' + h.title : ''}${h.level === 4 ? ' — ' + clip(p.text.slice(0, 260), 260) : ''}`);
  }
  let truncated = false;
  if (lines.join('\n').length < budget / 3) {
    // Few headings: add the start of paragraphs, sampled evenly.
    const per = Math.max(120, Math.floor(budget / Math.max(1, paras.length)));
    lines.length = 0;
    for (const p of paras) lines.push(`[ទំព័រ ${p.page + 1}]${p.article ? ' ' + p.article : ''} ${clip(p.text, Math.min(300, per))}`);
  }
  let text = lines.join('\n');
  if (text.length > budget) {
    truncated = true;
    const keep = [];
    const step = text.length / budget;
    for (let i = 0; i < lines.length; i += Math.max(1, Math.round(step))) keep.push(lines[i]);
    text = keep.join('\n').slice(0, budget);
  }
  return { text, truncated };
}
