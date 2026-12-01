// Document outline (table of contents) detection — v1.6. Runs on the device, no AI.
//
// Works on the whole document, not line by line: every line that could be a heading is
// scored from several independent signals (numbering, font size, bold / different font,
// underline, Word heading style, spacing, alignment, length, punctuation), then checked
// against the document (repeated headers/footers, numbering sequences, parent/child
// numbers, list-like runs, tables, letterheads). Only headings above a confidence
// threshold are kept — fewer, accurate entries rather than a cluttered list.
//
//   lineRecords(model, page)      → compact per-line features for one page
//   buildOutline(pages, opts)     → [{id, level, label, title, page, y0, y1, conf, source}]
//   parseNumber(text)             → numbering at the start of a line
//   treeOf(entries)               → parent index for each entry (by level)

const C = String.fromCharCode;
const KH_DIGITS = '០១២៣៤៥៦៧៨៩';
const toArabic = (s) => s.replace(/[០-៩]/g, (d) => KH_DIGITS.indexOf(d));
const KH_LETTERS = 'កខគឃងចឆជឈញដឋឌឍណតថទធនបផពភមយរលវសហឡអ';
const LEADING_DEBRIS = new RegExp('^[\\s' + C(0x17B4) + '-' + C(0x17D3) + C(0x17DD) + C(0x200B) + '-' + C(0x200D) + ']+');
const SENT_END = /[។៕;,:៖]\s*$/;
const MOTTO = /ព្រះរាជាណាចក្រកម្ពុជា|ជាតិ\s*សាសនា\s*ព្រះមហាក្សត្រ|kingdom of cambodia|nation\s+religion\s+king/i;
const DATE_REF = /^(លេខ|ថ្ងៃ|រាជធានី|ធ្វើនៅ|No\.?|Ref\.?|Date)\b|ថ្ងៃទី\s*[0-9០-៩]+.{0,12}ខែ|ឆ្នាំ\s*[0-9០-៩]{4}\s*$|^[0-9០-៩]{1,2}[/.\-][0-9០-៩]{1,2}[/.\-][0-9០-៩]{2,4}/;
const PAGE_NO = /^[\s\-–—|]*(ទំព័រ|page|p\.)?\s*[0-9០-៩ivxlc]{1,4}(\s*(\/|នៃ|of)\s*[0-9០-៩]{1,4})?[\s\-–—|]*$/i;

