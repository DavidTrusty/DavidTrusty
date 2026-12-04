/**
 * Blocks → a real PDF file, generated on the device (no print dialog, no server).
 *
 * How Khmer is made correct:
 *  SHAPING   Every word is shaped by HarfBuzz (shaper.ts) with the font's own OpenType rules:
 *            coeng subscripts, the pre-base vowels (េ ែ ៃ) and the pre-base subscript ro drawn
 *            before the consonant, split vowels, and GPOS mark positioning. The PDF receives
 *            the resulting glyph ids and positions; the viewer does no shaping of its own.
 *  FONT      Kantumruy Pro (SIL Open Font License, already shipped with the app) Regular and
 *            Bold, embedded WHOLE as TrueType (CIDFontType2, Identity-H, FontFile2,
 *            Flate-compressed). It contains Latin letters too, so one font covers the document.
 *            Khmer OS Siemreap / Muol (named by the Word file) are not available to embed.
 *  POSITIONS Each glyph's HarfBuzz advance and x/y offset is written with TJ adjustments and
 *            text rise (Ts), so mark offsets are exactly HarfBuzz's.
 *  TEXT      Every line is wrapped in a marked-content span with /ActualText = the line's
 *            Unicode text (word breaks removed), so copying, searching and pdftotext return the
 *            real Khmer in logical order even though the glyphs are reordered. A ToUnicode map
 *            (glyph → character, for glyphs that map 1:1) is added as a fallback for readers that
 *            ignore ActualText.
 *  BREAKS    Lines break at spaces and at the Khmer word boundaries found by `breakKhmer`
 *            (never inside a cluster). A word longer than the line is cut between clusters.
 *  JUSTIFY   Paragraphs with Khmer share the slack between clusters (like Word's "Thai
 *            distributed" and CSS `text-justify: inter-character`); Latin-only lines stretch the
 *            spaces. The last line of a paragraph is not stretched.
 *
 * Layout follows html.ts / docx.ts: A4, margins 25 mm (30 mm left), 12 pt body with line height
 * 1.75, headings 12/14 pt bold, bullets, ruled tables for details and action items with the
 * header row repeated on each page, transcript lines with a 20 mm time column, the disclaimer
 * above a rule at the end, "ទំព័រ N" centred in the footer, and an optional running header.
 */
import type { Block } from './model';
import type { DocMeta } from './docx';
import { FOUR_COLUMNS } from './docx';
import { breakKhmer, hasKhmer, stripBreaks } from './khmerBreak';
import { createShaper } from './shaper';
import type { HbFont, ShapedGlyph, Shaper } from './shaper';
import { parseTtf } from './ttf';
import type { TtfInfo } from './ttf';

export interface PdfResources {
  /** bytes of harfbuzzjs/dist/harfbuzz.wasm */
  harfbuzzWasm: Uint8Array;
  /** a Khmer TrueType font (Kantumruy Pro Regular) */
  regular: Uint8Array;
  /** its bold face; without it the regular face is used for headings too */
  bold?: Uint8Array;
}

export interface PdfMeta extends DocMeta {
  /** optional small line printed at the top of every page ("" / absent = none) */
  runningHeader?: string;
  /** the shaper and fonts; absent = the loader registered with `setPdfResourceLoader` */
  resources?: PdfResources;
}

export const PDF_MIME = 'application/pdf';

let loader: (() => Promise<PdfResources>) | null = null;
/** Register how the app gets the .wasm and font bytes (see pdfAssets.ts). */
export function setPdfResourceLoader(fn: () => Promise<PdfResources>): void {
  loader = fn;
}

// ---- geometry (points) ----
const MM = 72 / 25.4;
export const PDF_PAGE = { width: 595.28, height: 841.89, top: 25 * MM, right: 25 * MM, bottom: 25 * MM, left: 30 * MM } as const;
const CONTENT_W = PDF_PAGE.width - PDF_PAGE.left - PDF_PAGE.right;
const BODY = 12;
const LH = 1.75;
const INDENT = 12.5 * MM;
const TIME_COL = 20 * MM;
const CELL_PAD_X = 5.4;
const CELL_PAD_Y = 3;

type RGB = [number, number, number];
const BLACK: RGB = [0, 0, 0];
const GREY: RGB = [0x59 / 255, 0x59 / 255, 0x59 / 255];
const RED: RGB = [0xc0 / 255, 0, 0];
const SHADE: RGB = [0xf2 / 255, 0xf2 / 255, 0xf2 / 255];
const RULE: RGB = [0x80 / 255, 0x80 / 255, 0x80 / 255];

interface Style { bold?: boolean; size: number; color: RGB; skew?: boolean }
interface Span { text: string; style: Style }

// ---- fonts ----

