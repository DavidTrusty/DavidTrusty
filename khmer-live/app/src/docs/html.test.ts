import { describe, expect, it } from 'vitest';
import { buildBlocks } from './blocks';
import { LABELS_KM, SAMPLE_TZ, sampleDoc } from './fixtures';
import { toHtml } from './html';
import { stripBreaks } from './khmerBreak';
import type { Block, Template } from './model';
import { Z } from './testkit';

const meta = { title: sampleDoc().title, lang: 'km' as const, pageLabel: LABELS_KM.page };
const html = (template: Template) => toHtml(buildBlocks(sampleDoc(), { template, labels: LABELS_KM }, { tzOffsetMinutes: SAMPLE_TZ }), meta);

describe('toHtml', () => {
  it('is a complete Khmer HTML document', () => {
    const h = html('minutes');
    expect(h.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(h).toContain('<html lang="km">');
    expect(h).toContain('<meta charset="utf-8">');
    expect(stripBreaks(h)).toContain(`<title>${sampleDoc().title}</title>`);
    expect(h.trimEnd().endsWith('</body></html>')).toBe(true);
    expect(h).not.toMatch(/<script|https?:\/\//); // self-contained: no script, nothing fetched
  });

  it('prints on A4 with a page number in the bottom margin', () => {
    const h = html('minutes');
    expect(h).toMatch(/@page\{size:A4;margin:25mm 25mm 25mm 30mm;/);
    expect(h).toMatch(/@bottom-center\{content:"ទំព័រ " counter\(page\)/);
    expect(toHtml([], { ...meta, pageLabel: '' })).toContain('@bottom-center{content:counter(page)');
  });

  it('uses 12 pt justified text that keeps Khmer clusters whole', () => {
    const h = html('minutes');
    expect(h).toMatch(/body\{[^}]*font-size:12pt/);
    expect(h).toContain('.just{text-align:justify}');
    expect(h).toContain('.just.km{text-justify:inter-character}');
    expect(h).toMatch(/body\{[^}]*word-break:normal;overflow-wrap:break-word/);
    expect(h).not.toContain('break-all');
    expect(h).toContain("'Khmer OS Siemreap','Kantumruy Pro','Noto Sans Khmer','Khmer OS'");
    expect(h).toMatch(/tr\{page-break-inside:avoid/);
    expect(h).toMatch(/\.line\{[^}]*page-break-inside:avoid/);
  });

  it('embeds the font only when a URL is given', () => {
    expect(html('minutes')).not.toContain("@font-face{font-family:'Kantumruy Pro'");
    const h = toHtml([], { ...meta, fontUrl: 'data:font/ttf;base64,AAAA', fontBoldUrl: 'fonts/a"b.ttf' });
    expect(h).toContain(`@font-face{font-family:'Kantumruy Pro';src:url("data:font/ttf;base64,AAAA");font-weight:400`);
    expect(h).toContain(`src:url("fonts/a\\"b.ttf");font-weight:700`);
  });

  it('renders every kind of block with the same structure as the Word file', () => {
    const h = html('minutes');
    expect((h.match(/<h1>/g) ?? []).length).toBe(1);
    expect((h.match(/<h2>/g) ?? []).length).toBe(11);
    expect((h.match(/<table /g) ?? []).length).toBe(2);
    expect(h).toContain('<table class="grid c3"><thead><tr><th scope="col">');
    expect((h.match(/<li /g) ?? []).length).toBe(13);
    expect(stripBreaks(h)).toContain(`<p class="note just km">${LABELS_KM.recommendationsNote}</p>`);
    expect(stripBreaks(h)).toContain(`<p class="foot just km">${LABELS_KM.disclaimer}</p>`);
    const bi = html('bilingual');
    expect((bi.match(/<div class="line just/g) ?? []).length).toBe(12);
    expect(bi).toContain('<span class="tm">09:02</span><span class="sp">M. C៖ </span>');
    expect(bi).toContain('<span class="sub">De notre côté, nous pouvons fournir');
    expect(bi).toContain('class="line just unclear km"');
    expect(bi).toContain(Z);
  });

  it('escapes text everywhere, including the title and the page label', () => {
    const nasty = '<img src=x onerror=alert(1)> & "q" </style><script>x</script>';
    const blocks: Block[] = [
      { t: 'header', text: nasty }, { t: 'title', text: nasty }, { t: 'badge', text: nasty }, { t: 'meta', rows: [[nasty, nasty]] },
      { t: 'h', text: nasty }, { t: 'note', text: nasty }, { t: 'p', text: nasty }, { t: 'bullets', items: [nasty] },
      { t: 'table', head: [nasty], rows: [[nasty]] }, { t: 'line', time: nasty, speaker: nasty, text: nasty, sub: nasty },
      { t: 'footnote', text: nasty },
    ];
    const h = toHtml(blocks, { title: nasty, lang: 'en', pageLabel: nasty, fontUrl: nasty });
    expect(h).toContain('<html lang="en">');
    expect(h).not.toContain('<img');
    expect(h).not.toContain('<script');
    expect((h.match(/<\/style>/g) ?? []).length).toBe(1);
    expect((h.match(/&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;q&quot;/g) ?? []).length).toBe(17);
  });

  it('keeps line breaks of a multi-line header', () => {
    expect(toHtml([{ t: 'header', text: 'A\n\n B ' }], meta)).toContain('<div class="header">A<br>B</div>');
  });
});
