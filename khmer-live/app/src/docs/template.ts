/**
 * Custom Word templates: the owner's own official .docx (letterhead, logo, header/footer, fonts,
 * margins, styles) with the generated document inserted into its body.
 *
 * What is kept: EVERY part of the template byte for byte — headers and footers with their images
 * and relationships, theme, fonts, settings, page setup (sectPr), document properties — except the
 * three parts we must touch, which are edited, never rebuilt:
 *  - word/document.xml: the content is inserted into the body (see below);
 *  - word/styles.xml: the styles our content needs are ADDED, existing styles are never changed;
 *  - word/numbering.xml: one bullet list definition is added (the part is created if missing).
 *
 * Where the content goes:
 *  - a paragraph whose text is exactly or contains `{{KHMER_LIVE_CONTENT}}` (TEMPLATE_PLACEHOLDER)
 *    is replaced by the content (the marker may be split over several runs by Word; it is found
 *    anyway). If that paragraph carries a section break, it stays and only the marker is removed;
 *  - without the marker, the content is appended after the template's own body content, before
 *    the final section properties.
 *
 * Styles: our paragraphs use the template's own style when one exists with the same built-in name
 * (Title, heading 1, Body Text, List Bullet, Table Grid, Normal, Normal Table), so the template's
 * fonts and colours apply. Styles the template does not have (Letterhead, Note, Transcript Line,
 * Disclaimer, …) are merged in under a fresh id if ours would clash.
 *
 * Not supported (refused with a message): Strict Open XML, macro-enabled templates (.docm/.dotm),
 * ZIP64. A .dotx is accepted and saved as a normal document. The marker is only looked for in the
 * body, not in headers, footers or text boxes. Our "ទំព័រ N" footer is NOT added: the template's
 * own footer is kept as it is.
 */
import type { Block } from './model';
import type { DocMeta } from './docx';
import { bodyXml, bulletAbstractNum, PAGE, STYLE_KEYS, styleDefinitions } from './docx';
import type { BodyContext, StyleKey } from './docx';
import { unzip } from './unzip';
import { zipDeflated } from './zip';

export const TEMPLATE_PLACEHOLDER = '{{KHMER_LIVE_CONTENT}}';

export class TemplateError extends Error {}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const STRICT_NS = 'http://purl.oclc.org/ooxml/wordprocessingml/main';
const DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CT_DOC = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
const CT_TEMPLATE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml';
const CT_NUMBERING = 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml';
const CT_STYLES = 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml';
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const dec = new TextDecoder('utf-8');
const unescape = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

/** resolve a relationship target against the folder of the part that owns the .rels */
function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}
const relsPathOf = (part: string) => {
  const i = part.lastIndexOf('/');
  return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
};

interface Rel { id: string; type: string; target: string }
function readRels(xml: string): Rel[] {
  return [...xml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({
    id: attr(m[0], 'Id') ?? '',
    type: attr(m[0], 'Type') ?? '',
    target: attr(m[0], 'Target') ?? '',
  }));
}

/** [start, end) of every <w:p> element, matched by depth (paragraphs can nest in text boxes) */
function paragraphRanges(xml: string, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  const re = /<w:p(?=[\s>/])[^>]*?(\/?)>|<\/w:p>/g;
  re.lastIndex = from;
  const stack: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && m.index < to) {
    if (m[0] === '</w:p>') {
      const start = stack.pop();
      if (start !== undefined) out.push([start, m.index + m[0].length]);
    } else if (m[1] === '/') out.push([m.index, m.index + m[0].length]);
    else stack.push(m.index);
  }
  return out;
}

const paragraphText = (p: string) => unescape([...p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));

interface TemplateStyle { id: string; type: string; name: string; xml: string }
function readStyles(xml: string): TemplateStyle[] {
  return [...xml.matchAll(/<w:style\b[^>]*>[\s\S]*?<\/w:style>/g)].map((m) => {
    const open = /<w:style\b[^>]*>/.exec(m[0])![0];
    return {
      id: attr(open, 'w:styleId') ?? '',
      type: attr(open, 'w:type') ?? 'paragraph',
      name: (/<w:name\s+w:val="([^"]*)"/.exec(m[0])?.[1] ?? '').toLowerCase(),
      xml: m[0],
    };
  });
}