interface FontRes {
  name: 'F1' | 'F2';
  info: TtfInfo;
  hb: HbFont;
  used: Set<number>;
  /** glyph id → text it stands for, collected while shaping (ToUnicode) */
  cache: Map<string, G[]>;
  space: number;
}

interface G { gid: number; adv: number; dx: number; dy: number; cluster: number; newCluster: boolean }

const KHMER_CH = /[ក-៿᧠-᧿‌‍]/;

function shapeText(font: FontRes, text: string): G[] {
  const hit = font.cache.get(text);
  if (hit) return hit;
  const out: G[] = [];
  // script runs: Khmer and everything else (Latin, digits, punctuation)
  let start = 0;
  const flush = (end: number) => {
    if (end <= start) return;
    const part = text.slice(start, end);
    const khmer = KHMER_CH.test(part[0]);
    const glyphs: ShapedGlyph[] = font.hb.shape(part, khmer ? 'Khmr' : 'Latn', khmer ? 'km' : 'en');
    let prev = -1;
    for (const g of glyphs) {
      out.push({ gid: g.gid, adv: g.xAdvance, dx: g.xOffset, dy: g.yOffset, cluster: start + g.cluster, newCluster: g.cluster !== prev });
      prev = g.cluster;
      font.used.add(g.gid);
    }
    start = end;
  };
  for (let i = 1; i < text.length; i++) {
    if (KHMER_CH.test(text[i]) !== KHMER_CH.test(text[i - 1])) flush(i);
  }
  flush(text.length);
  if (out.length) out[0].newCluster = false;
  font.cache.set(text, out);
  return out;
}

// ---- line breaking ----

interface Box { kind: 'box'; style: Style; font: FontRes; glyphs: G[]; width: number; text: string }
interface Glue { kind: 'glue'; style: Style; width: number; space: boolean }
type Item = Box | Glue;
interface Line { items: Item[]; natural: number; indent: number; avail: number; last: boolean; khmer: boolean }

interface Fonts { regular: FontRes; bold: FontRes }

function boxOf(fonts: Fonts, text: string, style: Style): Box {
  const font = style.bold ? fonts.bold : fonts.regular;
  const glyphs = shapeText(font, text);
  const k = style.size / font.info.unitsPerEm;
  let w = 0;
  for (const g of glyphs) w += g.adv * k;
  return { kind: 'box', style, font, glyphs, width: w, text };
}

/** spans → boxes and glue. Glue = a space (stretchable) or a zero-width Khmer word break. */
function itemize(fonts: Fonts, spans: Span[]): Item[] {
  const items: Item[] = [];
  for (const span of spans) {
    const parts = breakKhmer(span.text).split(/( +|​)/);
    for (const part of parts) {
      if (!part) continue;
      if (part === '​') items.push({ kind: 'glue', style: span.style, width: 0, space: false });
      else if (part[0] === ' ') {
        const font = span.style.bold ? fonts.bold : fonts.regular;
        items.push({ kind: 'glue', style: span.style, width: (font.space * span.style.size) / font.info.unitsPerEm, space: true });
      } else items.push(boxOf(fonts, part, span.style));
    }
  }
  return items;
}

/** Cut a box that is wider than the line between clusters. */
function splitBox(b: Box, first: number, rest: number): Box[] {
  const k = b.style.size / b.font.info.unitsPerEm;
  const out: Box[] = [];
  let cur: G[] = [];
  let w = 0;
  let limit = first;
  let from = 0;
  const push = (to: number) => {
    if (!cur.length) return;
    const base = cur[0].cluster;
    out.push({ ...b, glyphs: cur.map((g, i) => ({ ...g, cluster: g.cluster - base, newCluster: i > 0 && g.newCluster })), width: w, text: b.text.slice(from, to) });
    from = to;
  };
  // group glyphs by cluster
  let i = 0;
  while (i < b.glyphs.length) {
    let j = i + 1;
    while (j < b.glyphs.length && !b.glyphs[j].newCluster) j++;
    const cw = b.glyphs.slice(i, j).reduce((s, g) => s + g.adv * k, 0);
    if (cur.length && w + cw > limit) {
      push(b.glyphs[i].cluster);
      cur = []; w = 0; limit = rest;
    }
    cur.push(...b.glyphs.slice(i, j));
    w += cw;
    i = j;
  }
  push(b.text.length);
  return out;
}