// Keyword headings (laws, sub-decrees, prakas…): [regex, rank, leaf]
const KEYWORDS = [
  [/^(គន្ថី|លន្តិកៈ|ភាគ)\s*(ទី)?\s*[០-៩0-9ក-អIVXLC]+/, 0],
  [/^(មាតិកា|ជំពូក)\s*(ទី)?\s*[០-៩0-9ក-អIVXLC]+/, 1],
  [/^ផ្នែក\s*(ទី)?\s*[០-៩0-9ក-អIVXLC]+/, 2],
  [/^(កថាភាគ|អនុផ្នែក)\s*(ទី)?\s*[០-៩0-9ក-អ]+/, 3],
  [/^(មាត្រា|ប្រការ)\s*[០-៩0-9]+\s*(ថ្មី|ពីរ|បី|ស្ទួន)?/, 9],
  [/^(ឧបសម្ព័ន្ធ|តារាង)\s*(ទី)?\s*[០-៩0-9ក-អIVXLC]*/, 1],
  [/^(book|part|title)\s+[0-9ivxlc]+/i, 0],
  [/^chapter\s+[0-9ivxlc]+/i, 1],
  [/^section\s+[0-9ivxlc]+/i, 2],
  [/^article\s+[0-9]+/i, 9],
  [/^(annex|appendix)\s*[0-9a-zivxlc]*/i, 1],
];

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
function romanValue(s) {
  let v = 0;
  for (let i = 0; i < s.length; i++) { const a = ROMAN[s[i]], b = ROMAN[s[i + 1]] || 0; if (!a) return 0; v += a < b ? -a : a; }
  // reject malformed strings such as "IIII" or "VX"
  return v > 0 && v < 60 && toRoman(v) === s ? v : 0;
}
function toRoman(n) {
  let out = '';
  for (const [v, r] of [[50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { out += r; n -= v; }
  return out;
}

/**
 * Numbering at the start of a line.
 * @returns {{kind:'key'|'dec'|'roman'|'kh'|'lat', label:string, rest:string, nums:number[], rank?:number, depth:number}|null}
 */
export function parseNumber(text) {
  const t = String(text || '').replace(LEADING_DEBRIS, '');
  for (const [re, rank] of KEYWORDS) {
    const m = t.match(re);
    if (m) return { kind: 'key', label: m[0].replace(/\s+/g, ' ').trim(), rest: t.slice(m[0].length).replace(/^[\s.\-–—:៖]+/, '').trim(), nums: [parseInt(toArabic((m[0].match(/[0-9០-៩]+/) || ['0'])[0]), 10)], rank, depth: 1 };
  }
  let m = t.match(/^([0-9០-៩]{1,3}(?:\.[0-9០-៩]{1,3}){0,4})([.)]|\s*[\-–—])?\s+(\S.*)$/);
  if (m) {
    const nums = toArabic(m[1]).split('.').map((x) => parseInt(x, 10));
    // "2026 ..." or "15 នាក់" are quantities, not section numbers: a bare number needs a dot/bracket
    if (nums.length === 1 && !m[2]) return null;
    if (nums.some((x) => x > 199) || (nums.length === 1 && nums[0] > 99)) return null;
    return { kind: 'dec', label: m[1] + '.', rest: m[3].trim(), nums, depth: nums.length };
  }
  m = t.match(/^([IVXLC]{1,6})([.)]|\s*[\-–—])\s+(\S.*)$/);
  if (m && romanValue(m[1])) return { kind: 'roman', label: m[1] + '.', rest: m[3].trim(), nums: [romanValue(m[1])], depth: 1 };
  m = t.match(/^([ក-អ])([.)]|\s*[\-–—])\s+(\S.*)$/);
  if (m) return { kind: 'kh', label: m[1] + '.', rest: m[3].trim(), nums: [KH_LETTERS.indexOf(m[1]) + 1], depth: 1 };
  m = t.match(/^([A-Z])([.)])\s+(\S.*)$/);
  if (m) return { kind: 'lat', label: m[1] + '.', rest: m[3].trim(), nums: [m[1].charCodeAt(0) - 64], depth: 1 };
  return null;
}

function clip(s, n) {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n).trim() + '…' : s;
}
// running headers differ only in their page number; a numbered heading ("ជំពូកទី ៣") is never treated as one
const normRepeat = (s) => (parseNumber(s) ? s : s.replace(/[0-9០-៩]+/g, '#')).replace(/\s+/g, ' ').trim();

/** Compact features of every line of a page (kept with the search index). */
export function lineRecords(model, page) {
  if (!model || !model.lines) return [];
  const W = model.wPts, H = model.hPts, L = model.lines;
  return L.map((l, i) => {
    const prev = L[i - 1], next = L[i + 1];
    return {
      page, i, text: l.text, x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, h: l.h, W, H,
      font: l.font || '', pure: l.fontPure !== false, bold: !!l.bold, ul: !!l.underline, hl: l.hl || 0,
      cols: l.table ? Math.max(2, l.cols || 1) : (l.cols || 1), para: l.para,
      first: !prev || prev.para !== l.para, last: !next || next.para !== l.para,
      gapA: prev ? l.y0 - prev.y1 : 99, gapB: next ? next.y0 - l.y1 : 99,
    };
  });
}

function mode(values, weight) {
  const m = new Map();
  values.forEach((v, i) => m.set(v, (m.get(v) || 0) + (weight ? weight[i] : 1)));
  let best = null, bn = -1;
  for (const [v, n] of m) if (n > bn) { best = v; bn = n; }
  return best;
}

/**
 * Build the outline of a document.
 * @param {Array<Array>} pages  lineRecords() per page (missing / empty pages allowed)
 * @param {{fontNames?:Map<string,string>, max?:number}} opts  real font names when known
 */
