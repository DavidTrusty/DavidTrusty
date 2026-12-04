import { describe, expect, it } from 'vitest';
import { buildBlocks } from './blocks';
import { LABELS_EN, LABELS_KM, SAMPLE_START, SAMPLE_TZ, sampleDoc } from './fixtures';
import type { Block, Template } from './model';
import { PDF_PAGE, toPdf } from './pdf';
import type { PdfMeta } from './pdf';
import { createShaper } from './shaper';
import { childProcess, fs, have, pdfResources, pdfStreams, tmpDir } from './testkit';
import { parseTtf } from './ttf';

const res = pdfResources();
const meta = (extra: Partial<PdfMeta> = {}): PdfMeta => ({ title: sampleDoc().title, lang: 'km', pageLabel: LABELS_KM.page, createdAt: SAMPLE_START, resources: res, ...extra });
const blocksFor = (template: Template, header?: string) => buildBlocks(sampleDoc(), { template, labels: LABELS_KM, header }, { tzOffsetMinutes: SAMPLE_TZ });
const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b);
const squash = (s: string) => s.replace(/[\s​]+/g, '');

function tmpFile(name: string, data: Uint8Array): string {
  const dir = fs.mkdtempSync(`${tmpDir()}/kl-pdf-`);
  const file = `${dir}/${name}`;
  fs.writeFileSync(file, data);
  return file;
}
const pdftotext = (file: string, args: string[] = []) => childProcess.execFileSync('pdftotext', [...args, file, '-'], { encoding: 'utf8' });

describe('HarfBuzz shaping (WebAssembly)', () => {
  it('reorders the pre-base vowel, forms subscripts and positions marks', async () => {
    const shaper = await createShaper(res.harfbuzzWasm);
    const font = shaper.loadFont(res.regular);
    expect(font.upem).toBe(parseTtf(res.regular).unitsPerEm);
    const e = font.shape('េ', 'Khmr', 'km'); // the vowel alone (drawn on a dotted circle)
    const ko = font.shape('ក', 'Khmr', 'km')[0].gid;
    const kaeut = font.shape('កើត', 'Khmr', 'km');
    // the pre-base part of ើ is drawn BEFORE ក, although it is typed after it
    expect(kaeut[0].gid).not.toBe(ko);
    expect(kaeut[1].gid).toBe(ko);
    expect(e.map((g) => g.gid)).toContain(kaeut[0].gid);
    // ្រ (coeng ro) is a pre-base subscript: first glyph, and not the plain ro
    const ro = font.shape('រ', 'Khmr', 'km')[0].gid;
    const krom = font.shape('ក្រុម', 'Khmr', 'km');
    expect(krom[0].gid).not.toBe(ro);
    expect(krom[1].gid).toBe(ko);
    // the whole syllable is one cluster
    expect(krom[0].cluster).toBe(0);
    expect(krom[1].cluster).toBe(0);
    // GPOS: marks get zero advance and an offset
    const page = font.shape('ទំព័រ', 'Khmr', 'km');
    expect(page.some((g) => g.xAdvance === 0 && g.xOffset !== 0)).toBe(true);
  });
});

