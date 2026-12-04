/**
 * Blocks → an editable Word document (.docx, WordprocessingML), written by hand: a stored zip of a
 * few small XML parts. No dependency, runs in the browser and in Node.
 *
 * Layout decisions for Cambodian administrative documents:
 *
 *  PAGE     A4 (11906 × 16838 twips). Margins 2.5 cm top/right/bottom, 3 cm left (binding side).
 *
 *  FONTS    Khmer is a "complex script" for Word: Khmer characters take the font from `w:cs` and
 *           the size from `w:szCs`, never from `w:ascii`/`w:sz`. Body: Khmer OS Siemreap; title and
 *           headings: Khmer OS Muol Light; Latin text: Times New Roman. Both sizes are always
 *           written together (12 pt = 24 half-points). Runs of Khmer are also marked `<w:cs/>` so
 *           the spaces and the zero-width breaks inside them use the Khmer font and size too.
 *           Title and headings are bold for both scripts (`w:b` + `w:bCs`). Muol Light is a
 *           display face that is already heavy, but most phones, Google Docs and many PCs do not
 *           have it; there the heading falls back to an ordinary Khmer font and would not look
 *           like a heading at all without the bold. Khmer is never italicised (`w:i` without
 *           `w:iCs`): a slanted Khmer face is synthetic and hard to read.
 *           The fonts are NOT embedded: the reader's device must have them, otherwise Word, Google
 *           Docs or LibreOffice substitute another Khmer font (the text stays correct, the look
 *           changes).
 *
 *  JUSTIFY  `w:jc w:val="thaiDistribute"` for paragraphs that contain Khmer, `both` for paragraphs
 *           without. `both` only stretches the space characters. Khmer has a space between
 *           phrases, not between words (our word breaks are zero-width), so `both` leaves a few
 *           very wide gaps per line. `thaiDistribute` is what Word's own "Thai Distributed"
 *           alignment writes for Thai, Lao and Khmer: the slack is shared between character
 *           clusters as well as spaces, and unlike `distribute` the last line of the paragraph
 *           is left alone. LibreOffice and Google Docs read it as ordinary justification. For a
 *           Latin-only paragraph (the original French/English lines) spreading letters apart
 *           would look wrong, hence `both` there.
 *
 *  SPACING  Line spacing is proportional (`lineRule="auto"`, 1.15), never "exact": Khmer stacks
 *           subscripts below and vowels above the line, and an exact height clips them. Khmer
 *           fonts already carry tall line metrics, so 1.15 × the font's own line is comfortable.
 *
 *  EDITING  Real styles (Title, Heading 1, Body Text, List Bullet, …), a real bullet list
 *           (numbering.xml), real tables and a PAGE field in the footer. No content controls, no
 *           text boxes, no section tricks.
 */
import type { Block } from './model';
import { esc } from './escape';
import { breakKhmer, hasKhmer } from './khmerBreak';
import { zip } from './zip';

export interface DocMeta {
  title: string;
  lang: 'km' | 'en';
  /** word printed before the page number in the footer, e.g. "ទំព័រ" ("" = number only) */
  pageLabel: string;
  /** creation time written to the document properties (default: now) */
  createdAt?: number;
}

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// ---- page geometry (twips; 567 twips = 1 cm) ----
export const PAGE = { width: 11906, height: 16838, top: 1417, right: 1417, bottom: 1417, left: 1701, footer: 709 } as const;
const TEXT_WIDTH = PAGE.width - PAGE.left - PAGE.right;
const FIRST_LINE = 709; // 1.25 cm
const TIME_COL = 1134; // 2 cm: the time column of a transcript line

export const FONT_BODY = 'Khmer OS Siemreap';
export const FONT_HEAD = 'Khmer OS Muol Light';
const FONT_LATIN = 'Times New Roman';
const GREY = '595959';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// ---- runs ----

interface RunProps { b?: boolean; color?: string; sz?: number }

