import { describe, expect, it } from 'vitest';
import { buildBlocks } from './blocks';
import { DOCX_MIME, toDocx } from './docx';
import { LABELS_KM, SAMPLE_START, SAMPLE_TZ, sampleDoc } from './fixtures';
import type { Block, Template } from './model';
import { stripBreaks } from './khmerBreak';
import { have, unzipStored, xmllint, xmlProblem, Z } from './testkit';

const meta = { title: sampleDoc().title, lang: 'km' as const, pageLabel: LABELS_KM.page, createdAt: SAMPLE_START };
const blocksFor = (template: Template, header?: string) =>
  buildBlocks(sampleDoc(), { template, labels: LABELS_KM, header }, { tzOffsetMinutes: SAMPLE_TZ });
const parts = (blocks: Block[]) => Object.fromEntries(unzipStored(toDocx(blocks, meta)).map((f) => [f.name, f.text]));
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** the visible text of a part: all w:t contents joined per paragraph */
const paragraphs = (xml: string) =>
  [...xml.matchAll(/<w:p>.*?<\/w:p>/gs)].map((p) => unescape([...p[0].matchAll(/<w:t[^>]*>([^<]*)<\/w:t>|<w:tab\/>/g)].map((m) => m[1] ?? '\t').join('')));

const PARTS = [
  '[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml',
  'word/numbering.xml', 'word/settings.xml', 'word/fontTable.xml', 'word/footer1.xml', 'docProps/core.xml', 'docProps/app.xml',
];