/**
 * Our styles rely on the 1.15 line spacing and 6 pt after of our own document defaults, which a
 * template does not have (Khmer set solid looks cramped): write them into each added style.
 */
function withOurSpacing(xml: string): string {
  const sp = /<w:spacing\b([^>]*)\/>/.exec(xml);
  if (sp) {
    let a = sp[1];
    if (!/w:after=/.test(a)) a += ' w:after="120"';
    if (!/w:line=/.test(a)) a += ' w:line="276" w:lineRule="auto"';
    return xml.replace(sp[0], `<w:spacing${a}/>`);
  }
  const el = '<w:spacing w:after="120" w:line="276" w:lineRule="auto"/>';
  if (!xml.includes('<w:pPr>')) return xml.replace(/(<w:rPr>|<\/w:style>)/, `<w:pPr>${el}</w:pPr>$1`);
  // schema order inside pPr: … spacing, ind, contextualSpacing, …, jc, …, outlineLvl
  const m = /<w:(ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b|<\/w:pPr>/.exec(xml.slice(xml.indexOf('<w:pPr>')));
  const at = xml.indexOf('<w:pPr>') + (m ? m.index : 0);
  return xml.slice(0, at) + el + xml.slice(at);
}

function insertBefore(xml: string, marker: RegExp, piece: string, fallback: string): string {
  const m = marker.exec(xml);
  const at = m ? m.index : xml.lastIndexOf(fallback);
  return xml.slice(0, at) + piece + xml.slice(at);
}

/**
 * The template's .docx bytes + blocks → a new .docx. See the notes at the top of this file.
 */
export async function applyTemplate(templateDocx: Uint8Array, blocks: Block[], meta: DocMeta): Promise<Uint8Array> {
  const entries = await unzip(templateDocx);
  const files = new Map(entries.map((e) => [e.name, e.data]));
  const text = (name: string) => {
    const d = files.get(name);
    return d ? dec.decode(d) : null;
  };
  const enc = new TextEncoder();
  const put = (name: string, xml: string) => {
    if (!files.has(name)) entries.push({ name, data: new Uint8Array() });
    files.set(name, enc.encode(xml));
  };

  // ---- the main document part ----
  const rootRels = text('_rels/.rels');
  if (!rootRels) throw new TemplateError('not a Word document (no _rels/.rels)');
  const mainRel = readRels(rootRels).find((r) => r.type.endsWith('/officeDocument'));
  if (!mainRel) throw new TemplateError('not a Word document (no main part)');
  const main = resolve('', mainRel.target);
  let doc = text(main);
  if (!doc) throw new TemplateError(`not a Word document (${main} missing)`);
  if (doc.includes(STRICT_NS)) throw new TemplateError('Strict Open XML documents are not supported: save the template as "Word Document (.docx)"');
  const prefix = new RegExp(`xmlns:([A-Za-z0-9_]+)="${W_NS.replace(/[./]/g, '\\$&')}"`).exec(doc)?.[1];
  if (prefix !== 'w') throw new TemplateError('unexpected WordprocessingML namespace prefix');

  let types = text('[Content_Types].xml') ?? '';
  if (/macroEnabled/i.test(types) || files.has('word/vbaProject.bin')) throw new TemplateError('macro-enabled templates (.docm/.dotm) are not supported');
  types = types.split(CT_TEMPLATE).join(CT_DOC); // a .dotx becomes a document

  const docRelsPath = relsPathOf(main);
  let docRels = text(docRelsPath) ?? `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
  const rels = readRels(docRels);
  const usedIds = new Set(rels.map((r) => r.id));
  const newRelId = () => { let n = rels.length + 1; while (usedIds.has(`rId${n}`)) n++; usedIds.add(`rId${n}`); return `rId${n}`; };
  const partFor = (kind: string, fallback: string, contentType: string, emptyXml: string): string => {
    const rel = rels.find((r) => r.type === `${DOC_REL}/${kind}`);
    if (rel) return resolve(main, rel.target);
    const id = newRelId();
    docRels = docRels.replace('</Relationships>', `<Relationship Id="${id}" Type="${DOC_REL}/${kind}" Target="${fallback.split('/').pop()}"/></Relationships>`);
    const name = resolve(main, fallback.split('/').pop()!);
    if (!types.includes(`PartName="/${name}"`)) types = types.replace('</Types>', `<Override PartName="/${name}" ContentType="${contentType}"/></Types>`);
    if (!files.has(name)) put(name, emptyXml);
    return name;
  };

  // ---- styles: use the template's, add what is missing ----
  const stylesPath = partFor('styles', 'word/styles.xml', CT_STYLES, `${XML_HEAD}<w:styles xmlns:w="${W_NS}"></w:styles>`);
  let styles = text(stylesPath)!;
  const tStyles = readStyles(styles);
  const byName = new Map(tStyles.map((s) => [`${s.type}:${s.name}`, s.id]));
  const ids = new Set(tStyles.map((s) => s.id));
  const hasDefault = new Set(tStyles.filter((s) => /\sw:default="(1|true|on)"/.test(s.xml.slice(0, s.xml.indexOf('>')))).map((s) => s.type));

  const ours = styleDefinitions();
  const map = new Map<string, string>();
  const toAdd: typeof ours = [];
  for (const d of ours) {
    if (d.id === 'Footer') continue; // our footer is not used with a template
    const existing = byName.get(`${d.type}:${d.name.toLowerCase()}`);
    if (existing) { map.set(d.id, existing); continue; }
    let id = d.id;
    for (let n = 1; ids.has(id); n++) id = `KL${d.id}${n > 1 ? n : ''}`;
    ids.add(id);
    map.set(d.id, id);
    toAdd.push(d);
  }

  // ---- bullets: the template's List Bullet if it has a list, else our list definition ----
  const templateBullet = byName.get('paragraph:list bullet');
  const bulletHasList = templateBullet ? /<w:numPr>/.test(tStyles.find((s) => s.id === templateBullet)!.xml) : false;
  let numId = 0;
  if (!bulletHasList) {
    const numberingPath = partFor('numbering', 'word/numbering.xml', CT_NUMBERING, `${XML_HEAD}<w:numbering xmlns:w="${W_NS}"></w:numbering>`);
    let numbering = text(numberingPath)!;
    const maxOf = (re: RegExp) => Math.max(0, ...[...numbering.matchAll(re)].map((m) => Number(m[1])));
    const abstractId = maxOf(/<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"/g) + 1;
    numId = maxOf(/<w:num\b[^>]*w:numId="(\d+)"/g) + 1;
    const abs = bulletAbstractNum(abstractId);
    const lastAbs = numbering.lastIndexOf('</w:abstractNum>');
    numbering = lastAbs >= 0
      ? numbering.slice(0, lastAbs + 16) + abs + numbering.slice(lastAbs + 16)
      : insertBefore(numbering, /<w:num\b|<w:numIdMacAtCleanup\b/, abs, '</w:numbering>');
    const num = `<w:num w:numId="${numId}"><w:abstractNumId w:val="${abstractId}"/></w:num>`;
    const lastNum = numbering.lastIndexOf('</w:num>');
    numbering = lastNum >= 0
      ? numbering.slice(0, lastNum + 8) + num + numbering.slice(lastNum + 8)
      : insertBefore(numbering, /<w:numIdMacAtCleanup\b/, num, '</w:numbering>');
    put(numberingPath, numbering);
  }

  if (toAdd.length) {
    const ref = (id: string) => map.get(id) ?? id;
    const added = styleDefinitions(ref, numId || 1)
      .filter((d) => toAdd.some((a) => a.id === d.id))
      .map((d) => {
        let xml = d.xml.replace(`w:styleId="${d.id}"`, `w:styleId="${map.get(d.id)}"`);
        if (hasDefault.has(d.type)) xml = xml.replace(' w:default="1"', '');
        return d.type === 'paragraph' ? withOurSpacing(xml) : xml;
      })
      .join('');
    styles = styles.replace(/<\/w:styles>\s*$/, `${added}</w:styles>`);
    put(stylesPath, styles);
  }

  // ---- the body ----
  const bodyOpen = /<w:body>/.exec(doc) ?? /<w:body\b[^>]*>/.exec(doc);
  const bodyClose = doc.lastIndexOf('</w:body>');
  if (!bodyOpen || bodyClose < 0) throw new TemplateError('the template has no document body');
  const bodyStart = bodyOpen.index + bodyOpen[0].length;
  // the final section properties: the last sectPr directly before </w:body>
  const lastSect = doc.lastIndexOf('<w:sectPr', bodyClose);
  const sectEnd = lastSect >= 0 ? doc.indexOf('</w:sectPr>', lastSect) : -1;
  const finalSect = lastSect >= bodyStart && sectEnd >= 0 && doc.slice(sectEnd + 11, bodyClose).trim() === '' ? lastSect : -1;

  // text width from the template's own page setup
  let textWidth = PAGE.width - PAGE.left - PAGE.right;
  if (finalSect >= 0) {
    const sect = doc.slice(finalSect, sectEnd);
    const pgSz = /<w:pgSz\b[^>]*>/.exec(sect)?.[0];
    const pgMar = /<w:pgMar\b[^>]*>/.exec(sect)?.[0];
    const w = pgSz ? Number(attr(pgSz, 'w:w')) : NaN;
    const l = pgMar ? Number(attr(pgMar, 'w:left')) : NaN;
    const r = pgMar ? Number(attr(pgMar, 'w:right')) : NaN;
    const g = pgMar ? Number(attr(pgMar, 'w:gutter') ?? 0) : 0;
    if (w > 0 && l >= 0 && r >= 0 && w - l - r - g > 1000) textWidth = Math.round(w - l - r - g);
  }

  const ctx: BodyContext = {
    ids: Object.fromEntries(STYLE_KEYS.map((k) => [k, map.get(k) ?? k])) as Record<StyleKey, string>,
    textWidth,
    bulletNumId: bulletHasList ? undefined : numId,
  };
  const content = bodyXml(blocks, meta.lang, ctx);

  const target = paragraphRanges(doc, bodyStart, bodyClose).find(([a, b]) => paragraphText(doc!.slice(a, b)).includes(TEMPLATE_PLACEHOLDER));
  if (target) {
    const [a, b] = target;
    const para = doc.slice(a, b);
    if (/<w:sectPr\b/.test(para)) {
      // keep the section break; take the marker out of its text
      const cleaned = para.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (_m, o: string, t: string, c: string) => o + t.split(TEMPLATE_PLACEHOLDER).join('') + c);
      const stillThere = paragraphText(cleaned).includes(TEMPLATE_PLACEHOLDER);
      const finalPara = stillThere ? cleaned.replace(/(<w:t(?:\s[^>]*)?>)[^<]*(<\/w:t>)/g, '$1$2') : cleaned;
      doc = doc.slice(0, a) + content + finalPara + doc.slice(b);
    } else {
      // a table cell must end with a paragraph: bodyXml always ends with the disclaimer paragraph
      doc = doc.slice(0, a) + content + doc.slice(b);
    }
  } else {
    const at = finalSect >= 0 ? finalSect : bodyClose;
    doc = doc.slice(0, at) + content + doc.slice(at);
  }
  put(main, doc);
  put(docRelsPath, docRels);
  put('[Content_Types].xml', types);

  return zipDeflated(
    entries.map((e) => ({ name: e.name, data: files.get(e.name)! })),
    new Date(meta.createdAt ?? Date.now()),
  );
}
