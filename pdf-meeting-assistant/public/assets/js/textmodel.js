// Builds a geometric text model (items → lines → paragraphs) from PDF.js text
// content, and judges whether the extracted Khmer text is trustworthy.
// Coordinates are in PDF points of the scale-1 viewport (top-left origin).

const KHMER = /[ក-៿᧠-᧿]/g;
const LATIN = /[A-Za-z]/g;
const BAD = /[-�\u0000-\u0008\u000E-\u001F]/g;
const LATIN1_SYMBOLS = /[¡-¿À-ÿŒœŠšŸŽžƒˆ˜†-•‰‹›]/g;
const HEADING = /^\s*(មាត្រា|ជំពូក|ផ្នែក|កថាខណ្ឌ|គន្ថី|លន្តិកៈ|ប្រការ|Article|Chapter|Section|Part)/i;
// Line that starts with a section number: 1. / ១.២. / 2.1.1 / IV. / ក. / A) …
const NUMBERED = /^\s*(?:[0-9០-៩]{1,3}(?:\.[0-9០-៩]{1,3}){0,4}(?:[.)]|\s?[-–])|[IVXLC]{1,6}[.)]|[ក-អ](?:[.)]|\s?[-–])|[A-Z][.)])\s+\S/;
// Khmer combining marks: vowels, signs, coeng.
const KH_COMBINING = /[឴-៓៝]/;

export function countMatches(s, re) { const m = s.match(re); return m ? m.length : 0; }

/**
 * @param {{items: Array}} textContent  PDF.js getTextContent() result
 * @param {{transform:number[], width:number, height:number}} viewport scale-1 viewport
 * @param {(a:number[], b:number[]) => number[]} mul  pdfjsLib.Util.transform
 */
export function buildTextModel(textContent, viewport, mul) {
  const items = [];
  for (const it of textContent.items) {
    if (typeof it.str !== 'string') continue;
    const str = it.str;
    if (!str.trim()) continue;
    const tx = mul(viewport.transform, it.transform);
    const fh = Math.hypot(tx[2], tx[3]) || Math.abs(it.height) || 10;
    // Text direction (supports rotated pages): unit vector along the baseline.
    const ang = Math.atan2(tx[1], tx[0]);
    const len = (it.width || 0) * viewport.scale;
    let x0, x1, y0, y1;
    if (Math.abs(ang) < 0.3) {
      x0 = tx[4]; x1 = tx[4] + len;
      // Khmer: tall vowels above, subscripts well below the baseline.
      y0 = tx[5] - fh * 0.95; y1 = tx[5] + fh * 0.32;
    } else {
      // Rotated text: use an axis-aligned box around the run.
      const ex = Math.cos(ang) * len, ey = Math.sin(ang) * len;
      const nx = -Math.sin(ang) * fh, ny = Math.cos(ang) * fh;
      const xs = [tx[4], tx[4] + ex, tx[4] - nx, tx[4] + ex - nx];
      const ys = [tx[5], tx[5] + ey, tx[5] - ny, tx[5] + ey - ny];
      x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys);
    }
    if (x1 - x0 < 0.5) x1 = x0 + Math.max(1, fh * 0.4 * str.length);
    items.push({ str, x0, x1, y0, y1, h: fh, cy: (y0 + y1) / 2, eol: !!it.hasEOL, font: it.fontName || '' });
  }
  const lines = groupLines(items);
  const paras = groupParagraphs(lines);
  const fullText = paras.map((p) => p.text).join('\n\n');
  const quality = assessQuality(fullText, items.length);
  return { items, lines, paras, fullText, ...quality, wPts: viewport.width, hPts: viewport.height };
}

