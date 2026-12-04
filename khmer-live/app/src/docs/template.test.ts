import { describe, expect, it } from 'vitest';
import { buildBlocks } from './blocks';
import { LABELS_KM, SAMPLE_START, SAMPLE_TZ, sampleDoc } from './fixtures';
import { applyTemplate, TEMPLATE_PLACEHOLDER, TemplateError } from './template';
import { FIXTURE_MARGINS, templateFixture, templateParts } from './templateFixture';
import { childProcess, fs, have, tmpDir, xmllint, xmlProblem } from './testkit';
import { unzip, ZipError } from './unzip';
import { zip, zipDeflated } from './zip';

const meta = { title: sampleDoc().title, lang: 'km' as const, pageLabel: LABELS_KM.page, createdAt: SAMPLE_START };
const blocks = () => buildBlocks(sampleDoc(), { template: 'minutes', labels: LABELS_KM }, { tzOffsetMinutes: SAMPLE_TZ });
const dec = new TextDecoder();
async function partsOf(bytes: Uint8Array): Promise<Record<string, string>> {
  return Object.fromEntries((await unzip(bytes)).map((e) => [e.name, dec.decode(e.data)]));
}
async function rawOf(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
  return Object.fromEntries((await unzip(bytes)).map((e) => [e.name, e.data]));
}
const bodyText = (xml: string) => [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

describe('unzip / zipDeflated', () => {
  it('reads back stored and DEFLATE entries, CRC checked', async () => {
    const entries = [
      { name: 'a.xml', data: '<a>' + 'ខ្មែរ '.repeat(500) + '</a>' },
      { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3]) },
      { name: 'ឯកសារ.txt', data: 'UTF-8 name' },
    ];
    for (const bytes of [zip(entries), await zipDeflated(entries)]) {
      const out = await unzip(bytes);
      expect(out.map((e) => e.name)).toEqual(['a.xml', 'dir/b.bin', 'ឯកសារ.txt']);
      expect(dec.decode(out[0].data)).toBe(entries[0].data);
      expect([...out[1].data]).toEqual([1, 2, 3]);
    }
    const deflated = await zipDeflated(entries);
    expect(deflated.length).toBeLessThan(zip(entries).length / 2); // the repeated Khmer compresses
  });

  it('refuses what is not a zip, and damaged data', async () => {
    await expect(unzip(new TextEncoder().encode('not a zip file at all, sorry'))).rejects.toThrow(ZipError);
    const bytes = zip([{ name: 'a.txt', data: 'hello world' }]);
    const broken = bytes.slice();
    broken[30 + 5 + 2] ^= 0xff; // a byte of the content
    await expect(unzip(broken)).rejects.toThrow(/CRC/);
  });

  it.skipIf(!have('unzip'))('Info-ZIP accepts the deflated archive (real tool)', async () => {
    const dir = fs.mkdtempSync(`${tmpDir()}/kl-zip-`);
    fs.writeFileSync(`${dir}/t.zip`, await zipDeflated([{ name: 'a.xml', data: '<a>' + 'x'.repeat(5000) + '</a>' }, { name: 'b.txt', data: 'ខ្មែរ' }]));
    const out = childProcess.execFileSync('unzip', ['-t', `${dir}/t.zip`], { encoding: 'utf8' });
    expect(out).toContain('No errors detected');
  });
});

