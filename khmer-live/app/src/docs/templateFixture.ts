/**
 * A synthetic, FICTIONAL Word template for the tests and the examples in docs/examples
 * (tools/make-doc-examples.mjs): a header with an image (a grey box reading "EXAMPLE", not a real
 * logo), a footer with a page field, custom margins, a custom style, a style id that clashes with
 * one of ours, an existing bullet list, and the placeholder split over two runs (as Word often
 * stores it). Not imported by the app.
 */
import { zip, zipDeflated } from './zip';
import type { ZipEntry } from './zip';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';
const CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export const EXAMPLE_LOGO_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAgCAIAAABiouoDAAACf0lEQVR42u2Yz0sqURTHz1wGUZQWIohZpIPgjJp7cVHgsoVZ4iJahrhSIkTRrVsJxT9AdFUMBP4FCrZNUDPKFATpl4q4MkPHFgMS9uz1ePB4xvmu7px7fsCHO+dyLhUOhwG1WDQA+P1+BPFLJZNJghS+FgJCQAgIASEgBISAEBACQi0cNb6vQCCg0+nEtdVq1Wg0xWLR6/UCwOPjYyaTCQaDhJDLy8uzs7NYLLaysiJGbW5uHh0diYHpdLpUKiUSiVlCiqImk4nb7d7Y2Dg5OYnH418UdTgc/y8gmqaPj48/WvL5/P39vcFg4Hne4/EQQgCgUqlsb29fX1/bbDYx6vn5WRAEQsh0Ou10OjRNzyV8eHjIZrOhUOg7RZfpF9vf37+4uCiVSkqlUq/XA8Db29toNLLb7ZVKZea2vr7earUAoN1ua7Xaz3lWV1e73e4P7EFqtVqn0/E8v7u7K1pqtZrZbFar1b1ebzwei0aTyVSr1cRdk8n0Oc/t7e3a2trS96DxeHx6eiqunU4nwzAA8Pr6SggZjUZyuRwAyuVyu92+uroaDAb1ep3jOADgOK5QKOzs7Nzd3W1tbc0lnE6nMpns8PDw+0WXpgc1Go3hcHhwcHB+fu7z+QRBeHl5iUQi4mGpVqsiILlcTlFUv98HAKlU+kf9ZYl7kCAIPM/v7e1xHEcIKZfLzWZz1mIMBsPNzc3M2Ww253I5lmV/8jX/8bQzDKNQKFiWValUAOB2u1OpFMuyRqNRdJBIJAqF4unpSfy0WCy5XC4ajf62xOyaZxjG5XLNFXU6nf8SEBUOh/HJdZHwyRVHDQSEgBAQAkJACAgBoRDQX8xiyWQSQSzSO+Ny/od0bShaAAAAAElFTkSuQmCC';

function base64ToBytes(b64: string): Uint8Array {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let p = 0;
  for (const ch of clean) {
    acc = (acc << 6) | abc.indexOf(ch);
    bits += 6;
    if (bits >= 8) { bits -= 8; out[p++] = (acc >> bits) & 0xff; }
  }
  return out;
}

export interface TemplateFixtureOptions {
  /** put the {{KHMER_LIVE_CONTENT}} paragraph in the body (default true) */
  placeholder?: boolean;
  /** compress the parts (default true): exercises the DEFLATE reader */
  deflate?: boolean;
  /** write the content type of a .dotx template */
  dotx?: boolean;
}

/** custom margins of the fixture (twips): top 1134, right 1134, bottom 1134, left 1985 */
export const FIXTURE_MARGINS = { top: 1134, right: 1134, bottom: 1134, left: 1985 };