function breakLines(items: Item[], width: number, firstIndent: number): Line[] {
  const lines: Line[] = [];
  let cur: Item[] = [];
  let curW = 0;
  let pendingGlue: Glue | null = null;
  const avail = () => width - (lines.length === 0 ? firstIndent : 0);
  const finish = (last: boolean) => {
    lines.push({ items: cur, natural: curW, indent: lines.length === 0 ? firstIndent : 0, avail: avail(), last, khmer: cur.some((it) => it.kind === 'box' && hasKhmer(it.text)) });
    cur = []; curW = 0;
  };
  const queue = [...items];
  while (queue.length) {
    const it = queue.shift()!;
    if (it.kind === 'glue') { if (cur.length) pendingGlue = it; continue; }
    const glueW = pendingGlue ? pendingGlue.width : 0;
    if (cur.length && curW + glueW + it.width > avail() + 0.01) {
      finish(false);
      pendingGlue = null;
      queue.unshift(it);
      continue;
    }
    if (!cur.length && it.width > avail() + 0.01) {
      const pieces = splitBox(it, avail(), width);
      if (pieces.length > 1) {
        cur.push(pieces[0]); curW = pieces[0].width;
        finish(false);
        queue.unshift(...pieces.slice(1));
        continue;
      }
    }
    if (pendingGlue && cur.length) { cur.push(pendingGlue); curW += pendingGlue.width; }
    pendingGlue = null;
    cur.push(it);
    curW += it.width;
  }
  if (cur.length || !lines.length) finish(true);
  else lines[lines.length - 1].last = true;
  return lines;
}

// ---- PDF content helpers ----

const num = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
const rgb = (c: RGB) => `${num(c[0])} ${num(c[1])} ${num(c[2])}`;
const hex4 = (n: number) => n.toString(16).padStart(4, '0');

function utf16Hex(text: string): string {
  let s = 'FEFF';
  for (let i = 0; i < text.length; i++) s += hex4(text.charCodeAt(i)).toUpperCase();
  return `<${s}>`;
}

type Align = 'left' | 'center' | 'justify';

interface Page { ops: string[] }

class Writer {
  pages: Page[] = [];
  y = 0; // distance from the top of the page (points)
  pendingSpace = 0;
  private atTop = true;
  constructor(public fonts: Fonts, private onNewPage: (w: Writer) => void) { this.newPage(); }

  get page(): Page { return this.pages[this.pages.length - 1]; }
  get bottom(): number { return PDF_PAGE.height - PDF_PAGE.bottom; }
  get remaining(): number { return this.bottom - this.y; }
  get fullHeight(): number { return PDF_PAGE.height - PDF_PAGE.top - PDF_PAGE.bottom; }

  newPage(): void {
    this.pages.push({ ops: [] });
    this.y = PDF_PAGE.top;
    this.atTop = true;
    this.pendingSpace = 0;
    this.onNewPage(this);
  }

  /** vertical space before a block (collapses with the previous block's bottom margin) */
  space(before: number): void {
    const s = Math.max(before, this.pendingSpace);
    this.pendingSpace = 0;
    if (!this.atTop) this.y += s;
  }
  after(margin: number): void { this.pendingSpace = margin; }
  /** make sure `h` points fit, else start a new page (only if something is already on this one) */
  ensure(h: number): void {
    if (this.y + h > this.bottom + 0.01 && !this.atTop) this.newPage();
  }
  mark(): void { this.atTop = false; }

  // ---- drawing (top-down coordinates) ----
  rect(x: number, top: number, w: number, h: number, fill: RGB): void {
    this.page.ops.push(`q ${rgb(fill)} rg ${num(x)} ${num(PDF_PAGE.height - top - h)} ${num(w)} ${num(h)} re f Q`);
  }
  strokeRect(x: number, top: number, w: number, h: number): void {
    this.page.ops.push(`q 0.5 w 0 G ${num(x)} ${num(PDF_PAGE.height - top - h)} ${num(w)} ${num(h)} re S Q`);
  }
  hline(x: number, y: number, w: number, color: RGB): void {
    const py = PDF_PAGE.height - y;
    this.page.ops.push(`q 0.5 w ${rgb(color)} RG ${num(x)} ${num(py)} m ${num(x + w)} ${num(py)} l S Q`);
  }