/** Group items into visual lines (splitting large horizontal gaps = columns). */
export function groupLines(items) {
  const sorted = [...items].sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
  const rows = [];
  for (const it of sorted) {
    let target = null;
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
      const r = rows[i];
      const ov = Math.min(r.y1, it.y1) - Math.max(r.y0, it.y0);
      const minH = Math.min(r.y1 - r.y0, it.y1 - it.y0);
      if (ov > minH * 0.5 && Math.abs(r.cy - it.cy) < Math.max(r.h, it.h) * 0.6) { target = r; break; }
    }
    if (!target) {
      target = { items: [], y0: it.y0, y1: it.y1, cy: it.cy, h: it.h };
      rows.push(target);
    }
    target.items.push(it);
    target.y0 = Math.min(target.y0, it.y0);
    target.y1 = Math.max(target.y1, it.y1);
    target.h = Math.max(target.h, it.h);
    target.cy = (target.y0 + target.y1) / 2;
  }
  const lines = [];
  for (const r of rows) {
    r.items.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    const first = lines.length;
    for (const it of r.items) {
      if (cur && it.x0 - cur.x1 > Math.max(cur.h, it.h) * 3) { lines.push(finishLine(cur)); cur = null; }
      if (!cur) cur = { items: [], x0: it.x0, x1: it.x1, y0: it.y0, y1: it.y1, h: it.h };
      cur.items.push(it);
      cur.x1 = Math.max(cur.x1, it.x1);
      cur.x0 = Math.min(cur.x0, it.x0);
      cur.y0 = Math.min(cur.y0, it.y0);
      cur.y1 = Math.max(cur.y1, it.y1);
      cur.h = Math.max(cur.h, it.h);
    }
    if (cur) lines.push(finishLine(cur));
    // how many separate segments share this row (≥ 2 = table row or columns)
    for (let k = first; k < lines.length; k++) lines[k].cols = lines.length - first;
  }
  // Reading order: top-to-bottom; for same row, left-to-right.
  lines.sort((a, b) => (Math.abs(a.cy - b.cy) < Math.min(a.h, b.h) * 0.5 ? a.x0 - b.x0 : a.cy - b.cy));
  lines.forEach((l, i) => { l.index = i; });
  return lines;
}

function finishLine(l) {
  l.cy = (l.y0 + l.y1) / 2;
  l.text = joinItems(l.items);
  // v1.6 style of the line (for heading detection): dominant font, bold / underline share, Word heading level.
  const fonts = new Map();
  let n = 0, nb = 0, nu = 0, hl = 0, nh = 0;
  for (const it of l.items) {
    const k = it.str.trim().length;
    if (!k) continue;
    n += k;
    fonts.set(it.font || '', (fonts.get(it.font || '') || 0) + k);
    if (it.b) nb += k;
    if (it.u) nu += k;
    if (it.hl) { nh += k; hl = hl ? Math.min(hl, it.hl) : it.hl; }
  }
  let best = '', bn = -1;
  for (const [f, c] of fonts) if (c > bn) { best = f; bn = c; }
  l.font = best;
  l.fontPure = n > 0 && bn / n >= 0.8;
  l.bold = n > 0 && nb / n >= 0.8;
  l.underline = n > 0 && nu / n >= 0.8;
  l.hl = n > 0 && nh / n >= 0.6 ? hl : 0;
  l.table = (l.items || []).some((it) => it.tb);
  return l;
}

export function joinItems(items, slices) {
  let out = '';
  let prev = null;
  items.forEach((it, i) => {
    const s = slices ? slices[i] : it.str;
    if (!s) return;
    if (prev && out && !/\s$/.test(out) && !/^\s/.test(s)) {
      const gap = it.x0 - prev.x1;
      if (gap > Math.max(prev.h, it.h) * 0.22 && !KH_COMBINING.test(s[0])) out += ' ';
    }
    out += s;
    prev = it;
  });
  return out.replace(/\s+/g, ' ').trim();
}