/** Run properties in schema order. `cs` marks a Khmer run. */
function rPr(p: RunProps, cs: boolean): string {
  let x = '';
  if (p.b) x += '<w:b/><w:bCs/>';
  if (p.color) x += `<w:color w:val="${p.color}"/>`;
  if (p.sz) x += `<w:sz w:val="${p.sz}"/><w:szCs w:val="${p.sz}"/>`;
  if (cs) x += '<w:cs/>';
  return x ? `<w:rPr>${x}</w:rPr>` : '';
}

/** Khmer words, with the single spaces and zero-width breaks between them. */
const KHMER_CHUNK = /[\u1780-\u17FF\u19E0-\u19FF\u200B]+(?: [\u1780-\u17FF\u19E0-\u19FF\u200B]+)*/g;

function textRun(text: string, p: RunProps, cs: boolean): string {
  if (!text) return '';
  // a tab becomes a real tab stop, everything else is escaped text
  const body = text
    .split('\t')
    .map((part) => (part ? `<w:t xml:space="preserve">${esc(part)}</w:t>` : ''))
    .join('<w:tab/>');
  return `<w:r>${rPr(p, cs)}${body}</w:r>`;
}

/** Text → runs: word breaks added, Khmer and non-Khmer split, line breaks as `<w:br/>`. */
function runs(text: string, p: RunProps = {}): string {
  const lines = breakKhmer(text).split(/\r\n?|\n/);
  let out = '';
  lines.forEach((line, n) => {
    if (n > 0) out += '<w:r><w:br/></w:r>';
    let last = 0;
    for (const m of line.matchAll(KHMER_CHUNK)) {
      const at = m.index ?? 0;
      out += textRun(line.slice(last, at), p, false);
      out += textRun(m[0], p, hasKhmer(m[0]));
      last = at + m[0].length;
    }
    out += textRun(line.slice(last), p, false);
  });
  return out;
}

// ---- paragraphs ----

/** see JUSTIFY at the top of the file */
function jc(text: string): string {
  return `<w:jc w:val="${hasKhmer(text) ? 'thaiDistribute' : 'both'}"/>`;
}