  /** draw one line whose baseline is at `baseline` (top-down) starting at x */
  drawLine(line: Line, x: number, baseline: number, align: Align, page: Page = this.page): void {
    let extra = 0;
    let perGap = 0;
    let perSpace = 0;
    const slack = line.avail - line.natural;
    if (align === 'center') extra = slack / 2;
    else if (align === 'justify' && !line.last && slack > 0) {
      if (line.khmer) {
        let gaps = 0;
        line.items.forEach((it, i) => {
          if (it.kind === 'box') { for (const g of it.glyphs) if (g.newCluster) gaps++; }
          else if (i > 0) gaps++;
        });
        const size = line.items.find((i) => i.kind === 'box')?.style.size ?? BODY;
        if (gaps && slack / gaps <= size * 0.3) perGap = slack / gaps;
      } else {
        const spaces = line.items.filter((it) => it.kind === 'glue' && it.space).length;
        if (spaces && slack / spaces <= BODY * 2) perSpace = slack / spaces;
      }
    }
    const py = num(PDF_PAGE.height - baseline);
    let pen = x + line.indent + extra;
    let text = '';
    const ops: string[] = [];
    let font = '';
    let color = '';
    for (const it of line.items) {
      if (it.kind === 'glue') {
        pen += it.width + perGap + (it.space ? perSpace : 0);
        if (it.space) text += ' ';
        continue;
      }
      text += stripBreaks(it.text);
      const f = `/${it.font.name} ${num(it.style.size)} Tf`;
      if (f !== font) { ops.push(f); font = f; }
      const c = `${rgb(it.style.color)} rg`;
      if (c !== color) { ops.push(c); color = c; }
      ops.push(`1 0 ${it.style.skew ? '0.2' : '0'} 1 ${num(pen)} ${py} Tm`);
      ops.push(...glyphOps(it, perGap));
      pen += it.width;
      for (const g of it.glyphs) if (g.newCluster) pen += perGap;
    }
    if (!ops.length) return;
    page.ops.push(`/Span <</ActualText ${utf16Hex(text)}>> BDC BT ${ops.join(' ')} ET EMC`);
  }
}

/** TJ / Ts operators for one shaped box, see POSITIONS at the top of the file */
function glyphOps(b: Box, perGap: number): string[] {
  const upem = b.font.info.unitsPerEm;
  const k = 1000 / upem;
  const size = b.style.size;
  const out: string[] = [];
  let tj: (string | number)[] = [];
  let rise = 0;
  const pushNum = (n: number) => {
    if (Math.abs(n) < 0.005) return;
    const lastI = tj.length - 1;
    if (lastI >= 0 && typeof tj[lastI] === 'number') tj[lastI] = (tj[lastI] as number) + n;
    else tj.push(n);
  };
  const flush = () => {
    if (tj.some((t) => typeof t === 'string')) out.push(`[${tj.map((t) => (typeof t === 'number' ? num(t) : t)).join(' ')}] TJ`);
    else if (tj.length) {
      // only a move: show nothing, but keep the pen in step
      out.push(`[<0000> ${num((b.font.info.advances[0] * k) + (tj as number[]).reduce((s, n) => s + n, 0))}] TJ`);
      b.font.used.add(0);
    }
    tj = [];
  };
  for (const g of b.glyphs) {
    if (g.newCluster && perGap) pushNum((-perGap * 1000) / size);
    const r = (g.dy * size) / upem;
    if (Math.abs(r - rise) > 0.001) { flush(); out.push(`${num(r)} Ts`); rise = r; }
    if (g.dx) pushNum(-g.dx * k);
    tj.push(`<${hex4(g.gid)}>`);
    const w = Math.round(b.font.info.advances[g.gid] * k);
    pushNum(w + g.dx * k - g.adv * k);
  }
  flush();
  if (rise) out.push('0 Ts');
  return out;
}

// ---- blocks → pages ----

interface ParaOpts { width: number; indentFirst?: number; align: Align; lineHeight: number; size: number }

function paraLines(w: Writer, spans: Span[], o: ParaOpts): Line[] {
  return breakLines(itemize(w.fonts, spans), o.width, o.indentFirst ?? 0);
}

/** baseline position inside a line box of height lh for a font size (CSS half-leading model) */
function baselineIn(fonts: Fonts, lh: number, size: number): number {
  const i = fonts.regular.info;
  const asc = (i.ascender * size) / i.unitsPerEm;
  const desc = (-i.descender * size) / i.unitsPerEm;
  return (lh - (asc + desc)) / 2 + asc;
}

/** place paragraph lines, breaking pages between lines */
function placeLines(w: Writer, lines: Line[], x: number, o: ParaOpts): void {
  const base = baselineIn(w.fonts, o.lineHeight, o.size);
  for (const line of lines) {
    w.ensure(o.lineHeight);
    w.drawLine(line, x, w.y + base, o.align);
    w.mark();
    w.y += o.lineHeight;
  }
}

function paragraph(w: Writer, spans: Span[], o: ParaOpts & { x?: number; before?: number; after?: number }): void {
  w.space(o.before ?? 0);
  placeLines(w, paraLines(w, spans, o), PDF_PAGE.left + (o.x ?? 0), o);
  w.after(o.after ?? 0);
}

const body = (extra: Partial<Style> = {}): Style => ({ size: BODY, color: BLACK, ...extra });

interface CellSpec { text: string; bold?: boolean; shade?: boolean; align?: Align }