describe('toDocx', () => {
  it('has every part, [Content_Types].xml first, and every part is well-formed XML', () => {
    for (const t of ['minutes', 'bilingual', 'khmer', 'summary', 'actions'] as Template[]) {
      const files = unzipStored(toDocx(blocksFor(t, 'អង្គភាពឧទាហរណ៍\nការិយាល័យ ក'), meta));
      expect(files.map((f) => f.name)).toEqual(PARTS);
      for (const f of files) {
        expect(f.text.startsWith('<?xml version="1.0" encoding="UTF-8"')).toBe(true);
        expect(xmlProblem(f.text), `${t} ${f.name}`).toBeNull();
      }
    }
  });

  it.skipIf(!have('xmllint'))('every part passes xmllint (real tool)', () => {
    for (const f of unzipStored(toDocx(blocksFor('minutes', 'A & B <C>'), meta))) xmllint(f.text);
    for (const f of unzipStored(toDocx(blocksFor('bilingual'), meta))) xmllint(f.text);
  });

  it('declares every part and relationship it uses', () => {
    const p = parts(blocksFor('minutes'));
    for (const name of PARTS.filter((n) => !n.endsWith('.rels') && n !== '[Content_Types].xml')) {
      expect(p['[Content_Types].xml']).toContain(`PartName="/${name}"`);
    }
    expect(p['_rels/.rels']).toContain('Target="word/document.xml"');
    for (const target of ['styles.xml', 'numbering.xml', 'settings.xml', 'footer1.xml', 'fontTable.xml']) {
      expect(p['word/_rels/document.xml.rels']).toContain(`Target="${target}"`);
    }
    const footerId = /Id="(rId\d+)"[^>]*Target="footer1.xml"/.exec(p['word/_rels/document.xml.rels'])![1];
    expect(p['word/document.xml']).toContain(`<w:footerReference w:type="default" r:id="${footerId}"/>`);
    expect(DOCX_MIME).toContain('wordprocessingml.document');
  });

  it('is A4 with 2.5 cm margins (3 cm left)', () => {
    const doc = parts(blocksFor('minutes'))['word/document.xml'];
    expect(doc).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(doc).toMatch(/<w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1701"/);
    expect(doc.indexOf('<w:sectPr>')).toBeGreaterThan(doc.lastIndexOf('</w:p>'));
  });

  it('body is 12 pt for Latin and Khmer, with the Khmer complex-script fonts', () => {
    const styles = parts(blocksFor('minutes'))['word/styles.xml'];
    const defaults = /<w:rPrDefault>.*?<\/w:rPrDefault>/s.exec(styles)![0];
    expect(defaults).toContain('<w:sz w:val="24"/><w:szCs w:val="24"/>');
    expect(defaults).toContain('w:cs="Khmer OS Siemreap"');
    expect(defaults).toContain('w:ascii="Times New Roman"');
    expect(defaults).toContain('w:hAnsi="Times New Roman"');
    expect(defaults).toContain('w:bidi="km-KH"');
    for (const id of ['Title', 'Heading1']) {
      const st = new RegExp(`<w:style [^>]*w:styleId="${id}">.*?</w:style>`, 's').exec(styles)![0];
      expect(st).toContain('w:cs="Khmer OS Muol Light"');
      expect(st).toContain('<w:b/><w:bCs/>'); // bold for Latin and for Khmer
    }
    // every size is written for both scripts
    expect((styles.match(/<w:sz /g) ?? []).length).toBe((styles.match(/<w:szCs /g) ?? []).length);
    // line spacing is proportional, never exact (exact clips Khmer subscripts)
    expect(styles).toContain('<w:spacing w:after="120" w:line="276" w:lineRule="auto"/>');
    expect(styles).not.toContain('w:lineRule="exact"');
  });

  it('has real styles, a real bullet list and aligned indents', () => {
    const p = parts(blocksFor('minutes'));
    for (const id of ['Normal', 'Title', 'Heading1', 'BodyText', 'ListBullet', 'TableGrid', 'Footer']) {
      expect(p['word/styles.xml']).toContain(`w:styleId="${id}"`);
    }
    expect(p['word/styles.xml']).toContain('<w:name w:val="heading 1"/>');
    expect(p['word/styles.xml']).toContain('<w:name w:val="List Bullet"/>');
    expect(p['word/styles.xml']).toMatch(/w:styleId="ListBullet">.*?<w:numPr><w:ilvl w:val="0"\/><w:numId w:val="1"\/><\/w:numPr>/s);
    expect(p['word/numbering.xml']).toContain('<w:numFmt w:val="bullet"/>');
    expect(p['word/numbering.xml']).toContain('<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>');
    expect(p['word/numbering.xml']).toContain('<w:ind w:left="709" w:hanging="354"/>');
    expect(p['word/styles.xml']).toContain('<w:ind w:firstLine="709"/>');
    const doc = p['word/document.xml'];
    const used = new Set([...doc.matchAll(/<w:pStyle w:val="(\w+)"\/>/g)].map((m) => m[1]));
    for (const id of used) expect(p['word/styles.xml'], id).toContain(`w:styleId="${id}"`);
    expect(used.has('ListBullet')).toBe(true);
    expect(used.has('Heading1')).toBe(true);
    expect(used.has('BodyText')).toBe(true);
    // the first-line indent comes from the style, on every body paragraph
    expect((doc.match(/<w:pStyle w:val="BodyText"\/>/g) ?? []).length).toBe(3);
  });

  it('justifies Khmer with thaiDistribute and Latin-only paragraphs with both', () => {
    const doc = parts(blocksFor('bilingual'))['word/document.xml'];
    const paras = [...doc.matchAll(/<w:p>.*?<\/w:p>/gs)].map((m) => m[0]);
    const french = paras.find((x) => x.includes('De notre côté'))!;
    expect(french).toContain('<w:pStyle w:val="TranscriptOriginal"/><w:jc w:val="both"/>');
    const khmer = paras.find((x) => x.includes('TranscriptLine') && x.includes('M. C'))!;
    expect(khmer).toContain('<w:keepNext/><w:jc w:val="thaiDistribute"/>');
    expect(doc).not.toContain('w:val="distribute"');
  });

  it('marks Khmer runs as complex script and leaves Latin runs alone', () => {
    const doc = parts(blocksFor('bilingual'))['word/document.xml'];
    const runs = [...doc.matchAll(/<w:r>(<w:rPr>.*?<\/w:rPr>)?<w:t xml:space="preserve">([^<]*)<\/w:t><\/w:r>/g)];
    expect(runs.length).toBeGreaterThan(20);
    for (const [, rPr = '', text] of runs) {
      const khmer = /[\u1780-\u17FF]/.test(text);
      expect(rPr.includes('<w:cs/>'), text).toBe(khmer);
    }
  });

  it('has bordered tables for the details and the action items', () => {
    const p = parts(blocksFor('minutes'));
    const doc = p['word/document.xml'];
    expect((doc.match(/<w:tbl>/g) ?? []).length).toBe(2);
    expect(doc).toContain('<w:tblStyle w:val="TableGrid"/>');
    expect(p['word/styles.xml']).toMatch(/<w:tblBorders><w:top w:val="single"/);
    expect(p['word/styles.xml']).toContain('<w:insideV w:val="single"');
    const tables = [...doc.matchAll(/<w:tbl>.*?<\/w:tbl>/gs)].map((m) => m[0]);
    expect((tables[0].match(/<w:tr>/g) ?? []).length).toBe(5);
    expect((tables[1].match(/<w:tr>/g) ?? []).length).toBe(5); // header + 4 actions
    expect((tables[1].match(/<w:tblHeader\/>/g) ?? []).length).toBe(1);
    for (const t of tables) {
      const grid = [...t.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));
      expect(grid.reduce((a, b) => a + b, 0)).toBe(11906 - 1701 - 1417);
      // every row has one cell per grid column
      for (const r of t.matchAll(/<w:tr>.*?<\/w:tr>/gs)) expect((r[0].match(/<w:tc>/g) ?? []).length).toBe(grid.length);
    }
    expect(paragraphs(tables[1]).map(stripBreaks)).toContain(LABELS_KM.notStated);
  });

  it('has a centred footer with a PAGE field', () => {
    const p = parts(blocksFor('minutes'));
    const footer = p['word/footer1.xml'];
    expect(footer).toContain('<w:fldChar w:fldCharType="begin"/>');
    expect(footer).toMatch(/<w:instrText xml:space="preserve"> PAGE <\/w:instrText>/);
    expect(footer).toContain('<w:fldChar w:fldCharType="end"/>');
    expect(footer).toContain(LABELS_KM.page);
    expect(p['word/styles.xml']).toMatch(/w:styleId="Footer">.*?<w:jc w:val="center"\/>/s);
    const noLabel = Object.fromEntries(unzipStored(toDocx(blocksFor('minutes'), { ...meta, pageLabel: '' })).map((f) => [f.name, f.text]));
    expect(noLabel['word/footer1.xml']).not.toContain('<w:t xml:space="preserve">');
  });

  it('has document properties and current-Word compatibility settings', () => {
    const p = parts(blocksFor('minutes'));
    expect(p['docProps/core.xml']).toContain('<dcterms:created xsi:type="dcterms:W3CDTF">2026-11-12T02:00:00Z</dcterms:created>');
    expect(stripBreaks(unescape(/<dc:title>(.*?)<\/dc:title>/.exec(p['docProps/core.xml'])![1]))).toBe(sampleDoc().title);
    expect(p['word/settings.xml']).toContain('<w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>');
    expect(p['word/settings.xml']).toContain('<w:themeFontLang w:val="en-US" w:bidi="km-KH"/>');
  });

  it('escapes < & > " and drops characters XML does not allow', () => {
    const nasty = 'a < b & c > d "q" ]]> </w:t><w:br/> &amp;' + String.fromCharCode(1) + String.fromCharCode(0xb) + String.fromCharCode(0xd800);
    const blocks: Block[] = [
      { t: 'header', text: nasty }, { t: 'title', text: nasty }, { t: 'badge', text: nasty }, { t: 'meta', rows: [[nasty, nasty]] },
      { t: 'h', text: nasty }, { t: 'note', text: nasty }, { t: 'p', text: nasty }, { t: 'bullets', items: [nasty] },
      { t: 'table', head: [nasty, 'x'], rows: [[nasty], [nasty, nasty, 'extra']] },
      { t: 'line', time: nasty, speaker: nasty, text: nasty, sub: nasty }, { t: 'footnote', text: nasty },
    ];
    const files = unzipStored(toDocx(blocks, { title: nasty, lang: 'en', pageLabel: nasty }));
    for (const f of files) expect(xmlProblem(f.text), f.name).toBeNull();
    if (have('xmllint')) for (const f of files) xmllint(f.text);
    const doc = files.find((f) => f.name === 'word/document.xml')!.text;
    expect(doc).toContain('a &lt; b &amp; c &gt; d &quot;q&quot; ]]&gt; &lt;/w:t&gt;&lt;w:br/&gt; &amp;amp;');
    expect(doc).not.toContain(String.fromCharCode(1));
    expect(paragraphs(doc).filter((x) => x === 'a < b & c > d "q" ]]> </w:t><w:br/> &amp;').length).toBeGreaterThanOrEqual(10);
  });

  it('adds Khmer word breaks to the text, keeps the words, and turns newlines and tabs into Word elements', () => {
    const doc = parts(blocksFor('minutes'))['word/document.xml'];
    expect(doc).toContain(Z);
    const text = stripBreaks(paragraphs(doc).join('\n'));
    expect(text).toContain('អង្គប្រជុំបានពិភាក្សាអំពីការរៀបចំសិក្ខាសាលាបណ្តុះបណ្តាលរយៈពេលពីរថ្ងៃ');
    expect(text).toContain(LABELS_KM.recommendationsNote);
    expect(text).toContain(LABELS_KM.disclaimer);
    const multi = Object.fromEntries(unzipStored(toDocx([{ t: 'p', text: 'one\ntwo\tthree' }], meta)).map((f) => [f.name, f.text]))['word/document.xml'];
    expect(multi).toContain('<w:t xml:space="preserve">one</w:t></w:r><w:r><w:br/></w:r><w:r><w:t xml:space="preserve">two</w:t><w:tab/><w:t xml:space="preserve">three</w:t>');
  });

  it('separates touching tables and never ends the body with a table', () => {
    const blocks: Block[] = [{ t: 'meta', rows: [['a', 'b']] }, { t: 'table', head: ['x'], rows: [['y']] }];
    const doc = Object.fromEntries(unzipStored(toDocx(blocks, meta)).map((f) => [f.name, f.text]))['word/document.xml'];
    expect(doc).not.toContain('</w:tbl><w:tbl>');
    expect(doc).toMatch(/<\/w:tbl><w:p>.*?<\/w:p><w:sectPr>/s);
  });

  it('is deterministic for the same input and creation time', () => {
    const a = toDocx(blocksFor('minutes'), meta);
    const b = toDocx(blocksFor('minutes'), meta);
    expect(a.length).toBe(b.length);
    expect(a.every((byte, i) => byte === b[i])).toBe(true);
  });
});