/** `extra` is paragraph properties in schema order (after pStyle). */
function para(style: string, content: string, extra = ''): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${content}</w:p>`;
}

// ---- tables ----

/** the style ids the body uses; a template may map them to its own styles (template.ts) */
export type StyleKey =
  | 'Letterhead' | 'Title' | 'ConfidentialMark' | 'Heading1' | 'Note' | 'BodyText' | 'ListBullet'
  | 'TableText' | 'TranscriptLine' | 'TranscriptOriginal' | 'Disclaimer' | 'TableGrid';
export const STYLE_KEYS: StyleKey[] = ['Letterhead', 'Title', 'ConfidentialMark', 'Heading1', 'Note', 'BodyText', 'ListBullet', 'TableText', 'TranscriptLine', 'TranscriptOriginal', 'Disclaimer', 'TableGrid'];

export interface BodyContext {
  ids: Record<StyleKey, string>;
  /** width between the margins, twips */
  textWidth: number;
  /** a list to put on every bullet paragraph directly (when the List Bullet style has none) */
  bulletNumId?: number;
}
const DEFAULT_CTX: BodyContext = { ids: Object.fromEntries(STYLE_KEYS.map((k) => [k, k])) as Record<StyleKey, string>, textWidth: TEXT_WIDTH };

export const FOUR_COLUMNS = [0.32, 0.2, 0.18, 0.3];
function fourColumns(total: number): number[] {
  const w = FOUR_COLUMNS.slice(0, 3).map((f) => Math.round(total * f));
  return [...w, total - w.reduce((a, b) => a + b, 0)];
}

function columnWidths(n: number, firstWide: number, total: number): number[] {
  if (n <= 1) return [total];
  const first = Math.round(total * firstWide);
  const rest = Math.floor((total - first) / (n - 1));
  return [total - rest * (n - 1), ...Array.from({ length: n - 1 }, () => rest)];
}

function cell(c: BodyContext, width: number, text: string, opts: { bold?: boolean; shade?: boolean; center?: boolean } = {}): string {
  const tcPr = `<w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${opts.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr>`;
  const p = para(c.ids.TableText, runs(text, { b: opts.bold }), opts.center ? '<w:jc w:val="center"/>' : '');
  return `<w:tc>${tcPr}${p}</w:tc>`;
}

function table(c: BodyContext, widths: number[], rows: string[]): string {
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');
  return (
    `<w:tbl><w:tblPr><w:tblStyle w:val="${c.ids.TableGrid}"/><w:tblW w:w="${c.textWidth}" w:type="dxa"/>` +
    `<w:tblLayout w:type="fixed"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>`
  );
}

const row = (cells: string, header = false) => `<w:tr><w:trPr><w:cantSplit/>${header ? '<w:tblHeader/>' : ''}</w:trPr>${cells}</w:tr>`;

function fit(cells: string[], n: number): string[] {
  return Array.from({ length: n }, (_, i) => cells[i] ?? '');
}

// ---- blocks → document.xml ----

function blockXml(b: Block, lang: 'km' | 'en', c: BodyContext): string {
  const S = c.ids;
  switch (b.t) {
    case 'header':
      return b.text.split(/\r\n?|\n/).map((l) => l.trim()).filter(Boolean).map((l) => para(S.Letterhead, runs(l))).join('');
    case 'title':
      return para(S.Title, runs(b.text));
    case 'badge':
      return para(S.ConfidentialMark, runs(b.text));
    case 'meta': {
      const w = columnWidths(2, 0.28, c.textWidth);
      return table(c, w, b.rows.map(([k, v]) => row(cell(c, w[0], k, { bold: true, shade: true }) + cell(c, w[1], v))));
    }
    case 'h':
      return para(S.Heading1, runs(b.text));
    case 'note':
      return para(S.Note, runs(b.text), jc(b.text));
    case 'p':
      return para(S.BodyText, runs(b.text), jc(b.text));
    case 'bullets': {
      const num = c.bulletNumId ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${c.bulletNumId}"/></w:numPr>` : '';
      return b.items.map((item) => para(S.ListBullet, runs(item), num + jc(item))).join('');
    }
    case 'table': {
      const n = Math.max(1, b.head.length);
      // 4 columns = task, owner, deadline, source (reports): the source needs room too
      const w = n === 4 ? fourColumns(c.textWidth) : columnWidths(n, n === 2 ? 0.5 : n === 3 ? 0.5 : 1 / n, c.textWidth);
      const head = row(fit(b.head, n).map((h, i) => cell(c, w[i], h, { bold: true, shade: true, center: true })).join(''), true);
      return table(c, w, [head, ...b.rows.map((r) => row(fit(r, n).map((x, i) => cell(c, w[i], x)).join('')))]);
    }
    case 'line': {
      const colon = lang === 'km' ? '៖ ' : ': ';
      const content =
        runs(b.time, { color: GREY, sz: 20 }) + '<w:r><w:tab/></w:r>' +
        (b.speaker ? runs(b.speaker + colon, { b: true }) : '') +
        runs(b.text);
      const main = para(S.TranscriptLine, content, (b.sub ? '<w:keepNext/>' : '') + jc(b.text));
      return b.sub ? main + para(S.TranscriptOriginal, runs(b.sub), jc(b.sub)) : main;
    }
    case 'footnote':
      return para(S.Disclaimer, runs(b.text), jc(b.text));
  }
}

/** Blocks → the paragraphs and tables of a document body (no sectPr). */
export function bodyXml(blocks: Block[], lang: 'km' | 'en', c: BodyContext = DEFAULT_CTX): string {
  let body = '';
  blocks.forEach((b, i) => {
    body += blockXml(b, lang, c);
    // Word joins two tables that touch, and a table may not be the last thing before the section
    // properties: put an empty paragraph between / after them.
    const isTable = b.t === 'meta' || b.t === 'table';
    const next = blocks[i + 1];
    if (isTable && (!next || next.t === 'meta' || next.t === 'table')) body += para(c.ids.TableText, '');
  });
  return body;
}