describe('toPdf', () => {
  it('writes a well-formed A4 PDF with the fonts embedded', async () => {
    const pdf = await toPdf(blocksFor('minutes'), meta());
    const s = latin1(pdf);
    expect(s.startsWith('%PDF-1.7\n')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toContain(`/MediaBox [0 0 ${PDF_PAGE.width} ${PDF_PAGE.height}]`);
    expect(s.match(/\/Type \/Page /g)?.length).toBe(2);
    expect(s.match(/\/Subtype \/CIDFontType2/g)?.length).toBe(2); // regular + bold
    expect(s).toContain('/Encoding /Identity-H');
    expect(s).toContain('/CIDToGIDMap /Identity');
    expect(s.match(/\/FontFile2/g)?.length).toBe(2);
    expect(s.match(/\/ToUnicode/g)?.length).toBe(2);
    expect(s).toContain('/BaseFont /KantumruyPro-Regular');
    // xref offsets point at the objects
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((off, i) => expect(s.slice(off, off + 12)).toMatch(new RegExp(`^${i + 1} 0 obj\n`)));
  });

  it('is deterministic for a fixed creation time', async () => {
    const a = await toPdf(blocksFor('actions'), meta());
    const b = await toPdf(blocksFor('actions'), meta());
    expect(a).toEqual(b);
  });

  it('carries the real Khmer text of every line as ActualText (logical order, no ZWSP)', async () => {
    const pdf = await toPdf(blocksFor('minutes'), meta());
    const streams = (await pdfStreams(pdf)).filter((x) => x.includes('BT'));
    const actual = streams.join('\n').match(/\/ActualText <FEFF([0-9A-F]*)>/g)!.map((m) => {
      const hex = /<FEFF([0-9A-F]*)>/.exec(m)![1];
      let t = '';
      for (let i = 0; i < hex.length; i += 4) t += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      return t;
    });
    const all = actual.join('');
    expect(all).not.toContain('​');
    expect(squash(all)).toContain(squash(LABELS_KM.disclaimer));
    expect(squash(all)).toContain(squash(sampleDoc().minutes!.summary));
    expect(all).toContain(`${LABELS_KM.page} 1`);
    expect(all).toContain(`${LABELS_KM.page} 2`);
    // glyphs are positioned with TJ (HarfBuzz advances and offsets)
    expect(streams[0]).toMatch(/\] TJ/);
  });

  it('prints the optional running header on every page and nothing when absent', async () => {
    const withHeader = (await pdfStreams(await toPdf(blocksFor('bilingual'), meta({ runningHeader: 'EXAMPLE header' })))).filter((x) => x.includes('BT'));
    const hex = (t: string) => [...t].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('');
    expect(withHeader.length).toBeGreaterThan(1);
    for (const page of withHeader) expect(page).toContain(hex('EXAMPLE header'));
    const without = (await pdfStreams(await toPdf(blocksFor('bilingual'), meta()))).filter((x) => x.includes('BT'));
    for (const page of without) expect(page).not.toContain(hex('EXAMPLE header'));
  });

  it('cuts a word longer than the line between clusters instead of overflowing', async () => {
    const long = 'A'.repeat(400) + ' ' + 'ក'.repeat(300);
    const blocks: Block[] = [{ t: 'title', text: 'x' }, { t: 'p', text: long }, { t: 'footnote', text: LABELS_EN.disclaimer }];
    const streams = (await pdfStreams(await toPdf(blocks, meta({ lang: 'en', pageLabel: 'Page' })))).filter((x) => x.includes('BT'));
    const xs = [...streams.join('\n').matchAll(/1 0 0 1 ([\d.]+) [\d.]+ Tm/g)].map((m) => Number(m[1]));
    expect(xs.length).toBeGreaterThan(5);
    for (const x of xs) expect(x).toBeLessThan(PDF_PAGE.width - PDF_PAGE.right);
  });

  it('refuses without fonts and shaper', async () => {
    await expect(toPdf(blocksFor('summary'), { ...meta(), resources: undefined })).rejects.toThrow(/no fonts/);
  });

  it('a long transcript flows over several pages, each with its number', async () => {
    const doc = sampleDoc();
    doc.lines = Array.from({ length: 12 }, () => doc.lines).flat();
    const pdf = await toPdf(buildBlocks(doc, { template: 'bilingual', labels: LABELS_KM }, { tzOffsetMinutes: SAMPLE_TZ }), meta());
    const pages = latin1(pdf).match(/\/Type \/Page /g)!.length;
    expect(pages).toBeGreaterThan(5);
    const streams = (await pdfStreams(pdf)).filter((x) => x.includes('BT'));
    const hex = (t: string) => [...t].map((c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).join('');
    streams.forEach((page, i) => expect(page).toContain(hex(`${LABELS_KM.page} ${i + 1}`)));
  });

  it.skipIf(!have('pdftotext'))('pdftotext returns the Khmer text in reading order (real tool)', async () => {
    const file = tmpFile('minutes.pdf', await toPdf(blocksFor('minutes', 'អង្គភាពឧទាហរណ៍'), meta()));
    const text = pdftotext(file);
    const doc = sampleDoc();
    for (const s of [doc.title, 'អង្គភាពឧទាហរណ៍', LABELS_KM.disclaimer, doc.minutes!.decisions[0], doc.minutes!.actions[2].task, `${LABELS_KM.page} 2`]) {
      expect(squash(text)).toContain(squash(s));
    }
    expect(squash(text)).toContain(squash(doc.minutes!.summary.split('\n')[0]));
    const info = childProcess.execFileSync('pdfinfo', [file], { encoding: 'utf8' });
    expect(info).toMatch(/Pages:\s+2/);
    expect(info).toMatch(/Page size:\s+595.28 x 841.89 pts \(A4\)/);
    expect(info).toContain(doc.title);
  });

  it.skipIf(!have('pdffonts'))('pdffonts: embedded CID TrueType, Identity-H, with ToUnicode (real tool)', async () => {
    const file = tmpFile('m.pdf', await toPdf(blocksFor('summary'), meta()));
    const out = childProcess.execFileSync('pdffonts', [file], { encoding: 'utf8' });
    expect(out).toMatch(/KantumruyPro-Regular\s+CID TrueType\s+Identity-H\s+yes\s+no\s+yes/);
    expect(out).toMatch(/KantumruyPro-Bold\s+CID TrueType\s+Identity-H\s+yes\s+no\s+yes/);
  });
});