/** Group lines into paragraphs using vertical gaps, indentation and headings. */
export function groupParagraphs(lines) {
  const paras = [];
  let cur = null;
  const gaps = [];
  for (let i = 1; i < lines.length; i++) {
    const g = lines[i].y0 - lines[i - 1].y1;
    if (g > -lines[i].h && g < lines[i].h * 2) gaps.push(g);
  }
  gaps.sort((a, b) => a - b);
  const typicalGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  for (const l of lines) {
    let newPara = !cur;
    if (cur) {
      const last = cur.lines[cur.lines.length - 1];
      const gap = l.y0 - last.y1;
      const sameColumn = l.x0 < last.x1 && l.x1 > last.x0;
      if (!sameColumn) newPara = true;
      else if (gap > typicalGap + Math.max(l.h, last.h) * 0.45) newPara = true;
      else if (HEADING.test(l.text)) newPara = true;
      // v1.6: a numbered line ("១.២. …", "II. …", "ក. …") or a change of text style starts a new block,
      // so a heading is never glued to the body text that follows it.
      else if (NUMBERED.test(l.text)) newPara = true;
      else if (l.fontPure && last.fontPure && (l.font !== last.font || l.bold !== last.bold || Math.abs(l.h - last.h) > Math.max(l.h, last.h) * 0.12)) newPara = true;
      else if (HEADING.test(last.text) && last.text.length < 60) newPara = true;
      else if (l.x0 - cur.x0 > l.h * 1.2 && /[។៕!?.:]\s*$/.test(last.text)) newPara = true; // indented first line
    }
    if (newPara) {
      cur = { lines: [], x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 };
      paras.push(cur);
    }
    cur.lines.push(l);
    cur.x0 = Math.min(cur.x0, l.x0); cur.x1 = Math.max(cur.x1, l.x1);
    cur.y0 = Math.min(cur.y0, l.y0); cur.y1 = Math.max(cur.y1, l.y1);
    l.para = paras.length - 1;
  }
  for (const p of paras) p.text = p.lines.map((l) => l.text).join(' ');
  return paras;
}

/**
 * Decide whether extracted text can be trusted. Unreliable text happens with
 * scanned pages, legacy (non-Unicode, e.g. Limon) Khmer fonts, or fonts
 * without a proper ToUnicode map.
 */
export function assessQuality(text, itemCount) {
  const compact = text.replace(/\s+/g, '');
  const n = compact.length;
  const kh = countMatches(compact, KHMER);
  const lat = countMatches(compact, LATIN);
  const bad = countMatches(compact, BAD);
  const sym = countMatches(compact, LATIN1_SYMBOLS);
  let reason = 'ok';
  if (n < 25 || itemCount < 2) reason = 'no_text';
  else if (bad / n > 0.03) reason = 'garbled';
  else if (kh / n < 0.15 && sym / n > 0.03) reason = 'legacy_font';
  else if (kh / n < 0.15 && lat / n > 0.4 && mixedCaseRatio(text) > 0.18) reason = 'legacy_font';
  else if (kh > 0 && invalidKhmerRatio(compact) > 0.08) reason = 'broken_khmer';
  return { reliable: reason === 'ok', reason, khmerRatio: n ? kh / n : 0 };
}

function mixedCaseRatio(text) {
  const words = text.split(/\s+/).filter((w) => /^[A-Za-z]{3,}$/.test(w));
  if (words.length < 5) return 0;
  const weird = words.filter((w) => /[a-z][A-Z]/.test(w)).length;
  return weird / words.length;
}

/** Share of Khmer sequences that cannot occur in correctly encoded text. */
export function invalidKhmerRatio(s) {
  let bad = 0, total = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x1780 || c > 0x17FF) continue;
    total++;
    const prev = i > 0 ? s.charCodeAt(i - 1) : 0;
    const prevIsKhmerBase = prev >= 0x1780 && prev <= 0x17B3;
    const prevIsKhmer = prev >= 0x1780 && prev <= 0x17DD;
    // Coeng must be followed by a consonant.
    if (c === 0x17D2) {
      const nx = s.charCodeAt(i + 1);
      if (!(nx >= 0x1780 && nx <= 0x17A2)) bad++;
    }
    // Dependent vowels / signs need a preceding Khmer character.
    if (c >= 0x17B6 && c <= 0x17D1 && !prevIsKhmer) bad++;
    if (c >= 0x17B6 && c <= 0x17C5 && prev >= 0x17B6 && prev <= 0x17C5 && !prevIsKhmerBase) {
      // two dependent vowels in a row (rare in valid text)
      bad += 0.5;
    }
  }
  return total ? bad / total : 0;
}

export function isHeading(text) { return HEADING.test(text); }