function documentXml(blocks: Block[], lang: 'km' | 'en'): string {
  const body = bodyXml(blocks, lang);
  const sect =
    `<w:sectPr><w:footerReference w:type="default" r:id="rId4"/>` +
    `<w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/>` +
    `<w:pgMar w:top="${PAGE.top}" w:right="${PAGE.right}" w:bottom="${PAGE.bottom}" w:left="${PAGE.left}" w:header="${PAGE.footer}" w:footer="${PAGE.footer}" w:gutter="0"/>` +
    `<w:cols w:space="720"/></w:sectPr>`;
  return `${XML}<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}"><w:body>${body}${sect}</w:body></w:document>`;
}

// ---- styles ----

function style(id: string, name: string, pPr: string, rPrXml: string, o: { based?: string; next?: string; isDefault?: boolean; quick?: boolean } = {}): string {
  return (
    `<w:style w:type="paragraph"${o.isDefault ? ' w:default="1"' : ''} w:styleId="${id}"><w:name w:val="${name}"/>` +
    (o.isDefault ? '' : `<w:basedOn w:val="${o.based ?? 'Normal'}"/>`) +
    (o.next ? `<w:next w:val="${o.next}"/>` : '') +
    (o.quick === false ? '' : '<w:qFormat/>') +
    (pPr ? `<w:pPr>${pPr}</w:pPr>` : '') +
    (rPrXml ? `<w:rPr>${rPrXml}</w:rPr>` : '') +
    `</w:style>`
  );
}

const fonts = (cs: string) => `<w:rFonts w:ascii="${FONT_LATIN}" w:hAnsi="${FONT_LATIN}" w:eastAsia="${FONT_LATIN}" w:cs="${cs}"/>`;
const size = (halfPoints: number) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;
/** bold for both scripts, see FONTS at the top of the file */
const HEAD_FONT = `${fonts(FONT_HEAD)}<w:b/><w:bCs/>`;
const THAI = '<w:jc w:val="thaiDistribute"/>';

export interface StyleDef {
  /** our own id (= StyleKey for the styles the body uses) */
  id: string;
  /** the w:name Word shows; templates are matched on it */
  name: string;
  type: 'paragraph' | 'table' | 'character' | 'numbering';
  xml: string;
}

/**
 * Our style definitions. `ref` renames the styles they point at (basedOn / next) and `numId` is
 * the bullet list used by List Bullet — both differ when merged into a template.
 */