describe('applyTemplate', () => {
  it('keeps every template part; only document, styles and numbering change', async () => {
    const template = await templateFixture();
    const before = await rawOf(template);
    const after = await rawOf(await applyTemplate(template, blocks(), meta));
    expect(Object.keys(after)).toEqual(Object.keys(before));
    const changed = Object.keys(before).filter((k) => dec.decode(before[k]) !== dec.decode(after[k]));
    expect(changed.sort()).toEqual(['word/document.xml', 'word/numbering.xml', 'word/styles.xml']);
    expect(after['word/media/image1.png']).toEqual(before['word/media/image1.png']);
    for (const [name, data] of Object.entries(after)) if (name.endsWith('.xml') || name.endsWith('.rels')) expect(xmlProblem(dec.decode(data)), name).toBeNull();
  });

  it('replaces the placeholder paragraph (split over two runs) and keeps the text around it', async () => {
    const out = await partsOf(await applyTemplate(await templateFixture(), blocks(), meta));
    const doc = out['word/document.xml'];
    expect(doc).not.toContain('KHMER_');
    const text = bodyText(doc).replace(/​/g, '');
    const before = text.indexOf('template text before the content');
    const title = text.indexOf(sampleDoc().title);
    const disclaimer = text.indexOf(LABELS_KM.disclaimer);
    const after = text.indexOf('Template text after the content');
    expect(before).toBeGreaterThanOrEqual(0);
    expect(title).toBeGreaterThan(before);
    expect(disclaimer).toBeGreaterThan(title);
    expect(after).toBeGreaterThan(disclaimer);
  });

  it('without a placeholder, appends after the template body and before the final sectPr', async () => {
    const out = await partsOf(await applyTemplate(await templateFixture({ placeholder: false }), blocks(), meta));
    const doc = out['word/document.xml'];
    const text = bodyText(doc).replace(/​/g, '');
    expect(text.indexOf('Template text after the content')).toBeLessThan(text.indexOf(sampleDoc().title));
    expect(doc.indexOf(LABELS_KM.disclaimer.slice(0, 4))).toBeLessThan(doc.lastIndexOf('<w:sectPr>'));
    expect(doc.trimEnd().endsWith('</w:sectPr></w:body></w:document>')).toBe(true);
  });

  it('keeps the page setup, header and footer references exactly', async () => {
    const original = templateParts().find((p) => p.name === 'word/document.xml')!.data as string;
    const sect = original.slice(original.indexOf('<w:sectPr>'), original.indexOf('</w:sectPr>') + 11);
    const doc = (await partsOf(await applyTemplate(await templateFixture(), blocks(), meta)))['word/document.xml'];
    expect(doc).toContain(sect);
    expect(sect).toContain(`w:left="${FIXTURE_MARGINS.left}"`);
    // our tables are as wide as the template's text area, not ours
    const width = 11906 - FIXTURE_MARGINS.left - FIXTURE_MARGINS.right;
    expect(doc).toContain(`<w:tblW w:w="${width}" w:type="dxa"/>`);
  });

  it("uses the template's styles by name, adds ours without clobbering", async () => {
    const template = await templateFixture();
    const original = (await partsOf(template))['word/styles.xml'];
    const out = await partsOf(await applyTemplate(template, blocks(), meta));
    const styles = out['word/styles.xml'];
    const doc = out['word/document.xml'];
    // every original style is still there, unchanged
    for (const m of original.matchAll(/<w:style\b[\s\S]*?<\/w:style>/g)) expect(styles).toContain(m[0]);
    // template Title / heading 1 are used as they are (their own look)
    expect(doc).toContain('<w:pStyle w:val="Title"/>');
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>');
    expect(styles.match(/w:styleId="Heading1"/g)!.length).toBe(1);
    // "Note" is taken by a different template style: ours comes in under another id
    expect(styles).toMatch(/w:styleId="KLNote"><w:name w:val="Note"\/>/);
    expect(doc).toContain('<w:pStyle w:val="KLNote"/>');
    expect(doc).not.toContain('<w:pStyle w:val="Note"/>');
    // missing styles are added: Table Grid, List Bullet, Body Text, Disclaimer…
    for (const id of ['TableGrid', 'ListBullet', 'BodyText', 'Disclaimer', 'TranscriptLine']) expect(styles).toContain(`w:styleId="${id}"`);
    // only one default paragraph style (the template's Normal)
    expect(styles.match(/w:type="paragraph" w:default="1"/g)!.length).toBe(1);
    // added styles carry our line spacing (the template has no document defaults for it)
    expect(/w:styleId="BodyText">[\s\S]*?<\/w:style>/.exec(styles)![0]).toContain('w:line="276"');
  });

  it('adds a bullet list next to the template\'s own lists', async () => {
    const out = await partsOf(await applyTemplate(await templateFixture(), blocks(), meta));
    const numbering = out['word/numbering.xml'];
    expect(numbering).toContain('<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>');
    expect(numbering).toContain('<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>');
    expect(numbering.indexOf('w:abstractNumId="1"><w:multiLevelType')).toBeLessThan(numbering.indexOf('<w:num w:numId="1">'));
    expect(out['word/document.xml']).toContain('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>');
  });

  it('creates numbering.xml (part, relationship, content type) when the template has none', async () => {
    const parts = templateParts().filter((p) => p.name !== 'word/numbering.xml').map((p) => {
      if (p.name === 'word/_rels/document.xml.rels') return { ...p, data: (p.data as string).replace(/<Relationship Id="rId2"[^>]*\/>/, '') };
      if (p.name === '[Content_Types].xml') return { ...p, data: (p.data as string).replace(/<Override PartName="\/word\/numbering.xml"[^>]*\/>/, '') };
      return p;
    });
    const out = await partsOf(await applyTemplate(zip(parts), blocks(), meta));
    expect(out['word/numbering.xml']).toContain('<w:num w:numId="1">');
    expect(out['word/_rels/document.xml.rels']).toMatch(/Type="[^"]*\/numbering" Target="numbering.xml"/);
    expect(out['[Content_Types].xml']).toContain('PartName="/word/numbering.xml"');
  });

  it('a .dotx template becomes a document; stored (uncompressed) templates work too', async () => {
    const out = await partsOf(await applyTemplate(await templateFixture({ dotx: true, deflate: false }), blocks(), meta));
    expect(out['[Content_Types].xml']).toContain('wordprocessingml.document.main+xml');
    expect(out['[Content_Types].xml']).not.toContain('template.main+xml');
  });

  it('keeps a section break that sits on the placeholder paragraph', async () => {
    const parts = templateParts().map((p) =>
      p.name === 'word/document.xml'
        ? { ...p, data: (p.data as string).replace('<w:pStyle w:val="Normal"/></w:pPr>', '<w:pStyle w:val="Normal"/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr>') }
        : p,
    );
    const doc = (await partsOf(await applyTemplate(zip(parts), blocks(), meta)))['word/document.xml'];
    expect(doc).toContain('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr>');
    expect(bodyText(doc)).not.toContain('KHMER_');
    expect(doc.indexOf(LABELS_KM.disclaimer.slice(0, 4))).toBeLessThan(doc.indexOf('<w:sectPr><w:pgSz'));
  });

  it('refuses what it cannot handle, with a message', async () => {
    await expect(applyTemplate(zip([{ name: 'x.txt', data: 'x' }]), blocks(), meta)).rejects.toThrow(TemplateError);
    const strict = templateParts().map((p) => (p.name === 'word/document.xml' ? { ...p, data: (p.data as string).replace('<w:body>', '<w:body xmlns:s="http://purl.oclc.org/ooxml/wordprocessingml/main">') } : p));
    await expect(applyTemplate(zip(strict), blocks(), meta)).rejects.toThrow(/Strict/);
    const macro = [...templateParts(), { name: 'word/vbaProject.bin', data: new Uint8Array([0]) }];
    await expect(applyTemplate(zip(macro), blocks(), meta)).rejects.toThrow(/macro/);
    expect(TEMPLATE_PLACEHOLDER).toBe('{{KHMER_LIVE_CONTENT}}');
  });

  it.skipIf(!have('xmllint'))('every XML part passes xmllint (real tool)', async () => {
    for (const [name, text] of Object.entries(await partsOf(await applyTemplate(await templateFixture(), blocks(), meta)))) {
      if (name.endsWith('.xml') || name.endsWith('.rels')) xmllint(text);
    }
  });

  it.skipIf(!have('python3'))('python-docx opens it: header image, footer, margins, styles (real tool)', async (ctx) => {
    try { childProcess.execFileSync('python3', ['-c', 'import docx'], { stdio: 'ignore' }); } catch { ctx.skip(); return; }
    const dir = fs.mkdtempSync(`${tmpDir()}/kl-tpl-`);
    fs.writeFileSync(`${dir}/t.docx`, await applyTemplate(await templateFixture(), blocks(), meta));
    const script = [
      'import docx, json, sys',
      'd = docx.Document(sys.argv[1]); s = d.sections[0]',
      'print(json.dumps({"left": s.left_margin.twips if hasattr(s.left_margin, "twips") else int(s.left_margin / 635),',
      ' "header": s.header.paragraphs[0].text, "footer": s.footer.paragraphs[0].text,',
      ' "images": [p.partname for p in s.header.part.package.parts if "media" in str(p.partname)],',
      ' "first": d.paragraphs[0].text, "last": d.paragraphs[-1].text, "tables": len(d.tables),',
      ' "styles": sorted({p.style.name for p in d.paragraphs})}))',
    ].join('\n');
    const r = JSON.parse(childProcess.execFileSync('python3', ['-c', script, `${dir}/t.docx`], { encoding: 'utf8' }));
    expect(r.left).toBe(FIXTURE_MARGINS.left);
    expect(r.header).toContain('EXAMPLE HEADER');
    expect(r.footer).toContain('EXAMPLE FOOTER');
    expect(r.images).toEqual(['/word/media/image1.png']);
    expect(r.first).toContain('template text before');
    expect(r.last).toContain('Template text after');
    expect(r.tables).toBe(2);
    expect(r.styles).toEqual(expect.arrayContaining(['Title', 'Heading 1', 'Official Note', 'List Bullet', 'Body Text', 'Note', 'Disclaimer']));
  });
});