function table(w: Writer, widths: number[], rows: CellSpec[][], header: CellSpec[] | null): void {
  const lh = BODY * LH;
  const base = baselineIn(w.fonts, lh, BODY);
  const layout = (row: CellSpec[]) =>
    row.map((c, i) => paraLines(w, [{ text: c.text, style: body({ bold: c.bold }) }], { width: widths[i] - 2 * CELL_PAD_X, align: 'left', lineHeight: lh, size: BODY }));
  const headLines = header ? layout(header) : null;
  const rowHeight = (cells: Line[][]) => Math.max(1, ...cells.map((c) => c.length)) * lh + 2 * CELL_PAD_Y;

  /** draw lines [from, to) of every cell as one row segment at w.y */
  const drawRow = (spec: CellSpec[], cells: Line[][], from: number, to: number) => {
    const h = (to - from) * lh + 2 * CELL_PAD_Y;
    let x = PDF_PAGE.left;
    spec.forEach((c, i) => {
      if (c.shade) w.rect(x, w.y, widths[i], h, SHADE);
      cells[i].slice(from, to).forEach((line, n) => {
        w.drawLine(line, x + CELL_PAD_X, w.y + CELL_PAD_Y + n * lh + base, c.align ?? 'left');
      });
      w.strokeRect(x, w.y, widths[i], h);
      x += widths[i];
    });
    w.mark();
    w.y += h;
  };
  const drawHeader = () => { if (header && headLines) drawRow(header, headLines, 0, Math.max(1, ...headLines.map((c) => c.length))); };

  w.space(0);
  const headH = headLines ? rowHeight(headLines) : 0;
  const first = rows.length ? rowHeight(layout(rows[0])) : 0;
  // the header row never stands alone at the foot of a page: it goes with the whole first row
  // (or as much of it as a page can hold)
  w.ensure(headH + Math.min(first, w.fullHeight - headH));
  drawHeader();
  for (const spec of rows) {
    const cells = layout(spec);
    const total = Math.max(1, ...cells.map((c) => c.length));
    let from = 0;
    while (from < total) {
      const fitLines = Math.floor((w.remaining - 2 * CELL_PAD_Y + 0.01) / lh);
      const rest = total - from;
      // a row is kept whole when it fits on a fresh page; else it is cut between lines
      const fresh = Math.floor((w.fullHeight - headH - 2 * CELL_PAD_Y) / lh);
      if (fitLines >= rest) { drawRow(spec, cells, from, total); from = total; }
      else if (rest <= fresh || fitLines < 1) { w.newPage(); drawHeader(); }
      else { drawRow(spec, cells, from, from + fitLines); from += fitLines; w.newPage(); drawHeader(); }
    }
  }
  w.after(6);
}

function tableWidths(n: number): number[] {
  return n === 4 ? FOUR_COLUMNS.map((f) => CONTENT_W * f) : columnWidths(n, n === 3 ? 0.5 : 1 / n);
}

function columnWidths(n: number, first: number): number[] {
  if (n <= 1) return [CONTENT_W];
  const a = CONTENT_W * first;
  const rest = (CONTENT_W - a) / (n - 1);
  return [a, ...Array.from({ length: n - 1 }, () => rest)];
}

/** the height the start of a block needs (keep a heading with what follows) */
function firstLineHeight(w: Writer, b: Block | undefined): number {
  if (!b) return 0;
  const lh = BODY * LH;
  if (b.t === 'meta' || b.t === 'table') {
    const n = b.t === 'meta' ? 2 : Math.max(1, b.head.length);
    const widths = b.t === 'meta' ? columnWidths(2, 0.28) : tableWidths(n);
    const rowH = (cells: string[], bold: boolean) =>
      Math.max(1, ...cells.map((c, i) => paraLines(w, [{ text: c, style: body({ bold }) }], { width: widths[i] - 2 * CELL_PAD_X, align: 'left', lineHeight: lh, size: BODY }).length)) * lh + 2 * CELL_PAD_Y;
    const first = b.t === 'meta' ? (b.rows[0] ? rowH([...b.rows[0]], false) : 0) : rowH(b.head, true) + (b.rows[0] ? rowH(b.rows[0], false) : 0);
    return Math.min(first, w.fullHeight / 2);
  }
  return lh * 2;
}