export function styleDefinitions(ref: (id: string) => string = (id) => id, numId = 1): StyleDef[] {
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
  const p = (id: string, name: string, pPr: string, rPrXml: string, o: { next?: string; isDefault?: boolean; quick?: boolean } = {}): StyleDef => ({
    id, name, type: 'paragraph',
    xml: style(id, name, pPr, rPrXml, { ...o, based: ref('Normal'), next: o.next ? ref(o.next) : undefined }),
  });
  return [
    p('Normal', 'Normal', '', '', { isDefault: true }),
    p('Title', 'Title', '<w:keepNext/><w:spacing w:before="120" w:after="120"/><w:jc w:val="center"/>', `${HEAD_FONT}${size(28)}`, { next: 'BodyText' }),
    p('Heading1', 'heading 1', '<w:keepNext/><w:keepLines/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="0"/>', `${HEAD_FONT}${size(24)}`, { next: 'BodyText' }),
    p('BodyText', 'Body Text', `<w:ind w:firstLine="${FIRST_LINE}"/>${THAI}`, ''),
    p('ListBullet', 'List Bullet', `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr><w:spacing w:after="60"/>${THAI}`, ''),
    p('Letterhead', 'Letterhead', '<w:spacing w:after="0"/><w:jc w:val="center"/>', `${HEAD_FONT}${size(24)}`),
    p('ConfidentialMark', 'Confidential Mark', '<w:spacing w:after="200"/><w:jc w:val="center"/>', `<w:b/><w:bCs/><w:color w:val="C00000"/>${size(22)}`),
    p('Note', 'Note', `<w:spacing w:after="80"/>${THAI}`, `<w:i/><w:color w:val="${GREY}"/>`),
    p('TableText', 'Table Text', '<w:spacing w:before="40" w:after="40"/><w:jc w:val="left"/>', ''),
    p('TranscriptLine', 'Transcript Line', `<w:keepLines/><w:tabs><w:tab w:val="left" w:pos="${TIME_COL}"/></w:tabs><w:spacing w:after="80"/><w:ind w:left="${TIME_COL}" w:hanging="${TIME_COL}"/>${THAI}`, ''),
    p('TranscriptOriginal', 'Transcript Original', `<w:keepLines/><w:spacing w:after="120"/><w:ind w:left="${TIME_COL}"/><w:jc w:val="both"/>`, `<w:i/><w:color w:val="${GREY}"/>${size(20)}`),
    p('Disclaimer', 'Disclaimer', `<w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="808080"/></w:pBdr><w:spacing w:before="360" w:after="0"/>${THAI}`, `<w:i/><w:color w:val="${GREY}"/>${size(20)}`),
    p('Footer', 'footer', '<w:spacing w:after="0"/><w:jc w:val="center"/>', size(20), { quick: false }),
    { id: 'DefaultParagraphFont', name: 'Default Paragraph Font', type: 'character',
      xml: `<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/></w:style>` },
    { id: 'TableNormal', name: 'Normal Table', type: 'table',
      xml: `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/>` +
        `<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` },
    { id: 'TableGrid', name: 'Table Grid', type: 'table',
      xml: `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="${ref('TableNormal')}"/>` +
        `<w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders>` +
        `<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` },
    { id: 'NoList', name: 'No List', type: 'numbering',
      xml: `<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/></w:style>` },
  ];
}

function stylesXml(): string {
  return (
    `${XML}<w:styles xmlns:w="${W_NS}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${fonts(FONT_BODY)}${size(24)}<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="km-KH"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    styleDefinitions().map((d) => d.xml).join('') +
    `</w:styles>`
  );
}

/** the bullet list definition (abstractNum), see numberingXml */
export function bulletAbstractNum(abstractId: number): string {
  // text starts 1.25 cm in (level with the first-line indent of body paragraphs) and wrapped
  // lines hang under the text, not under the bullet
  return (
    `<w:abstractNum w:abstractNumId="${abstractId}"><w:multiLevelType w:val="singleLevel"/>` +
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>` +
    `<w:pPr><w:tabs><w:tab w:val="num" w:pos="${FIRST_LINE}"/></w:tabs><w:ind w:left="${FIRST_LINE}" w:hanging="354"/></w:pPr>` +
    `<w:rPr><w:rFonts w:ascii="${FONT_LATIN}" w:hAnsi="${FONT_LATIN}" w:cs="${FONT_LATIN}"/></w:rPr></w:lvl></w:abstractNum>`
  );
}

function numberingXml(): string {
  return `${XML}<w:numbering xmlns:w="${W_NS}">${bulletAbstractNum(0)}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;
}

function settingsXml(): string {
  // compatibilityMode 15 = current Word: opens without "[Compatibility Mode]" in the title bar
  return (
    `${XML}<w:settings xmlns:w="${W_NS}"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/>` +
    `<w:characterSpacingControl w:val="doNotCompress"/>` +
    `<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>` +
    `<w:compatSetting w:name="overrideTableStyleFontSizeAndJustification" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
    `<w:compatSetting w:name="enableOpenTypeFeatures" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/>` +
    `<w:compatSetting w:name="doNotFlipMirrorIndents" w:uri="http://schemas.microsoft.com/office/word" w:val="1"/></w:compat>` +
    `<w:themeFontLang w:val="en-US" w:bidi="km-KH"/><w:decimalSymbol w:val="."/><w:listSeparator w:val=","/></w:settings>`
  );
}