export function buildOutline(pages, opts = {}) {
  const all = [];
  for (const pg of pages) if (pg) for (const l of pg) if (l.text && l.text.trim()) all.push(l);
  if (!all.length) return [];
  const nPages = pages.length;

  // ---- document statistics
  const sizes = all.map((l) => Math.round(l.h * 2) / 2), wts = all.map((l) => l.text.length);
  const bodyH = mode(sizes, wts) || 10;
  const bodyFont = mode(all.map((l) => l.font), wts);
  const lefts = all.filter((l) => l.text.length > 40).map((l) => Math.round(l.x0 / 4) * 4);
  const bodyLeft = lefts.length ? mode(lefts) : Math.min(...all.map((l) => l.x0));
  const rights = all.filter((l) => l.text.length > 40).map((l) => Math.round(l.x1 / 4) * 4);
  const bodyRight = rights.length ? mode(rights) : Math.max(...all.map((l) => l.x1));
  const gaps = all.map((l) => l.gapA).filter((g) => g > -bodyH && g < bodyH * 2.5).sort((a, b) => a - b);
  const lineGap = gaps.length ? gaps[Math.floor(gaps.length * 0.4)] : bodyH * 0.4;
  const isBoldFont = (f) => { const n = opts.fontNames && opts.fontNames.get(f); return !!n && /bold|black|heavy|semibold|demi|muol|moul/i.test(n); };

  // ---- repeated page headers / footers and page numbers
  const edge = new Map();
  for (const l of all) {
    const inEdge = l.y1 < l.H * 0.1 || l.y0 > l.H * 0.9;
    if (!inEdge) continue;
    const k = normRepeat(l.text);
    if (!edge.has(k)) edge.set(k, new Set());
    edge.get(k).add(l.page);
  }
  const repeatMin = Math.max(3, Math.ceil(nPages * 0.3));
  const isFurniture = (l) => {
    const inEdge = l.y1 < l.H * 0.1 || l.y0 > l.H * 0.9;
    if (!inEdge) return false;
    if (PAGE_NO.test(l.text)) return true;
    const s = edge.get(normRepeat(l.text));
    return !!s && s.size >= Math.min(repeatMin, Math.max(2, nPages - 1)) && nPages > 2;
  };

  // ---- candidates: first line of a block (or any line that starts with a keyword heading)
  const cands = [];
  const byKey = new Map(all.map((l) => [l.page + ':' + l.i, l]));
  for (const l of all) {
    if (isFurniture(l)) continue;
    const num = parseNumber(l.text);
    if (!l.first && !(num && num.kind === 'key')) continue;
    const text = l.text.replace(LEADING_DEBRIS, '').trim();
    if (text.length < 2) continue;
    // A heading that wraps: its first line runs to the right margin and the next line has the same
    // style. A line that stops short of the margin ends the heading (body text glued below it is not part of it).
    const reaches = (x) => x.x1 > bodyRight - x.W * 0.07;
    const block = [l];
    let runsOn = false;
    for (let k = l.i + 1; reaches(block[block.length - 1]); k++) {
      const n = byKey.get(l.page + ':' + k);
      if (!n || n.para !== l.para || isFurniture(n) || n.font !== l.font || n.bold !== l.bold || Math.abs(n.h - l.h) > l.h * 0.12) break;
      if (block.length >= 3) { runsOn = true; break; }
      block.push(n);
    }
    const blockLines = runsOn ? 9 : block.length;
    const lastLine = block[block.length - 1];
    const full = block.map((b) => b.text.trim()).join(' ');
    const sizeR = l.h / bodyH;
    const diffFont = l.pure && l.font !== bodyFont;
    const bold = l.bold || (l.pure && isBoldFont(l.font));
    const styled = bold || diffFont || sizeR >= 1.12 || l.hl > 0 || l.ul;
    const sym = (q) => Math.abs((q.x0 + q.x1) / 2 - q.W / 2) < q.W * 0.06;
    const narrowC = (q) => sym(q) && (q.x1 - q.x0) < q.W * 0.72 && q.x0 > bodyLeft + q.W * 0.04;
    // centred: a short centred line, or a wrapped centred title (full first line, short centred last line)
    const centred = narrowC(l) || (blockLines > 1 && blockLines <= 3 && sym(l) && lastLine && narrowC(lastLine));
    const c = { l, num, text, full, blockLines, lastLine, sizeR, bold, diffFont, styled, centred, score: 0, why: [] };
    const add = (v, w) => { c.score += v; c.why.push(w + (v >= 0 ? '+' : '') + v); };

    // --- articles ("មាត្រា ១២.- …") are leaf entries: the number is what matters, whatever follows on the line
    if (num && num.kind === 'key' && num.rank === 9) {
      const after = text.slice(text.search(/[0-9០-៩]/)).replace(/^[0-9០-៩]+\s*(ថ្មី|ពីរ|បី|ស្ទួន)?/, '').trim();
      const marked = after === '' || /^[.\-–—:៖]/.test(after);
      c.score = marked && l.cols <= 1 ? (l.first ? 7 : 5.5) : 0;
      c.why.push('article');
      c.blockLines = 1; c.full = text;
      cands.push(c);
      continue;
    }
    // --- positive signals
    if (num) add(num.kind === 'key' ? 4 : num.kind === 'dec' ? (num.depth > 1 ? 2.6 : 2.1) : 1.6, 'num');
    if (l.hl) add(5, 'word');
    if (bold) add(2, 'bold'); else if (diffFont) add(1.4, 'font');
    if (sizeR >= 1.3) add(3, 'size'); else if (sizeR >= 1.12) add(2, 'size');
    if (l.ul) add(1, 'ul');
    if (l.gapA > lineGap + bodyH * 0.45) add(1, 'gapA');
    if (lastLine.gapB > lineGap + bodyH * 0.45) add(0.4, 'gapB');
    if (centred && !num) add(1, 'centre');
    // --- shape of the text
    const len = (blockLines <= 3 ? full : text).length;
    if (blockLines <= 3 && len <= 130) add(1, 'short'); else if (blockLines > 3 || len > 220) add(-4, 'long');
    const endTxt = blockLines <= 3 ? lastLine.text : l.text;
    if (SENT_END.test(endTxt)) add(/[។៕]\s*$/.test(endTxt) ? -2.6 : -1.6, 'sentence'); else add(1, 'nostop');
    if (blockLines > 1 && blockLines <= 3 && !styled) add(-1.5, 'wrap');   // unstyled text over several full lines reads as a paragraph
    // --- things that are not headings
    if (l.cols > 1) add(-3.2, 'table');
    if (l.y1 < l.H * 0.06 || l.y0 > l.H * 0.94) add(-3, 'margin');
    if (MOTTO.test(text)) add(-6, 'motto');
    if (DATE_REF.test(num && num.kind !== 'key' ? '' : text) || (num && /ថ្ងៃទី\s*[0-9០-៩]+.{0,12}ខែ/.test(text))) add(-4, 'date');
    if (/^[\s\d០-៩.,\-–—/()%]+$/.test(text)) add(-6, 'digits');
    if (!num && !styled) add(-3, 'plain');
    if (!num && /^[•\-–—*○●▪■✓]/.test(text)) add(-4, 'bullet');
    if (!num && text.length < 4) add(-2, 'tiny');
    if (num && num.kind !== 'key' && num.rest.length < 2) add(-3, 'norest');
    // lower-case latin start after "A." etc. is usually a sentence fragment / initials
    if (num && num.kind === 'lat' && /^[a-z]/.test(num.rest) && !styled) add(-1.5, 'lat');
    cands.push(c);
  }

  // ---- letterhead: unnumbered centred lines at the top of page 1 before the first numbered heading
  const firstNum = cands.find((c) => c.num);
  for (const c of cands) {
    if (c.l.page !== 0 || c.num) continue;
    const before = !firstNum || firstNum.l.page > 0 || c.l.y0 < firstNum.l.y0;
    if (before && c.l.y0 < c.l.H * 0.3 && c.sizeR < 1.25) { c.score -= 2; c.why.push('letterhead-2'); }
  }

  const lastOfPara = (l) => { let k = l.i; while (byKey.get(l.page + ':' + (k + 1)) && byKey.get(l.page + ':' + (k + 1)).para === l.para) k++; return k; };
  // ---- numbered lists inside the text: consecutive, unstyled, same kind, counting up with nothing between
  const numbered = cands.filter((c) => c.num && c.num.kind !== 'key');
  for (let i = 0; i < numbered.length; i++) {
    const a = numbered[i], b = numbered[i + 1];
    if (!b) continue;
    const aEnd = lastOfPara(a.l);
    const counts = b.num.nums[b.num.nums.length - 1] === a.num.nums[a.num.nums.length - 1] + 1;     // 1 → 2 → 3: the same list
    const adjacent = counts && b.l.page === a.l.page && b.l.i === aEnd + 1 && a.num.kind === b.num.kind && a.num.depth === b.num.depth;
    if (adjacent && !a.styled && !b.styled) {
      for (const c of [a, b]) if (!c.list) { c.list = true; c.score -= 3; c.why.push('list-3'); }
    }
  }
  // a numbered item whose own block is a multi-line sentence is a numbered paragraph
  for (const c of numbered) if (!c.styled && c.blockLines >= 2 && SENT_END.test(c.lastLine.text) && !c.list) { c.score -= 1.5; c.why.push('para-1.5'); }

  // ---- style consistency per numbering family: if most confident members are styled, unstyled ones are list items
  const fam = new Map();
  for (const c of numbered) { const k = c.num.kind + c.num.depth; if (!fam.has(k)) fam.set(k, []); fam.get(k).push(c); }
  for (const list of fam.values()) {
    const strong = list.filter((c) => c.score >= 4.2);
    if (strong.length >= 2 && strong.filter((c) => c.styled).length / strong.length >= 0.6) {
      for (const c of list) if (!c.styled) { c.score -= 2.5; c.why.push('family-2.5'); }
    }
  }

  // ---- numbering sequences and parent / child relations (in reading order)
  const lastAt = new Map();     // kind+depth+prefix -> last number
  const seen = new Set();       // decimal paths that exist ("1", "1.2")
  for (const c of numbered) {
    if (c.score < 2.5) continue;
    const n = c.num;
    if (n.kind === 'dec') {
      const path = n.nums.join('.'), parent = n.nums.slice(0, -1).join('.');
      const key = 'dec' + n.depth + '|' + parent;
      const prev = lastAt.get(key);
      const last = n.nums[n.nums.length - 1];
      if (n.depth > 1) { if (seen.has(parent)) { c.score += 1.2; c.why.push('parent+1.2'); } else { c.score -= 0.8; c.why.push('orphan-0.8'); } }
      if (prev === undefined ? last === 1 : last === prev + 1) { c.score += 1; c.why.push('seq+1'); } else if (prev !== undefined && last <= prev && !c.styled) { c.score -= 1.2; c.why.push('restart-1.2'); }
      if (c.score >= 4.2) { lastAt.set(key, last); seen.add(path); }
    } else {
      const key = n.kind;
      const prev = lastAt.get(key);
      if (prev === undefined ? n.nums[0] === 1 : n.nums[0] === prev + 1) { c.score += 1; c.why.push('seq+1'); } else if (prev === undefined && n.nums[0] > 2) { c.score -= 1.5; c.why.push('nostart-1.5'); }
      if (c.score >= 4.2) lastAt.set(key, n.nums[0] === 1 || prev === undefined ? n.nums[0] : Math.max(prev, n.nums[0]));
    }
  }
  // a single lettered / roman "heading" in the whole document is almost never a real section
  for (const k of ['roman', 'kh', 'lat']) {
    const g = numbered.filter((c) => c.num.kind === k && c.score >= 4.2);
    if (g.length === 1 && !g[0].styled) { g[0].score -= 2; g[0].why.push('single-2'); }
  }

  // ---- keep confident headings; tighten the threshold if the list would be cluttered
  // (explicit keyword headings — chapter, section, article — are never dropped for being numerous)
  const isKey = (c) => !!(c.num && c.num.kind === 'key');
  let threshold = 4.2;
  let kept = cands.filter((c) => c.score >= threshold);
  const cap = opts.max || Math.max(40, Math.round(nPages * 2.5));
  while (kept.filter((c) => !isKey(c)).length > cap && threshold < 7) { threshold += 0.6; kept = cands.filter((c) => c.score >= threshold || (isKey(c) && c.score >= 4.2)); }

  // ---- a keyword heading without a title takes the next short line as its title ("ជំពូកទី ១" / "បទប្បញ្ញត្តិទូទៅ")
  const keptSet = new Set(kept);
  const titled = new Map();
  for (const c of kept) {
    if (!(c.num && c.num.kind === 'key' && c.num.rank < 9 && !c.num.rest && c.blockLines === 1)) continue;
    const n = byKey.get(c.l.page + ':' + (c.l.i + 1));
    if (!n || n.text.length > 110 || /[។,]\s*$/.test(n.text) || parseNumber(n.text) || n.cols > 1) continue;
    titled.set(c, n);
    const other = cands.find((x) => x.l === n);
    if (other) keptSet.delete(other);
  }

  // ---- levels
  const final = cands.filter((c) => keptSet.has(c));
  const kinds = new Set(final.filter((c) => c.num).map((c) => (c.num.kind === 'key' ? 'key' + c.num.rank : c.num.kind)));
  const hasChapters = kinds.has('key0') || kinds.has('key1');
  const hasRoman = kinds.has('roman');
  let decBase = (hasChapters ? 2 : 1) + (hasRoman ? 1 : 0);
  if (hasChapters && hasRoman) decBase = 3;
  const sizeLevels = [...new Set(final.filter((c) => !c.num).map((c) => Math.round(c.sizeR * 10) / 10))].sort((a, b) => b - a);
  let lastLevel = 1, maxStruct = 1, lastStruct = 0;
  const sig = (c) => `${c.l.font}|${c.bold}|${Math.round(c.sizeR * 10)}`;
  const out = [];
  // In a document organised in chapters / parts, everything before the first one is the preamble
  // (issuing authority, "having seen …", formula words): unnumbered lines there are not sections.
  const firstStructAt = hasChapters ? final.findIndex((c) => c.num && c.num.kind === 'key' && c.num.rank <= 1) : -1;
  for (let fi = 0; fi < final.length; fi++) {
    const c = final[fi];
    let level;
    const n = c.num;
    if (n && n.kind === 'key') level = n.rank === 9 ? 9 : 1 + n.rank;
    else if (n && n.kind === 'roman') level = hasChapters ? 2 : 1;
    else if (n && n.kind === 'dec') level = decBase + n.depth - 1;
    else if (n) level = Math.min(6, (lastStruct || decBase - 1) + 1);     // ក. / A. sit directly under the last numbered heading
    else if (c.l.hl) level = c.l.hl;
    else if (c.sizeR >= 1.12) level = 1 + Math.min(1, sizeLevels.indexOf(Math.round(c.sizeR * 10) / 10));
    else {
      // unnumbered heading in body size (bold / other font): same level as numbered headings that look the same, else top level
      const twin = out.find((e) => e._sig === sig(c) && e.source === 'num');
      level = twin ? twin.level : 1;
    }
    const isTitle = !n && c.l.page === 0 && out.length === 0 && c.centred && c.sizeR >= 1.12;
    if (isTitle) level = 0;
    if (!n && !isTitle && fi < firstStructAt) continue;
    // A title set on several short centred lines ("ប្រកាស / ស្តីពី / …"): join the lines that follow in the same style.
    let titleMore = null;
    if (isTitle && c.blockLines === 1) {
      const symm = (q) => Math.abs((q.x0 + q.x1) / 2 - q.W / 2) < q.W * 0.06;
      let prev = c.l;
      for (let k = c.l.i + 1; k <= c.l.i + 4; k++) {
        const q = byKey.get('0:' + k);
        if (!q || !symm(q) || q.font !== c.l.font || Math.abs(q.h - c.l.h) > c.l.h * 0.12 || q.y0 - prev.y1 > c.l.h * 1.6 || parseNumber(q.text) || final.some((x) => x !== c && x.l === q)) break;
        (titleMore = titleMore || []).push(q); prev = q;
      }
    }
    if (n && (n.kind === 'roman' || n.kind === 'dec' || (n.kind === 'key' && n.rank < 9))) lastStruct = level;
    if (level !== 9) { lastLevel = level; maxStruct = Math.max(maxStruct, level); }
    const t = titled.get(c);
    const label = n ? n.label : '';
    let title = n ? (n.kind === 'key' ? n.rest : n.rest) : c.text;
    if (c.blockLines > 1 && c.blockLines <= 3 && !(n && n.kind === 'key' && n.rank === 9)) title = n ? c.full.replace(LEADING_DEBRIS, '').slice(c.text.length - n.rest.length) : c.full;
    if (t) title = t.text.trim();
    let y1 = t ? t.y1 : (c.blockLines <= 3 ? c.lastLine.y1 : c.l.y1);
    if (titleMore) { title = [c.text, ...titleMore.map((q) => q.text.trim())].join(' '); y1 = titleMore[titleMore.length - 1].y1; }
    out.push({
      level, label, title: clip(title || '', n && n.kind === 'key' && n.rank === 9 ? 70 : 160), page: c.l.page, y0: c.l.y0, y1, x0: c.l.x0,
      conf: Math.round(Math.min(1, c.score / 9) * 100) / 100, score: Math.round(c.score * 10) / 10,
      source: n ? (n.kind === 'key' ? 'key' : 'num') : (c.l.hl ? 'word' : 'style'), leaf: level === 9,
      docTitle: isTitle, _sig: sig(c),
    });
  }
  // An unnumbered heading at the very end with no paragraph under it is a signature block
  // ("រដ្ឋមន្ត្រី", a name, "កន្លែងទទួល"), not a section.
  while (out.length) {
    const e = out[out.length - 1];
    if (e.source !== 'style' && e.source !== 'word') break;
    if (e.docTitle) break;
    const after = all.filter((l) => (l.page > e.page || (l.page === e.page && l.y0 >= e.y1 - 1)) && !isFurniture(l));
    const hasBody = after.some((l) => (l.x1 - l.x0) > (bodyRight - bodyLeft) * 0.8 && l.text.length > 40);
    if (hasBody) break;
    out.pop();
  }
  // articles hang one level below the deepest structural heading that precedes them
  for (const e of out) if (e.level === 9) e.level = Math.min(7, maxStruct + 1);
  for (const e of out) delete e._sig;
  out.forEach((e, i) => { e.id = `${e.page}:${Math.round(e.y0)}:${hash(e.label + e.title)}`; e.order = i; });
  if (opts.debug) out.debug = cands;
  return out;
}

function lastNumLevel(out) {
  for (let i = out.length - 1; i >= 0; i--) if (out[i].source === 'num' && /[0-9០-៩IVXLC]/.test(out[i].label)) return out[i].level;
  return 0;
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

/** Parent index (or -1) of every entry, from the levels. */
export function treeOf(entries) {
  const parents = [], stack = [];
  entries.forEach((e, i) => {
    if (e.docTitle) { parents.push(-1); return; }
    while (stack.length && entries[stack[stack.length - 1]].level >= e.level) stack.pop();
    parents.push(stack.length ? stack[stack.length - 1] : -1);
    stack.push(i);
  });
  return parents;
}

/** The outline entry that contains a position (page, y in page units): the last heading at or before it. */
export function entryAt(entries, page, y) {
  let best = null;
  for (const e of entries) {
    if (e.page < page || (e.page === page && e.y0 <= y + 2)) best = e; else break;
  }
  return best;
}