/** Find the nearest article/chapter heading before a line index (this page). */
export function headingBefore(model, lineIndex) {
  let article = '', chapter = '';
  for (let i = Math.min(lineIndex, model.lines.length - 1); i >= 0; i--) {
    const t = model.lines[i].text;
    if (!article && /^\s*(មាត្រា|Article)/i.test(t)) article = t.slice(0, 160);
    if (!chapter && /^\s*(ជំពូក|Chapter|ផ្នែក|Section)/i.test(t)) chapter = t.slice(0, 160);
    if (article && chapter) break;
  }
  return { article, chapter };
}

/** Text model for a page with no text (photographs / scans). */
export function emptyTextModel(W, H) {
  return { items: [], lines: [], paras: [], fullText: '', reliable: false, reason: 'no_text', khmerRatio: 0, wPts: W, hPts: H };
}

/**
 * Text model for an HTML page (Word / ODT / RTF / TXT), measured from the live
 * layout: exact Unicode text with on-screen geometry, in page units.
 * @param contentEl the page's HTML content (scaled with CSS transform)
 * @param pageEl    the page box (its on-screen rect = W×H page units)
 */
export function buildDomTextModel(contentEl, pageEl, W, H) {
  const pr = pageEl.getBoundingClientRect();
  const kx = W / (pr.width || 1), ky = H / (pr.height || 1);
  const items = [];
  const walker = document.createTreeWalker(contentEl, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const styles = new Map();
  let st = null;
  const styleOf = (el) => {
    let v = styles.get(el);
    if (v) return v;
    const cs = getComputedStyle(el);
    const b = (parseInt(cs.fontWeight, 10) || 400) >= 600;
    let hl = 0;
    const h = el.closest('h1, h2, h3, h4, h5, h6, [class*="eading"], [class*="itle"]');
    if (h && contentEl.contains(h)) {
      const m = /^H([1-6])$/.exec(h.tagName) || /heading[\s_-]?([1-6])/i.exec(h.className || '');
      hl = m ? +m[1] : (/(^|[\s_-])title($|[\s_-])/i.test(h.className || '') ? 1 : 0);
    }
    v = { tb: !!el.closest('td, th'), b, u: /underline/.test(cs.textDecorationLine || cs.textDecoration || ''), hl, font: (b ? 'B:' : 'R:') + Math.round(parseFloat(cs.fontSize) || 0) + ':' + (cs.fontFamily || '').split(',')[0] };
    styles.set(el, v);
    return v;
  };
  const push = (str, r0) => {
    const t = str.replace(/\s+/g, ' ');
    if (!t.trim()) return;
    const x0 = (r0.left - pr.left) * kx, x1 = (r0.right - pr.left) * kx;
    const y0 = (r0.top - pr.top) * ky, y1 = (r0.bottom - pr.top) * ky;
    const h = (y1 - y0) / 1.27;
    items.push({ str: t, x0, x1, y0, y1, h, cy: (y0 + y1) / 2, eol: false, font: st.font, b: st.b, u: st.u, hl: st.hl, tb: st.tb });
  };
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.nodeValue;
    if (!text || !text.trim()) continue;
    const pe = node.parentElement;
    if (!pe || pe.closest('style, script')) continue;
    st = styleOf(pe);
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rects.length) continue;
    if (rects.length === 1) { push(text, rects[0]); continue; }
    // The node wraps over several lines: split it at line changes (per character).
    let start = 0, cur = null;
    for (let i = 0; i < text.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (!r || r.width === 0) continue;
      if (cur && Math.abs(r.top - cur.top) > Math.min(r.height, cur.bottom - cur.top) * 0.5 && r.left < cur.right) {
        push(text.slice(start, i), cur);
        start = i;
        cur = null;
      }
      cur = cur ? { left: Math.min(cur.left, r.left), right: Math.max(cur.right, r.right), top: Math.min(cur.top, r.top), bottom: Math.max(cur.bottom, r.bottom) } : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }
    if (cur) push(text.slice(start), cur);
  }
  const lines = groupLines(items);
  const paras = groupParagraphs(lines);
  const fullText = paras.map((p) => p.text).join('\n\n');
  const quality = assessQuality(fullText, items.length);
  return { items, lines, paras, fullText, ...quality, wPts: W, hPts: H };
}