function fontTableXml(): string {
  const font = (name: string, family: string, alt?: string) =>
    `<w:font w:name="${name}">${alt ? `<w:altName w:val="${alt}"/>` : ''}<w:family w:val="${family}"/><w:pitch w:val="variable"/></w:font>`;
  return (
    `${XML}<w:fonts xmlns:w="${W_NS}">` +
    font(FONT_LATIN, 'roman') + font(FONT_BODY, 'auto', 'Khmer OS') + font(FONT_HEAD, 'auto', 'Khmer OS Muol') +
    `</w:fonts>`
  );
}

function footerXml(pageLabel: string): string {
  const field =
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const label = pageLabel.trim() ? runs(pageLabel.trim() + ' ') : '';
  return `${XML}<w:ftr xmlns:w="${W_NS}" xmlns:r="${R_NS}">${para('Footer', label + field)}</w:ftr>`;
}

const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument';

function contentTypesXml(): string {
  const part = (name: string, type: string) => `<Override PartName="${name}" ContentType="${type}"/>`;
  return (
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    part('/word/document.xml', `${CT}.wordprocessingml.document.main+xml`) +
    part('/word/styles.xml', `${CT}.wordprocessingml.styles+xml`) +
    part('/word/numbering.xml', `${CT}.wordprocessingml.numbering+xml`) +
    part('/word/settings.xml', `${CT}.wordprocessingml.settings+xml`) +
    part('/word/fontTable.xml', `${CT}.wordprocessingml.fontTable+xml`) +
    part('/word/footer1.xml', `${CT}.wordprocessingml.footer+xml`) +
    part('/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml') +
    part('/docProps/app.xml', `${CT}.extended-properties+xml`) +
    `</Types>`
  );
}

function rels(items: [string, string, string][]): string {
  return (
    `${XML}<Relationships xmlns="${PKG_REL}">` +
    items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`).join('') +
    `</Relationships>`
  );
}

function coreXml(meta: DocMeta, created: Date): string {
  const stamp = created.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return (
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ` +
    `xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ` +
    `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${esc(meta.title)}</dc:title><dc:creator>Khmer Live</dc:creator>` +
    `<dc:language>${meta.lang === 'km' ? 'km-KH' : 'en-US'}</dc:language>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified>` +
    `</cp:coreProperties>`
  );
}

const APP_XML =
  `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
  `<Application>Khmer Live</Application></Properties>`;

/** Blocks → the bytes of a .docx file. */
export function toDocx(blocks: Block[], meta: DocMeta): Uint8Array {
  const created = new Date(meta.createdAt ?? Date.now());
  return zip(
    [
      { name: '[Content_Types].xml', data: contentTypesXml() },
      {
        name: '_rels/.rels',
        data: rels([
          ['rId1', `${DOC_REL}/officeDocument`, 'word/document.xml'],
          ['rId2', `${PKG_REL}/metadata/core-properties`, 'docProps/core.xml'],
          ['rId3', `${DOC_REL}/extended-properties`, 'docProps/app.xml'],
        ]),
      },
      { name: 'word/document.xml', data: documentXml(blocks, meta.lang) },
      {
        name: 'word/_rels/document.xml.rels',
        data: rels([
          ['rId1', `${DOC_REL}/styles`, 'styles.xml'],
          ['rId2', `${DOC_REL}/numbering`, 'numbering.xml'],
          ['rId3', `${DOC_REL}/settings`, 'settings.xml'],
          ['rId4', `${DOC_REL}/footer`, 'footer1.xml'],
          ['rId5', `${DOC_REL}/fontTable`, 'fontTable.xml'],
        ]),
      },
      { name: 'word/styles.xml', data: stylesXml() },
      { name: 'word/numbering.xml', data: numberingXml() },
      { name: 'word/settings.xml', data: settingsXml() },
      { name: 'word/fontTable.xml', data: fontTableXml() },
      { name: 'word/footer1.xml', data: footerXml(meta.pageLabel) },
      { name: 'docProps/core.xml', data: coreXml(meta, created) },
      { name: 'docProps/app.xml', data: APP_XML },
    ],
    created,
  );
}