function renderBlocks(w: Writer, blocks: Block[], lang: 'km' | 'en'): void {
  const lh = BODY * LH;
  blocks.forEach((b, idx) => {
    switch (b.t) {
      case 'header': {
        const text = b.text.split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean);
        for (const l of text) paragraph(w, [{ text: l, style: body({ bold: true }) }], { width: CONTENT_W, align: 'center', lineHeight: BODY * 1.9, size: BODY });
        break;
      }
      case 'title':
        paragraph(w, [{ text: b.text, style: body({ bold: true, size: 14 }) }], { width: CONTENT_W, align: 'center', lineHeight: 14 * 1.9, size: 14, before: 6, after: 6 });
        break;
      case 'badge':
        paragraph(w, [{ text: b.text, style: { bold: true, size: 11, color: RED } }], { width: CONTENT_W, align: 'center', lineHeight: 11 * LH, size: 11, after: 10 });
        break;
      case 'meta': {
        const widths = columnWidths(2, 0.28);
        table(w, widths, b.rows.map(([k, v]) => [{ text: k, bold: true, shade: true }, { text: v }]), null);
        break;
      }
      case 'h': {
        w.space(14);
        const lines = paraLines(w, [{ text: b.text, style: body({ bold: true }) }], { width: CONTENT_W, align: 'left', lineHeight: lh, size: BODY });
        w.ensure(lines.length * lh + 4 + firstLineHeight(w, blocks[idx + 1]));
        placeLines(w, lines, PDF_PAGE.left, { width: CONTENT_W, align: 'left', lineHeight: lh, size: BODY });
        w.after(4);
        break;
      }
      case 'note':
        paragraph(w, [{ text: b.text, style: body({ color: GREY }) }], { width: CONTENT_W, align: 'justify', lineHeight: lh, size: BODY, after: 4 });
        break;
      case 'p':
        paragraph(w, [{ text: b.text, style: body() }], { width: CONTENT_W, indentFirst: INDENT, align: 'justify', lineHeight: lh, size: BODY, after: 6 });
        break;
      case 'bullets':
        for (const item of b.items) {
          w.space(0);
          const o: ParaOpts = { width: CONTENT_W - INDENT, align: 'justify', lineHeight: lh, size: BODY };
          const lines = paraLines(w, [{ text: item, style: body() }], o);
          w.ensure(lh);
          // the bullet, on the first line's baseline
          const bullet = breakLines(itemize(w.fonts, [{ text: '•', style: body() }]), INDENT, 0)[0];
          w.drawLine(bullet, PDF_PAGE.left + INDENT - 4.2 * MM, w.y + baselineIn(w.fonts, lh, BODY), 'left');
          placeLines(w, lines, PDF_PAGE.left + INDENT, o);
          w.after(3);
        }
        break;
      case 'table': {
        const n = Math.max(1, b.head.length);
        const widths = tableWidths(n);
        const fit = (cells: string[]) => Array.from({ length: n }, (_, i) => cells[i] ?? '');
        table(
          w,
          widths,
          b.rows.map((r) => fit(r).map((text) => ({ text }))),
          fit(b.head).map((text) => ({ text, bold: true, shade: true, align: 'center' as const })),
        );
        break;
      }
      case 'line': {
        const colon = lang === 'km' ? '៖ ' : ': ';
        const textW = CONTENT_W - TIME_COL;
        const main: ParaOpts = { width: textW, align: 'justify', lineHeight: lh, size: BODY };
        const spans: Span[] = [];
        if (b.speaker) spans.push({ text: b.speaker + colon, style: body({ bold: true }) });
        spans.push({ text: b.text, style: body() });
        const lines = paraLines(w, spans, main);
        const subO: ParaOpts = { width: textW, align: hasKhmer(b.sub ?? '') ? 'justify' : 'left', lineHeight: 10 * 1.5, size: 10 };
        const subLines = b.sub ? paraLines(w, [{ text: b.sub, style: { size: 10, color: GREY, skew: !hasKhmer(b.sub) } }], subO) : [];
        const total = lines.length * lh + (subLines.length ? 1 + subLines.length * subO.lineHeight + 3 : 0);
        w.space(0);
        if (total <= w.fullHeight) w.ensure(total);
        else w.ensure(lh);
        const time = breakLines(itemize(w.fonts, [{ text: b.time, style: { size: 10, color: GREY } }]), TIME_COL, 0)[0];
        w.drawLine(time, PDF_PAGE.left, w.y + baselineIn(w.fonts, lh, BODY), 'left');
        placeLines(w, lines, PDF_PAGE.left + TIME_COL, main);
        if (subLines.length) {
          w.y += 1;
          placeLines(w, subLines, PDF_PAGE.left + TIME_COL, subO);
          w.after(3);
        } else w.after(4);
        break;
      }
      case 'footnote': {
        w.space(18);
        const o: ParaOpts = { width: CONTENT_W, align: 'justify', lineHeight: 10 * LH, size: 10 };
        const lines = paraLines(w, [{ text: b.text, style: { size: 10, color: GREY } }], o);
        w.ensure(6 + Math.min(lines.length, 3) * o.lineHeight);
        w.hline(PDF_PAGE.left, w.y, CONTENT_W, RULE);
        w.y += 6;
        w.mark();
        placeLines(w, lines, PDF_PAGE.left, o);
        break;
      }
    }
  });
}