export function templateParts(o: TemplateFixtureOptions = {}): ZipEntry[] {
  const placeholder = o.placeholder ?? true;
  const p = (text: string, style?: string) =>
    `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const body =
    p('EXAMPLE ORGANISATION — template text before the content', 'OfficialNote') +
    (placeholder
      ? `<w:p><w:pPr><w:pStyle w:val="Normal"/></w:pPr><w:r><w:t>{{KHMER_</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>LIVE_CONTENT}}</w:t></w:r></w:p>`
      : '') +
    p('Template text after the content (signature block, EXAMPLE)');
  const sect =
    `<w:sectPr><w:headerReference w:type="default" r:id="rIdH"/><w:footerReference w:type="default" r:id="rIdF"/>` +
    `<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="${FIXTURE_MARGINS.top}" w:right="${FIXTURE_MARGINS.right}" w:bottom="${FIXTURE_MARGINS.bottom}" w:left="${FIXTURE_MARGINS.left}" w:header="567" w:footer="567" w:gutter="0"/>` +
    `<w:cols w:space="720"/></w:sectPr>`;
  const document = `${X}<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${body}${sect}</w:body></w:document>`;

  const styles =
    `${X}<w:styles xmlns:w="${W}">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Khmer OS Battambang"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="1F4E79"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:b/><w:bCs/><w:color w:val="1F4E79"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="OfficialNote"><w:name w:val="Official Note"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="7F7F7F"/></w:rPr></w:style>` +
    // same id as one of ours, different style: ours must be added under another id
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="Note"><w:name w:val="Template Remark"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="00B050"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/></w:style>` +
    `</w:styles>`;

  const numbering =
    `${X}<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>` +
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>` +
    `<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

  const drawing =
    `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="914400" cy="304800"/><wp:docPr id="1" name="Example logo"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="image1.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="304800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing>`;
  const header =
    `${X}<w:hdr xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r>${drawing}</w:r><w:r><w:t xml:space="preserve">  EXAMPLE HEADER (fictional)</w:t></w:r></w:p></w:hdr>`;
  const footer =
    `${X}<w:ftr xmlns:w="${W}" xmlns:r="${R}"><w:p><w:pPr><w:pStyle w:val="Footer"/><w:jc w:val="right"/></w:pPr>` +
    `<w:r><w:t xml:space="preserve">EXAMPLE FOOTER — page </w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;

  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  return [
    {
      name: '[Content_Types].xml',
      data:
        `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>` +
        `<Override PartName="/word/document.xml" ContentType="${CT}.${o.dotx ? 'template' : 'document'}.main+xml"/>` +
        `<Override PartName="/word/styles.xml" ContentType="${CT}.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${CT}.numbering+xml"/>` +
        `<Override PartName="/word/header1.xml" ContentType="${CT}.header+xml"/><Override PartName="/word/footer1.xml" ContentType="${CT}.footer+xml"/>` +
        `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    },
    { name: '_rels/.rels', data: `${X}<Relationships xmlns="${PKG}">${rel('rId1', `${R}/officeDocument`, 'word/document.xml')}${rel('rId2', `${PKG}/metadata/core-properties`, 'docProps/core.xml')}</Relationships>` },
    { name: 'word/document.xml', data: document },
    {
      name: 'word/_rels/document.xml.rels',
      data: `${X}<Relationships xmlns="${PKG}">${rel('rId1', `${R}/styles`, 'styles.xml')}${rel('rId2', `${R}/numbering`, 'numbering.xml')}${rel('rIdH', `${R}/header`, 'header1.xml')}${rel('rIdF', `${R}/footer`, 'footer1.xml')}</Relationships>`,
    },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: numbering },
    { name: 'word/header1.xml', data: header },
    { name: 'word/_rels/header1.xml.rels', data: `${X}<Relationships xmlns="${PKG}">${rel('rIdImg', `${R}/image`, 'media/image1.png')}</Relationships>` },
    { name: 'word/footer1.xml', data: footer },
    { name: 'word/media/image1.png', data: base64ToBytes(EXAMPLE_LOGO_PNG_BASE64) },
    {
      name: 'docProps/core.xml',
      data: `${X}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>EXAMPLE template</dc:title><dc:creator>EXAMPLE</dc:creator></cp:coreProperties>`,
    },
  ];
}

const FIXED = new Date(Date.UTC(2026, 10, 1, 0, 0, 0));

/** The fixture as .docx bytes (DEFLATE-compressed by default). */
export async function templateFixture(o: TemplateFixtureOptions = {}): Promise<Uint8Array> {
  const parts = templateParts(o);
  return o.deflate === false ? zip(parts, FIXED) : zipDeflated(parts, FIXED);
}