// ---- PDF file ----

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  const CS = (globalThis as unknown as { CompressionStream?: new (f: string) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> } }).CompressionStream;
  if (typeof CS !== 'function') return null;
  const cs = new CS('deflate');
  const writer = cs.writable.getWriter();
  void writer.write(data);
  void writer.close();
  const buf = await new Response(cs.readable as unknown as BodyInit).arrayBuffer();
  return new Uint8Array(buf);
}

const enc = new TextEncoder();

function pdfDate(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

class PdfFile {
  private objs: (Uint8Array | null)[] = [];
  alloc(): number { this.objs.push(null); return this.objs.length; }
  set(id: number, body: string | Uint8Array): void {
    const head = enc.encode(`${id} 0 obj\n`);
    const b = typeof body === 'string' ? enc.encode(body) : body;
    const tail = enc.encode('\nendobj\n');
    const all = new Uint8Array(head.length + b.length + tail.length);
    all.set(head); all.set(b, head.length); all.set(tail, head.length + b.length);
    this.objs[id - 1] = all;
  }
  async stream(id: number, data: Uint8Array, dict = ''): Promise<void> {
    const z = await deflate(data);
    const bytes = z ?? data;
    const head = enc.encode(`<<${dict}${z ? ' /Filter /FlateDecode' : ''} /Length ${bytes.length}>>\nstream\n`);
    const tail = enc.encode('\nendstream');
    const all = new Uint8Array(head.length + bytes.length + tail.length);
    all.set(head); all.set(bytes, head.length); all.set(tail, head.length + bytes.length);
    this.set(id, all);
  }
  build(root: number, info: number): Uint8Array {
    const header = new Uint8Array([...enc.encode('%PDF-1.7\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]);
    const offsets: number[] = [];
    let size = header.length;
    for (const o of this.objs) { offsets.push(size); size += o!.length; }
    let xref = `xref\n0 ${this.objs.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) xref += `${String(off).padStart(10, '0')} 00000 n \n`;
    xref += `trailer\n<</Size ${this.objs.length + 1} /Root ${root} 0 R /Info ${info} 0 R>>\nstartxref\n${size}\n%%EOF\n`;
    const tail = enc.encode(xref);
    const out = new Uint8Array(size + tail.length);
    out.set(header);
    let p = header.length;
    for (const o of this.objs) { out.set(o!, p); p += o!.length; }
    out.set(tail, p);
    return out;
  }
}

function toUnicodeCMap(font: FontRes): string {
  const pairs = [...font.used].filter((g) => font.info.glyphToCode.has(g)).sort((a, b) => a - b);
  let body = '';
  for (let i = 0; i < pairs.length; i += 100) {
    const chunk = pairs.slice(i, i + 100);
    body += `${chunk.length} beginbfchar\n`;
    for (const g of chunk) {
      const cp = font.info.glyphToCode.get(g)!;
      const s = String.fromCodePoint(cp);
      let h = '';
      for (let k = 0; k < s.length; k++) h += hex4(s.charCodeAt(k));
      body += `<${hex4(g)}> <${h}>\n`;
    }
    body += 'endbfchar\n';
  }
  return (
    '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
    '/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
    '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' + body +
    'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n'
  );
}

function widthsArray(font: FontRes): string {
  const k = 1000 / font.info.unitsPerEm;
  const gids = [...font.used].sort((a, b) => a - b);
  let out = '';
  let i = 0;
  while (i < gids.length) {
    let j = i;
    while (j + 1 < gids.length && gids[j + 1] === gids[j] + 1) j++;
    out += `${gids[i]} [${gids.slice(i, j + 1).map((g) => Math.round(font.info.advances[g] * k)).join(' ')}] `;
    i = j + 1;
  }
  return `[${out.trim()}]`;
}

async function writeFont(pdf: PdfFile, font: FontRes): Promise<number> {
  const i = font.info;
  const k = 1000 / i.unitsPerEm;
  const type0 = pdf.alloc();
  const cid = pdf.alloc();
  const desc = pdf.alloc();
  const file = pdf.alloc();
  const tu = pdf.alloc();
  await pdf.stream(file, i.bytes, ` /Length1 ${i.bytes.length}`);
  await pdf.stream(tu, enc.encode(toUnicodeCMap(font)));
  pdf.set(desc, `<</Type /FontDescriptor /FontName /${i.postScriptName} /Flags 4 /FontBBox [${i.bbox.map((v) => Math.round(v * k)).join(' ')}] ` +
    `/ItalicAngle ${num(i.italicAngle)} /Ascent ${Math.round(i.ascender * k)} /Descent ${Math.round(i.descender * k)} /CapHeight ${Math.round(i.capHeight * k)} /StemV 80 /FontFile2 ${file} 0 R>>`);
  pdf.set(cid, `<</Type /Font /Subtype /CIDFontType2 /BaseFont /${i.postScriptName} /CIDSystemInfo <</Registry (Adobe) /Ordering (Identity) /Supplement 0>> ` +
    `/FontDescriptor ${desc} 0 R /DW 1000 /W ${widthsArray(font)} /CIDToGIDMap /Identity>>`);
  pdf.set(type0, `<</Type /Font /Subtype /Type0 /BaseFont /${i.postScriptName} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${tu} 0 R>>`);
  return type0;
}

// ---- entry point ----

let shaperCache: { wasm: Uint8Array; shaper: Promise<Shaper> } | null = null;
const fontCache = new WeakMap<Uint8Array, { info: TtfInfo; hb: HbFont }>();

async function prepare(res: PdfResources): Promise<Fonts> {
  if (!shaperCache || shaperCache.wasm !== res.harfbuzzWasm) shaperCache = { wasm: res.harfbuzzWasm, shaper: createShaper(res.harfbuzzWasm) };
  const shaper = await shaperCache.shaper;
  const load = (bytes: Uint8Array, name: 'F1' | 'F2'): FontRes => {
    let f = fontCache.get(bytes);
    if (!f) {
      const info = parseTtf(bytes);
      if (!info.isTrueType) throw new Error('the PDF font must be a TrueType (glyf) font');
      f = { info, hb: shaper.loadFont(bytes) };
      fontCache.set(bytes, f);
    }
    const space = f.hb.shape(' ', 'Latn', 'en')[0]?.xAdvance ?? f.info.unitsPerEm / 4;
    return { name, info: f.info, hb: f.hb, used: new Set([0]), cache: new Map(), space };
  };
  const regular = load(res.regular, 'F1');
  const bold = res.bold ? load(res.bold, 'F2') : regular;
  return { regular, bold };
}

/** Blocks → the bytes of an A4 PDF file. */
export async function toPdf(blocks: Block[], meta: PdfMeta): Promise<Uint8Array> {
  const res = meta.resources ?? (loader ? await loader() : null);
  if (!res) throw new Error('toPdf: no fonts/shaper (pass meta.resources or call setPdfResourceLoader)');
  const fonts = await prepare(res);
  const running = (meta.runningHeader ?? '').trim();
  const w = new Writer(fonts, (wr) => {
    if (!running) return;
    const lines = breakLines(itemize(fonts, [{ text: running, style: { size: 9, color: GREY } }]), CONTENT_W, 0).slice(0, 1);
    wr.drawLine(lines[0], PDF_PAGE.left, PDF_PAGE.top / 2 + 3, 'center');
  });
  renderBlocks(w, blocks, meta.lang);

  // footers: "ទំព័រ N"
  const label = meta.pageLabel.trim();
  w.pages.forEach((p, i) => {
    const text = (label ? `${label} ` : '') + String(i + 1);
    const line = breakLines(itemize(fonts, [{ text, style: { size: 10, color: BLACK } }]), CONTENT_W, 0)[0];
    w.drawLine(line, PDF_PAGE.left, PDF_PAGE.height - PDF_PAGE.bottom / 2 + 3, 'center', p);
  });

  const pdf = new PdfFile();
  const catalog = pdf.alloc();
  const pagesId = pdf.alloc();
  const info = pdf.alloc();
  const f1 = await writeFont(pdf, fonts.regular);
  const f2 = fonts.bold === fonts.regular ? f1 : await writeFont(pdf, fonts.bold);
  const kids: number[] = [];
  for (const p of w.pages) {
    const page = pdf.alloc();
    const content = pdf.alloc();
    await pdf.stream(content, enc.encode(p.ops.join('\n')));
    pdf.set(page, `<</Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PDF_PAGE.width} ${PDF_PAGE.height}] ` +
      `/Resources <</Font <</F1 ${f1} 0 R /F2 ${f2} 0 R>>>> /Contents ${content} 0 R>>`);
    kids.push(page);
  }
  pdf.set(pagesId, `<</Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length}>>`);
  pdf.set(catalog, `<</Type /Catalog /Pages ${pagesId} 0 R /Lang (${meta.lang === 'km' ? 'km-KH' : 'en-US'}) /ViewerPreferences <</DisplayDocTitle true>>>>`);
  const created = pdfDate(meta.createdAt ?? Date.now());
  pdf.set(info, `<</Title ${utf16Hex(stripBreaks(meta.title))} /Producer (Khmer Live) /Creator (Khmer Live) /CreationDate (${created}) /ModDate (${created})>>`);
  return pdf.build(catalog, info);
}
